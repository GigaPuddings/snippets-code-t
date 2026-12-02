import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { computed, effectScope, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import {
  openConfigContentSearch,
  useConfigQuickSearch
} from '@/composables/useConfigQuickSearch';
import { useContentSearchNavigation } from './useContentSearchNavigation';

describe('opening a workspace search result', () => {
  it.each([
    ['type Person = Readonly<IPerson>; // inline example', false],
    ['const line = reader.READLINE();', true]
  ])('checks the loaded editor contents in %s', async (body, hasMatch) => {
    const path = '/config/category/contentList/content/readLine.md';
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path, component: {} }]
    });
    const ready = ref(false);
    const openSearch = vi.fn();
    const editor = ref({
      openSearch,
      getView: () => ({ state: EditorState.create({ doc: body }) })
    });
    const scope = effectScope();
    const { pendingContentSearch, clearContentSearch } = useConfigQuickSearch();
    try {
      scope.run(() =>
        useContentSearchNavigation(
          computed(() => router.currentRoute.value.path),
          ready,
          editor
        )
      );
      await openConfigContentSearch(router, { path }, 'type:code readLine');
      expect(router.currentRoute.value.path).toBe(path);
      expect(openSearch).not.toHaveBeenCalled();

      ready.value = true;
      await nextTick();

      expect(openSearch.mock.calls).toEqual(hasMatch ? [['readLine']] : []);
      expect(pendingContentSearch.value).toBeNull();
    } finally {
      scope.stop();
      clearContentSearch();
    }
  });
});
