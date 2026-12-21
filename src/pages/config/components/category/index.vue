<template>
  <main class="category-container">
    <Splitter
      animate-collapse
      :model-value="layoutStore.effectiveCategoryPanelWidth"
      :default-size="CATEGORY_PANEL_DEFAULT_WIDTH"
      :min-size="CATEGORY_PANEL_MIN_WIDTH"
      :max-size="CATEGORY_PANEL_MAX_WIDTH"
      :min-second-size="360"
      :first-collapsed="
        layoutStore.effectiveCategoryCollapsed || isSettingsRoute
      "
      :label="t('nav.resizeSidebar')"
      @resize-end="layoutStore.setCategoryPanelWidth"
    >
      <template #first>
        <section class="category-page">
          <div v-if="!isSettingsRoute" class="category-page__content">
            <div
              class="flex h-12 shrink-0 items-center justify-between gap-1 pl-4 pr-3"
            >
              <strong
                class="min-w-0 truncate text-ui-title font-semibold tracking-[-0.4px] text-[var(--workspace-nav-heading)]"
              >
                snippets-code
              </strong>
              <div class="flex shrink-0 items-center gap-1">
                <el-tooltip
                  v-if="canQuickSearch"
                  effect="light"
                  placement="bottom-end"
                  :show-after="350"
                >
                  <template #content>
                    <div class="max-w-64 font-ui">
                      <div class="text-ui font-medium">
                        {{ t('titlebar.quickSearch') }} · Ctrl K
                      </div>
                      <div class="mt-1 text-ui-caption text-content">
                        {{ t('titlebar.quickSearchPlaceholder') }}
                      </div>
                    </div>
                  </template>
                  <button
                    type="button"
                    class="ui-action gap-1 px-1.5"
                    :aria-label="`${t('titlebar.quickSearch')} (Ctrl K)`"
                    aria-keyshortcuts="Control+K Meta+K"
                    @click="openConfigQuickSearch"
                  >
                    <Search width="16" height="16" />
                    <kbd class="font-ui text-ui-caption text-content">
                      Ctrl K
                    </kbd>
                  </button>
                </el-tooltip>
                <GitContributionMiniEntry />
              </div>
            </div>
            <ContentCreateControl
              :folder="creationFolderName"
              @create="createContent"
            />
            <div class="ui-sidebar-scroll min-h-0 overflow-y-auto">
              <QuickNav
                :active-view="sidebarMode"
                @open="sidebarMode = $event"
              />
            </div>
            <CategoryHeader
              :sort-order="categorySort"
              :has-folders="
                sidebarMode === 'tags'
                  ? tagNames.size > 0
                  : categories.length > 0
              "
              :has-expanded="
                sidebarMode === 'tags' ? hasExpandedTags : hasExpandedFolders
              "
              :tag-tree="sidebarMode === 'tags'"
              :saving-order="savingOrder"
              @toggle-groups="
                sidebarMode === 'tags' ? toggleTags() : toggleFolders()
              "
              :view-label="
                sidebarMode === 'folders' ? undefined : sidebarViewLabel
              "
              @sort="handleSort"
              @add="openAddCategoryDialog"
              @back="showFolders"
            />
            <!-- 分隔条有一半位于侧栏内，留出 4px 让整个滚动条都可以拖动。 -->
            <div
              v-if="sidebarMode === 'folders'"
              ref="browseRef"
              class="category-page__browse ui-sidebar-scroll mr-1 min-h-[calc(3*var(--app-ui-row-height))] flex-1 overflow-y-auto px-2 after:block after:h-3"
              :class="{ 'scroll-pb-10': recentDocuments.length }"
              @scroll.passive="trackBrowseScroll"
              @scrollend="handleBrowseScrollEnd"
              @wheel.passive="handleBrowseWheel"
            >
              <div class="pt-1">
                <CategoryListView
                  :key="categories[0]?.workspaceRoot"
                  :categories="categories"
                  :expanded-ids="expandedIds"
                  :saving-order="savingOrder"
                  :content-busy="contentBusy"
                  @set-expanded="setFolderExpanded"
                  @swap-folders="swapFolders"
                  :active-category-id="selectedContentCategoryId"
                  :reveal-request="activeContentReveal"
                  @move-content="handleMoveContent"
                  @select-category="selectFolder"
                  @create-content="
                    createContent($event.type, $event.categoryId)
                  "
                />
              </div>
              <details
                v-if="recentDocuments.length"
                ref="recentSection"
                :key="categories[0]?.workspaceRoot"
                open
                class="recent-documents group/recent contents [&_[role=link]]:px-1"
              >
                <summary
                  class="sticky bottom-0 z-10 -mx-2 mt-1 block h-10 cursor-pointer list-none bg-panel px-2 py-1 shadow-none focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  :class="{
                    'recent-documents__summary--stuck': recentDocumentsStuck
                  }"
                  @click="handleRecentDocumentsClick"
                >
                  <span
                    class="ui-list-action ui-section-heading flex h-full items-center justify-between gap-2 px-3"
                  >
                    {{ t('nav.recentDocuments') }}
                    <ChevronRight
                      class="mr-1.5 size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none"
                      :class="{ 'rotate-90': recentDocumentsExpanded }"
                      aria-hidden="true"
                    />
                  </span>
                </summary>
                <div ref="recentContent">
                  <ContentItem
                    v-for="item in recentDocuments"
                    :key="String(item.id)"
                    :content="item"
                    :category-id="item.category_id ?? ''"
                    @delete="dispatchContentAction('delete', item)"
                    @change-category="
                      dispatchContentAction('change-category', item)
                    "
                    @convert-type="
                      (_, targetType) =>
                        dispatchContentAction('convert-type', item, targetType)
                    "
                  />
                </div>
              </details>
            </div>
            <div
              ref="sidebarResults"
              id="category-side-results"
              class="min-h-[calc(3*var(--app-ui-row-height))] flex-1 overflow-hidden px-2"
              :class="sidebarMode === 'folders' ? 'hidden' : 'flex flex-col'"
            ></div>
          </div>
        </section>
      </template>

      <template #second>
        <section class="content-page">
          <div class="h-full min-h-0 overflow-hidden">
            <router-view />
          </div>
        </section>
      </template>
    </Splitter>

    <PromptDialog
      v-model="showAddCategoryDialog"
      :title="$t('category.newFolder')"
      :message="$t('category.newFolder')"
      :placeholder="$t('category.newFolder')"
      :initial-value="newCategoryName"
      :confirm-text="$t('common.confirm')"
      :cancel-text="$t('common.cancel')"
      :required="true"
      :max-length="60"
      :validator="validateCategoryName"
      @confirm="handleConfirmAddCategory"
      @cancel="showAddCategoryDialog = false"
    />
  </main>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useConfigurationStore, useLayoutStore } from '@/store';
import {
  CATEGORY_PANEL_DEFAULT_WIDTH,
  CATEGORY_PANEL_MIN_WIDTH,
  CATEGORY_PANEL_MAX_WIDTH
} from '@/store/layout';
import Splitter from '@/components/Splitter/index.vue';
import ContentItem from '@/components/ContentItem/index.vue';
import { useCategoryManagement } from './composables/useCategoryManagement';
import CategoryHeader from './components/CategoryHeader.vue';
import CategoryListView from './components/CategoryListView.vue';
import ContentCreateControl from './components/ContentCreateControl.vue';
import GitContributionMiniEntry from '@/plugins/git-sync/components/GitContributionMiniEntry.vue';
import { PromptDialog } from '@/components/UI';
import {
  addCategory,
  getCategories,
  getFragmentList,
  moveFragmentToCategory
} from '@/api/fragment';
import modal from '@/utils/modal';
import { parseTags } from '@/utils/fragment';
import { requestOpenFragmentCategoryMove } from '@/utils/fragmentCategoryMove';
import { setMarkdownFileOrder, getWorkspaceRoot } from '@/api/markdown';
import {
  orderDroppedFragment,
  type FragmentDropPosition
} from '@/utils/fragmentDragDrop';
import { useConfigQuickSearch } from '@/composables/useConfigQuickSearch';
import { getConfigTabLabelKey } from '@/plugins/navigation';
import ChevronRight from '~icons/lucide/chevron-right';
import Search from '~icons/lucide/search';

const store = useConfigurationStore();
const layoutStore = useLayoutStore();
const route = useRoute();
const router = useRouter();
const isSettingsRoute = computed(() => route.name === 'Settings');
type SidebarMode = 'folders' | 'all' | 'uncategorized' | 'tags' | 'trash';
const sidebarMode = ref<SidebarMode>('folders');
provide('categorySidebarMode', sidebarMode);
const expandedTags = ref(new Set<string>());
provide('categoryExpandedTags', expandedTags);
const tagNames = computed(
  () => new Set(store.contents.flatMap((item) => parseTags(item.tags) ?? []))
);
const hasExpandedTags = computed(() =>
  [...expandedTags.value].some((tag) => tagNames.value.has(tag))
);
function toggleTags(): void {
  expandedTags.value = hasExpandedTags.value
    ? new Set()
    : new Set(tagNames.value);
}
const sidebarResults = shallowRef<HTMLElement | null>(null);
provide('categorySidebarTarget', sidebarResults);
const sidebarViewLabel = computed(() => {
  const labels = {
    all: 'nav.allSnippets',
    uncategorized: 'nav.uncategorized',
    tags: 'tags.allTags',
    trash: 'nav.recentlyDeleted'
  } as const;
  return sidebarMode.value === 'folders'
    ? t('category.folders')
    : t(labels[sidebarMode.value]);
});
watch(
  [() => route.query.view, () => route.params.cid],
  ([view, cid]) => {
    if (view === 'trash' || view === 'tags') sidebarMode.value = view;
    else if (cid === '0') sidebarMode.value = 'uncategorized';
    else if (
      cid ||
      sidebarMode.value === 'trash' ||
      sidebarMode.value === 'tags'
    )
      sidebarMode.value = 'folders';
  },
  { immediate: true }
);
const { t } = useI18n();
const { open: openConfigQuickSearch, contentRevealRequest } =
  useConfigQuickSearch();
const activeContentReveal = computed(() =>
  contentRevealRequest.value?.path === route.path
    ? contentRevealRequest.value
    : undefined
);
watch(
  contentRevealRequest,
  (request) => {
    if (request?.path !== route.path) return;
    sidebarMode.value = route.params.cid === '0' ? 'uncategorized' : 'folders';
  },
  { immediate: true }
);
const canQuickSearch = computed(
  () => getConfigTabLabelKey(route.path) === 'nav.workspace'
);
const recentDocuments = ref<ContentType[]>([]);
const selectedContentId = computed(() =>
  route.params.id ? String(route.params.id).replace(/\\/g, '/') : ''
);
const lastOpenedFolder = ref<{ id: string; contentId: string } | null>(null);
watch(
  [selectedContentId, () => route.params.cid],
  ([contentId, cid]) => {
    if (contentId && cid && cid !== '0') {
      lastOpenedFolder.value = { id: String(cid), contentId };
    }
  },
  { immediate: true }
);
const selectedContentCategoryId = computed(() => {
  const content = store.contents.find(
    (item) => String(item.id).replace(/\\/g, '/') === selectedContentId.value
  );
  if (content?.category_id && Number(content.category_id) > 0) {
    return content.category_id;
  }
  const folderPath = `/${selectedContentId.value
    .slice(0, selectedContentId.value.lastIndexOf('/') + 1)
    .replace(/^\/+/, '')}`.toLowerCase();
  const pathCategory = store.categories
    .filter((category) =>
      folderPath.includes(
        `/${category.name.replace(/\\/g, '/').toLowerCase()}/`
      )
    )
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (pathCategory) return pathCategory.id;
  return lastOpenedFolder.value?.contentId === selectedContentId.value
    ? lastOpenedFolder.value.id
    : undefined;
});
const loadRecentDocuments = async () => {
  try {
    const files = await getFragmentList();
    recentDocuments.value = files
      .sort((a, b) =>
        String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))
      )
      .slice(0, 5);
  } catch {
    recentDocuments.value = [];
  }
};
const dispatchContentAction = (
  action: string,
  content: ContentType,
  targetType?: 'code' | 'note'
): void => {
  window.dispatchEvent(
    new CustomEvent('sidebar-content-action', {
      detail: { action, content, targetType }
    })
  );
};
const creationFolderName = computed(() => {
  const category = store.categories.find(
    (item) => String(item.id) === String(route.params.cid)
  );
  return sidebarMode.value === 'folders' && category
    ? category.name
    : t('nav.uncategorized');
});
const contentSuffix = () =>
  route.params.id
    ? `/content/${encodeURIComponent(String(route.params.id))}`
    : '';
const selectFolder = (category: CategoryType) => {
  sidebarMode.value = 'folders';
  void router.replace(
    `/config/category/contentList/${category.id}${contentSuffix()}`
  );
};
const createContent = (type: 'note' | 'code', categoryId?: string | number) => {
  const cid =
    categoryId ??
    (sidebarMode.value === 'folders' || sidebarMode.value === 'uncategorized'
      ? route.params.cid
      : undefined);
  void router.replace({
    path: route.path,
    query: { ...route.query, create: type, createIn: String(cid ?? '') }
  });
};
const showFolders = () => {
  sidebarMode.value = 'folders';
  if (route.query.view === 'trash' || route.query.view === 'tags') {
    const query = { ...route.query };
    delete query.view;
    void router.replace({ path: route.path, query });
  }
};

defineOptions({
  name: 'Category'
});

// 使用分类管理 Composable
const {
  categories,
  categorySort,
  loadCategories,
  handleSort,
  savingOrder,
  swapFolders
} = useCategoryManagement();

const expandedIds = ref(new Set<string>());
const hasExpandedFolders = computed(() =>
  categories.value.some((folder) => expandedIds.value.has(String(folder.id)))
);
function setFolderExpanded(id: string, expanded: boolean): void {
  if (expanded) expandedIds.value.add(id);
  else expandedIds.value.delete(id);
}
function toggleFolders(): void {
  expandedIds.value = hasExpandedFolders.value
    ? new Set()
    : new Set(categories.value.map((folder) => String(folder.id)));
}
watch(
  () => categories.value[0]?.workspaceRoot,
  () => expandedIds.value.clear()
);
watch(categories, (folders) => {
  const visible = new Set(folders.map((folder) => String(folder.id)));
  for (const id of expandedIds.value)
    if (!visible.has(id)) expandedIds.value.delete(id);
});

const showAddCategoryDialog = ref(false);
const browseRef = ref<HTMLElement | null>(null);
const newCategoryName = ref('');

const recentSection = ref<HTMLDetailsElement | null>(null);
const recentContent = ref<HTMLElement | null>(null);
const recentDocumentsExpanded = ref(true);
const recentDocumentsStuck = ref(false);
let recentDocumentsFrame: number | null = null;
let collapsingRecentDocuments = false;
let lastBrowseTop = 0;
let scrollingDown = false;

watch(browseRef, () => {
  lastBrowseTop = 0;
  scrollingDown = false;
});

watch(recentSection, (details) => {
  if (recentDocumentsFrame !== null) cancelAnimationFrame(recentDocumentsFrame);
  recentDocumentsFrame = null;
  collapsingRecentDocuments = false;
  recentDocumentsExpanded.value = details?.open ?? true;
  recentDocumentsStuck.value = false;
  void nextTick(updateRecentDocumentsSticky);
});

function remainingScroll(scroller: HTMLElement): number {
  return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
}

function updateRecentDocumentsSticky(): void {
  const scroller = browseRef.value;
  const heading = recentSection.value?.querySelector('summary');
  if (!scroller || !heading) {
    recentDocumentsStuck.value = false;
    return;
  }

  const atScrollerBottom =
    Math.abs(
      heading.getBoundingClientRect().bottom -
        scroller.getBoundingClientRect().bottom
    ) <= 1;
  recentDocumentsStuck.value =
    atScrollerBottom && remainingScroll(scroller) > 1;
}

function shouldReduceMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cancelRecentDocumentsFrame(): void {
  if (recentDocumentsFrame !== null) cancelAnimationFrame(recentDocumentsFrame);
  recentDocumentsFrame = null;
}

function finishRecentDocumentsCollapse(details: HTMLDetailsElement): void {
  if (!collapsingRecentDocuments) return;
  collapsingRecentDocuments = false;
  details.open = false;
  updateRecentDocumentsSticky();
}

function collapseRecentDocuments(
  scroller: HTMLElement,
  details: HTMLDetailsElement
): void {
  const content = recentContent.value;
  cancelRecentDocumentsFrame();
  recentDocumentsExpanded.value = false;
  collapsingRecentDocuments = true;

  if (!content || shouldReduceMotion()) {
    finishRecentDocumentsCollapse(details);
    return;
  }

  // 先滚动到内容折叠后的底部，scrollend 后再关闭 details，避免位置跳变。
  const top = Math.max(
    0,
    scroller.scrollHeight - scroller.clientHeight - content.offsetHeight
  );
  if (scroller.scrollTop - top <= 1) {
    finishRecentDocumentsCollapse(details);
    return;
  }
  scroller.scrollTo({ top, behavior: 'smooth' });
}

function revealRecentDocuments(
  scroller: HTMLElement,
  details: HTMLDetailsElement
): void {
  cancelRecentDocumentsFrame();
  collapsingRecentDocuments = false;
  recentDocumentsExpanded.value = true;
  details.open = true;

  // 等 open 更新布局后再读取完整高度，保持与首次展示一致的滚动动画。
  recentDocumentsFrame = requestAnimationFrame(() => {
    recentDocumentsFrame = null;
    if (
      browseRef.value !== scroller ||
      recentSection.value !== details ||
      !recentDocumentsExpanded.value
    )
      return;
    updateRecentDocumentsSticky();
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: shouldReduceMotion() ? 'instant' : 'smooth'
    });
  });
}

function handleRecentDocumentsClick(event: MouseEvent): void {
  const scroller = browseRef.value;
  const details = recentSection.value;
  if (!scroller || !details) return;
  event.preventDefault();
  if (recentDocumentsExpanded.value && remainingScroll(scroller) <= 1) {
    collapseRecentDocuments(scroller, details);
    return;
  }
  revealRecentDocuments(scroller, details);
}

function trackBrowseScroll(event: Event): void {
  const top = (event.currentTarget as HTMLElement).scrollTop;
  scrollingDown = top > lastBrowseTop;
  lastBrowseTop = top;
  updateRecentDocumentsSticky();
}

function handleBrowseScrollEnd(): void {
  const details = recentSection.value;
  if (collapsingRecentDocuments && details) {
    finishRecentDocumentsCollapse(details);
    return;
  }
  settleBrowseScroll();
}

function settleBrowseScroll(): void {
  const scroller = browseRef.value;
  const details = recentSection.value;
  const heading = details?.querySelector('summary');
  if (!scrollingDown || !scroller || !details || !heading) return;

  const remaining = remainingScroll(scroller);
  if (recentDocumentsExpanded.value) {
    // 第一条文档露出后再补齐滚动，矮窗口最多自动移动半屏。
    const visible =
      scroller.getBoundingClientRect().bottom -
      heading.getBoundingClientRect().bottom;
    if (
      remaining <= 1 ||
      remaining > scroller.clientHeight / 2 ||
      visible < heading.offsetHeight / 2
    )
      return;
  } else if (remaining > heading.offsetHeight) return;
  revealRecentDocuments(scroller, details);
}

function handleBrowseWheel(event: WheelEvent): void {
  // 在底部折叠后继续向下滚，滚动位置不变，浏览器不会再触发 scroll。
  const scroller = browseRef.value;
  const details = recentSection.value;
  if (
    event.deltaY > 0 &&
    scroller &&
    details &&
    !recentDocumentsExpanded.value &&
    (collapsingRecentDocuments || remainingScroll(scroller) <= 1)
  )
    revealRecentDocuments(scroller, details);
}

const openAddCategoryDialog = () => {
  newCategoryName.value = '';
  showAddCategoryDialog.value = true;
};

const invalidCategoryChars = /[\\/:*?"<>|]/;

const validateCategoryName = (value: string) => {
  if (!value.trim()) {
    return { valid: false, message: t('category.emptyName') };
  }
  if (invalidCategoryChars.test(value)) {
    return { valid: false, message: t('category.invalidNameChars') };
  }
  if (
    store.categories.some(
      (c) => c.name.toLowerCase() === value.trim().toLowerCase()
    )
  ) {
    return { valid: false, message: t('category.duplicateName') };
  }
  return { valid: true };
};

const handleConfirmAddCategory = async (value: string) => {
  const name = value.trim();

  try {
    await addCategory(name);
    store.categories = await getCategories(store.categorySort);
    showAddCategoryDialog.value = false;
    await nextTick();
    browseRef.value?.scrollTo({ top: 0 });
    modal.success(t('category.createSuccess'));
  } catch (error) {
    console.error('[Category] 创建分类失败:', error);
    modal.error(t('category.createFailed'));
  }
};

const contentBusy = ref(false);
const handleMoveContent = async (
  content: ContentType,
  categoryId: string | number,
  position?: FragmentDropPosition
): Promise<void> => {
  if (contentBusy.value) return;
  contentBusy.value = true;
  let movedToFolder = false;
  try {
    if (position && (await getWorkspaceRoot()) !== position.workspaceRoot)
      throw new Error('Workspace changed');
    const sameFolder = String(content.category_id) === String(categoryId);
    if (sameFolder && position) {
      await setMarkdownFileOrder(
        position.workspaceRoot,
        categoryId,
        orderDroppedFragment(
          position.paths,
          String(content.id),
          position.targetId,
          position.swap,
          position.after
        )
      );
      modal.success(t('contentItem.orderSuccess'));
      return;
    }
    const moved =
      (await requestOpenFragmentCategoryMove(content.id, categoryId)) ??
      (await moveFragmentToCategory(content.id, categoryId));
    movedToFolder = true;
    const sourceId = String(content.id).replace(/\\/g, '/');
    const index = store.contents.findIndex(
      (item) => String(item.id).replace(/\\/g, '/') === sourceId
    );

    if (index !== -1) {
      store.contents[index] = {
        ...store.contents[index],
        ...moved
      };
    }

    if (position) {
      await setMarkdownFileOrder(
        position.workspaceRoot,
        categoryId,
        orderDroppedFragment(
          position.paths,
          String(moved.id),
          position.targetId,
          false,
          position.after
        )
      );
    }
    modal.success(t('contentItem.changeCategorySuccess'));
  } catch (error) {
    console.error('[Category] 拖拽修改分类失败:', error);
    modal.error(
      t(
        movedToFolder
          ? 'contentItem.moveOrderFailed'
          : position
            ? 'contentItem.orderFailed'
            : 'contentItem.changeCategoryFailed'
      )
    );
  } finally {
    contentBusy.value = false;
    window.dispatchEvent(
      new CustomEvent('refresh-data', {
        detail: { source: 'fragment-category-move' }
      })
    );
  }
};

// 监听数据刷新事件（Git Pull 完成后的无感刷新）
const handleRefreshData = (event: Event) => {
  const customEvent = event as CustomEvent;
  console.log('[Category] 收到数据刷新事件:', customEvent.detail);
  loadCategories(true);
  void loadRecentDocuments();
};

// 监听目录变更事件（外部编辑器创建/删除/重命名文件夹）
const handleDirsChanged = (event: Event) => {
  const customEvent = event as CustomEvent<{
    source: string;
    created: string[];
    deleted: string[];
    renamed: Array<{ from: string; to: string }>;
  }>;
  const { created = [], deleted = [], renamed } = customEvent.detail;
  console.log(
    `[Category] dirs-changed-batch: +${created.length} -${deleted.length} r${renamed?.length ?? 0}，重新加载分类列表`
  );
  loadCategories(true);
};

// 初始化加载数据
onMounted(async () => {
  await loadCategories();
  await loadRecentDocuments();

  window.addEventListener('refresh-data', handleRefreshData);
  window.addEventListener('refresh-categories', handleDirsChanged);
  window.addEventListener('resize', updateRecentDocumentsSticky);
});

// 清理事件监听器
onUnmounted(() => {
  cancelRecentDocumentsFrame();
  window.removeEventListener('refresh-data', handleRefreshData);
  window.removeEventListener('refresh-categories', handleDirsChanged);
  window.removeEventListener('resize', updateRecentDocumentsSticky);
});

// 监听路由变化，清除编辑状态
watch(
  () => route.params.id,
  (newId) => {
    if (newId) {
      store.editCategoryId = '';
    }
  },
  { immediate: true }
);
</script>

<style scoped lang="scss">
.category-container {
  @apply w-full h-full overflow-hidden;

  .category-page {
    @apply relative h-full bg-panel text-ui overflow-hidden flex;

    --categories-panel-bg: var(--workspace-nav-bg);
    --categories-panel-bg-hover: var(--workspace-nav-selected);
    --categories-bg-tab-active: var(--workspace-nav-selected);
    --categories-text-color: var(--workspace-nav-heading);
    --categories-info-text-color: var(--workspace-nav-muted);
    --categories-border-color: var(--workspace-nav-border);
    --search-result-active: var(--workspace-nav-selected);
    --search-result-accent: var(--workspace-nav-accent);

    color: var(--workspace-nav-text);
  }

  .category-page__content {
    @apply flex-1 flex flex-col overflow-hidden min-w-0;
  }

  .content-page {
    @apply h-full overflow-hidden min-w-0;

    // Document typography is shared with AI replies through Markdown tokens.
    font-family: var(--app-document-font-family);
    font-size: var(--markdown-body-size);
  }
}

.recent-documents__summary--stuck {
  background-color: transparent;

  &::before {
    @apply pointer-events-none absolute inset-x-0 bottom-0 -top-5 -z-10 content-[''];

    background-color: color-mix(
      in srgb,
      var(--workspace-nav-bg) 48%,
      transparent
    );
    backdrop-filter: blur(16px) saturate(1.15);
    mask-image: linear-gradient(to bottom, transparent, #000 20px);
  }
}
</style>
