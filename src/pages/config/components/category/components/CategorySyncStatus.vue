<template>
  <button
    type="button"
    class="category-sync-status ui-action mr-1 h-ui-control-sm text-ui-caption font-medium disabled:opacity-100 max-sm:px-1"
    :disabled="!canOpenGitSettings"
    :title="statusTitle"
    :aria-label="statusTitle"
    @mousedown.stop
    @click="handleStatusClick"
  >
    <CloudUpload
      v-if="syncState === 'has_changes'"
      class="size-4 text-[var(--el-color-warning)]"
      aria-hidden="true"
    />
    <RefreshCw
      v-else-if="syncState === 'syncing'"
      class="size-4 text-primary motion-safe:animate-spin"
      aria-hidden="true"
    />
    <CloudAlert
      v-else-if="syncState === 'error'"
      class="size-4 text-[var(--el-color-danger)]"
      aria-hidden="true"
    />
    <CloudCheck
      v-else-if="syncState === 'synced'"
      class="size-4 text-ui-muted"
      aria-hidden="true"
    />
    <HardDrive v-else class="size-4 text-ui-muted" aria-hidden="true" />
    <span v-if="!compact">{{ statusLabel }}</span>
    <span
      v-if="syncState === 'has_changes'"
      class="min-w-[18px] rounded-full bg-[var(--el-color-warning-light-8)] px-1 text-center font-semibold tabular-nums text-ui-heading"
    >
      {{ pendingFilesCount }}
    </span>
  </button>
</template>

<script setup lang="ts">
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getGitSettings } from '@/api/appConfig';
import { getGitStatus, type GitStatus } from '@/api/gitSync';
import { usePluginStore } from '@/store';
import { useRouter } from 'vue-router';
import { openConfigSettings } from '@/utils/config-navigation';
import modal from '@/utils/modal';
import { useI18n } from 'vue-i18n';
import type { GitSettings } from '@/types/models';
import CloudAlert from '~icons/lucide/cloud-alert';
import CloudCheck from '~icons/lucide/cloud-check';
import CloudUpload from '~icons/lucide/cloud-upload';
import HardDrive from '~icons/lucide/hard-drive';
import RefreshCw from '~icons/lucide/refresh-cw';

defineOptions({
  name: 'CategorySyncStatus'
});

defineProps<{ compact: boolean }>();

type GitSyncState =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'has_changes'
  | 'error'
  | 'disabled';

const syncState = ref<GitSyncState>('disabled');
const gitStatus = ref<GitStatus | null>(null);
const gitSettings = ref<GitSettings | null>(null);
const lastSyncTime = ref<string | null>(null);
const formatNowMs = ref(Date.now());
let formatTickTimer: ReturnType<typeof setInterval> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let unlistenHandlers: UnlistenFn[] = [];
let lifecycleRunId = 0;

const router = useRouter();
const { t, locale } = useI18n();
const pluginStore = usePluginStore();
const isGitPluginEnabled = computed(() => pluginStore.isEnabled('git-sync'));
const pendingFilesCount = computed(
  () => gitStatus.value?.changed_files.length ?? 0
);

const formattedLastSyncTime = computed(() => {
  if (!lastSyncTime.value) return '';

  const syncTime = new Date(lastSyncTime.value);
  const diffMs = formatNowMs.value - syncTime.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMinutes < 1) return t('relativeTime.justNow');
  if (diffMinutes < 60)
    return t('relativeTime.minutesAgo', { count: diffMinutes }, diffMinutes);
  if (diffHours < 24)
    return t('relativeTime.hoursAgo', { count: diffHours }, diffHours);
  if (diffDays < 7)
    return t('relativeTime.daysAgo', { count: diffDays }, diffDays);
  return syncTime.toLocaleDateString(locale.value);
});

const isGitUnavailableError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return [
    '工作区未设置',
    'workspace not set',
    "插件 'git-sync' 未启用",
    'plugin disabled'
  ].some((keyword) => normalized.includes(keyword.toLowerCase()));
};

async function refreshSettings(): Promise<void> {
  try {
    const settings = await getGitSettings();
    gitSettings.value = settings;
    lastSyncTime.value = settings.last_sync_time ?? lastSyncTime.value;
    syncState.value = settings.enabled ? 'idle' : 'disabled';
  } catch {
    syncState.value = 'disabled';
  }
}

async function refreshStatus(): Promise<void> {
  if (!isGitPluginEnabled.value || !gitSettings.value?.enabled) {
    gitStatus.value = null;
    syncState.value = 'disabled';
    return;
  }

  try {
    const status = await getGitStatus();
    gitStatus.value = status;
    syncState.value =
      status.is_repo && status.has_changes
        ? 'has_changes'
        : status.is_repo
          ? 'synced'
          : 'disabled';
  } catch (error) {
    if (isGitUnavailableError(error)) {
      gitStatus.value = null;
      syncState.value = 'disabled';
      return;
    }
    syncState.value = 'error';
  }
}

function scheduleRefresh(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void refreshStatus();
  }, 300);
}

async function setupGitStatusListener(): Promise<void> {
  if (unlistenHandlers.length > 0) return;

  if (!formatTickTimer) {
    formatTickTimer = setInterval(() => {
      formatNowMs.value = Date.now();
    }, 60000);
  }

  try {
    unlistenHandlers = await Promise.all([
      listen('git-pull-start', () => {
        syncState.value = 'syncing';
      }),
      listen('git-push-start', () => {
        syncState.value = 'syncing';
      }),
      listen<{ success: boolean; last_sync_time?: string }>(
        'git-sync-complete',
        (event) => {
          if (event.payload.success) {
            lastSyncTime.value =
              event.payload.last_sync_time ?? lastSyncTime.value;
            scheduleRefresh();
          } else {
            syncState.value = 'error';
          }
        }
      ),
      listen('git-workspace-changed', scheduleRefresh),
      listen('git-settings-changed', () => {
        void refreshGitStatusLifecycle();
      })
    ]);
  } catch (error) {
    cleanupGitStatusListener();
    throw error;
  }
}

function cleanupGitStatusListener(): void {
  if (formatTickTimer) {
    clearInterval(formatTickTimer);
    formatTickTimer = null;
  }
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  unlistenHandlers.forEach((unlisten) => {
    try {
      unlisten();
    } catch {
      // ignore stale listener cleanup
    }
  });
  unlistenHandlers = [];
}

async function refreshGitStatusLifecycle(): Promise<void> {
  const runId = ++lifecycleRunId;

  await refreshSettings();
  if (runId !== lifecycleRunId) return;

  if (!isGitPluginEnabled.value) {
    cleanupGitStatusListener();
    gitStatus.value = null;
    syncState.value = 'disabled';
    return;
  }

  await setupGitStatusListener();
  if (runId !== lifecycleRunId) return;

  await refreshStatus();
}

const canOpenGitSettings = computed(
  () =>
    isGitPluginEnabled.value &&
    gitSettings.value?.enabled === true &&
    ['has_changes', 'error', 'syncing'].includes(syncState.value)
);

const statusLabel = computed(() => {
  if (syncState.value === 'syncing') return t('syncStatus.syncing');
  if (syncState.value === 'has_changes') return t('syncStatus.pending');
  if (syncState.value === 'error') return t('syncStatus.error');
  if (syncState.value === 'synced') return t('syncStatus.synced');
  return t('syncStatus.local');
});

const statusTitle = computed(() => {
  if (!isGitPluginEnabled.value) return t('syncStatus.pluginDisabled');
  if (syncState.value === 'disabled') return t('syncStatus.disabled');
  if (canOpenGitSettings.value) {
    const count = pendingFilesCount.value;
    const status =
      syncState.value === 'has_changes'
        ? t('syncStatus.pendingFiles', { count }, count)
        : statusLabel.value;
    return t('syncStatus.openSettings', { status });
  }
  if (formattedLastSyncTime.value) {
    return t('syncStatus.lastSync', { time: formattedLastSyncTime.value });
  }
  return statusLabel.value;
});

function handleStatusClick(): void {
  if (!canOpenGitSettings.value) return;
  void openConfigSettings(router, 'gitSync').catch((error) =>
    modal.error(String(error))
  );
}

onMounted(async () => {
  await pluginStore.initialize();
  await refreshGitStatusLifecycle();
});

watch(
  () => [pluginStore.runtimeRevision, isGitPluginEnabled.value],
  () => {
    void refreshGitStatusLifecycle();
  }
);

onUnmounted(() => {
  lifecycleRunId += 1;
  cleanupGitStatusListener();
});
</script>
