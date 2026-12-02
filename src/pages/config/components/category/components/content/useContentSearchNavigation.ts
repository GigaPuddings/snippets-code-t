import { SearchQuery } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import { watch, type Ref } from 'vue';
import { useConfigQuickSearch } from '@/composables/useConfigQuickSearch';

/** Consume only after the destination document and its lazy editor are ready. */
export function useContentSearchNavigation(
  path: Readonly<Ref<string>>,
  ready: Readonly<Ref<boolean>>,
  editor: Readonly<
    Ref<{
      getView: () => Pick<EditorView, 'state'> | undefined;
      openSearch: (text: string) => void;
    } | null>
  >
): void {
  const { pendingContentSearch, clearContentSearch } = useConfigQuickSearch();
  watch(
    [pendingContentSearch, path, ready, editor],
    ([request, currentPath, isReady, currentEditor]) => {
      if (
        !request ||
        request.path !== currentPath ||
        !isReady ||
        !currentEditor
      )
        return;
      const view = currentEditor.getView();
      if (!view) return;
      clearContentSearch();
      // Match the actual editor document using the same literal search as Ctrl+F.
      const query = new SearchQuery({ search: request.text, literal: true });
      if (!query.getCursor(view.state).next().done) {
        currentEditor.openSearch(request.text);
      }
    },
    { flush: 'post', immediate: true }
  );
}
