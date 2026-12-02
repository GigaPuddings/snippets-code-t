<template>
  <div class="settings-container">
    <!-- 左侧导航 -->
    <div
      class="h-full shrink-0 overflow-hidden transition-[width] duration-200 ease-in-out motion-reduce:transition-none"
      :style="{
        width: layoutStore.categoryPanelCollapsed
          ? '0px'
          : 'var(--settings-sidebar-width)'
      }"
      :inert="layoutStore.categoryPanelCollapsed"
      :aria-hidden="layoutStore.categoryPanelCollapsed || undefined"
    >
      <aside class="settings-sidebar">
        <h1
          class="mb-4 truncate px-2 text-ui-title font-semibold text-[var(--workspace-nav-heading)]"
        >
          {{ t('titlebar.settings') }}
        </h1>
        <nav
          class="ui-sidebar-scroll min-h-0 flex-1 overflow-y-auto"
          :aria-label="t('titlebar.settings')"
        >
          <section v-for="group in menuGroups" :key="group.id" class="mb-7">
            <h2 class="mb-2 px-2 text-ui text-[var(--workspace-nav-muted)]">
              {{ group.label }}
            </h2>
            <button
              v-for="item in group.items"
              :key="item.id"
              type="button"
              :class="[
                'ui-menu-item mb-ui-row-gap w-full px-2 text-left',
                {
                  active: activeTab === item.id,
                  'font-medium': activeTab === item.id
                }
              ]"
              :aria-current="activeTab === item.id ? 'page' : undefined"
              @click="selectTab(item.id)"
            >
              <component
                :is="item.icon"
                class="shrink-0"
                width="18"
                height="18"
              />
              <span class="settings-menu-label" :title="item.label">
                {{ item.label }}
              </span>
            </button>
          </section>
          <p
            v-if="!menuGroups.length"
            class="px-2 text-ui-caption text-[var(--workspace-nav-muted)]"
          >
            {{ t('common.empty') }}
          </p>
        </nav>
      </aside>
    </div>

    <!-- 右侧内容区 -->
    <div
      ref="settingsContentRef"
      class="settings-content"
      @scroll.passive="updateScrollEdge"
    >
      <component
        v-for="tab in loadedTabs"
        :key="componentKey(tab)"
        :is="componentMap[tab]"
        v-show="activeTab === tab"
        v-bind="
          tab === 'developer' || tab === 'workbench'
            ? { active: activeTab === tab }
            : {}
        "
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import {
  coreSettingsMenuItems,
  getVisibleSettingsMenuItems,
  pluginSettingsComponents,
  pluginSettingsMenuItems
} from '@/plugins/settings';
import { useLayoutStore, usePluginStore } from '@/store';
import { updateScrollEdge } from '@/utils/scroll-edge';
import { defineAsyncComponent } from 'vue';

defineOptions({
  name: 'SettingsContent'
});

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const pluginStore = usePluginStore();
const layoutStore = useLayoutStore();

/** Git 插件启用后即显示设置入口；必要配置在个人中心完成，不能再把入口藏起来。 */
const canShowGitSyncTab = computed(() => pluginStore.isEnabled('git-sync'));

const menuItems = computed(() => {
  pluginStore.runtimeRevision;
  return getVisibleSettingsMenuItems(pluginStore.plugins, (id) =>
    pluginStore.isEnabled(id)
  ).map((item) => {
    const translated = t(item.labelKey);
    return {
      id: item.id,
      label:
        translated === item.labelKey ? (item.label ?? translated) : translated,
      icon: item.icon
    };
  });
});

const activeTab = ref('general');
const settingsContentRef = ref<HTMLElement>();
watch(activeTab, async () => {
  await nextTick();
  settingsContentRef.value?.scrollTo({ top: 0 });
});
const menuGroups = computed(() => {
  const visibleItems = menuItems.value;
  const coreIds = new Set(coreSettingsMenuItems.map((item) => item.id));
  return [
    {
      id: 'application',
      label: t('settings.applicationSettings'),
      items: visibleItems.filter((item) => coreIds.has(item.id))
    },
    {
      id: 'extensions',
      label: t('settings.extensionSettings'),
      items: visibleItems.filter((item) => !coreIds.has(item.id))
    }
  ].filter((group) => group.items.length);
});
const loadedTabs = ref<string[]>(['general']); // 已加载的 tab
const WorkbenchOverview = defineAsyncComponent(
  () => import('./components/Workbench/index.vue')
);
const General = defineAsyncComponent(
  () => import('./components/General/index.vue')
);
const EditorAndAttachments = defineAsyncComponent(
  () => import('./components/EditorAndAttachments/index.vue')
);
const Shortcut = defineAsyncComponent(
  () => import('./components/Shortcut/index.vue')
);
const Manger = defineAsyncComponent(
  () => import('./components/Manger/index.vue')
);
const Plugins = defineAsyncComponent(
  () => import('./components/Plugins/index.vue')
);
const Ai = defineAsyncComponent(() => import('./components/Ai/index.vue'));
const Developer = defineAsyncComponent(
  () => import('./components/Developer/index.vue')
);

const getSettingsTabPluginId = (tabId: string): string | null => {
  if (coreSettingsMenuItems.some((item) => item.id === tabId)) return null;
  const item = pluginSettingsMenuItems.find(
    (candidate) => candidate.id === tabId
  );
  if (item?.pluginId) return item.pluginId;
  const plugin = pluginStore.plugins.find((candidate) =>
    candidate.settingsTabs?.includes(tabId)
  );
  return plugin ? String(plugin.id) : null;
};

const componentKey = (tabId: string): string => {
  const pluginId = getSettingsTabPluginId(tabId);
  return pluginId
    ? `${tabId}:${pluginId}:${pluginStore.runtimeRevision}`
    : tabId;
};

// 组件映射
const componentMap = computed<Record<string, any>>(() => {
  pluginStore.runtimeRevision;

  return {
    workbench: WorkbenchOverview,
    general: General,
    attachment: EditorAndAttachments,
    shortcut: Shortcut,
    data: Manger,
    plugins: Plugins,
    ai: Ai,
    developer: Developer,
    ...pluginSettingsComponents
  };
});

// 切换 tab
const switchTab = (tabId: string) => {
  if (tabId === 'gitSync' && !canShowGitSyncTab.value) return;
  const item = pluginSettingsMenuItems.find(
    (candidate) => candidate.id === tabId
  );
  const plugin = coreSettingsMenuItems.some((core) => core.id === tabId)
    ? undefined
    : item?.pluginId
      ? pluginStore.plugins.find((candidate) => candidate.id === item.pluginId)
      : pluginStore.plugins.find((candidate) =>
          candidate.settingsTabs?.includes(tabId)
        );
  if (item?.pluginId && !plugin) {
    activeTab.value = 'plugins';
    if (!loadedTabs.value.includes('plugins')) {
      loadedTabs.value.push('plugins');
    }
    return;
  }
  if (plugin && !pluginStore.isEnabled(plugin.id)) {
    activeTab.value = 'plugins';
    if (!loadedTabs.value.includes('plugins')) {
      loadedTabs.value.push('plugins');
    }
    return;
  }
  activeTab.value = tabId;
  if (!loadedTabs.value.includes(tabId)) {
    loadedTabs.value.push(tabId);
  }
};

const selectTab = (tabId: string) => {
  switchTab(tabId);
  if (route.query.tab || route.query.section) {
    void router.replace({
      query: { ...route.query, tab: activeTab.value, section: undefined }
    });
  }
};

watch(
  () => [
    pluginStore.runtimeRevision,
    menuItems.value.map((item) => item.id).join('|')
  ],
  () => {
    const availableTabs = new Set(menuItems.value.map((item) => item.id));
    loadedTabs.value = loadedTabs.value.filter((tab) => availableTabs.has(tab));
    if (!loadedTabs.value.includes('general')) {
      loadedTabs.value.unshift('general');
    }
    if (!availableTabs.has(activeTab.value)) {
      activeTab.value = availableTabs.has('plugins') ? 'plugins' : 'general';
      if (!loadedTabs.value.includes(activeTab.value)) {
        loadedTabs.value.push(activeTab.value);
      }
    }
  }
);

// 路由入口与菜单点击共用插件启用状态检查。
watch(
  () => route.query.tab,
  (newTab) => {
    if (newTab && typeof newTab === 'string') {
      switchTab(newTab);
    }
  },
  { immediate: true }
);

onMounted(async () => {
  await pluginStore.initialize();
  await pluginStore.loadEnabledPluginEntries();
  const tabFromQuery = route.query.tab;
  if (tabFromQuery && typeof tabFromQuery === 'string') {
    if (tabFromQuery === 'gitSync' && !canShowGitSyncTab.value) {
      activeTab.value = 'general';
    } else {
      switchTab(tabFromQuery);
    }
  }
});
</script>

<style scoped lang="scss">
.settings-container {
  @apply flex h-full w-full overflow-hidden font-ui text-ui;

  --settings-sidebar-width: var(--workspace-sidebar-width);
}

.settings-sidebar {
  @apply flex h-full w-[var(--settings-sidebar-width)] min-h-0 flex-col border-r py-4 bg-[var(--workspace-nav-bg)] px-2;

  border-color: var(--settings-divider);
}

.settings-menu-label {
  min-width: 0;
  overflow: hidden;
  font-size: var(--app-ui-font-size);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.settings-content {
  @apply min-w-0 flex-1 overflow-y-auto bg-[var(--settings-surface)] px-[var(--settings-content-inline)] pb-6 pt-[var(--settings-content-top)];

  --settings-content-inline: theme('spacing.6');
  --settings-content-top: theme('spacing.8');
  --scroll-edge-surface: var(--settings-surface);
  --categories-panel-bg: var(--settings-surface);
  --categories-content-bg: var(--settings-surface);
  --categories-text-color: var(--workspace-nav-heading);
  --categories-info-text-color: var(--settings-muted);
  --categories-border-color: var(--settings-border);
  --categories-panel-bg-hover: var(--workspace-nav-selected);
  --panel-text: var(--workspace-nav-heading);
  --panel-text-secondary: var(--settings-muted);
  --el-text-color-primary: var(--workspace-nav-heading);
  --el-text-color-regular: var(--workspace-nav-text);
  --el-text-color-secondary: var(--settings-muted);
  --el-border-color: var(--settings-border);
  --el-border-color-light: var(--settings-border);
  --el-fill-color-blank: var(--settings-surface);
  --el-bg-color: var(--settings-surface);
  --el-component-size: var(--settings-control-height);

  color: var(--workspace-nav-heading);

  // The host owns scrolling even when a plugin's scoped styles set a fixed panel height.
  > :deep(.settings-panel) {
    @apply h-auto min-h-full;
  }
}

@media (width <= 960px) {
  .settings-container {
    --settings-sidebar-width: 220px;
  }

  .settings-content {
    --settings-content-inline: theme('spacing.5');
  }
}

@media (height <= 760px) {
  .settings-content {
    --settings-content-top: theme('spacing.6');
  }
}
</style>
