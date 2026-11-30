<template>
  <main class="plugin-config-page local-container">
    <header class="plugin-config-header">
      <h1 class="plugin-config-title">{{ $t('nav.launcher') }}</h1>
      <div class="flex shrink-0 items-center gap-2">
        <CustomButton
          unstyled
          class="ui-icon-button ui-action--muted"
          :icon="Settings"
          :title="$t('local.launcherSettings')"
          :aria-label="$t('local.launcherSettings')"
          @click="openSettings()"
        />
        <CustomButton
          unstyled
          class="ui-icon-button ui-action--muted"
          :aria-label="isEditMode ? $t('local.done') : $t('local.edit')"
          :title="isEditMode ? $t('local.done') : $t('local.edit')"
          :aria-pressed="isEditMode"
          :icon="isEditMode ? Check : Edit"
          :disabled="currentList.length === 0"
          @click="toggleEditMode"
        />
        <CustomButton :icon="Plus" @click="handleAdd">
          {{ $t('local.add') }}
        </CustomButton>
      </div>
    </header>
    <!-- 头部区域 -->
    <div class="local-header">
      <div class="plugin-config-toolbar">
        <!-- Tab 和统计 -->
        <div class="header-left">
          <el-segmented v-model="activeTab" :options="tabs" size="default" />
          <div class="header-stats">
            <span class="stat-text">
              {{ $t('local.total') }}
              <strong>{{ currentList.length }}</strong>
              {{ $t('local.items') }}
            </span>
            <span v-if="searchQuery" class="stat-text">
              / {{ $t('local.showing') }}
              <strong>{{ filteredList.length }}</strong>
              {{ $t('local.items') }}
            </span>
          </div>
        </div>

        <!-- 搜索和操作 -->
        <div class="header-right">
          <el-select
            v-if="activeTab === 'bookmark'"
            v-model="browserFilter"
            clearable
            class="mr-2 w-32"
            :placeholder="$t('local.allBrowsers')"
          >
            <el-option
              v-for="browser in browserOptions"
              :key="browser"
              :label="browser"
              :value="browser"
            />
          </el-select>
          <div class="search-wrapper">
            <Search class="search-icon" width="16" height="16" />
            <el-input
              v-model="searchQuery"
              :placeholder="$t('local.search')"
              clearable
              size="default"
              class="search-input"
              :aria-label="$t('local.search')"
            />
          </div>
        </div>
      </div>

      <div
        v-if="isScanning && !isInitialIndexing"
        class="scan-status"
        role="status"
        aria-live="polite"
      >
        <div class="scan-status__summary">
          <span class="scan-status__icon">
            <LoadingIcon width="17" height="17" class="animate-spin" />
          </span>
          <div class="scan-status__copy">
            <span class="scan-status__title">{{ localizedScanStage }}</span>
            <span class="scan-status__hint">
              {{ $t('local.backgroundIndexingHint') }}
            </span>
          </div>
          <div class="scan-status__metrics">
            <span v-if="scanTotal > 0" class="scan-status__count">
              {{
                scanTask === 'index'
                  ? $t('local.rescanPhases', {
                      current: scanCurrent,
                      total: scanTotal
                    })
                  : `${scanCurrent} / ${scanTotal}`
              }}
            </span>
            <span class="scan-status__percent">
              {{ scanTotal > 0 ? `${scanPercent}%` : '…' }}
            </span>
          </div>
        </div>
        <div v-if="scanTotal > 0" class="scan-status__track">
          <div
            class="scan-status__bar"
            :style="{ width: `${scanPercent}%` }"
          ></div>
        </div>
      </div>
      <section
        v-if="indexResult && !indexRunning && indexResult.status !== 'success'"
        class="mt-3 rounded-ui bg-ui-card p-3"
        role="status"
        aria-live="polite"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-ui font-medium">{{ indexNotice?.title }}</p>
            <p class="mt-1 text-ui-caption text-ui-muted">
              {{
                $t('local.rescanCounts', {
                  apps: indexResult.appsCount ?? '—',
                  bookmarks: indexResult.bookmarksCount ?? '—'
                })
              }}
            </p>
            <p class="mt-1 text-ui-caption text-ui-muted">
              {{ $t('local.rescanPartialHint') }}
            </p>
            <ul
              v-if="indexResult.errors.length"
              class="mt-2 max-h-28 space-y-1 overflow-y-auto text-ui-caption text-ui-muted"
            >
              <li
                v-for="(error, index) in indexResult.errors"
                :key="index"
                class="break-all"
              >
                {{ error }}
              </li>
            </ul>
            <p
              v-if="indexResult.notificationError"
              class="mt-1 text-ui-caption text-ui-muted"
            >
              {{ $t('local.rescanNotificationFailed') }}
            </p>
          </div>
          <CustomButton
            class="shrink-0"
            size="small"
            :disabled="indexRunning"
            @click="retryIndex"
          >
            {{ $t('local.rescanRetry') }}
          </CustomButton>
        </div>
      </section>
    </div>

    <!-- 内容区域 -->
    <div ref="localContentRef" class="local-content">
      <div
        v-if="isInitialIndexing"
        class="initial-index-state"
        role="status"
        aria-live="polite"
      >
        <div class="indexing-visual" aria-hidden="true">
          <span class="indexing-orbit indexing-orbit--outer"></span>
          <span class="indexing-orbit indexing-orbit--inner"></span>
          <span class="indexing-core">
            <LoadingIcon width="28" height="28" />
          </span>
        </div>

        <div class="indexing-copy">
          <h2>{{ localizedScanStage }}</h2>
          <p>{{ $t('local.firstIndexingHint') }}</p>
        </div>

        <div class="indexing-progress">
          <div class="indexing-progress__meta">
            <span v-if="scanTotal > 0">
              {{
                scanTask === 'index'
                  ? $t('local.rescanPhases', {
                      current: scanCurrent,
                      total: scanTotal
                    })
                  : `${scanCurrent} / ${scanTotal}`
              }}
            </span>
            <span v-else>{{ $t('common.preparing') }}</span>
            <strong>{{ scanTotal > 0 ? `${scanPercent}%` : '…' }}</strong>
          </div>
          <div
            class="indexing-progress__track"
            :class="{ 'is-indeterminate': scanTotal <= 0 }"
          >
            <span
              class="indexing-progress__bar"
              :style="scanTotal > 0 ? { width: `${scanPercent}%` } : undefined"
            ></span>
          </div>
        </div>
      </div>

      <el-empty
        v-else-if="filteredList.length === 0"
        :description="
          searchQuery
            ? $t('local.noMatch')
            : $t('local.noData', {
                type:
                  activeTab === 'app' ? $t('local.apps') : $t('local.bookmarks')
              })
        "
      >
        <CustomButton v-if="!searchQuery" @click="handleAdd">
          {{
            $t('local.addItem', {
              type:
                activeTab === 'app' ? $t('local.apps') : $t('local.bookmarks')
            })
          }}
        </CustomButton>
      </el-empty>

      <RecycleScroller
        v-else
        ref="scrollerRef"
        class="local-list"
        :items="filteredList"
        :item-size="listItemSize"
        :buffer="200"
        key-field="id"
        @scroll.passive="syncListScrollMask"
        v-slot="{ item, index }"
      >
        <div class="item-wrapper" :style="{ height: `${listItemSize}px` }">
          <div
            class="ui-list-action local-item"
            :class="{ 'is-editing': isEditMode }"
          >
            <div class="item-number">{{ index + 1 }}</div>
            <button
              type="button"
              class="item-content"
              :disabled="isEditMode"
              :title="
                item.sources?.length
                  ? item.sources.map(bookmarkSourceLabel).join('\n') +
                    '\n' +
                    item.content
                  : item.content
              "
              @click="handleItemClick(item)"
            >
              <div class="item-icon">
                <img
                  v-if="item.icon"
                  :src="item.icon"
                  :alt="item.title"
                  class="icon-image"
                />
                <component
                  v-else
                  :is="activeTab === 'app' ? Application : Browser"
                  class="icon-placeholder"
                  width="28"
                  height="28"
                />
              </div>
              <div class="item-info">
                <div class="item-title-row">
                  <span class="item-title">{{ item.title }}</span>
                  <div v-if="item.usage_count > 0" class="usage-indicator">
                    <el-tooltip
                      effect="light"
                      :content="
                        $t('local.usedTimes', { count: item.usage_count })
                      "
                      placement="top"
                    >
                      <span class="usage-indicator__count">
                        {{ formatUsageCount(item.usage_count) }}
                      </span>
                    </el-tooltip>
                  </div>
                </div>
                <div class="item-path">
                  <component
                    :is="activeTab === 'app' ? FolderOpen : Link"
                    width="14"
                    height="14"
                  />
                  <span>
                    {{
                      activeTab === 'bookmark' && item.sources?.length
                        ? bookmarkSourceLabel(item.sources[0])
                        : item.content
                    }}
                  </span>
                  <span v-if="item.sources?.length > 1" class="shrink-0">
                    {{
                      $t('local.sourceCount', { count: item.sources.length })
                    }}
                  </span>
                </div>
              </div>
            </button>
            <div class="item-actions">
              <CustomButton
                v-if="item.sources?.length"
                unstyled
                class="ui-icon-button ui-action--muted item-edit"
                :icon="Info"
                :title="$t('local.sourceDetails')"
                :aria-label="$t('local.sourceDetails')"
                @click.stop="sourceDetails = item"
              />
              <CustomButton
                v-if="!isEditMode"
                unstyled
                class="ui-icon-button ui-action--muted item-edit"
                :aria-label="$t('local.edit')"
                :title="$t('local.edit')"
                :icon="Edit"
                @click.stop="handleEdit(item)"
              />
              <CustomButton
                v-if="isEditMode"
                type="danger"
                text
                :aria-label="
                  $t(item.summarize === 'app' ? 'local.delete' : 'local.hide')
                "
                :title="
                  $t(item.summarize === 'app' ? 'local.delete' : 'local.hide')
                "
                :icon="Delete"
                :disabled="
                  deleteBusy || (item.summarize === 'app' && indexRunning)
                "
                @click.stop="handleDelete(item)"
              />
            </div>
          </div>
        </div>
      </RecycleScroller>
      <ScrollEdgeMask v-if="scrollerRef && listScrolled" />
    </div>

    <EditDialog
      ref="editDialogRef"
      :type="activeTab"
      :edit-data="currentEditData"
      @submit="handleSubmit"
      @delete="handleDeleteFromDialog"
    />

    <ConfirmDialog
      v-model="showDeleteDialog"
      :title="$t('local.removeTitle')"
      :confirm-text="
        $t(deleteTarget?.summarize === 'app' ? 'local.delete' : 'local.hide')
      "
      :cancel-text="$t('common.cancel')"
      type="warning"
      :loading="deleteBusy"
      @confirm="confirmDelete"
    >
      <p>
        {{
          $t(
            deleteTarget?.summarize === 'app'
              ? 'local.deleteAppRecordConfirm'
              : 'local.hideConfirm',
            { name: deleteTarget?.title || '' }
          )
        }}
      </p>
      <p class="mt-2 text-ui-caption text-ui-muted">
        {{
          $t(
            deleteTarget?.summarize === 'app'
              ? 'local.deleteAppRecordHint'
              : 'local.hiddenHint'
          )
        }}
      </p>
    </ConfirmDialog>
    <LauncherSettingsDialog
      v-model="showSettings"
      :initial-tab="settingsTab"
      :scanning="indexRunning"
      @scan-started="beginIndexRequest"
      @scan-rejected="indexRunning = false"
      @changed="loadData"
    />
    <BrowserBookmarkDeleteDialog
      v-model="showBrowserDelete"
      :bookmark="deleteTarget"
      @changed="loadData"
    />
    <CommonDialog
      :model-value="Boolean(sourceDetails)"
      :title="$t('local.sourceDetails')"
      width="620px"
      @update:model-value="!$event && (sourceDetails = null)"
    >
      <p class="mb-3 text-ui font-medium">{{ sourceDetails?.title }}</p>
      <div class="max-h-80 space-y-2 overflow-y-auto">
        <div
          v-for="source in sourceDetails?.sources || []"
          :key="bookmarkSourceKey(source)"
          class="rounded-ui bg-ui-card p-3"
        >
          <p class="text-ui font-medium">{{ bookmarkSourceLabel(source) }}</p>
          <p class="mt-1 break-all text-ui-caption text-ui-muted">
            {{ source.url }}
          </p>
          <p class="mt-1 break-all text-ui-caption text-ui-muted">
            {{ source.storage_path }}
          </p>
        </div>
      </div>
    </CommonDialog>
  </main>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useI18n } from 'vue-i18n';
import modal from '@/utils/modal';
import {
  formatLauncherIndexResult,
  type LauncherIndexResult,
  type LauncherIndexState
} from '@/utils/launcher-index';

const { t, te } = useI18n();
import Edit from '~icons/lucide/square-pen';
import Delete from '~icons/lucide/trash-2';
import Plus from '~icons/lucide/plus';
import Check from '~icons/lucide/check';
import Application from '~icons/lucide/app-window';
import Browser from '~icons/lucide/globe';
import FolderOpen from '~icons/lucide/folder-open';
import Link from '~icons/lucide/link';
import Search from '~icons/lucide/search';
import LoadingIcon from '~icons/lucide/loader-circle';
import Settings from '~icons/lucide/settings';
import Info from '~icons/lucide/info';
import { RecycleScroller } from 'vue-virtual-scroller';
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css';
import EditDialog from './components/EditDialog.vue';
import {
  CommonDialog,
  ConfirmDialog,
  CustomButton,
  ScrollEdgeMask
} from '@/components/UI';
import LauncherSettingsDialog from './components/LauncherSettingsDialog.vue';
import BrowserBookmarkDeleteDialog from './components/BrowserBookmarkDeleteDialog.vue';
import {
  bookmarkSourceLabel,
  bookmarkSourceKey,
  type LauncherEntry
} from '../../types';
import {
  createLauncherListRefresh,
  launchLauncherEntry
} from '../../listRefresh';
import {
  refreshRecycleScroller,
  type RecycleScrollerInstance
} from '@/utils/recycleScroller';

defineOptions({
  name: 'Local',
  keepAlive: true
});

type AppInfo = LauncherEntry;
type BookmarkInfo = LauncherEntry;

interface EditSubmitData {
  id?: string;
  title: string;
  content: string;
  icon?: string | null;
}

interface ScanProgressState {
  owner: string;
  task: string;
  stage: string;
  current: number;
  total: number;
  current_item: string;
  completed: boolean;
}

interface ScanProgressPayload {
  owner: string;
  task: string;
  stage: string;
  current: number;
  total: number;
  currentItem?: string;
}

interface ScanCompletePayload {
  owner: string;
  task?: string;
}

interface SearchHistoryClearedPayload {
  scope: string;
  count: number;
}

const LOCAL_LAUNCHER_OWNER = 'local-launcher';
const LOCAL_LAUNCHER_TASKS = new Set(['index', 'icons']);

const tabs = computed(() => [
  { label: t('local.apps'), value: 'app' },
  { label: t('local.bookmarks'), value: 'bookmark' }
]);

const activeTab = ref<'app' | 'bookmark'>('app');
const isEditMode = ref(false);
const searchQuery = ref('');
const apps = ref<AppInfo[]>([]);
const bookmarks = ref<BookmarkInfo[]>([]);
const editDialogRef = ref();
const currentEditData = ref<AppInfo | BookmarkInfo | null>(null);
const showDeleteDialog = ref(false);
const deleteTarget = ref<AppInfo | BookmarkInfo | null>(null);
const deleteBusy = ref(false);
const showBrowserDelete = ref(false);
const showSettings = ref(false);
const settingsTab = ref('discovery');
const sourceDetails = ref<LauncherEntry | null>(null);
const browserFilter = ref('');
const matchingIds = ref<Set<string> | null>(null);
let searchVersion = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
const browserOptions = computed(() =>
  [
    ...new Set(
      bookmarks.value.flatMap(
        (bookmark) => bookmark.sources?.map((source) => source.browser) || []
      )
    )
  ].sort()
);
const openSettings = (tab = 'discovery') => {
  settingsTab.value = tab;
  showSettings.value = true;
};
const localContentRef = ref<HTMLElement | null>(null);
const scrollerRef = ref<RecycleScrollerInstance | null>(null);
const listScrolled = ref(false);
const syncListScrollMask = () => {
  listScrolled.value = (scrollerRef.value?.$el?.scrollTop ?? 0) > 0;
};
const listItemSize = ref(64);
const visibleListItemCount = 8;

// 扫描状态
const isScanning = ref(false);
const scanStage = ref('');
const scanCurrent = ref(0);
const scanTotal = ref(0);
const scanTask = ref('');
let scanEventVersion = 0;
let unlistenProgress: (() => void) | null = null;
let unlistenComplete: (() => void) | null = null;
let unlistenCancelled: (() => void) | null = null;
let unlistenIndexUpdated: (() => void) | null = null;
let unlistenIndexFinished: (() => void) | null = null;
let unlistenSearchHistoryCleared: (() => void) | null = null;
let listResizeObserver: ResizeObserver | null = null;
const indexRunning = ref(false);
const indexResult = ref<LauncherIndexResult | null>(null);
const indexNotice = computed(
  (): ReturnType<typeof formatLauncherIndexResult> | null =>
    indexResult.value ? formatLauncherIndexResult(indexResult.value, t) : null
);
const beginIndexRequest = (): void => {
  indexRunning.value = true;
  indexResult.value = null;
};
const retryIndex = async (): Promise<void> => {
  if (indexRunning.value) return;
  beginIndexRequest();
  try {
    await invoke('refresh_launcher_index');
  } catch (error) {
    indexRunning.value = false;
    modal.error(String(error));
  }
};

const currentList = computed(() => {
  return activeTab.value === 'app' ? apps.value : bookmarks.value;
});

const isInitialIndexing = computed(
  () =>
    isScanning.value && apps.value.length === 0 && bookmarks.value.length === 0
);

const scanPercent = computed(() => {
  if (scanTotal.value <= 0) return 0;
  return Math.min(
    100,
    Math.max(0, Math.round((scanCurrent.value / scanTotal.value) * 100))
  );
});

const localizedScanStage = computed(() => {
  if (scanTask.value === 'icons') return t('progress.loadingIcons');

  const stage = scanStage.value.toLocaleLowerCase();
  if (stage.includes('保存') || stage.includes('saving')) {
    return t('progress.savingToDatabase');
  }
  if (stage.includes('书签') || stage.includes('bookmark')) {
    return t('progress.scanningBookmarks');
  }
  if (stage.includes('应用') || stage.includes('application')) {
    return t('progress.scanningApps');
  }
  if (stage.includes('桌面') || stage.includes('desktop')) {
    return t('progress.scanningDesktopFiles');
  }
  return t('progress.title');
});

// Use the same backend name/alias/pinyin rules as global search.
const filteredList = computed(() =>
  currentList.value.filter(
    (item) =>
      (!searchQuery.value.trim() || matchingIds.value?.has(item.id)) &&
      (activeTab.value !== 'bookmark' ||
        !browserFilter.value ||
        item.sources?.some((source) => source.browser === browserFilter.value))
  )
);
watch([searchQuery, activeTab, browserFilter], () => {
  searchVersion += 1;
  clearTimeout(searchTimer);
  matchingIds.value = searchQuery.value.trim() ? new Set() : null;
  searchTimer = setTimeout(() => {
    void loadData(true);
  }, 120);
});

watch(
  [filteredList, listItemSize, scrollerRef],
  async () => {
    await nextTick();
    refreshRecycleScroller(scrollerRef.value);
    syncListScrollMask();
  },
  { flush: 'post' }
);

// Live updates preserve row positions; only explicit queries/navigation reorder.
const listRefresh = createLauncherListRefresh(
  apps,
  bookmarks,
  (kind, error) => {
    console.error('加载启动器列表失败:', error);
    modal.error(
      t('local.loadFailed', {
        type: t(kind === 'app' ? 'local.apps' : 'local.bookmarks')
      })
    );
  }
);
const loadData = async (reorder = false): Promise<void> => {
  if (!(await listRefresh.refresh(reorder))) return;
  if (deleteTarget.value?.summarize === 'bookmark') {
    deleteTarget.value =
      bookmarks.value.find((item) => item.id === deleteTarget.value?.id) ||
      null;
  }
  const version = ++searchVersion;
  const query = searchQuery.value.trim();
  if (!query) {
    matchingIds.value = null;
    return;
  }
  try {
    const matches = await invoke<Array<{ id: string }>>(
      activeTab.value === 'app' ? 'search_apps' : 'search_bookmarks',
      { query }
    );
    if (version === searchVersion)
      matchingIds.value = new Set(matches.map((item) => item.id));
  } catch (error) {
    if (version === searchVersion) modal.error(String(error));
  }
};

const resetScanState = () => {
  isScanning.value = false;
  scanTask.value = '';
  scanStage.value = '';
  scanCurrent.value = 0;
  scanTotal.value = 0;
};

const isLocalLauncherProgress = (
  payload: Pick<ScanProgressPayload, 'owner' | 'task'>
) =>
  payload.owner === LOCAL_LAUNCHER_OWNER &&
  LOCAL_LAUNCHER_TASKS.has(payload.task);

const applyScanProgress = (payload: ScanProgressPayload) => {
  if (!isLocalLauncherProgress(payload)) return;
  if (payload.task === 'index') indexRunning.value = true;

  isScanning.value = true;
  scanTask.value = payload.task;
  scanStage.value = payload.stage;
  scanCurrent.value = Math.max(0, payload.current);
  scanTotal.value = Math.max(0, payload.total);
};

// 切换编辑模式
const toggleEditMode = () => {
  isEditMode.value = !isEditMode.value;
};

// 新增
const handleAdd = () => {
  currentEditData.value = null;
  editDialogRef.value?.open();
};

// 编辑
const handleEdit = (item: AppInfo | BookmarkInfo) => {
  currentEditData.value = { ...item };
  editDialogRef.value?.open();
};

// Record successful launches without moving the list underneath the pointer.
const handleItemClick = async (item: AppInfo | BookmarkInfo): Promise<void> => {
  try {
    await launchLauncherEntry(item);
  } catch (error) {
    console.error('打开启动器项目失败:', error);
    modal.error(
      t('local.openFailed', {
        type: t(item.summarize === 'app' ? 'local.apps' : 'local.bookmarks')
      })
    );
  }
};

// 提交（新增或编辑）
const handleSubmit = async (data: EditSubmitData) => {
  try {
    if (data.id) {
      const original = currentEditData.value;
      const kind = original?.summarize ?? activeTab.value;
      const icon = data.icon || null;
      await invoke(kind === 'app' ? 'update_app' : 'update_bookmark', {
        id: data.id,
        title: data.title,
        content: data.content,
        icon
      });

      const renamed = original && data.title !== original.title;
      if (renamed && te('common.renameSuccess')) {
        modal.success(t('common.renameSuccess'));
      } else if (
        !original ||
        renamed ||
        data.content !== original.content ||
        icon !== (original.icon || null)
      ) {
        modal.success(
          t('local.updateSuccess', {
            type: t(kind === 'app' ? 'local.apps' : 'local.bookmarks')
          })
        );
      }
    } else {
      // 新增
      if (activeTab.value === 'app') {
        await invoke('add_app', {
          title: data.title,
          content: data.content,
          icon: data.icon || null
        });
        modal.success(t('local.addSuccess', { type: t('local.apps') }));
      } else {
        await invoke('add_bookmark', {
          title: data.title,
          content: data.content,
          icon: data.icon || null
        });
        modal.success(t('local.addSuccess', { type: t('local.bookmarks') }));
      }
    }
    await loadData();
  } catch (error) {
    console.error('操作失败:', error);
    modal.error(t('local.operationFailed'));
  }
};

// 删除
const handleDelete = (item: AppInfo | BookmarkInfo) => {
  deleteTarget.value = item;
  if (item.sources?.length) showBrowserDelete.value = true;
  else showDeleteDialog.value = true;
};

// Delete from dialog
const handleDeleteFromDialog = (id: string) => {
  const item =
    activeTab.value === 'app'
      ? apps.value.find((a) => a.id === id)
      : bookmarks.value.find((b) => b.id === id);

  if (item) {
    deleteTarget.value = item;
    if (item.sources?.length) showBrowserDelete.value = true;
    else showDeleteDialog.value = true;
  }
};

const confirmDelete = async () => {
  if (!deleteTarget.value || deleteBusy.value) return;
  deleteBusy.value = true;
  try {
    await invoke(
      deleteTarget.value.summarize === 'app' ? 'delete_app' : 'delete_bookmark',
      { id: deleteTarget.value.id }
    );
    modal.success(
      deleteTarget.value.summarize === 'app'
        ? t('local.deleteAppRecordSuccess')
        : t('local.hiddenSuccess')
    );
    await loadData();
    showDeleteDialog.value = false;
    deleteTarget.value = null;
  } catch (error) {
    modal.error(String(error));
  } finally {
    deleteBusy.value = false;
  }
};

// 使用次数徽标文案（超出两位数时收敛显示）
const formatUsageCount = (count: number) => (count > 99 ? '99+' : `${count}`);

// 检查扫描状态
const checkScanStatus = async () => {
  const versionBeforeHydration = scanEventVersion;
  try {
    const [states, indexState] = await Promise.all([
      invoke<ScanProgressState[]>('get_scan_progress_states'),
      invoke<LauncherIndexState>('get_launcher_index_state')
    ]);
    const state = states.find((item) => isLocalLauncherProgress(item));

    // 监听建立后若已收到更新事件，不再用较旧的快照覆盖实时状态。
    if (versionBeforeHydration !== scanEventVersion) return;
    indexRunning.value = indexState.running;
    indexResult.value = indexState.lastResult;

    if (state && !state.completed && state.stage) {
      applyScanProgress(state);
    } else {
      resetScanState();
    }
  } catch (error) {
    console.error('获取扫描状态失败:', error);
  }
};

// 监听扫描事件
const setupScanListeners = async () => {
  [
    unlistenProgress,
    unlistenComplete,
    unlistenCancelled,
    unlistenIndexUpdated,
    unlistenIndexFinished,
    unlistenSearchHistoryCleared
  ] = await Promise.all([
    listen<ScanProgressPayload>('scan-progress', (event) => {
      if (!isLocalLauncherProgress(event.payload)) return;
      scanEventVersion += 1;
      applyScanProgress(event.payload);
    }),
    listen<ScanCompletePayload>('scan-complete', (event) => {
      if (event.payload.owner !== LOCAL_LAUNCHER_OWNER) return;
      if (event.payload.task && event.payload.task !== scanTask.value) return;
      scanEventVersion += 1;
      resetScanState();
    }),
    listen<ScanCompletePayload>('scan-cancelled', (event) => {
      if (event.payload.owner !== LOCAL_LAUNCHER_OWNER) return;
      scanEventVersion += 1;
      resetScanState();
      indexRunning.value = false;
    }),
    listen('local-launcher-index-updated', async () => {
      await loadData();
    }),
    listen<LauncherIndexResult>('local-launcher-index-finished', (event) => {
      scanEventVersion += 1;
      indexRunning.value = false;
      indexResult.value = event.payload;
    }),
    listen<SearchHistoryClearedPayload>(
      'search-history-cleared',
      async (event) => {
        if (!['all', 'apps', 'bookmarks'].includes(event.payload.scope)) return;
        await loadData();
      }
    )
  ]);
};

const updateListItemSize = () => {
  const contentHeight = localContentRef.value?.clientHeight ?? 0;
  if (contentHeight <= 0) return;

  listItemSize.value = Math.min(
    64,
    Math.max(56, contentHeight / visibleListItemCount)
  );
};

const setupListResizeObserver = async () => {
  await nextTick();
  updateListItemSize();

  if (!localContentRef.value || typeof ResizeObserver === 'undefined') return;

  listResizeObserver = new ResizeObserver(updateListItemSize);
  listResizeObserver.observe(localContentRef.value);
};

let pageReady = false;
onMounted(async () => {
  await setupListResizeObserver();
  // 先监听再恢复快照，避免页面挂载期间漏掉完成或取消事件。
  await setupScanListeners();
  await checkScanStatus();
  // Load the current ranking on entry.
  await loadData(true);
  await invoke('refresh_launcher_index', { force: false }).catch((error) =>
    console.error(error)
  );
  pageReady = true;
});

onActivated(() => {
  if (!pageReady) return;
  void loadData(true);
  void checkScanStatus();
  void invoke('refresh_launcher_index', { force: false }).catch(console.error);
});

onUnmounted(() => {
  listRefresh.dispose();
  pageReady = false;
  searchVersion += 1;
  clearTimeout(searchTimer);
  if (unlistenProgress) unlistenProgress();
  if (unlistenComplete) unlistenComplete();
  if (unlistenCancelled) unlistenCancelled();
  if (unlistenIndexUpdated) unlistenIndexUpdated();
  if (unlistenIndexFinished) unlistenIndexFinished();
  if (unlistenSearchHistoryCleared) unlistenSearchHistoryCleared();
  listResizeObserver?.disconnect();
  listResizeObserver = null;
});
</script>

<style scoped lang="scss">
.local-container {
  .local-header {
    @apply shrink-0;

    .plugin-config-toolbar {
      .header-left {
        @apply flex flex-wrap items-center gap-3 min-w-0;

        .el-segmented {
          --el-segmented-item-selected-bg-color: var(--app-ui-selected-bg);
          --el-segmented-item-selected-color: var(--workspace-nav-heading);
          --el-segmented-bg-color: transparent;
          --el-segmented-item-hover-bg-color: var(--app-ui-hover-bg);
          --el-segmented-color: var(--workspace-nav-muted);
          --el-border-radius-base: var(--app-ui-radius);

          :deep(.el-segmented__item) {
            @apply font-ui text-ui;
          }
        }

        .header-stats {
          @apply flex items-center gap-2 text-ui-caption text-ui-muted whitespace-nowrap;

          .stat-text {
            @apply flex items-center gap-1;

            strong {
              @apply text-ui-main font-medium;
            }
          }
        }
      }

      .header-right {
        @apply flex items-center min-w-0 max-[700px]:w-full;

        .search-wrapper {
          @apply relative w-60 max-[700px]:w-full;

          .search-icon {
            @apply absolute left-2.5 top-1/2 transform -translate-y-1/2 text-ui-muted pointer-events-none z-10;
          }

          .search-input {
            @apply w-full;

            :deep(.el-input__wrapper) {
              padding-left: 32px;
            }
          }
        }
      }
    }

    .scan-status {
      @apply relative mb-3 overflow-hidden rounded-ui bg-ui-card px-3 py-2;

      .scan-status__summary {
        @apply flex min-w-0 items-center gap-2.5;
      }

      .scan-status__icon {
        @apply flex h-7 w-7 flex-shrink-0 items-center justify-center text-ui-muted;
      }

      .scan-status__copy {
        @apply flex min-w-0 flex-1 flex-col;
      }

      .scan-status__title {
        @apply truncate text-ui-caption font-semibold text-ui-main;
      }

      .scan-status__hint {
        @apply truncate text-ui-caption text-ui-muted;
      }

      .scan-status__metrics {
        @apply flex flex-shrink-0 items-center gap-2 font-mono text-[11px];
      }

      .scan-status__count {
        @apply text-ui-muted;
      }

      .scan-status__percent {
        @apply min-w-[34px] text-right font-medium text-ui-main;
      }

      .scan-status__track {
        @apply absolute inset-x-0 bottom-0 h-0.5 overflow-hidden;

        background: var(--search-input-bg);
      }

      .scan-status__bar {
        @apply h-full rounded-full bg-active transition-[width] duration-300 ease-out;
      }
    }
  }

  .local-content {
    @apply relative min-h-0 flex-1 overflow-hidden;

    --scroll-edge-surface: var(--settings-surface);

    .initial-index-state {
      @apply flex h-full flex-col items-center justify-center px-6 pb-10 text-center;

      .indexing-visual {
        @apply relative mb-6 flex h-24 w-24 items-center justify-center;
      }

      .indexing-orbit {
        @apply absolute rounded-full border;

        border-color: var(--search-result-active-border);
      }

      .indexing-orbit--outer {
        @apply inset-0 opacity-40;

        animation: indexing-orbit 2.4s ease-in-out infinite;
      }

      .indexing-orbit--inner {
        @apply inset-3 opacity-70;

        animation: indexing-orbit 2.4s 0.3s ease-in-out infinite;
      }

      .indexing-core {
        @apply relative z-10 flex h-12 w-12 items-center justify-center rounded-ui-lg bg-ui-card text-ui-muted;
      }

      .indexing-copy {
        @apply max-w-md;

        h2 {
          @apply text-ui-title font-semibold text-ui-heading;
        }

        p {
          @apply mt-1.5 text-ui-caption leading-5 text-ui-muted;
        }
      }

      .indexing-progress {
        @apply mt-6 w-full max-w-sm;
      }

      .indexing-progress__meta {
        @apply mb-2 flex items-center justify-between font-mono text-[11px] text-panel-text-secondary;

        strong {
          @apply font-medium text-ui-main;
        }
      }

      .indexing-progress__track {
        @apply relative h-1.5 overflow-hidden rounded-full;

        background: var(--search-input-bg);
      }

      .indexing-progress__bar {
        @apply block h-full rounded-full bg-active transition-[width] duration-300 ease-out;
      }

      .indexing-progress__track.is-indeterminate .indexing-progress__bar {
        @apply absolute w-1/3;

        animation: indexing-indeterminate 1.4s ease-in-out infinite;
      }
    }

    .local-list {
      @apply h-full;

      :deep(.vue-recycle-scroller__item-wrapper) {
        @apply pr-2;
      }

      .item-wrapper {
        @apply pb-1 box-border;
      }

      .local-item {
        @apply flex items-center gap-3 px-2 h-full min-h-0;

        &.is-editing {
          @apply cursor-default;
        }

        .item-number {
          @apply flex-shrink-0 w-5 flex items-center justify-center text-ui-caption tabular-nums text-ui-muted;
        }

        .item-content {
          @apply flex min-w-0 h-full items-center gap-3 flex-1 overflow-hidden rounded-ui border-0 bg-transparent p-0 text-left text-ui-main;

          &:focus-visible {
            outline: 2px solid var(--el-color-primary);
            outline-offset: 1px;
          }

          .item-icon {
            @apply flex-shrink-0 w-9 h-9 flex items-center justify-center;

            .icon-image {
              @apply w-[30px] h-[30px] object-contain;
            }

            .icon-placeholder {
              @apply text-ui-muted;
            }
          }

          .item-info {
            @apply flex-1 overflow-hidden;

            .item-title-row {
              @apply flex items-center gap-2 mb-0.5;

              .item-title {
                @apply text-ui font-medium text-ui-main truncate;
              }

              .usage-indicator {
                @apply inline-flex flex-shrink-0 items-center justify-center rounded-full bg-ui-card px-1.5 h-[18px] min-w-[18px] text-ui-muted;

                .usage-indicator__count {
                  @apply block text-[10px] font-semibold leading-none font-mono;
                }
              }
            }

            .item-path {
              @apply flex items-center gap-1 text-ui-caption text-ui-muted truncate;

              span {
                @apply truncate;
              }
            }
          }
        }

        .item-actions {
          @apply flex-shrink-0 flex items-center;
        }

        .item-edit {
          @apply opacity-0;
        }

        &:hover .item-edit,
        &:focus-within .item-edit {
          @apply opacity-100;
        }
      }
    }
  }
}

@media (hover: none) {
  .local-container .local-content .local-list .local-item .item-edit {
    @apply opacity-100;
  }
}

@keyframes indexing-orbit {
  0%,
  100% {
    opacity: 0.25;
    transform: scale(0.92);
  }

  50% {
    opacity: 0.75;
    transform: scale(1);
  }
}

@keyframes indexing-indeterminate {
  from {
    transform: translateX(-120%);
  }

  to {
    transform: translateX(420%);
  }
}
</style>
