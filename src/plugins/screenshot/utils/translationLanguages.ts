import type { DetectedLanguage } from '@/utils/text';

export type ScreenshotLanguage = Exclude<DetectedLanguage, 'unknown'>;
export type ScreenshotTranslationTarget = ScreenshotLanguage | 'auto';

export function supportsScreenshotSource(
  language: DetectedLanguage
): language is ScreenshotLanguage {
  return language !== 'unknown';
}

export function resolveScreenshotTarget(
  source: DetectedLanguage,
  preference: ScreenshotTranslationTarget
): ScreenshotLanguage {
  return preference === 'auto' ? (source === 'zh' ? 'en' : 'zh') : preference;
}

const preferenceKey = 'screenshot.translationTarget';
export function getScreenshotTranslationTarget(): ScreenshotTranslationTarget {
  try {
    const target = localStorage.getItem(preferenceKey);
    if (
      target === 'en' ||
      target === 'zh' ||
      target === 'ja' ||
      target === 'ko'
    )
      return target;
  } catch {
    // Capture windows can also be opened without persistent storage.
  }
  return 'auto';
}

export function saveScreenshotTranslationTarget(
  target: ScreenshotTranslationTarget
): void {
  try {
    localStorage.setItem(preferenceKey, target);
  } catch {
    // The in-memory choice remains active for this capture.
  }
}
