import type { EditorView } from '@codemirror/view';
import { watch, type Ref } from 'vue';
import { useConfigQuickSearch } from '@/composables/useConfigQuickSearch';
import { getContentSearchMatchContext } from '@/utils/config-navigation';
import { createEditorSearchQuery } from '@/utils/editorSearchHighlights';

/** Consume only after the destination document and its lazy editor are ready. */
export function useContentSearchNavigation(
  path: Readonly<Ref<string>>,
  ready: Readonly<Ref<boolean>>,
  editor: Readonly<
    Ref<{
      getView: () => Pick<EditorView, 'state'> | undefined;
      openSearch: (text: string, matchFrom?: number) => void;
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
      const query = createEditorSearchQuery(request.text, {
        quickSearch: true
      });
      const { state } = view;
      if (query.getCursor(state).next().done) return;
      const match = request.match;
      if (
        match &&
        Number.isInteger(match.from) &&
        Number.isInteger(match.to) &&
        match.from >= 0 &&
        match.to > match.from &&
        match.to <= state.doc.length &&
        match.context ===
          getContentSearchMatchContext(
            state.doc.toString(),
            match.from,
            match.to
          )
      ) {
        const hit = query.getCursor(state, match.from, match.to).next();
        if (
          !hit.done &&
          hit.value.from === match.from &&
          hit.value.to === match.to
        ) {
          currentEditor.openSearch(request.text, match.from);
          return;
        }
      }
      currentEditor.openSearch(request.text);
    },
    { flush: 'post', immediate: true }
  );
}
