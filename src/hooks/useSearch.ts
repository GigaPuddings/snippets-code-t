import { debounce } from '@/utils';
import i18n from '@/i18n';
import { isURL, normalizeURL } from '@/utils/url';
import { invoke } from '@tauri-apps/api/core';
import {
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Ref,
  type ComputedRef,
  computed,
  nextTick
} from 'vue';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { ContentType, SearchEngine } from '@/types';
import { ErrorHandler, ErrorType } from '@/utils/error-handler';
import { usePluginStore } from '@/store';
import { buildProductSearchCatalog } from '@/search/productCatalog';
import {
  removeDisabledPluginResults,
  runUniversalSearch,
  UNIVERSAL_SEARCH_SOURCES,
  type UniversalSearchScope,
  type UniversalSearchDegradedSource
} from '@/search/universalSearch';
import {
  findSearchEngine,
  getDefaultSearchEngine,
  listenSearchEngineUpdates,
  loadSearchEngines,
  openSearchEngine
} from '@/plugins/search-engines/searchRuntime';

export { removeDisabledPluginResults } from '@/search/universalSearch';

/**
 * 搜索功能配置选项
 */
export interface UseSearchOptions {
  /** 防抖延迟时间（毫秒） */
  debounceMs?: number;
  /** 初始搜索查询 */
  initialQuery?: string;
  /** 是否默认启用深度检索 */
  initialDeepSearch?: boolean;
  /** 空输入时是否检索近期与常用入口 */
  showRecentActionsOnEmpty?: boolean;
  /** 工作区范围只检索笔记和片段，不运行插件来源或网页操作。 */
  scope?: UniversalSearchScope;
}

/**
 * 搜索功能返回值
 */
export interface UseSearchReturn {
  /** 搜索文本（响应式） */
  searchText: Ref<string>;
  /** 搜索结果列表（响应式） */
  searchResults: Ref<ContentType[]>;
  /** 搜索引擎列表（响应式） */
  searchEngines: Ref<SearchEngine[]>;
  /** 是否启用深度检索 */
  deepSearchEnabled: Ref<boolean>;
  /** 是否有搜索结果（计算属性） */
  hasResults: ComputedRef<boolean>;
  isSearching: Ref<boolean>;
  degradedSources: Ref<UniversalSearchDegradedSource[]>;
  /** 处理回车键搜索 */
  handleEnterSearch: (openSelected: () => Promise<void>) => Promise<void>;
  /** 清除搜索 */
  clearSearch: () => void;
  /** 切换深度检索 */
  toggleDeepSearch: () => void;
  /** 添加搜索历史 */
  addSearchHistory: (id: string) => Promise<void>;
}

/**
 * 搜索功能组合式函数
 * 提供搜索文本、搜索结果、搜索引擎等功能
 *
 * @param options - 搜索配置选项
 * @returns 搜索相关的状态和方法
 *
 * @example
 * ```typescript
 * const { searchText, searchResults, handleEnterSearch, clearSearch } = useSearch({
 *   debounceMs: 300
 * });
 * ```
 */
export function useSearch(options: UseSearchOptions = {}): UseSearchReturn {
  const {
    debounceMs = 150,
    initialQuery = '',
    initialDeepSearch = false,
    showRecentActionsOnEmpty = true,
    scope = 'all'
  } = options;

  const searchText = ref(initialQuery);
  const searchResults = ref<ContentType[]>([]);
  const searchEngines = ref<SearchEngine[]>([]);
  const deepSearchEnabled = ref(initialDeepSearch);
  const pluginStore = usePluginStore();
  const searchPluginIds = Array.from(
    new Set(
      UNIVERSAL_SEARCH_SOURCES.flatMap((source) =>
        source.pluginId ? [source.pluginId] : []
      )
    )
  );
  let unlistenSearchEngineUpdates: UnlistenFn | null = null;
  let unlistenLocalLauncherUpdates: UnlistenFn | null = null;
  let unlistenSearchHistoryCleared: UnlistenFn | null = null;
  let isSearchActive = true;
  let searchRequestVersion = 0;
  let activeSearch: Promise<boolean> | undefined;
  let enterRequestVersion: number | undefined;
  const isSearching = ref(false);
  const degradedSources = ref<UniversalSearchDegradedSource[]>([]);
  let unlistenPluginContentUpdates: UnlistenFn | null = null;

  const hasResults = computed(() => searchResults.value.length > 0);

  const nextSearchRequest = (): number => {
    searchRequestVersion += 1;
    return searchRequestVersion;
  };

  const isLatestSearchRequest = (requestVersion: number): boolean =>
    isSearchActive && requestVersion === searchRequestVersion;

  /**
   * 清除搜索
   */
  const clearSearch = (): void => {
    nextSearchRequest();
    debouncedSearch.cancel();
    activeSearch = undefined;
    isSearching.value = false;
    degradedSources.value = [];
    searchText.value = '';
    searchResults.value = [];
  };

  const toggleDeepSearch = (): void => {
    deepSearchEnabled.value = !deepSearchEnabled.value;
  };

  const cleanupSearchEngineUpdates = (): void => {
    unlistenSearchEngineUpdates?.();
    unlistenSearchEngineUpdates = null;
  };

  const syncSearchEngineRuntime = async (): Promise<void> => {
    cleanupSearchEngineUpdates();

    if (scope === 'workspace' || !pluginStore.isEnabled('search-engines')) {
      if (isSearchActive) {
        searchEngines.value = [];
      }
      return;
    }

    if (!isSearchActive) return;

    const engines = await loadSearchEngines(pluginStore);
    if (!isSearchActive) return;

    searchEngines.value = engines;
    unlistenSearchEngineUpdates = await listenSearchEngineUpdates((engines) => {
      if (!isSearchActive) return;
      searchEngines.value = engines;
    });
  };

  const performSearch = async (requestVersion: number): Promise<boolean> => {
    if (!isLatestSearchRequest(requestVersion)) return false;
    let workspaceSearchFailed = false;
    try {
      const text = searchText.value.trim();
      const response = await runUniversalSearch(
        {
          text,
          deepSearch: deepSearchEnabled.value,
          scope
        },
        {
          invoke,
          navigationItems:
            scope === 'workspace'
              ? undefined
              : buildProductSearchCatalog(
                  (key) => String(i18n.global.t(key)),
                  pluginStore.plugins,
                  (id) => pluginStore.isEnabled(id)
                ),
          onPartialResponse: (response) => {
            // During an index refresh keep existing results until the complete
            // response arrives, so a temporary menu-only response cannot reset a page.
            if (
              isLatestSearchRequest(requestVersion) &&
              searchResults.value.length === 0
            )
              searchResults.value = response.items;
          },
          isPluginEnabled: (pluginId) => pluginStore.isEnabled(pluginId),
          shouldContinue: () => isLatestSearchRequest(requestVersion),
          onProviderError: (providerError) => {
            if (!isLatestSearchRequest(requestVersion)) return;
            ErrorHandler.handle(
              providerError.error,
              {
                type: ErrorType.API_ERROR,
                operation: 'searchSourceProvider',
                details: {
                  pluginId: providerError.pluginId,
                  source: providerError.source,
                  query: providerError.query
                },
                timestamp: new Date()
              },
              {
                showNotification: false
              }
            );
          },
          onCommandError: (commandError) => {
            if (!isLatestSearchRequest(requestVersion)) return;
            if (commandError.command === 'get_search_history') {
              ErrorHandler.log(commandError.error, {
                type: ErrorType.DATABASE_ERROR,
                operation: 'getSearchHistory',
                details: { query: commandError.query },
                timestamp: new Date()
              });
              return;
            }

            workspaceSearchFailed = true;
            ErrorHandler.handle(commandError.error, {
              type: ErrorType.API_ERROR,
              operation: 'searchMarkdown',
              details: { query: commandError.query },
              timestamp: new Date()
            });
          }
        }
      );
      if (!isLatestSearchRequest(requestVersion)) return false;

      searchResults.value = response.items;
      degradedSources.value = response.degradedSources ?? [];
      return !workspaceSearchFailed;
    } catch (error) {
      if (!isLatestSearchRequest(requestVersion)) return false;

      ErrorHandler.handle(error, {
        type: ErrorType.API_ERROR,
        operation: 'debouncedSearch',
        details: { query: searchText.value },
        timestamp: new Date()
      });
      searchResults.value = [];
      return false;
    } finally {
      if (isLatestSearchRequest(requestVersion)) isSearching.value = false;
    }
  };

  const startSearch = (requestVersion: number) => {
    activeSearch = performSearch(requestVersion);
    return activeSearch;
  };
  const debouncedSearch = debounce(startSearch, debounceMs);

  const refreshCurrentSearch = (): void => {
    const requestVersion = nextSearchRequest();
    activeSearch = undefined;
    degradedSources.value = [];
    if (!searchText.value.trim() && !showRecentActionsOnEmpty) {
      debouncedSearch.cancel();
      searchResults.value = [];
      isSearching.value = false;
      return;
    }
    isSearching.value = true;
    debouncedSearch(requestVersion);
  };

  /**
   * 添加搜索历史
   * @param id - 搜索项 ID
   */
  const addSearchHistory = async (id: string): Promise<void> => {
    try {
      await invoke('add_search_history', { id });
    } catch (error) {
      ErrorHandler.log(error, {
        type: ErrorType.DATABASE_ERROR,
        operation: 'addSearchHistory',
        details: { id },
        timestamp: new Date()
      });
    }
  };

  /**
   * 处理回车键搜索
   */
  const handleEnterSearch = async (
    openSelected: () => Promise<void>
  ): Promise<void> => {
    if (scope === 'workspace') return;
    const text = searchText.value.trim();
    const version = searchRequestVersion;
    if (!text || enterRequestVersion === version) return;
    const isCurrent = () =>
      isLatestSearchRequest(version) && text === searchText.value.trim();
    const closeAfterOpen = async () => {
      if (!isCurrent()) return;
      clearSearch();
      await invoke('show_hide_window_command', { label: 'search' });
    };
    enterRequestVersion = version;
    try {
      if (isSearching.value && !activeSearch) {
        debouncedSearch.cancel();
        startSearch(version);
      }
      const completed = await activeSearch;
      await nextTick();
      if (!isCurrent()) return;

      if (searchResults.value.length > 0) {
        const hasOnlyDefaultSearch = searchResults.value.every(
          (item) => item.metadata?.source === 'default-search'
        );
        if (
          hasOnlyDefaultSearch &&
          (!completed || degradedSources.value.length)
        )
          return;
        await openSelected();
        return;
      }
      if (!completed || degradedSources.value.length) return;

      // 1. 优先检查是否为 URL
      if (isURL(text)) {
        const normalizedUrl = normalizeURL(text);
        await invoke('open_url', { url: normalizedUrl });
        void addSearchHistory('url-open');
        await closeAfterOpen();
        return;
      }

      if (!pluginStore.isEnabled('search-engines')) return;
      const shortcut = findSearchEngine(searchEngines.value, text, true);
      const engine =
        shortcut?.engine ??
        getDefaultSearchEngine(pluginStore, searchEngines.value);
      if (!engine) return;
      if (!shortcut) void addSearchHistory('default-search');
      await openSearchEngine(engine, shortcut?.query ?? text, closeAfterOpen);
    } catch (error) {
      ErrorHandler.handle(error, {
        type: ErrorType.TAURI_COMMAND_ERROR,
        operation: 'handleEnterSearch',
        details: { text: searchText.value },
        timestamp: new Date()
      });
    } finally {
      if (enterRequestVersion === version) enterRequestVersion = undefined;
    }
  };

  watch(searchText, () => {
    // 查询变化时清空上一轮候选，避免旧查询的选中项和快捷键编号残留。
    searchResults.value = [];
    refreshCurrentSearch();
  });

  watch(deepSearchEnabled, () => {
    if (searchText.value.trim()) refreshCurrentSearch();
  });

  // 合并初始化和事件监听
  onMounted(async () => {
    try {
      if (scope !== 'workspace') {
        await pluginStore.initialize();
        await syncSearchEngineRuntime();
      }
      refreshCurrentSearch();
      if (scope !== 'workspace') {
        unlistenPluginContentUpdates = await listen<{ pluginId: string }>(
          'plugin-search-content-changed',
          ({ payload }) => {
            if (pluginStore.isEnabled(payload.pluginId)) refreshCurrentSearch();
          }
        );
        unlistenLocalLauncherUpdates = await listen(
          'local-launcher-index-updated',
          refreshCurrentSearch
        );
      }
      unlistenSearchHistoryCleared = await listen(
        'search-history-cleared',
        refreshCurrentSearch
      );
    } catch (error) {
      ErrorHandler.handle(error, {
        type: ErrorType.API_ERROR,
        operation: 'useSearch.onMounted',
        timestamp: new Date()
      });
    }
  });

  watch(
    () =>
      scope === 'workspace'
        ? [i18n.global.locale.value]
        : [
            pluginStore.runtimeRevision,
            i18n.global.locale.value,
            ...searchPluginIds.map((pluginId) =>
              pluginStore.isEnabled(pluginId)
            )
          ],
    async () => {
      try {
        debouncedSearch.cancel();
        nextSearchRequest();
        searchResults.value = removeDisabledPluginResults(
          searchResults.value,
          (pluginId) => pluginStore.isEnabled(pluginId)
        );
        await syncSearchEngineRuntime();
        refreshCurrentSearch();
      } catch (error) {
        ErrorHandler.handle(error, {
          type: ErrorType.API_ERROR,
          operation: 'useSearch.syncSearchEngineRuntime',
          timestamp: new Date()
        });
      }
    }
  );

  onUnmounted(() => {
    isSearchActive = false;
    nextSearchRequest();
    debouncedSearch.cancel();
    cleanupSearchEngineUpdates();
    unlistenPluginContentUpdates?.();
    unlistenLocalLauncherUpdates?.();
    unlistenLocalLauncherUpdates = null;
    unlistenSearchHistoryCleared?.();
    unlistenSearchHistoryCleared = null;
  });

  return {
    searchText,
    searchResults,
    searchEngines,
    deepSearchEnabled,
    hasResults,
    isSearching,
    degradedSources,
    handleEnterSearch,
    clearSearch,
    toggleDeepSearch,
    addSearchHistory
  };
}
