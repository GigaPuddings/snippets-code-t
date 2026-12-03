import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useSearchKeyboard } from './useSearchKeyboard';

class TestKeyboardEvent extends Event {
  constructor(
    readonly code: string,
    readonly isComposing: boolean,
    readonly keyCode = 0
  ) {
    super('keydown', { cancelable: true });
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('quick search keyboard', () => {
  it.each([
    ['ArrowRight', false, 7, 7],
    ['Tab', false, 0, 0],
    ['ArrowLeft', true, 0, 7],
    ['ArrowRight', true, 0, 7]
  ] as const)(
    'keeps the input usable for %s (results=%s, selection=%s..%s)',
    async (code, hasResults, selectionStart, selectionEnd) => {
      vi.stubGlobal('KeyboardEvent', TestKeyboardEvent);
      const blur = vi.fn();
      const { handleKeyDown } = useSearchKeyboard({
        searchInputRef: ref({
          value: 'keyword',
          selectionStart,
          selectionEnd,
          blur
        } as unknown as HTMLInputElement),
        resultRef: ref({
          runSelectedPrimaryAction: vi.fn(),
          enterTabMode: vi.fn(),
          enterListMode: vi.fn()
        }),
        isSearchMode: ref(true),
        canSwitchToList: ref(hasResults),
        handleEnterSearch: vi.fn()
      });
      const key = new TestKeyboardEvent(code, false);
      await handleKeyDown(key);
      expect(blur).not.toHaveBeenCalled();
      expect(key.defaultPrevented).toBe(false);
    }
  );
  it.each([
    ['ArrowDown', true, 0],
    ['ArrowLeft', true, 0],
    ['Tab', true, 0],
    ['Enter', false, 229]
  ] as const)(
    'leaves %s to the input method during composition',
    async (code, composing, keyCode) => {
      vi.stubGlobal('KeyboardEvent', TestKeyboardEvent);
      const blur = vi.fn();
      const runSelectedPrimaryAction = vi.fn();
      const handleEnterSearch = vi.fn();
      const { handleKeyDown } = useSearchKeyboard({
        searchInputRef: ref({
          blur,
          value: '',
          selectionStart: 0
        } as unknown as HTMLInputElement),
        resultRef: ref({
          runSelectedPrimaryAction,
          enterListMode: vi.fn(),
          enterTabMode: vi.fn()
        }),
        isSearchMode: ref(true),
        canSwitchToList: ref(true),
        handleEnterSearch
      });
      const key = new TestKeyboardEvent(code, composing, keyCode);

      await handleKeyDown(key);

      expect(key.defaultPrevented).toBe(false);
      expect(blur).not.toHaveBeenCalled();
      expect(runSelectedPrimaryAction).not.toHaveBeenCalled();
      expect(handleEnterSearch).not.toHaveBeenCalled();
    }
  );
});
