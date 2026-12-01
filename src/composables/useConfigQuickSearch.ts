import { readonly, ref, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { parseSearchText } from '@/utils/searchParser';
import { navigateConfigRoute } from '@/utils/config-navigation';

const visible = ref(false);
const pendingContentSearch = ref<{ path: string; text: string } | null>(null);
const contentRevealRequest = ref<{ path: string } | null>(null);

export async function openConfigContentSearch(
  router: Router,
  target: { path: string; query?: Record<string, string> },
  searchQuery: string,
  replace = false
): Promise<void> {
  await navigateConfigRoute(router, target, replace);
  if (router.currentRoute.value.path !== target.path) return;
  const text = parseSearchText(searchQuery).text?.trim();
  contentRevealRequest.value = { path: target.path };
  pendingContentSearch.value = text ? { path: target.path, text } : null;
}

export interface ConfigQuickSearchController {
  visible: Readonly<Ref<boolean>>;
  open: () => void;
  close: () => void;
  setVisible: (value: boolean) => void;
  pendingContentSearch: Readonly<Ref<{ path: string; text: string } | null>>;
  contentRevealRequest: Readonly<Ref<{ path: string } | null>>;
  clearContentSearch: () => void;
}

export const useConfigQuickSearch = (): ConfigQuickSearchController => ({
  visible: readonly(visible),
  pendingContentSearch: readonly(pendingContentSearch),
  contentRevealRequest: readonly(contentRevealRequest),
  clearContentSearch: () => {
    pendingContentSearch.value = null;
  },
  open: (): void => {
    visible.value = true;
  },
  close: (): void => {
    visible.value = false;
  },
  setVisible: (value): void => {
    visible.value = value;
  }
});
