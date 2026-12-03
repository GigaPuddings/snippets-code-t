import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRenderer, h, nextTick } from 'vue';
import { useSearch } from './useSearch';
import type { UniversalSearchResponse } from '@/search/universalSearch';

const { invoke, runSearch } = vi.hoisted(() => ({
  invoke: vi.fn(async (command: string, _args?: unknown) =>
    command === 'get_search_engines'
      ? [
          {
            id: 'test',
            name: 'Web',
            keyword: 'w',
            url: 'https://example.invalid/?q=%s',
            enabled: true
          }
        ]
      : undefined
  ),
  runSearch:
    vi.fn<(request: { text: string }) => Promise<UniversalSearchResponse>>()
}));
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original()),
  invoke
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => {})
}));
vi.mock('@/store', () => ({
  usePluginStore: () => ({
    initialize: async () => {},
    isEnabled: (id: string) => id === 'search-engines',
    plugins: []
  })
}));
vi.mock('@/utils/error-handler', () => ({
  ErrorHandler: { handle: vi.fn(), log: vi.fn() },
  ErrorType: {}
}));
vi.mock('@/search/universalSearch', () => ({
  UNIVERSAL_SEARCH_SOURCES: [],
  runUniversalSearch: runSearch
}));

const renderer = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  patchProp() {},
  insert() {},
  remove() {},
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null
});
let unmount: (() => void) | undefined;

function mountSearch() {
  let search!: ReturnType<typeof useSearch>;
  const app = renderer.createApp({
    setup() {
      search = useSearch({ showRecentActionsOnEmpty: false });
      return () => h('div');
    }
  });
  app.mount({});
  unmount = () => app.unmount();
  return search;
}

afterEach(() => {
  unmount?.();
  invoke.mockReset();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('quick search Enter', () => {
  it.each(['current', 'edited', 'closed'] as const)(
    'only executes the current query after search settles (%s)',
    async (queryState) => {
      vi.useFakeTimers();
      const search = mountSearch();
      await vi.advanceTimersByTimeAsync(0);
      let resolveResponse!: (response: UniversalSearchResponse) => void;
      runSearch.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveResponse = resolve;
        })
      );
      search.searchText.value = 'Java IO';
      await nextTick();
      expect(search.isSearching.value).toBe(true);
      expect(runSearch).not.toHaveBeenCalled();

      const openSelected = vi.fn(async () => {});
      const action = search.handleEnterSearch(openSelected);
      const repeat = search.handleEnterSearch(openSelected);
      expect(runSearch).toHaveBeenCalledOnce();
      expect(
        invoke.mock.calls.some(([command]) => command === 'open_url')
      ).toBe(false);

      if (queryState === 'closed') search.clearSearch();
      if (queryState === 'edited') {
        search.searchText.value = 'new query';
        await nextTick();
      }
      resolveResponse({
        intent: 'results',
        items: [{ id: 'note', title: 'Java IO', content: '', type: 'note' }]
      });
      await Promise.all([action, repeat]);
      expect(openSelected).toHaveBeenCalledTimes(
        queryState === 'current' ? 1 : 0
      );
      expect(
        invoke.mock.calls.some(([command]) => command === 'open_url')
      ).toBe(false);
    }
  );

  it('opens the configured web fallback only after the query returns no results', async () => {
    vi.useFakeTimers();
    const search = mountSearch();
    await vi.advanceTimersByTimeAsync(0);
    runSearch.mockResolvedValueOnce({ intent: 'results', items: [] });
    search.searchText.value = 'no document';
    await nextTick();
    await search.handleEnterSearch(vi.fn());
    expect(invoke).toHaveBeenCalledWith('open_url', {
      url: 'https://example.invalid/?q=no%20document'
    });
  });

  it.each(['https://example.invalid', 'w keyword', 'no document'])(
    'keeps a later query when opening %s finishes late',
    async (text) => {
      vi.useFakeTimers();
      const search = mountSearch();
      await vi.advanceTimersByTimeAsync(0);
      runSearch.mockResolvedValueOnce({ intent: 'results', items: [] });
      search.searchText.value = text;
      await nextTick();
      let finish!: () => void;
      const opened = new Promise<void>((resolve) => {
        invoke.mockImplementation(async (command) => {
          if (command === 'open_url') {
            resolve();
            await new Promise<void>((done) => (finish = done));
          }
          return undefined;
        });
      });
      const action = search.handleEnterSearch(vi.fn());
      await opened;
      search.searchText.value = 'second query';
      await nextTick();
      finish();
      await action;
      expect(search.searchText.value).toBe('second query');
      expect(
        invoke.mock.calls.some(
          ([command]) => command === 'show_hide_window_command'
        )
      ).toBe(false);
    }
  );
});
