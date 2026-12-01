import { invoke } from '@tauri-apps/api/core';
import {
  cancelAiChatStream,
  createAiChatStreamRequestId,
  LOCAL_AI_PROVIDER_ID,
  streamChatWithAi
} from '@/ai';
import i18n from '@/i18n';
import { detectTranslationLanguage } from '@/utils/text';
import {
  resolveScreenshotTarget,
  supportsScreenshotSource,
  type ScreenshotLanguage,
  type ScreenshotTranslationTarget
} from '../../../utils/translationLanguages';
import { LazyLoader } from './LazyLoader';
import { isOcrCommand, translateWithInlineCode } from '../../../utils/ocrCode';
import { modelResponseField } from '../../../utils/ocrTranscript';
import type { TranslationParagraph } from './OcrLayoutReflow';
import type { TranslationOverlay } from './types';

const identifier = /^(?:--?\w[\w-]*|\w+_\w*|[a-z]+[A-Z]\w*|https?:\/\/\S+)$/;

const languageNames: Record<ScreenshotLanguage, string> = {
  en: 'English',
  zh: 'Simplified Chinese (简体中文)',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)'
};

async function translateLocalText(
  source: string,
  from: ScreenshotLanguage,
  to: ScreenshotLanguage,
  signal: AbortSignal,
  nearbyText: string
): Promise<string> {
  const options = { providerId: LOCAL_AI_PROVIDER_ID };
  const direction = languageNames[from] + ' → ' + languageNames[to];
  const useProgrammingTerms =
    from === 'en' &&
    to === 'zh' &&
    /\b(?:JavaScript|TypeScript|programming language|ECMAScript)\b/i.test(
      source + ' ' + nearbyText
    );
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const requestId = createAiChatStreamRequestId();
    const cancel = () => {
      void cancelAiChatStream(requestId, options).catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      let truncated = false;
      const { content } = await streamChatWithAi(
        {
          temperature: 0,
          enableThinking: false,
          messages: [
            {
              role: 'system',
              content:
                'Translate the supplied text. Preserve names, identifiers, numbers, numbered ⟦…⟧ placeholders and line breaks. ' +
                'Use nearby text only to resolve meaning and keep terminology consistent. ' +
                'Return only the translation of the source text in the requested target language.' +
                (useProgrammingTerms
                  ? ' For programming syntax, translate statement as 语句, declaration as 声明, and expression as 表达式.'
                  : '')
            },
            {
              role: 'user',
              content:
                direction +
                '\n' +
                (attempt
                  ? 'Translate all prose into the target language.\n'
                  : '') +
                (nearbyText
                  ? '\nNearby text (context only):\n' + nearbyText + '\n'
                  : '') +
                '\nSource text:\n' +
                source
            }
          ]
        },
        () => {},
        {
          ...options,
          requestId,
          contextCollection: false,
          onStats: (stats) => {
            if (stats.finishReason === 'length') truncated = true;
          }
        }
      );
      signal.throwIfAborted();
      if (truncated)
        throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
      const result = (
        modelResponseField(content, [
          'translation',
          'translated_text',
          'text_content'
        ]) ?? content
      ).trim();
      if (/^(?:```|\{|\[\s*\{)/.test(result)) continue;
      // Acronyms such as CSS and product labels such as Web APIs can also
      // be the conventional spelling in the target language.
      if (
        /^(?:[A-Z][a-z]+ )?[A-Z][A-Z\d]+s?$/.test(source) &&
        (result === source || result + 's' === source)
      )
        return source;
      // A model can legitimately retain a breadcrumb made of technical names.
      // Accept an exact echo only for that shape, with a protected identifier.
      if (
        result === source.trim() &&
        source.includes('⟦') &&
        /^(?:[A-Z][\w.#-]*|⟦\d+⟧)(?:\s+[>›]\s+(?:[A-Z][\w.#-]*|⟦\d+⟧))+$/.test(
          result
        )
      )
        return result;
      const detected = detectTranslationLanguage(result);
      // Chinese translations can retain long product names in Latin script.
      const inTarget =
        to === 'zh'
          ? /\p{Script=Han}/u.test(result) &&
            detected !== 'ja' &&
            detected !== 'ko'
          : detected === to;
      if (result && inTarget && !echoesSource(result, source)) return result;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
}

function echoesSource(result: string, source: string): boolean {
  const compact = (text: string): string =>
    text.replace(/\s+/g, ' ').trim().toLowerCase();
  const output = compact(result);
  const input = compact(source);
  return output === input || (input.length >= 32 && output.includes(input));
}

function getNearbyText(
  paragraphs: TranslationParagraph[],
  index: number
): string {
  return [index - 1, index + 1]
    .flatMap((neighborIndex) => {
      const neighbor = paragraphs[neighborIndex];
      if (!neighbor || neighbor.isCodeBlock || neighbor.isStructuredBlock)
        return [];
      const earlier = paragraphs[Math.min(index, neighborIndex)].blocks.at(-1);
      const later = paragraphs[Math.max(index, neighborIndex)].blocks[0];
      if (!earlier || !later) return [];
      const gap = later.y - (earlier.y + earlier.height);
      const height = Math.max(earlier.height, later.height);
      const aligned = Math.abs(earlier.x - later.x) <= height * 1.5;
      if (!aligned || gap < -height * 0.3 || gap > height * 2.5) return [];
      return [neighbor.text.slice(0, 160)];
    })
    .join('\n');
}

export async function translateParagraphs(
  paragraphs: TranslationParagraph[],
  engine: TranslationOverlay['engine'],
  target: ScreenshotTranslationTarget,
  offlineActivated: boolean,
  signal: AbortSignal,
  onProgress?: () => void
): Promise<void> {
  const queue = paragraphs.flatMap((paragraph, index) =>
    paragraph.translationStatus === 'pending' ? [{ paragraph, index }] : []
  );
  const offline =
    engine === 'offline' ? await LazyLoader.loadOfflineTranslator() : undefined;
  signal.throwIfAborted();
  if (offline && !offline.canUseOfflineTranslation()) {
    if (!offlineActivated)
      throw new Error(i18n.global.t('pin.offlineModelNotActivated'));
    if (!(await offline.getModelCacheInfo()).isCached)
      throw new Error(i18n.global.t('pin.offlineModelNotDownloaded'));
    signal.throwIfAborted();
    await offline.warmupOfflineTranslator();
  }

  const translate = async (
    source: string,
    nearbyText = ''
  ): Promise<string> => {
    signal.throwIfAborted();
    const from = detectTranslationLanguage(source);
    if (
      !supportsScreenshotSource(from) ||
      isOcrCommand(source) ||
      identifier.test(source.trim())
    )
      return source;
    const to = resolveScreenshotTarget(from, target);
    if (from === to) return source;
    if (offline && (from !== 'en' || to !== 'zh')) {
      throw new Error(
        i18n.global.locale.value === 'zh-CN'
          ? '离线模型仅支持英译中'
          : 'The offline model supports English to Chinese only.'
      );
    }
    return translateWithInlineCode(source, async (text) => {
      signal.throwIfAborted();
      if (engine === 'local-ai')
        return translateLocalText(text, from, to, signal, nearbyText);
      const result = offline
        ? await offline.translateOffline(text)
        : await invoke<string>('translate_text', { text, from, to, engine });
      signal.throwIfAborted();
      if (
        !result.trim() ||
        (text.trim().split(/\s+/).length >= 4 && echoesSource(result, text))
      )
        throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
      return result;
    });
  };

  let next = 0;
  async function worker() {
    while (next < queue.length && !signal.aborted) {
      const { paragraph, index } = queue[next++];
      try {
        if (paragraph.isStructuredBlock) {
          const results: string[] = [];
          for (const block of paragraph.blocks) {
            // Keep table columns and identifiers intact, including their whitespace.
            const parts = block.text.split(/(\s{2,})/);
            for (let i = 0; i < parts.length; i += 2)
              parts[i] = await translate(parts[i]);
            results.push(parts.join(''));
          }
          signal.throwIfAborted();
          paragraph.translatedCells = results;
          paragraph.translatedText = results.join(' ');
        } else {
          paragraph.translatedText = paragraph.isCodeBlock
            ? paragraph.text
            : await translate(
                paragraph.text,
                engine === 'local-ai' ? getNearbyText(paragraphs, index) : ''
              );
        }
        signal.throwIfAborted();
        paragraph.translationStatus =
          paragraph.translatedText === paragraph.text
            ? 'original'
            : 'translated';
      } catch (error) {
        if (signal.aborted) return;
        paragraph.translationStatus = 'failed';
        paragraph.translationError =
          error instanceof Error ? error.message : String(error);
      }
      onProgress?.();
    }
  }
  const cancel = () => offline?.cancelOfflineTranslation();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await Promise.all(
      Array.from(
        {
          length: Math.min(
            offline || engine === 'local-ai' ? 1 : 3,
            queue.length
          )
        },
        worker
      )
    );
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
