<template>
  <main
    data-tauri-drag-region
    class="titlebar"
    :class="{ 'titlebar--config': isConfigRoute }"
  >
    <nav
      v-if="isConfigRoute"
      class="flex h-full shrink-0 items-center gap-1 px-2 max-sm:gap-0 max-sm:px-1"
      :aria-label="t('titlebar.navigation')"
      data-tauri-drag-region
    >
      <button
        v-if="showSidebarToggle"
        type="button"
        class="ui-icon-button text-content"
        :title="
          sidebarCollapsed
            ? t('titlebar.showSidebar')
            : t('titlebar.hideSidebar')
        "
        :aria-label="
          sidebarCollapsed
            ? t('titlebar.showSidebar')
            : t('titlebar.hideSidebar')
        "
        :aria-expanded="!sidebarCollapsed"
        @click="toggleSidebar"
      >
        <LeftBar width="18" height="18" />
      </button>
      <button
        type="button"
        class="ui-icon-button text-content disabled:opacity-30"
        :title="t('titlebar.back')"
        :aria-label="t('titlebar.back')"
        :disabled="!canGoBack"
        @click="router.back()"
      >
        <ArrowLeft width="18" height="18" />
      </button>
      <button
        type="button"
        class="ui-icon-button text-content disabled:opacity-30"
        :title="t('titlebar.forward')"
        :aria-label="t('titlebar.forward')"
        :disabled="!canGoForward"
        @click="router.forward()"
      >
        <ArrowRight width="18" height="18" />
      </button>
    </nav>
    <!-- 搜索窗口品牌 -->
    <div v-if="!isConfigRoute" class="titlebar-left" data-tauri-drag-region>
      <img
        src="@/assets/128x128.png"
        alt=""
        class="titlebar-logo"
        data-tauri-drag-region
      />
      <span class="titlebar-app-name" data-tauri-drag-region>
        {{ state.appName }}
      </span>
    </div>
    <div
      v-else
      class="flex min-w-0 flex-1 items-center gap-1.5 pr-3 text-ui font-medium text-[var(--workspace-nav-text)] max-sm:gap-0 max-sm:[&_.ui-action]:px-1"
      data-tauri-drag-region
    >
      <el-dropdown
        trigger="click"
        placement="bottom-start"
        popper-class="titlebar-menu-popper titlebar-edit-menu"
        :show-arrow="false"
        class="shrink-0"
        @visible-change="handleEditMenuVisibleChange"
        @command="handleEditMenuCommand"
      >
        <button
          type="button"
          class="ui-action h-ui-icon-control-sm text-content"
          :class="{
            'bg-[var(--settings-surface)] text-ui-heading': editMenuOpen
          }"
          :aria-expanded="editMenuOpen"
          @mousedown.stop.prevent="captureEditCommands"
        >
          {{ t('common.edit') }}
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-for="item in editMenuItems"
              :key="item.command"
              :command="item.command"
              :divided="item.divided"
              :disabled="
                item.command !== 'settings' && !editCommands[item.command]
              "
            >
              <span>{{ t(item.label) }}</span>
              <kbd
                v-if="item.shortcut"
                class="ml-auto whitespace-nowrap font-ui text-ui-caption text-content"
              >
                {{ item.shortcut }}
              </kbd>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <el-dropdown
        trigger="click"
        placement="bottom-start"
        popper-class="titlebar-menu-popper"
        :show-arrow="false"
        class="shrink-0"
        @visible-change="windowMenuOpen = $event"
        @command="handleWindowMenuCommand"
      >
        <button
          type="button"
          class="ui-action h-ui-icon-control-sm text-content"
          :class="{
            'bg-[var(--settings-surface)] text-ui-heading': windowMenuOpen
          }"
          :title="t('titlebar.windowMenu')"
          :aria-label="t('titlebar.windowMenu')"
          :aria-expanded="windowMenuOpen"
          @mousedown.stop
        >
          {{ t('titlebar.windowMenu') }}
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              command="toggleSidebar"
              :disabled="!showSidebarToggle"
            >
              <span>
                {{
                  sidebarCollapsed
                    ? t('titlebar.showSidebar')
                    : t('titlebar.hideSidebar')
                }}
              </span>
            </el-dropdown-item>
            <el-dropdown-item command="pinWindow" :disabled="isChangingState">
              <span>
                {{
                  isAlwaysOnTop
                    ? t('titlebar.unpinWindow')
                    : t('titlebar.pinWindow')
                }}
              </span>
              <Check
                v-if="isAlwaysOnTop"
                class="ml-auto"
                width="15"
                height="15"
                aria-hidden="true"
              />
            </el-dropdown-item>
            <el-dropdown-item
              command="minimize"
              divided
              :disabled="!isMinimizable || isChangingState"
            >
              <span>{{ t('titlebar.minimize') }}</span>
            </el-dropdown-item>
            <el-dropdown-item
              command="maximize"
              :disabled="!isMaximizable || isChangingState"
            >
              <span>{{ title }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="close" :disabled="isChangingState">
              <span>{{ t('titlebar.close') }}</span>
            </el-dropdown-item>
            <el-dropdown-item
              v-for="(tab, index) in visibleTabs"
              :key="tab.id"
              :divided="index === 0"
              :command="`navigate:${tab.id}`"
              :aria-current="isTabActive(tab.path) ? 'page' : undefined"
            >
              <span>{{ tab.label }}</span>
              <Check
                v-if="isTabActive(tab.path)"
                class="ml-auto"
                width="15"
                height="15"
                aria-hidden="true"
              />
            </el-dropdown-item>
            <el-dropdown-item command="exitApp" divided>
              <span>{{ t('titlebar.exitApp') }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <el-dropdown
        trigger="click"
        placement="bottom-start"
        popper-class="titlebar-menu-popper"
        :show-arrow="false"
        class="shrink-0"
        @visible-change="helpMenuOpen = $event"
        @command="handleHelpMenuCommand"
      >
        <button
          type="button"
          class="ui-action h-ui-icon-control-sm text-content"
          :class="{
            'bg-[var(--settings-surface)] text-ui-heading': helpMenuOpen
          }"
          :title="
            hasUpdate ? t('titlebar.updateAvailable') : t('titlebar.helpMenu')
          "
          :aria-label="t('titlebar.helpMenu')"
          :aria-expanded="helpMenuOpen"
          :aria-description="
            hasUpdate ? t('titlebar.updateAvailable') : undefined
          "
          @mousedown.stop
        >
          <span>{{ t('titlebar.helpMenu') }}</span>
          <span
            v-if="hasUpdate"
            class="absolute right-0 top-0 flex h-2 w-2"
            aria-hidden="true"
          >
            <span
              class="absolute inline-flex h-full w-full animate-ping rounded-full bg-workbench-warning opacity-60 motion-reduce:animate-none"
            ></span>
            <span
              class="relative inline-flex h-2 w-2 rounded-full bg-workbench-warning"
            ></span>
          </span>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="aboutApp">
              <span>{{ t('titlebar.aboutApp') }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="whatsNew">
              <span>{{ t('titlebar.whatsNew') }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="checkUpdate">
              <span>
                {{
                  hasUpdate
                    ? t('titlebar.viewUpdate')
                    : t('titlebar.checkUpdateMenu')
                }}
              </span>
              <span
                v-if="hasUpdate"
                class="ml-auto h-1.5 w-1.5 rounded-full bg-workbench-warning"
              ></span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <!-- 中间：快捷搜索入口 -->
    <div
      v-if="!isConfigRoute"
      class="titlebar-center"
      :class="{
        'titlebar-center--drag-only': hideQuickSearch || !isWorkspace
      }"
      data-tauri-drag-region
    >
      <button
        v-show="!hideQuickSearch && isWorkspace"
        class="titlebar-quick-search"
        type="button"
        :title="$t('titlebar.quickSearch')"
        :aria-label="$t('titlebar.quickSearch')"
        @mousedown.stop
        @click.stop="openConfigQuickSearch"
      >
        <search class="quick-search-icon" width="15" height="15" />
        <span class="quick-search-placeholder">
          {{ $t('titlebar.quickSearchPlaceholder') }}
        </span>
        <span class="quick-search-shortcut">Ctrl K</span>
      </button>
    </div>

    <!-- 窗口控制与搜索窗口操作 -->
    <div class="titlebar-right">
      <CategorySyncStatus v-if="isWorkspace" :compact="isNarrow" />
      <!-- 配置窗口始终保留置顶；窄搜索窗口将其放入更多菜单 -->
      <template v-if="!isNarrow || isConfigRoute">
        <button
          type="button"
          class="ui-icon-button titlebar-button"
          @click="handleTitlebar('isAlwaysOnTop')"
          :title="
            isAlwaysOnTop
              ? $t('titlebar.unpinWindow')
              : $t('titlebar.pinWindow')
          "
          :aria-label="
            isAlwaysOnTop
              ? $t('titlebar.unpinWindow')
              : $t('titlebar.pinWindow')
          "
          :aria-pressed="isAlwaysOnTop"
        >
          <Pushpin
            class="icon"
            :class="{
              'icon-active': isAlwaysOnTop,
              'app-icon--filled': isAlwaysOnTop
            }"
            width="18"
            height="18"
          />
        </button>
      </template>

      <!-- 搜索窗口的更多菜单；窄屏时合并导航入口 -->
      <el-dropdown
        v-if="!isConfigRoute"
        ref="moreDropdownRef"
        trigger="click"
        placement="bottom-end"
        :teleported="true"
        @command="handleMoreMenuCommand"
      >
        <button
          type="button"
          class="ui-icon-button titlebar-button"
          :title="$t('titlebar.more')"
          :aria-label="$t('titlebar.more')"
        >
          <more-one class="icon" width="18" height="18" />
          <span v-if="hasUpdate" class="update-dot"></span>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <template v-if="isNarrow">
              <el-dropdown-item
                v-for="tab in visibleTabs"
                :key="tab.id"
                :command="`navigate:${tab.id}`"
              >
                <component :is="tab.icon" width="16" height="16" />
                <span class="ml-2">{{ tab.label }}</span>
              </el-dropdown-item>
            </template>
            <el-dropdown-item
              v-if="hideQuickSearch && canQuickSearch"
              command="search"
            >
              <Search width="16" height="16" />
              <span class="ml-2">{{ $t('titlebar.quickSearch') }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="userCenter">
              <me width="16" height="16" class="align-middle" />
              <span class="ml-2">{{ $t('titlebar.userCenter') }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="checkUpdate">
              <update-rotation width="16" height="16" class="align-middle" />
              <span class="ml-2">{{ $t('titlebar.checkUpdate') }}</span>
              <span v-if="hasUpdate" class="update-dot-inline"></span>
            </el-dropdown-item>
            <el-dropdown-item v-if="isNarrow" command="pinWindow">
              <Pushpin
                width="16"
                height="16"
                class="align-middle"
                :class="{ 'app-icon--filled': isAlwaysOnTop }"
              />
              <span class="ml-2">
                {{
                  isAlwaysOnTop
                    ? $t('titlebar.unpinWindow')
                    : $t('titlebar.pinWindow')
                }}
              </span>
            </el-dropdown-item>
            <el-dropdown-item command="settings">
              <setting-two width="16" height="16" class="align-middle" />
              <span class="ml-2">{{ $t('titlebar.settings') }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <div
        v-if="!isContentDetailRoute"
        class="titlebar-divider titlebar-divider--thick"
      ></div>

      <button
        type="button"
        class="ui-icon-button titlebar-button"
        @click="handleTitlebar('minimize')"
        @mousedown.stop
        :disabled="!isMinimizable || isChangingState"
        :title="$t('titlebar.minimize')"
        :aria-label="$t('titlebar.minimize')"
      >
        <minus class="icon" width="18" height="18" />
      </button>
      <button
        ref="maximizeButton"
        type="button"
        class="ui-icon-button titlebar-button"
        :class="{ 'bg-ui-hover': maximizeHovered }"
        @click="handleTitlebar('maximize')"
        @mousedown.stop
        :disabled="!isMaximizable || isChangingState"
        :title="title"
        :aria-label="title"
      >
        <component
          :is="isMaximized ? RestoreWindow : SquareSmall"
          class="icon"
          width="18"
          height="18"
        />
      </button>
      <button
        type="button"
        class="ui-icon-button titlebar-button titlebar-button--close"
        @click="handleTitlebar('close')"
        @mousedown.stop
        :title="$t('titlebar.close')"
        :aria-label="$t('titlebar.close')"
      >
        <close-small class="icon" width="18" height="18" />
      </button>
    </div>
  </main>
  <ConfigQuickSearch
    v-if="canQuickSearch"
    :model-value="quickSearchVisible"
    @update:model-value="setQuickSearchVisible"
  />
  <CommonDialog
    v-model="aboutVisible"
    :title="t('titlebar.aboutApp')"
    width="380px"
  >
    <div class="flex items-center gap-4 py-2">
      <img src="@/assets/128x128.png" alt="" class="h-14 w-14 shrink-0" />
      <div class="min-w-0">
        <strong class="block text-ui-title font-semibold text-main">
          {{ state.appName || 'Snippets Code' }}
        </strong>
        <span class="mt-1 block text-ui-caption text-content">
          {{ t('titlebar.version', { version: state.appVersion }) }}
        </span>
      </div>
    </div>
    <p class="mt-3 text-ui leading-6 text-content">
      {{ t('userCenter.appDescription') }}
    </p>
  </CommonDialog>
  <CommonDialog
    v-model="whatsNewVisible"
    :title="t('titlebar.whatsNew')"
    width="600px"
  >
    <div>
      <p class="mb-4 text-ui-caption text-content">
        {{ t('titlebar.currentRelease', { version: state.appVersion }) }}
      </p>
      <div
        class="release-notes max-h-[min(60vh,32rem)] overflow-y-auto pr-2"
        v-html="releaseNotesHtml"
      ></div>
    </div>
  </CommonDialog>
</template>

<script setup lang="ts">
import Pushpin from '~icons/lucide/pin';
import Minus from '~icons/lucide/minus';
import SquareSmall from '~icons/lucide/square';
import RestoreWindow from '~icons/lucide/copy';
import CloseSmall from '~icons/lucide/x';
import UpdateRotation from '~icons/lucide/refresh-cw';
import SettingTwo from '~icons/lucide/settings';
import Me from '~icons/lucide/circle-user-round';
import MoreOne from '~icons/lucide/ellipsis';
import Search from '~icons/lucide/search';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';
import LeftBar from '~icons/lucide/panel-left';
import Check from '~icons/lucide/check';
import releaseNotes from '../../../RELEASE_NOTES.md?raw';
import { appName, appVersion, initEnv } from '@/utils/env';
import { invoke } from '@tauri-apps/api/core';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import {
  getConfigContentPath,
  getConfigSettingsTarget,
  navigateConfigRoute
} from '@/utils/config-navigation';
import { contentEditorKey } from '@/components/ContentItem/contentEditor';
import {
  getInputEditCommands,
  type TextEditAction,
  type TextEditCommands
} from '@/utils/text-edit-commands';
import modal from '@/utils/modal';
import { useI18n } from 'vue-i18n';
import ConfigQuickSearch from '@/components/ConfigQuickSearch/index.vue';
import CategorySyncStatus from '@/pages/config/components/category/components/CategorySyncStatus.vue';
import { CommonDialog } from '@/components/UI';
import { useConfigQuickSearch } from '@/composables/useConfigQuickSearch';
import { useUpdateAvailability } from '@/composables/useUpdateAvailability';
import { markdownToHtml } from '@/utils/markdown';
import {
  useWindowControls,
  type WindowAction
} from '@/composables/useWindowControls';
import { useTitlebarSnap } from '@/composables/useTitlebarSnap';
import { useLayoutStore, usePluginStore } from '@/store';
import {
  configNavigationTabs,
  getConfigTabLabelKey,
  isConfigNavigationPathActive
} from '@/plugins/navigation';

const { t } = useI18n();
const layoutStore = useLayoutStore();
const pluginStore = usePluginStore();
const {
  visible: quickSearchVisible,
  open: openConfigQuickSearch,
  close: closeConfigQuickSearch,
  clearContentSearch,
  setVisible: setQuickSearchVisible
} = useConfigQuickSearch();
const { hasUpdate, checkForUpdates } = useUpdateAvailability();
const aboutVisible = ref(false);
const whatsNewVisible = ref(false);
const editMenuOpen = ref(false);
const editCommands = shallowRef<TextEditCommands>({});
const editMenuItems: {
  command: TextEditAction | 'settings';
  label: string;
  shortcut?: string;
  divided?: boolean;
}[] = [
  { command: 'undo', label: 'codeEditor.undo', shortcut: 'Ctrl+Z' },
  { command: 'redo', label: 'codeEditor.redo', shortcut: 'Ctrl+Y' },
  {
    command: 'cut',
    label: 'contextMenu.cut',
    shortcut: 'Ctrl+X',
    divided: true
  },
  { command: 'copy', label: 'contextMenu.copy', shortcut: 'Ctrl+C' },
  { command: 'paste', label: 'contextMenu.paste', shortcut: 'Ctrl+V' },
  { command: 'delete', label: 'common.delete' },
  {
    command: 'selectAll',
    label: 'contextMenu.selectAll',
    shortcut: 'Ctrl+A',
    divided: true
  },
  {
    command: 'settings',
    label: 'titlebar.settings',
    shortcut: 'Ctrl+,',
    divided: true
  }
];
let lastEditTarget: HTMLElement | null = null;
const windowMenuOpen = ref(false);
const helpMenuOpen = ref(false);
const releaseNotesHtml = computed(() => markdownToHtml(releaseNotes));

/** 标题栏的紧凑布局与快捷搜索显示断点。 */
const TITLEBAR_NARROW_BREAKPOINT = 720;
const TITLEBAR_SEARCH_BREAKPOINT = 980;

const isNarrow = computed(
  () => layoutStore.windowWidth <= TITLEBAR_NARROW_BREAKPOINT
);
const hideQuickSearch = computed(
  () => layoutStore.windowWidth <= TITLEBAR_SEARCH_BREAKPOINT
);

// 窄屏下拉菜单 ref，用于在 isNarrow 变为 false 时主动关闭
const moreDropdownRef = ref();

// 窗口拉大时（isNarrow false），如果下拉菜单开着则关闭
watch(isNarrow, (narrow) => {
  if (!narrow && moreDropdownRef.value) {
    moreDropdownRef.value.hide?.();
  }
});

defineOptions({
  name: 'Titlebar'
});

const router = useRouter();
const {
  isMaximized,
  isMaximizable,
  isMinimizable,
  isAlwaysOnTop,
  isChangingState,
  performAction
} = useWindowControls();
const maximizeButton = ref<HTMLElement | null>(null);
const { hovered: maximizeHovered } = useTitlebarSnap(
  maximizeButton,
  isMaximizable
);

const state = reactive({
  appName: '',
  appVersion: ''
});

const visibleTabs = computed(() =>
  configNavigationTabs
    .filter((tab) => !tab.pluginId || pluginStore.isEnabled(tab.pluginId))
    .map((tab) => ({ ...tab, label: t(tab.labelKey) }))
);
const isTabActive = (path: string): boolean =>
  isConfigNavigationPathActive(router.currentRoute.value.path, path);
const isConfigRoute = computed(() =>
  router.currentRoute.value.path.startsWith('/config')
);
const isWorkspace = computed(
  () => getConfigTabLabelKey(router.currentRoute.value.path) === 'nav.workspace'
);
const canQuickSearch = computed(
  () => isWorkspace.value || router.currentRoute.value.name === 'Workbench'
);
watch([canQuickSearch, quickSearchVisible], ([allowed]) => {
  if (!allowed) closeConfigQuickSearch();
});
watch(
  () => router.currentRoute.value.path,
  () => clearContentSearch()
);
// Vue Router updates its history state before publishing the current route.
// Only follow in-app config entries; never navigate to another webview's root.
const canGoBack = computed(() => {
  router.currentRoute.value.fullPath;
  const target = router.options.history.state.back;
  return typeof target === 'string' && target.startsWith('/config');
});
const canGoForward = computed(() => {
  router.currentRoute.value.fullPath;
  const target = router.options.history.state.forward;
  return typeof target === 'string' && target.startsWith('/config');
});
const showSidebarToggle = computed(() =>
  router.currentRoute.value.path.startsWith('/config/category')
);
const sidebarCollapsed = computed(() =>
  router.currentRoute.value.name === 'Settings'
    ? layoutStore.categoryPanelCollapsed
    : layoutStore.effectiveCategoryCollapsed
);
const toggleSidebar = (): void => {
  if (router.currentRoute.value.name === 'Settings') {
    layoutStore.categoryPanelCollapsed = !layoutStore.categoryPanelCollapsed;
  } else {
    layoutStore.toggleCategoryPanel();
  }
};
const isContentDetailRoute = computed(
  () =>
    router.currentRoute.value.name === 'Content' &&
    Boolean(router.currentRoute.value.params.id)
);
const activeEditor = inject(contentEditorKey, null);
const documentEditor = computed(() => {
  const editor = activeEditor?.value;
  const route = router.currentRoute.value;
  return isContentDetailRoute.value &&
    editor &&
    getConfigContentPath(route.params.id) === getConfigContentPath(editor.id)
    ? editor
    : null;
});
const navigateTo = (path: RouteLocationRaw, replace = false) => {
  navigateConfigRoute(router, path, replace).catch((error) => {
    console.warn('[Titlebar] navigation failed:', error);
  });
};

const trackEditTarget = (event: FocusEvent): void => {
  if (
    event.target instanceof HTMLElement &&
    !event.target.closest('.titlebar, .titlebar-menu-popper')
  ) {
    lastEditTarget = event.target;
  }
};

const captureEditCommands = (): void => {
  const target = lastEditTarget;
  const routePath = router.currentRoute.value.fullPath;
  if (
    target?.isConnected &&
    target.getClientRects().length > 0 &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement)
  ) {
    editCommands.value = getInputEditCommands(
      target,
      () => router.currentRoute.value.fullPath === routePath
    );
    return;
  }
  editCommands.value = documentEditor.value?.editCommands() ?? {};
  // Plain reading selections can be copied without selecting the entire page.
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && !target?.closest('.cm-editor')) {
    const text = selection.toString();
    editCommands.value = { copy: () => navigator.clipboard.writeText(text) };
  }
};

const handleEditMenuVisibleChange = (visible: boolean): void => {
  if (visible) captureEditCommands();
  else editCommands.value = {};
  editMenuOpen.value = visible;
};

const handleEditMenuCommand = async (
  command: TextEditAction | 'settings'
): Promise<void> => {
  if (command === 'settings') {
    navigateTo(getConfigSettingsTarget());
    return;
  }
  const run = editCommands.value[command];
  // Let the dropdown finish closing before returning focus to the editor/input.
  await nextTick();
  try {
    await run?.();
  } catch (error) {
    console.warn('[Titlebar] edit command failed:', error);
    modal.error(t('codeEditor.clipboardFailed'));
  }
};

const handleHelpMenuCommand = async (command: string): Promise<void> => {
  if (command === 'aboutApp') {
    aboutVisible.value = true;
  } else if (command === 'whatsNew') {
    whatsNewVisible.value = true;
  } else if (command === 'checkUpdate') {
    await checkForUpdates();
  }
};

const handleWindowMenuCommand = async (command: string): Promise<void> => {
  const tab = visibleTabs.value.find(
    (item) => command === `navigate:${item.id}`
  );
  if (tab) {
    navigateTo(tab.path);
    return;
  }
  switch (command) {
    case 'exitApp':
      await invoke('exit_application');
      break;
    case 'toggleSidebar':
      if (showSidebarToggle.value) toggleSidebar();
      break;
    case 'pinWindow':
      await handleTitlebar('isAlwaysOnTop');
      break;
    case 'minimize':
    case 'maximize':
    case 'close':
      await handleTitlebar(command);
      break;
  }
};

const handleGlobalKeydown = (event: KeyboardEvent) => {
  if (
    isConfigRoute.value &&
    !event.isComposing &&
    !event.altKey &&
    !event.shiftKey &&
    (event.ctrlKey || event.metaKey) &&
    event.key === ','
  ) {
    event.preventDefault();
    event.stopPropagation();
    navigateTo(getConfigSettingsTarget());
    return;
  }
  if (
    !canQuickSearch.value ||
    event.isComposing ||
    event.altKey ||
    event.shiftKey
  )
    return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    event.stopPropagation();
    openConfigQuickSearch();
  }
};

// 最大化按钮标题
const title = computed(() => {
  return isMaximized.value ? t('titlebar.restore') : t('titlebar.maximize');
});

const handleTitlebar = async (type: WindowAction) => {
  try {
    await performAction(type);
  } catch (error) {
    console.error('Window operation failed:', error);
  }
};

/** 窄屏折叠菜单命令 */
const handleMoreMenuCommand = (command: string) => {
  const tab = visibleTabs.value.find(
    (item) => command === `navigate:${item.id}`
  );
  if (tab) {
    navigateTo(tab.path);
    return;
  }
  switch (command) {
    case 'search':
      if (canQuickSearch.value) openConfigQuickSearch();
      break;
    case 'userCenter':
      navigateTo('/config/category/contentList/user');
      break;
    case 'checkUpdate':
      void checkForUpdates();
      break;
    case 'pinWindow':
      handleTitlebar('isAlwaysOnTop');
      break;
    case 'settings':
      navigateTo(getConfigSettingsTarget());
      break;
  }
};

onMounted(async () => {
  window.addEventListener('keydown', handleGlobalKeydown, true);
  document.addEventListener('focusin', trackEditTarget);
  const results = await Promise.allSettled([
    initEnv().then(() => {
      state.appName = appName;
      state.appVersion = appVersion;
    }),
    pluginStore.initialize()
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.warn('[Titlebar] initialization failed:', result.reason);
    }
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalKeydown, true);
  document.removeEventListener('focusin', trackEditTarget);
});
</script>

<style lang="scss" scoped>
@use '@/styles/markdown.scss' as markdown;

:deep(.release-notes) {
  @include markdown.typography;
}

.titlebar {
  @apply relative flex items-center justify-between rounded-t-md w-full h-10 leading-10 select-none pr-1 gap-1 font-ui;

  z-index: 50;
  min-width: 0;
  cursor: grab;
  background-color: var(--categories-panel-bg);
  box-shadow: none;

  &:active {
    cursor: grabbing;
  }
}

.titlebar--config {
  // The config shell supplies the rail color underneath this transparent bar,
  // allowing the main panel's upward shadow to remain visible.
  color: var(--workspace-nav-text);
  background-color: transparent;

  .icon,
  .titlebar-button:hover .icon {
    color: var(--workspace-nav-heading);
  }

  .titlebar-button--close:hover .icon {
    color: var(--el-color-danger);
  }
}

/* 搜索窗口品牌允许在窄窗口内收缩。 */
.titlebar-left {
  @apply flex items-center gap-2 text-slate-800 dark:text-panel pl-1;

  flex: 0 1 auto;
  min-width: 0;
  text-shadow: 0 1px 1px rgb(0 0 0 / 5%);
}

.titlebar-logo {
  @apply w-6 h-6 flex-shrink-0;
}

.titlebar-app-name {
  @apply text-lg;

  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 中间：快捷搜索入口，占据剩余空间并可收缩 */
.titlebar-center {
  @apply flex items-center justify-center overflow-hidden;

  flex: 0 1 360px;
  min-width: 0;
  max-width: 34vw;

  &--drag-only {
    flex: 1 1 96px;
    align-self: stretch;
    min-width: 48px;
  }
}

.titlebar-quick-search {
  @apply inline-flex items-center rounded-md border bg-panel px-3;

  width: 100%;
  min-width: 0;
  max-width: 360px;
  height: 30px;
  color: rgba(var(--categories-text-color-rgb), 0.7);
  cursor: text;
  border-color: rgba(var(--categories-border-color-rgb), 0.72);
  box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    background-color 0.16s ease;

  &:hover {
    background-color: var(--search-soft-bg);
    border-color: var(--search-result-active-border);
    box-shadow: 0 0 0 2px var(--chat-primary-soft);
  }
}

.quick-search-icon {
  flex-shrink: 0;
  color: rgba(var(--categories-text-color-rgb), 0.5);
}

.quick-search-placeholder {
  @apply truncate text-left;

  flex: 1;
  min-width: 0;
  margin-left: 8px;
  font-size: 12px;
  color: var(--categories-info-text-color);
}

.quick-search-shortcut {
  @apply flex-shrink-0 rounded;

  padding: 1px 5px;
  margin-left: 10px;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  color: var(--categories-info-text-color);
  background-color: rgba(var(--categories-border-color-rgb), 0.28);
}

/* 右侧：操作按钮 + 窗口控制，不收缩 */
.titlebar-right {
  @apply flex h-full items-center;

  flex: 0 0 auto;
  gap: 4px;
  padding-right: 4px;
}

.titlebar-button {
  @apply leading-4 overflow-hidden;

  &:hover .update-dot {
    @apply animate-none;
  }

  &--close:hover .icon {
    color: var(--el-color-danger);
  }
}

.titlebar-divider {
  @apply h-5 mx-1;

  flex-shrink: 0;
  width: 1px;
  background: rgb(0 0 0 / 15%);
  box-shadow: 1px 0 0 rgb(255 255 255 / 10%);

  &--thick {
    background: rgb(0 0 0 / 20%);
    box-shadow: 1px 0 0 rgb(255 255 255 / 15%);
  }
}

// 暗色模式下的分隔线
.dark .titlebar-divider {
  background: rgb(255 255 255 / 10%);
  box-shadow: 1px 0 0 rgb(255 255 255 / 5%);

  &--thick {
    background: rgb(255 255 255 / 15%);
    box-shadow: 1px 0 0 rgb(255 255 255 / 8%);
  }
}

.icon {
  @apply shrink-0;

  color: var(--workspace-nav-text);

  &.icon-active {
    color: var(--el-color-primary);
  }
}

.update-dot {
  @apply absolute top-0.5 right-0.5 w-[6px] h-[6px] rounded-full;

  background-color: var(--wb-warning);
  animation: pulse-dot 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

@keyframes pulse-dot {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }

  50% {
    opacity: 0.5;
    transform: scale(1.2);
  }
}

/* 窄屏（≤880px）：缩小间距 */
@media (width <=880px) {
  .titlebar {
    gap: 2px;
  }

  .titlebar-left {
    gap: 6px;
  }

  .titlebar-right {
    gap: 2px;
  }

  .titlebar-center {
    flex-basis: 280px;
    max-width: 30vw;
  }
}

/* 极窄屏（≤640px）：应用名截断。 */
@media (width <=640px) {
  .titlebar-app-name {
    max-width: 7em;
  }
}

/* 下拉菜单内更新角标 */
.update-dot-inline {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-left: 4px;
  vertical-align: middle;
  background-color: var(--wb-warning);
  border-radius: 50%;
}
</style>
