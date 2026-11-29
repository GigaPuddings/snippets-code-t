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
import type { TranslationParagraph } from './OcrLayoutReflow';
import type { TranslationOverlay } from './types';

const commandLine =
  /^(?:sudo|npm|yarn|pip|git|cd|ls|cat|chmod|chown|mkdir|rm|cp|mv|curl|wget|brew|apt|yum|dnf|sh|bash|powershell|fish|pnpm|deno|bun|cargo)\s+\S+/i;
const identifier = /^(?:--?\w[\w-]*|\w+_[\w_]+|[a-z]+[A-Z]\w*|https?:\/\/\S+)$/;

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
  signal: AbortSignal
): Promise<string> {
  const options = { providerId: LOCAL_AI_PROVIDER_ID };
  const direction = languageNames[from] + ' → ' + languageNames[to];
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const requestId = createAiChatStreamRequestId();
    const cancel = () => {
      void cancelAiChatStream(requestId, options).catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const { content } = await streamChatWithAi(
        {
          temperature: 0,
          enableThinking: false,
          messages: [
            {
              role: 'system',
              content:
                'Translate the supplied text. Preserve names, identifiers, numbers and line breaks. ' +
                'Return only the translation in the requested target language.'
            },
            {
              role: 'user',
              content:
                direction +
                '\n' +
                (attempt
                  ? 'Translate all prose into the target language.\n'
                  : '') +
                '\n' +
                source
            }
          ]
        },
        () => {},
        { ...options, requestId, contextCollection: false }
      );
      signal.throwIfAborted();
      const result = content.trim();
      const detected = detectTranslationLanguage(result);
      // Chinese translations can retain long product names in Latin script.
      const inTarget =
        to === 'zh'
          ? /\p{Script=Han}/u.test(result) &&
            detected !== 'ja' &&
            detected !== 'ko'
          : detected === to;
      if (result && result !== source.trim() && inTarget) return result;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
}

export async function translateParagraphs(
  paragraphs: TranslationParagraph[],
  engine: TranslationOverlay['engine'],
  target: ScreenshotTranslationTarget,
  offlineActivated: boolean,
  signal: AbortSignal,
  onProgress: () => void
): Promise<void> {
  const queue = paragraphs.filter(
    (paragraph) => paragraph.translationStatus === 'pending'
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

  const translate = async (source: string): Promise<string> => {
    signal.throwIfAborted();
    const from = detectTranslationLanguage(source);
    if (
      !supportsScreenshotSource(from) ||
      commandLine.test(source.trim()) ||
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
    if (engine === 'local-ai')
      return translateLocalText(source, from, to, signal);
    const result = offline
      ? await offline.translateOffline(source)
      : await invoke<string>('translate_text', {
          text: source,
          from,
          to,
          engine
        });
    signal.throwIfAborted();
    if (!result.trim())
      throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
    return result;
  };

  let next = 0;
  async function worker() {
    while (next < queue.length && !signal.aborted) {
      const paragraph = queue[next++];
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
          paragraph.blocks.forEach((block, index) => {
            block.translatedText = results[index];
          });
          paragraph.translatedText = results.join(' ');
        } else {
          paragraph.translatedText = paragraph.isCodeBlock
            ? paragraph.text
            : await translate(paragraph.text);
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
      onProgress();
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
