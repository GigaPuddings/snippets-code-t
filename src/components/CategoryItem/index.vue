<template>
  <main class="category-item">
    <div class="category-item-title mb-ui-row-gap">
      <el-input
        v-if="isEdit"
        class="category-item-input"
        ref="inputRef"
        :model-value="editingName"
        @update:model-value="editingName = $event"
        autoFocus
        @keyup.enter="handleEditCategory"
        @keyup.esc="handleCancelEdit"
        @blur="handleEditCategory"
      />
      <ContextMenu v-else :menu="menu" @select="handleContextMenu">
        <div
          class="link ui-menu-item justify-between px-3 truncate"
          role="button"
          tabindex="0"
          :aria-expanded="expanded"
          :data-folder-id="String(category.id)"
          :draggable="Number(category.id) > 0"
          :class="{
            active: isActive,
            'is-drop-target': isDropTarget || folderDropTarget,
            'is-invalid-drop-target': isInvalidDropTarget
          }"
          @click="handleClick"
          @keydown.enter.prevent="handleClick"
          @keydown.space.prevent="handleClick"
          @dragenter.prevent="handleDragEnter"
          @dragover.prevent="handleDragOver"
          @dragleave="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <div class="category-label">
            <Right
              class="category-chevron"
              width="10"
              height="10"
              :class="{ 'rotate-90 !opacity-100': expanded }"
            />
            <span class="category-folder-icon">
              <component
                :is="expanded ? FolderOpen : FolderClose"
                width="16"
                height="16"
              />
            </span>
            <div class="truncate">{{ category.name }}</div>
          </div>
          <span v-if="isDropTarget" class="drop-action">
            <span class="drop-action-dot"></span>
            {{ $t('contentItem.dropToMove') }}
          </span>
          <span v-else-if="isInvalidDropTarget" class="drop-action is-muted">
            {{ $t('contentItem.currentCategory') }}
          </span>
        </div>
      </ContextMenu>
    </div>

    <div
      v-if="expanded"
      ref="contentRows"
      class="ml-5 flex min-h-6 flex-col gap-ui-row-gap pl-1"
      role="group"
      :aria-label="category.name"
      @dragover="contentDrop.dragOver"
      @dragleave="contentDrop.dragLeave"
      @drop="contentDrop.drop"
    >
      <div
        v-if="loadingContents && !folderContents.length"
        class="px-2 py-1 text-xs text-content"
      >
        {{ t('common.loading') }}
      </div>
      <div
        v-else-if="!folderContents.length"
        data-empty-drop-target
        class="rounded-ui px-2 py-1 text-xs text-content"
        :class="{
          'ring-1 ring-inset ring-[color:var(--el-color-primary)]':
            contentDrop.target.value?.placement === 'empty'
        }"
      >
        {{ t('category.noContent') }}
      </div>
      <div
        v-for="content in folderContents"
        :key="String(content.id)"
        :data-content-id="String(content.id)"
        class="folder-content-row relative rounded-ui"
        :class="{
          'before:pointer-events-none before:absolute before:inset-0 before:z-10 before:rounded-ui before:ring-1 before:ring-inset before:ring-[color:var(--el-color-primary)]':
            contentDrop.target.value?.id === String(content.id) &&
            contentDrop.target.value.placement === 'swap',
          'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:border-t-2 before:border-[color:var(--el-color-primary)]':
            contentDrop.target.value?.id === String(content.id) &&
            contentDrop.target.value.placement === 'before',
          'after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:z-10 after:border-b-2 after:border-[color:var(--el-color-primary)]':
            contentDrop.target.value?.id === String(content.id) &&
            contentDrop.target.value.placement === 'after'
        }"
      >
        <ContentItem
          :content="content"
          :category-id="category.id"
          @delete="dispatchContentAction('delete', content)"
          @change-category="dispatchContentAction('change-category', content)"
          @convert-type="
            (_, targetType) =>
              dispatchContentAction('convert-type', content, targetType)
          "
        />
      </div>
    </div>

    <!-- 删除确认对话框 -->
    <ConfirmDialog
      v-model="showDeleteDialog"
      :title="$t('common.warning')"
      :confirm-text="$t('common.confirm')"
      :cancel-text="$t('common.cancel')"
      type="danger"
      @confirm="confirmDelete"
    >
      <div>{{ $t('category.deleteConfirm', { name: category.name }) }}</div>
    </ConfirmDialog>
  </main>
</template>

<script setup lang="ts">
import FolderClose from '~icons/lucide/folder';
import FolderOpen from '~icons/lucide/folder-open';
import Right from '~icons/lucide/chevron-right';
import Notebook from '~icons/lucide/notebook';
import FileCodeOne from '~icons/lucide/file-code';
import EditTwo from '~icons/lucide/square-pen';
import DeleteFour from '~icons/lucide/trash-2';
import ContentItem from '@/components/ContentItem/index.vue';
import { useContentOrderDrop } from './useContentOrderDrop';
import type { FragmentDropPosition } from '@/utils/fragmentDragDrop';
import { useConfigurationStore } from '@/store';
import { useI18n } from 'vue-i18n';
import {
  editCategory,
  deleteCategory,
  getCategories,
  getFragmentList
} from '@/api/fragment';
import { useRouter, useRoute } from 'vue-router';
import modal from '@/utils/modal';
import { getConfigContentPath } from '@/utils/config-navigation';
import { ConfirmDialog } from '@/components/UI';
import {
  FRAGMENT_DRAG_MIME,
  getActiveFragmentDrag,
  hasFragmentDragType,
  parseFragmentDragPayload
} from '@/utils/fragmentDragDrop';

const { t } = useI18n();
const props = defineProps<{
  category: CategoryType;
  revealActiveContent?: boolean;
  revealRequest?: { path: string };
  folderDropTarget?: boolean;
  contentBusy?: boolean;
}>();
const store = useConfigurationStore();
const inputRef = ref<any>(null);
const router = useRouter();
const route = useRoute();
const showDeleteDialog = ref(false);
const editingName = ref(''); // 编辑时的临时名称
const originalName = ref(''); // 原始名称
const dragDepth = ref(0);
const isDropTarget = ref(false);
const isInvalidDropTarget = ref(false);
const expanded = defineModel<boolean>('expanded', { required: true });
const contentRows = ref<HTMLElement | null>(null);
const loadingContents = ref(false);
const folderContents = ref<ContentType[]>([]);
let loadVersion = 0;

const loadFolderContents = async () => {
  const version = ++loadVersion;
  loadingContents.value = true;
  try {
    const contents = await getFragmentList(props.category.id);
    if (version === loadVersion) folderContents.value = contents;
  } catch (error) {
    console.error('Failed to load folder contents', error);
  } finally {
    if (version === loadVersion) loadingContents.value = false;
  }
};

const dispatchContentAction = (
  action: string,
  content: ContentType,
  targetType?: 'code' | 'note'
) =>
  window.dispatchEvent(
    new CustomEvent('sidebar-content-action', {
      detail: { action, content, targetType }
    })
  );

const refreshFolderContents = () => {
  if (expanded.value) void loadFolderContents();
};
watch(expanded, refreshFolderContents, { immediate: true });
onMounted(() => window.addEventListener('refresh-data', refreshFolderContents));
onUnmounted(() =>
  window.removeEventListener('refresh-data', refreshFolderContents)
);

const emit = defineEmits<{
  (
    e: 'move-content',
    content: ContentType,
    categoryId: string | number,
    position?: FragmentDropPosition
  ): void;
  (e: 'select-category', category: CategoryType): void;
  (e: 'reveal-content', row: HTMLElement): void;
  (
    e: 'create-content',
    type: 'note' | 'code',
    categoryId: string | number
  ): void;
}>();

const contentDrop = useContentOrderDrop(
  () => props.category,
  folderContents,
  () => !expanded.value || Boolean(props.contentBusy) || loadingContents.value,
  (content, categoryId, position) =>
    emit('move-content', content, categoryId, position)
);

defineOptions({
  name: 'CategoryItem'
});

const invalidCategoryChars = /[\\/:*?"<>|]/;

const formatCategoryName = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/( |^)[a-z]/g, (L) => L.toUpperCase());

const validateCategoryName = (value: string) => {
  const name = value.trim();

  if (!name) {
    return { valid: false, message: t('category.emptyName') };
  }

  if (invalidCategoryChars.test(name)) {
    return { valid: false, message: t('category.invalidNameChars') };
  }

  const currentId = String(props.category.id);
  if (
    store.categories.some(
      (c) =>
        String(c.id) !== currentId &&
        c.name.toLowerCase() === name.toLowerCase()
    )
  ) {
    return { valid: false, message: t('category.duplicateName') };
  }

  return { valid: true, message: '' };
};

const menu = computed(() => [
  { label: t('nav.newNote'), icon: Notebook, type: 'note' },
  { label: t('fragmentType.newSnippet'), icon: FileCodeOne, type: 'code' },
  { label: t('common.edit'), icon: EditTwo, type: 'edit' },
  { label: t('common.delete'), icon: DeleteFour, type: 'delete' }
]);

// 判断是否是编辑状态
const isEdit = computed(() => {
  const categoryIdStr = String(props.category.id);
  const isEditing = store.editCategoryId === categoryIdStr;
  return isEditing;
});

// 判断是否是当前激活的分类
const isActive = computed(() => {
  const active =
    !route.query.view && String(route.params.cid) === String(props.category.id);
  return active;
});

// 处理点击事件
const handleClick = () => {
  expanded.value = isActive.value ? !expanded.value : true;
  emit('select-category', props.category);
};

watch(
  [
    isActive,
    () => props.revealActiveContent,
    () => route.params.id,
    () => props.revealRequest
  ],
  ([active, reveal], previous) => {
    if ((reveal || (active && !previous?.[0])) && !expanded.value) {
      expanded.value = true;
    }
  },
  { immediate: true }
);

watch(
  [
    contentRows,
    folderContents,
    () => route.params.id,
    () => props.revealActiveContent,
    () => props.revealRequest
  ],
  () => {
    if (!props.revealActiveContent) return;
    const row = contentRows.value?.querySelector<HTMLElement>(
      '[aria-current="page"]'
    );
    if (row) emit('reveal-content', row);
  },
  { flush: 'post' }
);

const isFragmentDrag = (event: DragEvent): boolean => {
  const dataTransfer = event.dataTransfer;
  return Boolean(dataTransfer && hasFragmentDragType(dataTransfer.types));
};

const clearFolderDrop = (): void => {
  dragDepth.value = 0;
  isDropTarget.value = false;
  isInvalidDropTarget.value = false;
};
watch(getActiveFragmentDrag, clearFolderDrop, { flush: 'sync' });

const handleDragEnter = (event: DragEvent): void => {
  if (!isFragmentDrag(event)) return;
  dragDepth.value += 1;
  const activeDrag = getActiveFragmentDrag();
  isInvalidDropTarget.value =
    activeDrag?.categoryId !== undefined &&
    String(activeDrag.categoryId) === String(props.category.id);
  isDropTarget.value = !isInvalidDropTarget.value;
};

const handleDragOver = (event: DragEvent): void => {
  if (!isFragmentDrag(event) || !event.dataTransfer) return;
  event.dataTransfer.dropEffect = isInvalidDropTarget.value ? 'none' : 'move';
  isDropTarget.value = !isInvalidDropTarget.value;
};

const handleDragLeave = (): void => {
  dragDepth.value = Math.max(0, dragDepth.value - 1);
  if (dragDepth.value === 0) clearFolderDrop();
};

const handleDrop = (event: DragEvent): void => {
  clearFolderDrop();

  const rawPayload = event.dataTransfer?.getData(FRAGMENT_DRAG_MIME) || '';
  const payload = parseFragmentDragPayload(rawPayload);
  if (!payload || String(payload.categoryId) === String(props.category.id))
    return;

  emit(
    'move-content',
    {
      id: payload.id,
      title: payload.title,
      content: '',
      category_id: payload.categoryId
    },
    props.category.id
  );
};

// 监听是否处于编辑状态并选中文本
watch(
  isEdit,
  (newIsEdit) => {
    if (newIsEdit) {
      // 进入编辑状态时，保存原始名称并初始化编辑名称
      originalName.value = props.category.name;
      editingName.value = props.category.name;

      // 等待 DOM 更新后聚焦并全选
      nextTick(() => {
        if (inputRef.value) {
          const input = inputRef.value;
          input.focus();

          // 全选文本
          if (input.$el && input.$el.querySelector) {
            const nativeInput = input.$el.querySelector('input');
            if (nativeInput) {
              nativeInput.select();
            }
          }
        }
      });
    }
  },
  { immediate: true }
); // 添加 immediate: true

// 处理取消编辑
const handleCancelEdit = () => {
  // 清空编辑状态
  store.editCategoryId = '';

  // 如果是新建分类（ID 为负数），删除临时分类
  const categoryIdNum = Number(props.category.id);
  if (categoryIdNum < 0) {
    const tempIndex = store.categories.findIndex(
      (c) => c.id === props.category.id
    );
    if (tempIndex !== -1) {
      store.categories.splice(tempIndex, 1);
    }
    // 返回到分类列表
    router.replace('/config/category/contentList');
  }
};

const handleEditCategory = async () => {
  if (!isEdit.value) return;
  const isNewCategory = Number(props.category.id) < 0;
  if (!isNewCategory && editingName.value.trim() === originalName.value) {
    store.editCategoryId = '';
    return;
  }

  // 格式化新名称
  const newName = formatCategoryName(editingName.value);
  const validation = validateCategoryName(newName);

  if (!validation.valid) {
    modal.error(validation.message);
    await nextTick();
    inputRef.value?.focus?.();
    return;
  }

  // 清空编辑状态
  store.editCategoryId = '';

  if (isNewCategory) {
    // 新建分类：调用后端创建文件夹

    try {
      const { addCategory } = await import('@/api/fragment');
      const realCategoryId = await addCategory(newName);

      // 从列表中删除临时分类
      const tempIndex = store.categories.findIndex(
        (c) => c.id === props.category.id
      );
      if (tempIndex !== -1) {
        store.categories.splice(tempIndex, 1);
      }

      // 重新获取分类列表
      store.categories = await getCategories(store.categorySort);

      // 导航到新分类
      await nextTick();
      router.replace(`/config/category/contentList/${realCategoryId}`);
    } catch (error) {
      console.error('[CategoryItem] 创建分类失败', error);
      // 失败时删除临时分类
      const tempIndex = store.categories.findIndex(
        (c) => c.id === props.category.id
      );
      if (tempIndex !== -1) {
        store.categories.splice(tempIndex, 1);
      }
      // 返回到分类列表
      router.replace('/config/category/contentList');
    }
    return;
  }

  // 编辑现有分类：检查名称是否变化
  if (originalName.value === newName) {
    return;
  }

  try {
    // 先调用后端 API
    await editCategory(props.category.id, newName);

    // 更新本地名称
    props.category.name = newName;
    modal.success(t('common.renameSuccess'));

    // 重新获取分类列表以更新缓存
    store.categories = await getCategories(store.categorySort);
    if (expanded.value) void loadFolderContents();

    // 检查当前显示的内容列表中是否有属于该分类的内容
    const hasContentsInCategory = store.contents.some(
      (content) => content.category_id === props.category.id
    );

    // 如果当前在该分类下，或者内容列表中有该分类的内容，重新加载内容列表
    if (
      route.params.cid === props.category.id.toString() ||
      hasContentsInCategory
    ) {
      const { getFragmentList } = await import('@/api/fragment');

      // 根据当前路由决定加载哪些内容
      const categoryId = route.params.cid
        ? Number(route.params.cid)
        : undefined;
      const result = await getFragmentList(categoryId, '');
      store.contents = result as ContentType[];

      // 如果当前在 content 页面，需要更新路由中的文件路径
      if (route.params.id) {
        const currentId = decodeURIComponent(route.params.id as string);

        // 检查文件路径中是否包含旧分类名称
        // 文件路径格式：D:\Program Files\snippets-code\旧分类名\文件名.md
        const oldCategoryPath = `\\${originalName.value}\\`;
        const newCategoryPath = `\\${newName}\\`;

        // 如果当前文件属于被重命名的分类
        if (currentId.includes(oldCategoryPath)) {
          const newId = currentId.replace(oldCategoryPath, newCategoryPath);

          await nextTick();
          await router.replace({
            path: getConfigContentPath(newId, props.category.id)
          });
        }
      }
    }
  } catch (error) {
    console.error('[CategoryItem] 编辑分类失败', error);
    // 失败时不修改名称
  }
};

// 菜单的点击事件
const handleContextMenu = async (item: any) => {
  if (item.type === 'note' || item.type === 'code') {
    expanded.value = true;
    emit('create-content', item.type, props.category.id);
  } else if (item.type === 'edit') {
    const categoryIdStr = String(props.category.id);
    store.editCategoryId = categoryIdStr;
  } else if (item.type === 'delete') {
    showDeleteDialog.value = true;
  }
};

const confirmDelete = async () => {
  try {
    await deleteCategory(props.category.id);
    modal.success(t('category.deleteSuccess'));
    store.categories = await getCategories(store.categorySort);
    router.replace(`/config/category/contentList`);
    showDeleteDialog.value = false;
  } catch (error) {
    console.error('Delete category failed:', error);
    modal.error(t('category.deleteFailed'));
  }
};
</script>

<style scoped lang="scss">
.folder-content-row :deep(.link) {
  @apply mb-0;
}

.link {
  transition:
    color 0.16s ease,
    background 0.16s ease,
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    opacity 0.16s ease,
    transform 0.16s ease;

  &.is-drop-target {
    color: var(--categories-text-color);
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--search-result-active) 94%, transparent),
      color-mix(
        in srgb,
        var(--search-result-active) 62%,
        var(--categories-panel-bg)
      )
    );

    /* 内描边始终绘制在滚动容器内，避免右边框被 overflow 裁切。 */
    border-color: transparent;
    box-shadow:
      inset 0 0 0 1px var(--el-color-primary),
      var(--fragment-drop-shadow);

    .category-folder-icon {
      color: var(--el-color-primary);
      background: color-mix(in srgb, var(--el-color-primary) 14%, transparent);
      transform: scale(1.08);
    }
  }

  &.is-invalid-drop-target {
    color: var(--categories-info-text-color);
    background: color-mix(
      in srgb,
      var(--categories-panel-bg-hover) 56%,
      transparent
    );
    border-color: color-mix(
      in srgb,
      var(--categories-border-color) 72%,
      transparent
    );
    opacity: 0.72;
  }
}

.category-label {
  @apply flex min-w-0 items-center gap-2;
}

.category-chevron {
  @apply absolute left-0.5 text-content opacity-0 transition-opacity;
}

.link:hover .category-chevron,
.link:focus-visible .category-chevron {
  @apply opacity-100;
}

.category-folder-icon {
  display: grid;
  flex: 0 0 16px;
  place-items: center;
  width: 16px;
  height: 20px;
  border-radius: 7px;
  transition:
    color 0.16s ease,
    background-color 0.16s ease,
    transform 0.16s ease;
}

.drop-action {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 5px;
  align-items: center;
  padding: 3px 7px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--search-card-bg) 82%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 25%, transparent);
  border-radius: 999px;
  animation: drop-action-enter 0.16s ease-out;

  &.is-muted {
    color: var(--categories-info-text-color);
    border-color: var(--categories-border-color);
  }
}

.drop-action-dot {
  width: 5px;
  height: 5px;
  background: currentcolor;
  border-radius: 50%;
  box-shadow: 0 0 0 3px color-mix(in srgb, currentcolor 13%, transparent);
}

@keyframes drop-action-enter {
  from {
    opacity: 0;
    transform: translateX(5px);
  }

  to {
    opacity: 1;
    transform: translateX(0);
  }
}

.active {
  svg {
    color: var(--search-result-accent);
  }
}

.category-item-input {
  @apply bg-panel border rounded-md h-[32px];
}
</style>
