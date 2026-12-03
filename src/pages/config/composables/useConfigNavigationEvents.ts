import { getCurrentWindow } from '@tauri-apps/api/window';
import type { RouteLocationRaw, Router } from 'vue-router';
import type { Composer } from 'vue-i18n';
import { readMarkdownFile as defaultReadMarkdownFile } from '@/api/markdown';
import type { MarkdownFile } from '@/types';
import type { MessagePosition } from '@/utils/modal';
import { openConfigContentSearch } from '@/composables/useConfigQuickSearch';
import {
  getConfigContentPath,
  getConfigSettingsTarget,
  PENDING_CONFIG_CONTENT_KEY,
  type PendingConfigContent,
  navigateConfigRoute
} from '@/utils/config-navigation';

type ConfigNavigationEventWindow = {
  listen: <T = unknown>(
    event: string,
    handler: (event: { payload: T }) => void | Promise<void>
  ) => Promise<() => void>;
  onFocusChanged: (
    handler: (event: { payload: boolean }) => void | Promise<void>
  ) => Promise<() => void>;
};

type ConfigNavigationStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

type ModalMsg = (
  message: string,
  type?: 'success' | 'warning' | 'info' | 'error',
  position?: MessagePosition,
  duration?: number
) => void;

export interface ConfigNavigationEventsDeps {
  router: Router;
  t: Composer['t'];
  modalMsg: ModalMsg;
  storage?: ConfigNavigationStorage;
  ttlMs?: number;
  getWindow?: () => ConfigNavigationEventWindow;
  readMarkdownFile?: (filePath: string) => Promise<MarkdownFile>;
}

const DEFAULT_PENDING_NAVIGATION_TTL = 30_000;

export function useConfigNavigationEvents(deps: ConfigNavigationEventsDeps) {
  const storage = deps.storage ?? localStorage;
  const ttlMs = deps.ttlMs ?? DEFAULT_PENDING_NAVIGATION_TTL;
  const getWindow = deps.getWindow ?? getCurrentWindow;
  const readMarkdownFile = deps.readMarkdownFile ?? defaultReadMarkdownFile;
  const unlisteners: Array<() => void> = [];
  const navigate = async (target: RouteLocationRaw): Promise<void> => {
    try {
      await navigateConfigRoute(deps.router, target);
    } catch (error) {
      deps.modalMsg(
        `${deps.t('common.failed')}: ${String(error)}`,
        'error',
        'bottom-right'
      );
    }
  };

  const routeToFragment = (
    categoryId: unknown,
    fragmentId: unknown,
    query?: Record<string, string>
  ) => {
    const targetPath = getConfigContentPath(fragmentId, categoryId);
    return navigate({
      path: targetPath,
      query
    });
  };

  const isPendingFresh = (timestamp: unknown) =>
    typeof timestamp === 'number' && Date.now() - timestamp < ttlMs;

  const checkPendingNavigationRequests = async (): Promise<void> => {
    const pending = storage.getItem(PENDING_CONFIG_CONTENT_KEY);
    const legacyPreview = storage.getItem('pendingSnippetOpen');
    // Startup, focus and the search-window event may all handle one request.
    if (pending !== null) storage.removeItem(PENDING_CONFIG_CONTENT_KEY);
    if (legacyPreview !== null) storage.removeItem('pendingSnippetOpen');
    const stored = pending ?? legacyPreview;
    if (!stored) return;

    try {
      const {
        fragmentId,
        categoryId,
        preview,
        searchQuery,
        searchMatch,
        timestamp
      } = JSON.parse(stored) as PendingConfigContent;
      if (!isPendingFresh(timestamp)) return;
      await openConfigContentSearch(
        deps.router,
        {
          path: getConfigContentPath(fragmentId, categoryId),
          query: preview || pending === null ? { preview: '1' } : undefined
        },
        typeof searchQuery === 'string' ? searchQuery : '',
        { literal: true, match: searchMatch }
      );
    } catch (error) {
      deps.modalMsg(
        `${deps.t('common.failed')}: ${String(error)}`,
        'error',
        'bottom-right'
      );
    }
  };

  const setup = async () => {
    const currentWindow = getWindow();

    unlisteners.push(
      await currentWindow.listen<{
        links: number;
        files: string[];
        ambiguous: number;
        failures: [string, string][];
      }>('markdown-links-updated', ({ payload }) => {
        const { links, files, ambiguous, failures } = payload;
        if (files.length) {
          window.dispatchEvent(
            new CustomEvent('refresh-data', {
              detail: { source: 'markdown-links-updated', ids: files }
            })
          );
        }
        const messages: string[] = [];
        if (links > 0)
          messages.push(
            deps.t('backlinks.updatedDocuments', { links, files: files.length })
          );
        if (ambiguous)
          messages.push(
            deps.t('backlinks.skippedAmbiguous', { count: ambiguous })
          );
        if (failures.length) {
          const [path, reason] = failures[0];
          messages.push(
            deps.t('backlinks.updateFailures', {
              count: failures.length,
              path,
              reason
            })
          );
          console.warn('[Markdown] Link update failures', failures);
        }
        if (!messages.length) return;
        deps.modalMsg(
          messages.join(' '),
          failures.length || ambiguous ? 'warning' : 'success',
          'bottom-right'
        );
      })
    );

    unlisteners.push(
      await currentWindow.listen('navigate-to-settings', () => {
        return navigate(getConfigSettingsTarget());
      })
    );

    unlisteners.push(
      await currentWindow.listen<string>(
        'navigate-to-settings-tab',
        (event) => {
          return navigate(getConfigSettingsTarget(event.payload));
        }
      )
    );

    unlisteners.push(
      await currentWindow.listen<{ fragmentId: string; categoryId: string }>(
        'navigate-to-fragment',
        (event) => {
          const { fragmentId, categoryId } = event.payload;
          return routeToFragment(categoryId, fragmentId);
        }
      )
    );

    unlisteners.push(
      await currentWindow.listen<{ file_path?: string }>(
        'open-markdown-from-system',
        async (event) => {
          const filePath = event.payload?.file_path;
          if (!filePath) return;

          try {
            const file = await readMarkdownFile(filePath);
            const fragmentId = file.filePath || filePath;
            routeToFragment(file.categoryId, fragmentId);
          } catch (e: any) {
            deps.modalMsg(
              `${deps.t('common.failed') || 'Failed'}: ${e?.message || e}`,
              'error',
              'bottom-right'
            );
          }
        }
      )
    );

    unlisteners.push(
      await currentWindow.onFocusChanged(async ({ payload: focused }) => {
        if (focused) await checkPendingNavigationRequests();
      })
    );

    unlisteners.push(
      await currentWindow.listen(
        'check-pending-navigation',
        checkPendingNavigationRequests
      )
    );
  };

  const cleanup = () => {
    while (unlisteners.length > 0) {
      unlisteners.pop()?.();
    }
  };

  return {
    setup,
    cleanup,
    checkPendingNavigationRequests
  };
}

export type ConfigNavigationEvents = ReturnType<
  typeof useConfigNavigationEvents
>;
