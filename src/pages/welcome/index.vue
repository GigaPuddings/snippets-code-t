<template>
  <main
    class="h-full min-h-0 overflow-y-auto bg-[var(--settings-surface)] [container:welcome/inline-size] [scrollbar-gutter:stable]"
  >
    <div
      class="mx-auto grid w-full max-w-6xl content-start gap-y-7 px-4 pb-5 pt-[clamp(1.25rem,25dvh-6rem,3rem)] [@container_welcome_(min-width:36rem)]:px-9"
    >
      <header>
        <h1 class="text-3xl font-medium leading-8 text-ui-heading">
          {{ t(emptyWorkspace ? 'workspaceStart.title' : 'nav.workspace') }}
        </h1>
        <p class="mt-2 max-w-xl text-ui leading-5 text-content">
          {{
            t(
              emptyWorkspace
                ? 'workspaceStart.description'
                : 'workspaceStart.subtitle'
            )
          }}
        </p>
        <div
          class="mt-6 flex flex-wrap gap-2 [@container_welcome_(min-width:36rem)]:gap-4"
        >
          <button
            v-for="action in actions"
            :key="action.id"
            type="button"
            class="ui-action h-auto min-h-10 max-w-full gap-2 rounded-ui-lg border border-solid border-ui bg-ui-card-soft px-4 py-2 font-normal [@container_welcome_(min-width:36rem)]:px-5"
            :aria-keyshortcuts="
              action.id === 'search' ? 'Control+K Meta+K' : undefined
            "
            @click="action.run()"
          >
            <component
              :is="action.icon"
              width="20"
              height="20"
              class="shrink-0"
              aria-hidden="true"
            />
            <span>{{ action.label }}</span>
            <kbd
              v-if="action.id === 'search'"
              aria-hidden="true"
              class="whitespace-nowrap rounded-md bg-[var(--settings-surface)] px-1.5 font-ui text-ui-caption text-content"
            >
              Ctrl K
            </kbd>
          </button>
        </div>
      </header>
      <section
        v-if="!emptyWorkspace"
        class="border-t border-ui pt-3"
        aria-labelledby="welcome-recent"
      >
        <header class="mb-2 flex min-h-8 items-center justify-between gap-2">
          <h2
            id="welcome-recent"
            class="flex items-center gap-2 text-ui font-medium text-ui-main"
          >
            <Clock
              width="18"
              height="18"
              class="text-content"
              aria-hidden="true"
            />
            {{ t('workspaceStart.recent') }}
          </h2>
          <button
            v-if="recentItems?.length && !loadError"
            type="button"
            class="ui-action ui-action--muted"
            @click="showAllContent"
          >
            {{ t('workbenchHome.viewAll') }}
            <ArrowRight width="15" height="15" aria-hidden="true" />
          </button>
        </header>
        <div
          v-if="loadError"
          class="rounded-xl bg-[var(--workspace-nav-bg)] p-4 text-ui text-content"
          role="alert"
        >
          <p>{{ t('workspaceStart.loadFailed') }}</p>
          <CustomButton class="mt-3" @click="loadRecent">
            {{ t('workbenchHome.refresh') }}
          </CustomButton>
        </div>
        <p
          v-else-if="recentItems === null"
          class="py-6 text-ui text-content"
          role="status"
        >
          {{ t('common.loading') }}
        </p>
        <ul v-else>
          <li
            v-for="item in recentItems"
            :key="item.id"
            class="border-b border-ui"
          >
            <button
              type="button"
              class="ui-list-action grid min-h-[3.5rem] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-1.5 py-2 text-ui focus-visible:bg-ui-hover [@container_welcome_(min-width:32rem)]:grid-cols-[auto_minmax(0,1fr)_auto_auto] [@container_welcome_(min-width:32rem)]:gap-x-5"
              @click="router.push(item.path)"
            >
              <span
                class="row-span-2 inline-flex h-9 w-10 items-center justify-center rounded-ui-lg bg-ui-card-soft text-ui-main [@container_welcome_(min-width:32rem)]:row-span-1 [@container_welcome_(min-width:32rem)]:w-12"
              >
                <component
                  :is="item.type === 'note' ? Notebook : FileCodeOne"
                  width="18"
                  height="18"
                  aria-hidden="true"
                />
              </span>
              <span class="col-start-2 row-start-1 min-w-0">
                <span class="block truncate" :title="item.title">
                  {{ item.title }}
                </span>
                <span
                  class="mt-0.5 flex min-w-0 items-center gap-1.5 text-ui-caption text-content"
                  :title="item.categoryName || t('nav.uncategorized')"
                >
                  <Folder
                    width="13"
                    height="13"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  <span class="truncate">
                    {{ item.categoryName || t('nav.uncategorized') }}
                  </span>
                </span>
              </span>
              <time
                :datetime="item.modified"
                class="col-start-2 row-start-2 whitespace-nowrap text-ui-caption tabular-nums text-content [@container_welcome_(min-width:32rem)]:col-start-3 [@container_welcome_(min-width:32rem)]:row-start-1"
              >
                {{ formatModified(item.modified) }}
              </time>
              <ChevronRight
                width="16"
                height="16"
                aria-hidden="true"
                class="col-start-3 row-span-2 row-start-1 text-ui-muted [@container_welcome_(min-width:32rem)]:col-start-4 [@container_welcome_(min-width:32rem)]:row-span-1"
              />
            </button>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>

<script setup lang="ts">
import type { Ref } from 'vue';
import ArrowRight from '~icons/lucide/arrow-right';
import ChevronRight from '~icons/lucide/chevron-right';
import Clock from '~icons/lucide/clock';
import Folder from '~icons/lucide/folder';
import Code from '~icons/lucide/code';
import EditTwo from '~icons/lucide/square-pen';
import FileCodeOne from '~icons/lucide/file-code';
import Notebook from '~icons/lucide/notebook';
import Search from '~icons/lucide/search';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useConfigQuickSearch } from '@/composables/useConfigQuickSearch';
import { getAllFiles } from '@/api/markdown';
import { useLayoutStore } from '@/store/layout';
import { navigateConfigRoute } from '@/utils/config-navigation';
import { createRecentEditTimeFormatter } from '@/utils/time-format';
import {
  buildWorkbenchRecentItems,
  type WorkbenchRecentItem
} from '@/workbench/viewModel';
import { CustomButton } from '@/components/UI';

const { t, locale } = useI18n();
const formatModified = computed(() =>
  createRecentEditTimeFormatter(locale.value)
);
const router = useRouter();
const layoutStore = useLayoutStore();
const sidebarMode = inject<Ref<string>>('categorySidebarMode');
const showAllContent = async () => {
  await navigateConfigRoute(router, '/config/category/contentList', true);
  if (sidebarMode) sidebarMode.value = 'all';
  if (layoutStore.effectiveCategoryCollapsed) layoutStore.toggleCategoryPanel();
};
const { open: openSearch } = useConfigQuickSearch();
const loadError = ref(false);
const recentItems = ref<WorkbenchRecentItem[] | null>(null);
const emptyWorkspace = computed(
  () => !loadError.value && recentItems.value?.length === 0
);
let loadGeneration = 0;
let disposed = false;
const create = (type: 'note' | 'code') =>
  router.push({
    path: '/config/category/contentList',
    query: { create: type }
  });
const actions = computed(() => [
  {
    id: 'note',
    icon: EditTwo,
    label: t('nav.newNote'),
    run: () => create('note')
  },
  {
    id: 'code',
    icon: Code,
    label: t('fragmentType.newSnippet'),
    run: () => create('code')
  },
  {
    id: 'search',
    icon: Search,
    label: t('titlebar.quickSearch'),
    run: openSearch
  }
]);
const loadRecent = async () => {
  const generation = ++loadGeneration;
  loadError.value = false;
  try {
    const files = await getAllFiles({ includeContent: false });
    if (!disposed && generation === loadGeneration)
      recentItems.value = buildWorkbenchRecentItems(files, 5);
  } catch {
    if (!disposed && generation === loadGeneration) loadError.value = true;
  }
};
const refreshRecent = () => void loadRecent();
onMounted(() => {
  void loadRecent();
  window.addEventListener('refresh-data', refreshRecent);
});
onBeforeUnmount(() => {
  disposed = true;
  window.removeEventListener('refresh-data', refreshRecent);
});
</script>
