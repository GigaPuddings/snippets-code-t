import { shallowRef } from 'vue';
import {
  isNavigationFailure,
  NavigationFailureType,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type Router
} from 'vue-router';

type ConfigRouter = Pick<Router, 'push' | 'replace'>;

export const PENDING_CONFIG_CONTENT_KEY = 'pendingNavigation';

export interface ContentSearchMatch {
  from: number;
  to: number;
  context: string;
}

export function getContentSearchMatchContext(
  source: string,
  from: number,
  to: number
): string {
  return source.slice(Math.max(0, from - 40), to + 40);
}

export interface PendingConfigContent {
  fragmentId: string | number;
  categoryId?: string | number;
  preview?: boolean;
  searchQuery?: string;
  searchMatch?: ContentSearchMatch;
  timestamp: number;
}

// Match the navigation instance so a later visit to the same file stays unfocused.
export const newContentEditorRoute =
  shallowRef<RouteLocationNormalizedLoaded>();

export async function navigateToNewConfigContent(
  router: Router,
  path: string,
  replace = false
): Promise<void> {
  const failure = await (replace ? router.replace(path) : router.push(path));
  const route = router.currentRoute.value;
  if (!failure && route.fullPath === router.resolve(path).fullPath)
    newContentEditorRoute.value = route;
}

/** One encoding boundary for workspace IDs, including search-source prefixes. */
export function getConfigContentPath(
  fragmentId: unknown,
  categoryId?: unknown
): string {
  const id = String(fragmentId ?? '')
    .replace(/^markdown:/i, '')
    .replace(/\\/g, '/');
  if (!id) throw new Error('Missing content ID');
  const category =
    categoryId === undefined || categoryId === null || categoryId === ''
      ? ''
      : `/${encodeURIComponent(String(categoryId))}`;
  return `/config/category/contentList${category}/content/${encodeURIComponent(id)}`;
}

export function getConfigSettingsTarget(tab?: string): RouteLocationRaw {
  return tab
    ? { path: '/config/category/settings', query: { tab } }
    : '/config/category/settings';
}

/** Vue Router resolves aborted navigation as a failure; surface it to callers. */
export async function navigateConfigRoute(
  router: ConfigRouter,
  target: RouteLocationRaw,
  replace = false
): Promise<void> {
  const failure = await (replace
    ? router.replace(target)
    : router.push(target));
  if (
    isNavigationFailure(failure) &&
    !isNavigationFailure(failure, NavigationFailureType.duplicated)
  )
    throw failure;
}

export function openConfigSettings(
  router: ConfigRouter,
  tab?: string
): Promise<void> {
  return navigateConfigRoute(router, getConfigSettingsTarget(tab));
}
