/**
 * 搜索键盘导航 Composable
 * 处理搜索页面的键盘事件和导航逻辑
 */

import { type Ref } from 'vue';

/**
 * 搜索键盘选项接口
 */
export interface SearchKeyboardOptions {
  /** 搜索输入框引用 */
  searchInputRef: Ref<HTMLInputElement | null>;
  /** 结果组件引用 */
  resultRef: Ref<{
    enterListMode: (selectLast?: boolean) => void;
    enterTabMode: () => void;
    runSelectedPrimaryAction: () => Promise<void>;
  } | null>;
  /** 是否处于搜索模式 */
  isSearchMode: Ref<boolean>;
  /** 是否可以切换到列表模式 */
  canSwitchToList: Ref<boolean>;
  /** 执行搜索的回调函数 */
  handleEnterSearch: (openSelected: () => Promise<void>) => Promise<void>;
}

/**
 * 搜索键盘导航返回值接口
 */
export interface SearchKeyboardReturn {
  /** 处理键盘按下事件 */
  handleKeyDown: (e: Event) => Promise<void>;
}

/**
 * 搜索键盘导航 Hook
 *
 * 提供搜索页面的键盘导航功能，包括：
 * - Enter: 执行当前选中结果，无结果时执行搜索
 * - ArrowDown: 进入列表模式并选中第一项
 * - ArrowUp: 进入列表模式并选中最后一项
 * - ArrowLeft/Right: 在边界时切换到分类标签
 * - Tab: 切换到分类标签模式
 * - Shift+Tab: 进入列表模式
 *
 * @param options - 键盘导航选项
 * @returns 键盘事件处理函数
 *
 * @example
 * ```typescript
 * const { handleKeyDown } = useSearchKeyboard({
 *   searchInputRef,
 *   resultRef,
 *   isSearchMode,
 *   canSwitchToList,
 *   handleEnterSearch
 * });
 * ```
 */
export function useSearchKeyboard(
  options: SearchKeyboardOptions
): SearchKeyboardReturn {
  const {
    searchInputRef,
    resultRef,
    isSearchMode,
    canSwitchToList,
    handleEnterSearch
  } = options;

  /**
   * 处理键盘按下事件
   * @param e - 键盘事件
   */
  const handleKeyDown = async (e: Event): Promise<void> => {
    if (!(e instanceof KeyboardEvent) || e.isComposing || e.keyCode === 229)
      return;

    // 只在搜索框模式下处理键盘事件
    if (!isSearchMode.value) return;

    const inputView = searchInputRef.value as
      | (HTMLInputElement & { input?: HTMLInputElement })
      | null;
    // Element Plus exposes the actual input on its component instance.
    const input = inputView?.input ?? inputView;
    if (!input) return;

    switch (e.code) {
      case 'Enter':
      case 'NumpadEnter':
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat)
          await handleEnterSearch(async () => {
            await resultRef.value?.runSelectedPrimaryAction();
          });
        break;

      case 'ArrowDown':
        // 下键进入列表模式
        if (canSwitchToList.value) {
          e.preventDefault();
          e.stopPropagation();
          input.blur(); // 让输入框失焦
          resultRef.value?.enterListMode();
        }
        break;

      case 'ArrowUp':
        if (canSwitchToList.value) {
          e.preventDefault();
          e.stopPropagation();
          input.blur();
          resultRef.value?.enterListMode(true);
        }
        break;

      case 'ArrowLeft':
      case 'ArrowRight':
        if (
          canSwitchToList.value &&
          input.selectionStart === input.selectionEnd &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        )
          handleArrowNavigation(e, input);
        break;

      case 'Tab':
        if (canSwitchToList.value) handleTabNavigation(e, input);
        break;
    }
  };

  /**
   * 处理左右箭头导航
   * @param e - 键盘事件
   * @param input - 输入框元素
   */
  function handleArrowNavigation(
    e: KeyboardEvent,
    input: HTMLInputElement
  ): void {
    const inputValue = input.value || '';
    const atStart = input.selectionStart === 0;
    const atEnd = input.selectionEnd === inputValue.length;

    // 边界检测：光标在开头按左键，或在结尾按右键
    if (
      (e.code === 'ArrowLeft' && atStart) ||
      (e.code === 'ArrowRight' && atEnd)
    ) {
      e.preventDefault();
      e.stopPropagation();
      input.blur(); // 让输入框失焦
      resultRef.value?.enterTabMode();
    }
  }

  /**
   * 处理 Tab 键导航
   * @param e - 键盘事件
   * @param input - 输入框元素
   */
  function handleTabNavigation(
    e: KeyboardEvent,
    input: HTMLInputElement
  ): void {
    e.preventDefault();
    e.stopPropagation();
    // Shift+Tab：如果有结果直接进入列表模式
    if (e.shiftKey) {
      input.blur(); // 让输入框失焦
      resultRef.value?.enterListMode();
    } else {
      // Tab 键：进入分类标签模式
      input.blur(); // 让输入框失焦
      resultRef.value?.enterTabMode();
    }
  }

  return {
    handleKeyDown
  };
}
