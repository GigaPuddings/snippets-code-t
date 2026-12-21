import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { afterEach, expect, it, vi } from 'vitest';
import zh from '@/i18n/locales/zh-CN';
import en from '@/i18n/locales/en-US';
import { ToolType } from '../core/types';
import ToolbarSection from './ToolbarSection.vue';
import { captureMessages } from './messages';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['zh-CN', 'en-US'] as const)(
  'renders host and screenshot toolbar messages without fallback in %s',
  async (locale) => {
    vi.stubGlobal('navigator', { platform: 'Win32' });
    const warnings = vi.spyOn(console, 'warn');
    const messages = { 'zh-CN': zh, 'en-US': en };
    for (const currentTool of [
      ToolType.Select,
      ToolType.Rectangle,
      ToolType.Text,
      ToolType.Mosaic,
      ToolType.Translate
    ]) {
      const app = createSSRApp(ToolbarSection, {
        currentTool,
        busy: false,
        currentMosaicMode: 'pixelate',
        translationActionLabel: messages[locale].screenshot.translate,
        translationOriginalVisible: false,
        showTranslationOptions: true,
        draggableEdges: true,
        targetPreference: 'auto',
        currentColor: '#ffffff',
        currentLineWidth: 2,
        currentOpacity: 1,
        currentTextSize: 16,
        currentMosaicSize: 8,
        currentSelectionCornerRadius: 0,
        canUndo: true,
        canRedo: true,
        canDelete: true
      });
      app.use(createI18n({ legacy: false, locale, messages }));
      const html = await renderToString(app);
      expect(html).toContain(messages[locale].screenshot.rectangle);
      expect(html).toContain(captureMessages[locale].screenshot.squareHint);
      expect(html).not.toContain('screenshot.');
    }
    expect(
      warnings.mock.calls.filter(([message]) =>
        String(message).includes('[intlify]')
      )
    ).toEqual([]);
  }
);
