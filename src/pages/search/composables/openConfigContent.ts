import { activateConfigWindow } from '@/api/windows';
import { emitTo } from '@tauri-apps/api/event';
import { logger } from '@/utils/logger';
import {
  PENDING_CONFIG_CONTENT_KEY,
  type ContentSearchMatch,
  type PendingConfigContent
} from '@/utils/config-navigation';

interface OpenConfigContentOptions {
  item: ContentType;
  preview?: boolean;
  searchQuery?: string;
  searchMatch?: ContentSearchMatch;
  closeSearchWindow: () => Promise<void>;
}

export async function openSearchResultInConfig({
  item,
  preview = false,
  searchQuery,
  searchMatch,
  closeSearchWindow
}: OpenConfigContentOptions): Promise<void> {
  const pending = JSON.stringify({
    fragmentId: item.id,
    categoryId: item.category_id,
    preview,
    searchQuery,
    searchMatch,
    timestamp: Date.now()
  } satisfies PendingConfigContent);
  localStorage.setItem(PENDING_CONFIG_CONTENT_KEY, pending);

  try {
    await closeSearchWindow();
    await activateConfigWindow();
    await emitTo('config', 'check-pending-navigation');
  } catch (error) {
    if (localStorage.getItem(PENDING_CONFIG_CONTENT_KEY) === pending)
      localStorage.removeItem(PENDING_CONFIG_CONTENT_KEY);
    logger.error('[搜索窗口] Failed to open config content:', error);
    throw error;
  }
}
