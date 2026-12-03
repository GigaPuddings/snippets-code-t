import { invoke } from '@tauri-apps/api/core';
import { logger } from '@/utils/logger';
import { getPrimarySearchHistoryKey } from '@/search/ranking';
import { getSearchResultLaunchPath } from './useSearchResultPaths';
import { modal } from '@/utils/modal';
import { openSearchResultInConfig } from './openConfigContent';
import { openProductSearchResult } from './productNavigation';
import type { ContentSearchMatch } from '@/utils/config-navigation';

interface UseSearchResultActionsOptions {
  onClearSearch: () => void;
  getSearchQuery: () => string | undefined;
  getSearchMatch?: (item: ContentType) => ContentSearchMatch | undefined;
  clipboard?: Pick<Clipboard, 'writeText'>;
  copySuccessMessage?: string;
  copyFailedMessage?: string;
}

export function canCopySearchResultSnippet(item: ContentType): boolean {
  return (
    item.type === 'code' &&
    !['app', 'bookmark', 'search', 'file', 'tool'].includes(
      item.summarize ?? ''
    )
  );
}

export function useSearchResultActions(options: UseSearchResultActionsOptions) {
  const clipboard = options.clipboard ?? navigator.clipboard;

  async function closeSearchWindow(): Promise<void> {
    await invoke('show_hide_window_command', {
      label: 'search',
      context: 'selectItem'
    });
  }

  async function runAfterClosingSearchWindow(
    action: () => Promise<void> | void
  ): Promise<void> {
    await closeSearchWindow();
    await action();
  }

  async function openAppItem(item: ContentType) {
    await runAfterClosingSearchWindow(() =>
      invoke('open_app_command', { appPath: getSearchResultLaunchPath(item) })
    );
  }

  async function openExternalItem(item: ContentType) {
    await runAfterClosingSearchWindow(() =>
      invoke('open_url', { url: item.content })
    );
  }

  async function openFileItem(item: ContentType) {
    await runAfterClosingSearchWindow(() =>
      invoke('open_file_with_default_app', {
        filePath: getSearchResultLaunchPath(item)
      })
    );
  }

  async function openNoteItem(
    item: ContentType,
    searchQuery?: string,
    searchMatch?: ContentSearchMatch
  ) {
    await openSearchResultInConfig({
      item,
      searchQuery,
      searchMatch,
      closeSearchWindow
    }).catch(() => undefined);
  }

  async function copyAndInsertSnippet(item: ContentType) {
    try {
      await invoke('insert_text_to_last_window', { text: item.content });
    } catch (error) {
      logger.error('[代码片段] 插入文本失败:', error);
      alert('文本复制或粘贴失败，请重试');
    }
  }

  async function copySnippetToClipboard(item: ContentType): Promise<boolean> {
    if (!canCopySearchResultSnippet(item)) {
      return false;
    }

    try {
      await clipboard.writeText(item.content);
      if (options.copySuccessMessage) {
        modal.success(options.copySuccessMessage);
      }
      return true;
    } catch (err) {
      logger.error('[代码片段] 复制失败:', err);
      if (options.copyFailedMessage) {
        modal.error(options.copyFailedMessage);
      }
      return false;
    }
  }

  function getItemPrimaryAction(
    item: ContentType,
    searchQuery?: string,
    searchMatch?: ContentSearchMatch
  ) {
    if (item.summarize === 'app') return () => openAppItem(item);
    if (item.summarize === 'bookmark' || item.summarize === 'search')
      return () => openExternalItem(item);
    if (item.summarize === 'file') return () => openFileItem(item);
    if (item.summarize === 'tool') return () => copyToolResult(item);
    if (item.type === 'note')
      return () => openNoteItem(item, searchQuery, searchMatch);
    return () => copyAndInsertSnippet(item);
  }

  async function copyToolResult(item: ContentType) {
    await clipboard.writeText(item.content);
    if (options.copySuccessMessage) {
      modal.success(options.copySuccessMessage);
    }
    await closeSearchWindow();
  }

  let running = false;
  async function runPrimaryAction(item: ContentType): Promise<void> {
    if (
      running ||
      (item.summarize === 'tool' && item.metadata?.action === 'status')
    )
      return;
    running = true;
    try {
      await runItemAction(item, options.getSearchQuery());
    } finally {
      running = false;
    }
  }

  async function runItemAction(item: ContentType, searchQuery?: string) {
    const recordHistory = () =>
      invoke('add_search_history', {
        id: getPrimarySearchHistoryKey(item)
      }).catch((error) =>
        logger.error('[搜索窗口] Failed to add search history:', error)
      );
    if (item.searchAction) {
      try {
        await openProductSearchResult(item);
        void recordHistory();
        if (options.getSearchQuery() === searchQuery) options.onClearSearch();
      } catch (error) {
        logger.error('[搜索窗口] Navigation failed:', error);
        modal.error(String(error));
      }
      return;
    }
    const searchMatch =
      item.type === 'note' ? options.getSearchMatch?.(item) : undefined;
    void recordHistory();
    options.onClearSearch();
    await getItemPrimaryAction(item, searchQuery, searchMatch)();
  }

  return {
    runPrimaryAction,
    canCopySnippet: canCopySearchResultSnippet,
    copySnippetToClipboard
  };
}
