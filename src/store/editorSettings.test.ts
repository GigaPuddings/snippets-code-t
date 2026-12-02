import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateEditorSettings } from '@/api/appConfig';
import { useConfigurationStore } from '.';

vi.mock('@/api/appConfig', () => ({
  getEditorSettings: vi.fn(),
  updateEditorSettings: vi.fn()
}));
vi.mock('./hotkeys', () => ({ useHotkeyStore: vi.fn() }));
vi.mock('./theme', () => ({ useThemeStore: vi.fn() }));

describe('editor AI assistant preference', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(updateEditorSettings).mockReset().mockResolvedValue(undefined);
  });

  it('defaults to disabled and preserves the opt-in when other settings change', async () => {
    const store = useConfigurationStore();
    expect(store.editorAiAssistEnabled).toBe(false);

    await store.updateEditorAiAssistEnabled(true);
    await store.updateEditorStickyHeadings(true);

    expect(store.editorAiAssistEnabled).toBe(true);
    expect(updateEditorSettings).toHaveBeenLastCalledWith({
      lineNumbers: false,
      lineHeight: 1.6,
      stickyHeadings: true,
      aiAssistEnabled: true
    });
  });

  it('restores the previous value when saving fails', async () => {
    const store = useConfigurationStore();
    vi.mocked(updateEditorSettings).mockRejectedValueOnce(new Error('disk'));

    await expect(store.updateEditorAiAssistEnabled(true)).rejects.toThrow(
      'disk'
    );
    expect(store.editorAiAssistEnabled).toBe(false);
    expect(store.editorSettingsSaving).toBe(false);
  });
});
