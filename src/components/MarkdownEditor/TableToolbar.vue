<template>
  <div
    v-if="position"
    ref="host"
    class="md-table-toolbar absolute z-10 flex items-start justify-between"
    :class="{ 'popup-above': popupAbove }"
    :style="position"
    @mousedown="preserveFocus"
  >
    <div class="relative flex">
      <button
        type="button"
        :title="t('contextMenu.resizeTable')"
        :aria-label="t('contextMenu.resizeTable')"
        @click="
          grid = !grid;
          more = false;
        "
      >
        <UiTable2 />
      </button>
      <TableGridPicker
        v-if="grid"
        :rows="info.rows"
        :columns="info.columns"
        @select="resize"
        @close="grid = false"
      />
      <el-dropdown
        :teleported="false"
        trigger="click"
        @command="setAlignmentScope"
      >
        <button
          type="button"
          class="md-table-scope"
          :title="scopeTitle"
          :aria-label="scopeTitle"
        >
          <component
            :is="alignmentScope === 'table' ? UiTable : UiColumns3"
            aria-hidden="true"
          />
        </button>
        <template #dropdown>
          <el-dropdown-menu @mousedown.prevent>
            <el-dropdown-item command="column">
              {{ t('contextMenu.alignCurrentColumn') }}
            </el-dropdown-item>
            <el-dropdown-item command="table">
              {{ t('contextMenu.alignEntireTable') }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <button
        v-for="alignment in alignments"
        :key="alignment.value"
        type="button"
        :title="alignmentLabel(alignment.command)"
        :aria-label="alignmentLabel(alignment.command)"
        :aria-pressed="selectedAlignment === alignment.value"
        :class="{ active: selectedAlignment === alignment.value }"
        @click="
          run(
            alignmentScope === 'table'
              ? alignment.command.replace('align', 'alignTable')
              : alignment.command
          )
        "
      >
        <component :is="alignment.icon" />
      </button>
    </div>
    <div class="relative ml-auto flex">
      <button
        type="button"
        :title="t('contextMenu.moreTableActions')"
        :aria-label="t('contextMenu.moreTableActions')"
        @click="
          more = !more;
          grid = false;
        "
      >
        <UiEllipsisVertical />
      </button>
      <button
        type="button"
        :title="t('contextMenu.deleteTable')"
        :aria-label="t('contextMenu.deleteTable')"
        @click="run('deleteTable')"
      >
        <UiTrash2 />
      </button>
      <div
        v-if="more"
        class="table-actions-menu absolute right-0 top-8 w-52 rounded-md border border-panel bg-panel py-1 shadow-lg"
      >
        <button
          v-for="command in commands"
          :key="command"
          type="button"
          class="menu-action"
          @click="run(command)"
        >
          {{ t(`contextMenu.${command}`) }}
        </button>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import UiAlignLeft from '~icons/lucide/align-left';
import UiAlignCenter from '~icons/lucide/align-center';
import UiAlignRight from '~icons/lucide/align-right';
import UiTable2 from '~icons/lucide/table-2';
import UiEllipsisVertical from '~icons/lucide/ellipsis-vertical';
import UiTrash2 from '~icons/lucide/trash-2';
import UiColumns3 from '~icons/lucide/columns-3';
import UiTable from '~icons/lucide/table';
import TableGridPicker from './components/TableGridPicker.vue';
import type { EditorView } from '@codemirror/view';
const props = defineProps<{
  info: {
    from: number;
    rows: number;
    columns: number;
    alignment: string;
    tableAlignment: string | null;
  };
  view?: EditorView;
}>();
const emit = defineEmits<{
  command: [command: string];
  resize: [size: { rows: number; columns: number }];
}>();
const { t } = useI18n();
const host = ref<HTMLElement>();
const grid = ref(false),
  more = ref(false);
const alignmentScope = ref<'column' | 'table'>('column');
const scopeLabel = computed(() =>
  t(
    alignmentScope.value === 'table'
      ? 'contextMenu.alignEntireTable'
      : 'contextMenu.alignCurrentColumn'
  )
);
const scopeTitle = computed(() =>
  t('contextMenu.tableAlignmentAction', {
    scope: t('contextMenu.tableAlignmentScope'),
    alignment: scopeLabel.value
  })
);
const selectedAlignment = computed(() =>
  alignmentScope.value === 'table'
    ? props.info?.tableAlignment
    : props.info?.alignment
);
function setAlignmentScope(scope: 'column' | 'table') {
  alignmentScope.value = scope;
  grid.value = more.value = false;
}
function alignmentLabel(command: string) {
  return t('contextMenu.tableAlignmentAction', {
    scope: scopeLabel.value,
    alignment: t(`contextMenu.${command}`)
  });
}
const position = ref<{ left: string; top: string; width: string } | null>(null);
const popupAbove = ref(false);
const alignments = [
  { value: 'left', command: 'alignLeft', icon: markRaw(UiAlignLeft) },
  { value: 'center', command: 'alignCenter', icon: markRaw(UiAlignCenter) },
  { value: 'right', command: 'alignRight', icon: markRaw(UiAlignRight) }
];
const commands = [
  'addRowBefore',
  'addRowAfter',
  'deleteRow',
  'addColumnBefore',
  'addColumnAfter',
  'deleteColumn'
];
function run(command: string) {
  grid.value = more.value = false;
  emit('command', command);
}
function resize(size: { rows: number; columns: number }) {
  grid.value = false;
  emit('resize', size);
}
function preserveFocus(event: MouseEvent) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
}
function updatePosition() {
  const view = props.view;
  if (!view?.dom.isConnected) {
    position.value = null;
    return;
  }
  const table = view.contentDOM.querySelector<HTMLTableElement>(
    `.md-preview-table[data-source-from="${props.info.from}"] > table`
  );
  if (!table) {
    position.value = null;
    return;
  }
  const rect = table.getBoundingClientRect();
  const scroller = view.scrollDOM;
  const scrollRect = scroller.getBoundingClientRect();
  const viewportTop = scrollRect.top + scroller.clientTop;
  const viewportBottom = viewportTop + scroller.clientHeight;
  const viewportLeft = scrollRect.left + scroller.clientLeft;
  const right = viewportLeft + scroller.clientWidth;
  // Allow an anchor at the start of the document. Its position still moves
  // with the table when that document edge scrolls out of view.
  const top =
    Math.max(rect.top + scroller.scrollTop - 30, viewportTop) -
    scroller.scrollTop;
  if (
    top < viewportTop - 0.5 ||
    rect.top >= viewportBottom ||
    rect.right <= viewportLeft ||
    rect.left >= right ||
    !rect.width
  ) {
    position.value = null;
    return;
  }
  const editor = view.dom.getBoundingClientRect();
  const width = Math.min(rect.width, scroller.clientWidth);
  const left = Math.max(viewportLeft, Math.min(rect.left, right - width));
  const spaceBelow = viewportBottom - top - 32;
  popupAbove.value = spaceBelow < 230 && top - viewportTop > spaceBelow;
  position.value = {
    left: `${left - editor.left}px`,
    top: `${top - editor.top}px`,
    width: `${width}px`
  };
}
function outside(event: MouseEvent) {
  if (!host.value?.contains(event.target as Node))
    grid.value = more.value = false;
}
watch(
  () => props.info,
  () => {
    grid.value = more.value = false;
    updatePosition();
  },
  { flush: 'post' }
);
watch(
  () => props.view,
  (view, _, cleanup) => {
    updatePosition();
    if (!view) return;
    const observer = new ResizeObserver(updatePosition);
    observer.observe(view.dom);
    observer.observe(view.contentDOM);
    view.dom.addEventListener('scroll', updatePosition, true);
    cleanup(() => {
      observer.disconnect();
      view.dom.removeEventListener('scroll', updatePosition, true);
    });
  },
  { immediate: true, flush: 'post' }
);
watch(position, (current) => {
  if (!current) grid.value = more.value = false;
});
onMounted(() => document.addEventListener('mousedown', outside));
onBeforeUnmount(() => document.removeEventListener('mousedown', outside));
</script>
<style scoped lang="scss">
.md-table-toolbar {
  color: var(--editor-text);

  &.popup-above {
    .table-actions-menu,
    :deep(.table-grid-picker) {
      @apply bottom-8 top-auto;
    }

    :deep(.table-grid-picker::before) {
      @apply -bottom-1 top-auto rotate-[225deg];
    }
  }

  button:not(.menu-action) {
    @apply flex h-7 w-7 items-center justify-center rounded-sm border border-transparent bg-panel transition-colors;

    color: var(--editor-text-secondary);

    svg {
      @apply h-4 w-4;
    }

    &:hover,
    &.active {
      color: var(--el-color-primary);
      background: var(--panel-hover-bg);
      border-color: var(--panel-border);
    }
  }

  .menu-action {
    @apply block w-full border-0 bg-transparent px-4 py-2 text-left text-sm;

    &:hover {
      background: var(--panel-hover-bg);
    }
  }
}
</style>
