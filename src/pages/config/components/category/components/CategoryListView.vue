<template>
  <div
    v-if="categories.length > 0"
    ref="listRef"
    class="category-list"
    @dragstart="startFolderDrag"
    @dragover="overFolder"
    @dragleave="leaveFolder"
    @drop="dropFolder"
    @dragend="clearDrag"
  >
    <CategoryItem
      v-for="(item, index) in categories"
      :key="item.id"
      :category="item"
      :content-busy="contentBusy"
      :expanded="expandedIds.has(String(item.id))"
      :folder-drop-target="targetId === String(item.id)"
      @update:expanded="$emit('set-expanded', String(item.id), $event)"
      :reveal-active-content="
        Boolean(route.params.id) && index === activeCategoryIndex
      "
      :reveal-request="revealRequest"
      @reveal-content="revealRow"
      @move-content="
        (content, categoryId, position) =>
          $emit('move-content', content, categoryId, position)
      "
      @select-category="$emit('select-category', $event)"
      @create-content="
        $emit('create-content', { type: $event, categoryId: item.id })
      "
    />
  </div>
  <div v-else class="category-empty">
    <div class="category-empty-text">{{ $t('nav.noFolders') }}</div>
  </div>
</template>

<script setup lang="ts">
import CategoryItem from '@/components/CategoryItem/index.vue';
import type { FragmentDropPosition } from '@/utils/fragmentDragDrop';
import { useRoute } from 'vue-router';

/**
 * CategoryListView 组件 Props
 */
interface CategoryListViewProps {
  /** 分类列表 */
  categories: CategoryType[];
  activeCategoryId?: string | number;
  revealRequest?: { path: string };
  expandedIds: Set<string>;
  savingOrder: boolean;
  contentBusy?: boolean;
}

defineOptions({
  name: 'CategoryListView'
});

const props = defineProps<CategoryListViewProps>();
const emit = defineEmits<{
  (e: 'set-expanded', id: string, expanded: boolean): void;
  (e: 'swap-folders', from: string, to: string): void;
  (
    e: 'move-content',
    content: ContentType,
    categoryId: string | number,
    position?: FragmentDropPosition
  ): void;
  (e: 'select-category', category: CategoryType): void;
  (
    e: 'create-content',
    target: { type: 'note' | 'code'; categoryId: string | number }
  ): void;
}>();
const route = useRoute();
const listRef = ref<HTMLDivElement | null>(null);
const folderMime = 'application/x-snippets-code-sidebar-folder';
const sourceId = ref('');
const targetId = ref('');
const folderRow = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element
    ? target.closest<HTMLElement>('[data-folder-id]')
    : null;

function clearDrag(): void {
  sourceId.value = '';
  targetId.value = '';
}
function startFolderDrag(event: DragEvent): void {
  const row = folderRow(event.target);
  const id = row?.dataset.folderId;
  if (!id || !event.dataTransfer) return;
  if (props.savingOrder) {
    event.preventDefault();
    return;
  }
  sourceId.value = id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData(folderMime, id);
  event.dataTransfer.setData('text/plain', row.textContent?.trim() || id);
}
function overFolder(event: DragEvent): void {
  if (!sourceId.value || !event.dataTransfer) return;
  const id = folderRow(event.target)?.dataset.folderId;
  targetId.value = id && id !== sourceId.value ? id : '';
  if (targetId.value) event.preventDefault();
  event.dataTransfer.dropEffect = targetId.value ? 'move' : 'none';
}
function leaveFolder(event: DragEvent): void {
  if (folderRow(event.relatedTarget)?.dataset.folderId !== targetId.value)
    targetId.value = '';
}
function dropFolder(event: DragEvent): void {
  if (!sourceId.value) return;
  const from = sourceId.value;
  const to = folderRow(event.target)?.dataset.folderId;
  clearDrag();
  if (!to || from === to || event.dataTransfer?.getData(folderMime) !== from)
    return;
  event.preventDefault();
  emit('swap-folders', from, to);
}

const activeCategoryIndex = computed(() => {
  const cid = route.params.id
    ? (props.activeCategoryId ?? route.params.cid)
    : route.params.cid;
  const normalizedCid = Array.isArray(cid) ? cid[0] : cid;
  if (
    normalizedCid === undefined ||
    normalizedCid === null ||
    normalizedCid === ''
  )
    return -1;
  return props.categories.findIndex(
    (category) => String(category.id) === String(normalizedCid)
  );
});

function revealRow(row: HTMLElement): void {
  const list = listRef.value;
  const scroller = list?.closest<HTMLElement>('.category-page__browse');
  if (!scroller?.clientHeight || !list?.contains(row)) return;
  const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const bottomInset =
    parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0;
  const viewportBottom = viewportTop + scroller.clientHeight - bottomInset;
  const item = row.getBoundingClientRect();
  if (item.top < viewportTop) scroller.scrollTop += item.top - viewportTop;
  else if (item.bottom > viewportBottom)
    scroller.scrollTop += item.bottom - viewportBottom;
}

watch(
  [activeCategoryIndex, () => route.params.id, listRef],
  ([index, contentId, list]) => {
    if (contentId || index < 0) return;
    const row =
      list?.children[index]?.querySelector<HTMLElement>('[data-folder-id]');
    if (row) revealRow(row);
  },
  { immediate: true, flush: 'post' }
);
</script>

<style scoped lang="scss">
.category-list {
  @apply min-h-0;
}

.category-empty {
  @apply flex justify-center h-full mt-6;

  .category-empty-text {
    @apply opacity-90 text-content text-xs select-none;
  }
}
</style>
