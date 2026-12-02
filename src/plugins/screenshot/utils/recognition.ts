import i18n from '@/i18n';
import { isLocalAiModelUnavailableError } from '@/api/localAi';
import { usePluginStore } from '@/store/plugins';
import { recognizeImageWithLocalAi, type AiOcrResult } from './aiOcr';
import {
  recognizeFromImageData,
  type OcrResult,
  type OcrTextBlock
} from './ocr';
import {
  chooseTranscript,
  type ScreenshotRecognitionResult
} from './ocrTranscript';

export const requireScreenshotPlugin = async (
  id: 'translation' | 'local-ai'
): Promise<void> => {
  const plugins = usePluginStore();
  await plugins.initialize();
  if (!plugins.isEnabled(id))
    throw new Error(`OPTIONAL_PLUGIN_UNAVAILABLE:${id}`);
};

export const screenshotCapabilityError = (message: string): string | null => {
  if (isLocalAiModelUnavailableError(message)) {
    return i18n.global.t(
      'localAi.noAvailableModel',
      'No local AI model is available. Select a GGUF model folder in Settings → Local AI.'
    );
  }
  const id = message.match(
    /OPTIONAL_PLUGIN_UNAVAILABLE:(translation|local-ai)/
  )?.[1];
  if (!id) return null;
  const plugin = i18n.global.t(
    id === 'translation' ? 'plugins.translation.name' : 'plugins.localAi.name'
  );
  // Runtime packages remain usable with older hosts whose catalogs lack this key.
  return i18n.global.te('plugins.optionalCapabilityUnavailable')
    ? i18n.global.t('plugins.optionalCapabilityUnavailable', { plugin })
    : `Install and enable ${plugin} in Settings → Plugins to use this action.`;
};

export const recognizeScreenshotText = async (
  image: string,
  language: string,
  onBlocks?: (blocks: OcrTextBlock[]) => void,
  signal?: AbortSignal
): Promise<ScreenshotRecognitionResult> => {
  signal?.throwIfAborted();
  const job = new AbortController();
  const stop = () => job.abort();
  signal?.addEventListener('abort', stop, { once: true });
  let rapid: OcrResult | null = null;
  let ai: AiOcrResult | null = null;
  let aiError = '';
  // Finish shortly after a usable transcript arrives. Cold starts and a stalled
  // sidecar must not hold a successful result or a closed window open.
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let grace: ReturnType<typeof setTimeout> | undefined;
  const usable = () => {
    grace ??= setTimeout(finish, 1500);
  };
  const deadline = setTimeout(finish, 90_000);
  job.signal.addEventListener('abort', finish, { once: true });
  try {
    const reads = Promise.allSettled([
      recognizeFromImageData(image, language, job.signal).then((result) => {
        if (job.signal.aborted) return;
        rapid = result;
        onBlocks?.(result.blocks);
        if (result.text.trim() || result.blocks.length) usable();
      }),
      requireScreenshotPlugin('local-ai')
        .then(() => {
          job.signal.throwIfAborted();
          return recognizeImageWithLocalAi(image, language, job.signal);
        })
        .then((result) => {
          if (!job.signal.aborted) {
            ai = result;
            if (result.text.trim()) usable();
          }
        })
        .catch((error) => {
          aiError = String(error);
        })
    ]);
    await Promise.race([reads, ready]);
    signal?.throwIfAborted();
    const result = chooseTranscript(ai, rapid);
    if (result) return result;
    if (rapid || ai) throw new Error(i18n.global.t('pin.noTextRecognized'));
    const capabilityError = screenshotCapabilityError(aiError);
    if (capabilityError && isLocalAiModelUnavailableError(aiError)) {
      throw new Error(capabilityError);
    }
    if (capabilityError) {
      throw new Error(
        i18n.global.te('plugins.screenshot.ocrInstallHint')
          ? i18n.global.t('plugins.screenshot.ocrInstallHint')
          : 'Install RapidOCR or enable Local AI with a vision model in Settings → Plugins.'
      );
    }
    if (aiError.includes('AI_OCR_VISION_MODEL_UNAVAILABLE')) {
      throw new Error(i18n.global.t('screenshotTool.visionModelRequired'));
    }
    throw new Error(i18n.global.t('pin.recognizeFailed'));
  } finally {
    clearTimeout(deadline);
    clearTimeout(grace);
    signal?.removeEventListener('abort', stop);
    job.abort();
  }
};
