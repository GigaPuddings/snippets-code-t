<template>
  <div ref="toolbarContainerRef" class="toolbar-container">
    <div
      class="toolbar-panel first-panel"
      role="toolbar"
      :aria-label="t('screenshot.commands')"
    >
      <div class="tool-section">
        <button
          class="tool-btn"
          :class="{ active: currentTool === ToolType.Select }"
          :aria-pressed="currentTool === ToolType.Select"
          :title="t('screenshot.select')"
          @click="onToolSelect(ToolType.Select)"
        >
          <MoveOne width="18" height="18" />
        </button>
        <button
          v-for="tool in annotationTools"
          :key="tool.type"
          class="tool-btn"
          :class="{ active: currentTool === tool.type }"
          :aria-pressed="currentTool === tool.type"
          :title="tool.hint ? `${tool.title}\n${tool.hint}` : tool.title"
          :aria-label="tool.title"
          :aria-description="tool.hint"
          :disabled="busy"
          @click="onToolSelect(tool.type)"
        >
          <component :is="tool.icon" width="18" height="18" />
        </button>
      </div>
      <div class="toolbar-divider"></div>
      <div class="tool-section">
        <button
          class="tool-btn"
          :disabled="busy"
          :title="t('screenshot.ocr')"
          @click="onToolSelect(ToolType.Ocr)"
        >
          <TextRecognition width="18" height="18" />
        </button>
        <button
          class="tool-btn"
          :class="{ active: showTranslateEngine }"
          :aria-pressed="showTranslateEngine"
          :disabled="busy"
          :title="t('screenshot.translate')"
          @click="onToolSelect(ToolType.Translate)"
        >
          <Translate width="18" height="18" />
        </button>
        <button
          class="tool-btn"
          :disabled="busy"
          :title="t('screenshot.pin')"
          @click="onToolSelect(ToolType.Pin)"
        >
          <Pushpin width="18" height="18" />
        </button>
      </div>
      <div class="toolbar-divider"></div>
      <div class="action-section">
        <button
          class="action-btn"
          :disabled="!canUndo"
          :title="t('screenshot.undo') + ' (' + modifier + '+Z)'"
          @click="onUndo"
        >
          <Return width="18" height="18" />
        </button>
        <button
          class="action-btn"
          :disabled="!canRedo"
          :title="t('screenshot.redo') + ' (' + modifier + '+Shift+Z)'"
          @click="onRedo"
        >
          <GoOn width="18" height="18" />
        </button>
        <button
          v-if="canDelete"
          class="action-btn"
          :title="t('screenshot.delete') + ' (Del)'"
          @click="onDelete"
        >
          <DeleteFour width="18" height="18" />
        </button>
      </div>
      <div class="toolbar-divider"></div>
      <div class="action-section">
        <button
          class="action-btn"
          :disabled="busy"
          :title="t('screenshot.saveOriginal') + ' (' + modifier + '+S)'"
          @click="emit('save', false)"
        >
          <Download width="18" height="18" />
        </button>
        <button
          class="action-btn"
          :disabled="busy"
          :title="t('screenshot.copyOriginal') + ' (Enter)'"
          @click="emit('confirm', false)"
        >
          <Copy width="18" height="18" />
        </button>
        <button
          class="action-btn"
          aria-haspopup="menu"
          :aria-expanded="menu"
          :disabled="busy"
          :title="t('screenshot.output')"
          @click="openMenu($event)"
          @keydown.down.prevent="openMenu($event)"
        >
          <ChevronDown width="15" height="15" />
        </button>
        <button
          class="action-btn"
          :title="t('screenshot.cancel') + ' (Esc)'"
          @click="onCancel"
        >
          <Close width="18" height="18" />
        </button>
      </div>
    </div>
    <ContextMenuSurface
      v-if="menu"
      ref="menuSurface"
      :style="menuPosition"
      @keydown="onMenuKey"
      @focusout="onMenuFocusOut"
    >
      <ContextMenuItem @click="output('copy', false)">
        <Copy />
        <span>{{ t('screenshot.copyOriginal') }}</span>
      </ContextMenuItem>
      <ContextMenuItem @click="output('save', false)">
        <Download />
        <span>{{ t('screenshot.saveOriginal') }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        :disabled="!canExportTranslation"
        @click="output('copy', true)"
      >
        <Copy />
        <span>{{ t('screenshot.copyTranslation') }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        :disabled="!canExportTranslation"
        @click="output('save', true)"
      >
        <Download />
        <span>{{ t('screenshot.saveTranslation') }}</span>
      </ContextMenuItem>
    </ContextMenuSurface>

    <!-- 第二个面板：样式设置区域 -->
    <div v-if="showStyleSettings" class="toolbar-panel second-panel">
      <div class="style-section">
        <div v-if="showSelectionCornerRadius" class="style-group opacity-group">
          <span class="style-label">{{ t('screenshot.cornerRadius') }}</span>
          <input
            class="opacity-slider"
            type="range"
            min="0"
            max="80"
            step="2"
            :value="currentSelectionCornerRadius"
            :style="{
              '--opacity-color': 'var(--el-color-primary)',
              '--opacity-progress': `${(currentSelectionCornerRadius / 80) * 100}%`
            }"
            :title="`${currentSelectionCornerRadius}px`"
            :aria-label="t('screenshot.cornerRadius')"
            @input="onSelectionCornerRadiusChange"
          />
          <span class="style-value">{{ currentSelectionCornerRadius }} px</span>
        </div>

        <!-- 线宽设置 -->
        <div v-if="showLineWidth" class="style-group">
          <span class="style-label">{{ t('screenshot.lineWidth') }}</span>
          <div class="line-width-selector">
            <button
              v-for="width in lineWidths"
              :key="width"
              @click="onLineWidthChange(width)"
              :class="['width-btn', { active: currentLineWidth === width }]"
              :title="`${width}px`"
              :aria-pressed="currentLineWidth === width"
            >
              <span
                class="line-preview"
                :style="{ height: `${width}px`, backgroundColor: currentColor }"
              ></span>
            </button>
          </div>
          <span class="style-value">{{ currentLineWidth }} px</span>
        </div>

        <div v-if="showLineWidth && showColors" class="style-divider"></div>

        <!-- 不透明度设置 -->
        <div v-if="showOpacity" class="style-group opacity-group">
          <span class="style-label">{{ t('screenshot.opacity') }}</span>
          <input
            class="opacity-slider"
            type="range"
            min="10"
            max="100"
            step="5"
            :value="Math.round(currentOpacity * 100)"
            :style="{
              '--opacity-color': currentColor,
              '--opacity-progress': `${Math.round(currentOpacity * 100)}%`
            }"
            :title="`${Math.round(currentOpacity * 100)}%`"
            :aria-label="t('screenshot.opacity')"
            @input="onOpacityChange"
          />
          <span class="style-value">
            {{ Math.round(currentOpacity * 100) }}%
          </span>
        </div>

        <div v-if="showOpacity && showColors" class="style-divider"></div>

        <!-- 颜色设置 -->
        <div v-if="showColors" class="style-group color-picker-group">
          <span class="style-label">{{ t('screenshot.color') }}</span>
          <div class="color-row">
            <button
              v-for="color in presetColors"
              :key="color"
              @click="selectColor(color)"
              :class="['color-btn', { active: currentColor === color }]"
              :title="color"
              :aria-pressed="currentColor === color"
            >
              <span
                class="color-swatch"
                :style="{ backgroundColor: color }"
              ></span>
            </button>

            <label
              class="color-btn custom-color-wrapper"
              :class="{ active: !presetColors.includes(currentColor) }"
              :title="t('screenshot.customColor')"
            >
              <span class="color-swatch custom-color-swatch" aria-hidden="true">
                <Platte width="13" height="13" />
              </span>
              <input
                type="color"
                @change="onCustomColorChange"
                :value="currentColor"
                class="color-input-hidden"
                :title="t('screenshot.customColor')"
                :aria-label="t('screenshot.customColor')"
              />
            </label>
          </div>
        </div>

        <!-- 文字大小设置 -->
        <div v-if="showTextSize" class="style-group">
          <span class="style-label">{{ t('screenshot.fontSize') }}</span>
          <div class="text-size-selector">
            <button
              v-for="size in textSizes"
              :key="size"
              @click="onTextSizeChange(size)"
              :class="['size-btn', { active: currentTextSize === size }]"
              :title="`${size}px`"
              :aria-pressed="currentTextSize === size"
            >
              <span
                class="size-text"
                :style="{ fontSize: `${Math.min(size, 18)}px` }"
              >
                A
              </span>
            </button>
          </div>
        </div>

        <!-- 马赛克大小设置 -->
        <div v-if="showMosaicSize" class="style-group">
          <span class="style-label">{{ t('screenshot.mosaicSize') }}</span>
          <div class="mosaic-size-selector">
            <button
              v-for="size in mosaicSizes"
              :key="size"
              @click="onMosaicSizeChange(size)"
              :class="['size-btn', { active: currentMosaicSize === size }]"
              :title="`${t('screenshot.brush')} ${size * 3}px`"
              :aria-pressed="currentMosaicSize === size"
            >
              <span
                class="mosaic-preview"
                :style="{
                  width: `${Math.min(size * 1.25, 18)}px`,
                  height: `${Math.min(size * 1.25, 18)}px`
                }"
              ></span>
            </button>
          </div>
          <span class="style-value">{{ currentMosaicSize * 3 }} px</span>
        </div>

        <div v-if="showMosaicSize" class="style-group">
          <button
            v-for="mode in maskModes"
            :key="mode"
            class="engine-btn label-btn"
            :class="{ active: currentMosaicMode === mode }"
            :aria-pressed="currentMosaicMode === mode"
            @click="emit('mosaic-mode-change', mode)"
          >
            {{ t('screenshot.' + mode) }}
          </button>
        </div>
        <template v-if="showTranslateEngine">
          <label class="style-group">
            <span class="style-label">{{ t('screenshot.engine') }}</span>
            <select :value="currentTranslateEngine" @change="changeEngine">
              <option
                v-for="engine in translateEngines"
                :key="engine.value"
                :value="engine.value"
              >
                {{ engine.label }} · {{ t('screenshot.' + engine.location) }}
              </option>
            </select>
          </label>
          <label class="style-group">
            <span class="style-label">{{ t('screenshot.target') }}</span>
            <select :value="targetPreference" @change="changeTarget">
              <option v-for="target in targets" :key="target" :value="target">
                {{
                  t('screenshot.' + (target === 'auto' ? 'autoTarget' : target))
                }}
              </option>
            </select>
          </label>
          <button
            class="engine-btn label-btn"
            :disabled="translationLoading"
            @click="emit('translate')"
          >
            {{ t('screenshot.translate') }}
          </button>
        </template>
      </div>
    </div>
    <slot></slot>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from 'vue';
import { ToolType } from '../core/types';
import MoveOne from '~icons/lucide/mouse-pointer-2';
import RectangleOne from '~icons/lucide/rectangle-horizontal';
import Round from '~icons/lucide/circle';
import Minus from '~icons/lucide/minus';
import ArrowRightUp from '~icons/lucide/arrow-up-right';
import Write from '~icons/lucide/pencil';
import Mosaic from '~icons/app/screenshot-mosaic';
import FontSize from '~icons/lucide/type';
import Return from '~icons/lucide/undo-2';
import GoOn from '~icons/lucide/redo-2';
import DeleteFour from '~icons/lucide/trash-2';
import Download from '~icons/lucide/download';
import Copy from '~icons/lucide/copy';
import ChevronDown from '~icons/lucide/chevron-down';
import ContextMenuSurface from '@/components/UI/ContextMenuSurface.vue';
import ContextMenuItem from '@/components/UI/ContextMenuItem.vue';
import { captureMessages } from './messages';
import type { ScreenshotTranslationTarget } from '../../../utils/translationLanguages';
import Close from '~icons/lucide/x';
import Platte from '~icons/lucide/palette';
import Pushpin from '~icons/lucide/pin';
import Translate from '~icons/lucide/languages';
import TextRecognition from '~icons/lucide/scan-text';
import ListNumbers from '~icons/lucide/list-ordered';

const toolbarContainerRef = ref<HTMLElement | null>(null);

import { useI18n } from 'vue-i18n';
const { t } = useI18n({
  useScope: 'local',
  messages: captureMessages,
  missingWarn: false,
  fallbackWarn: false
});
const modifier = navigator.platform.toLowerCase().includes('mac')
  ? '⌘'
  : 'Ctrl';
const targets = ['auto', 'zh', 'en', 'ja', 'ko'] as const;
const maskModes = ['pixelate', 'solid'] as const;

interface Props {
  currentTool: ToolType;
  busy: boolean;
  currentMosaicMode: 'solid' | 'pixelate';
  canExportTranslation: boolean;
  translationLoading: boolean;
  targetPreference: ScreenshotTranslationTarget;
  currentColor: string;
  currentLineWidth: number;
  currentOpacity: number;
  currentTextSize: number;
  currentMosaicSize: number;
  currentSelectionCornerRadius: number;
  canUndo: boolean;
  canRedo: boolean;
  canDelete: boolean;
  currentTranslateEngine?: 'google' | 'bing' | 'offline' | 'local-ai';
}

interface Emits {
  (e: 'tool-select', tool: ToolType): void;
  (e: 'color-change', color: string): void;
  (e: 'line-width-change', width: number): void;
  (e: 'opacity-change', opacity: number): void;
  (e: 'text-size-change', size: number): void;
  (e: 'mosaic-size-change', size: number): void;
  (e: 'selection-corner-radius-change', radius: number): void;
  (
    e: 'translate-engine-change',
    engine: 'google' | 'bing' | 'offline' | 'local-ai'
  ): void;
  (e: 'undo'): void;
  (e: 'redo'): void;
  (e: 'delete'): void;
  (e: 'save' | 'confirm', translated: boolean): void;
  (e: 'mosaic-mode-change', mode: 'pixelate' | 'solid'): void;
  (e: 'target-change', target: ScreenshotTranslationTarget): void;
  (e: 'translate'): void;
  (e: 'cancel'): void;
}

const props = withDefaults(defineProps<Props>(), {
  currentTranslateEngine: 'bing',
  currentSelectionCornerRadius: 0
});
const emit = defineEmits<Emits>();

// 工具配置
const annotationTools = computed(() => [
  {
    type: ToolType.Rectangle,
    icon: RectangleOne,
    title: t('screenshot.rectangle'),
    hint: t('screenshot.squareHint')
  },
  {
    type: ToolType.Ellipse,
    icon: Round,
    title: t('screenshot.ellipse'),
    hint: t('screenshot.circleHint')
  },
  {
    type: ToolType.Line,
    icon: Minus,
    title: t('screenshot.line'),
    hint: t('screenshot.angleHint')
  },
  {
    type: ToolType.Arrow,
    icon: ArrowRightUp,
    title: t('screenshot.arrow'),
    hint: t('screenshot.angleHint')
  },
  { type: ToolType.Pen, icon: Write, title: t('screenshot.pen') },
  {
    type: ToolType.Mosaic,
    icon: Mosaic,
    title: t('screenshot.mosaic'),
    hint: t('screenshot.maskHint')
  },
  {
    type: ToolType.Text,
    icon: FontSize,
    title: t('screenshot.text'),
    hint: t('screenshot.textHint')
  },
  {
    type: ToolType.Marker,
    icon: ListNumbers,
    title: t('screenshot.marker'),
    hint: t('screenshot.markerHint')
  },
  {
    type: ToolType.ColorPicker,
    icon: Platte,
    title: t('screenshot.colorPicker'),
    hint: t('screenshot.pickerHint')
  }
]);

const translateEngines = computed(
  () =>
    [
      { value: 'google', label: 'Google', location: 'online' },
      { value: 'bing', label: 'Bing', location: 'online' },
      {
        value: 'offline',
        label: t('translate.offlineTranslate'),
        location: 'local'
      },
      {
        value: 'local-ai',
        label: t('translate.localAiTranslate'),
        location: 'local'
      }
    ] as const
);
const changeEngine = (event: Event) => {
  const engine = translateEngines.value.find(
    (option) => option.value === (event.target as HTMLSelectElement).value
  );
  if (engine) emit('translate-engine-change', engine.value);
};
const changeTarget = (event: Event) => {
  const target = targets.find(
    (value) => value === (event.target as HTMLSelectElement).value
  );
  if (target) emit('target-change', target);
};

// 样式配置
const lineWidths = [2, 3, 5, 8];
const presetColors = [
  '#ff4444',
  '#f79009',
  '#fdb022',
  '#12b76a',
  '#06b6d4',
  '#2e90fa',
  '#7a5af8',
  '#d444f1',
  '#111827'
];
const textSizes = [12, 14, 16, 18, 20, 24];
const mosaicSizes = [8, 12, 16, 20];

// 是否显示样式设置
const showStyleSettings = computed(
  () =>
    ![ToolType.Ocr, ToolType.Pin, ToolType.ColorPicker].includes(
      props.currentTool
    )
);
const showSelectionCornerRadius = computed(
  () => props.currentTool === ToolType.Select
);

const showLineWidth = computed(() =>
  [
    ToolType.Rectangle,
    ToolType.Ellipse,
    ToolType.Line,
    ToolType.Arrow,
    ToolType.Pen
  ].includes(props.currentTool)
);

const showColors = computed(() =>
  [
    ToolType.Rectangle,
    ToolType.Ellipse,
    ToolType.Line,
    ToolType.Arrow,
    ToolType.Pen,
    ToolType.Text,
    ToolType.Marker
  ].includes(props.currentTool)
);

const showOpacity = computed(() =>
  [
    ToolType.Rectangle,
    ToolType.Ellipse,
    ToolType.Line,
    ToolType.Arrow,
    ToolType.Pen,
    ToolType.Mosaic,
    ToolType.Text,
    ToolType.Marker
  ].includes(props.currentTool)
);

const showTextSize = computed(
  () =>
    props.currentTool === ToolType.Text || props.currentTool === ToolType.Marker
);

const showMosaicSize = computed(() => props.currentTool === ToolType.Mosaic);

const showTranslateEngine = computed(
  () => props.currentTool === ToolType.Translate
);

// 事件处理函数
const onToolSelect = (tool: ToolType) => emit('tool-select', tool);
const onColorChange = (color: string) => emit('color-change', color);
const onLineWidthChange = (width: number) => emit('line-width-change', width);
const onOpacityChange = (event: Event) => {
  emit(
    'opacity-change',
    Number((event.target as HTMLInputElement).value) / 100
  );
};
const onTextSizeChange = (size: number) => emit('text-size-change', size);
const onMosaicSizeChange = (size: number) => emit('mosaic-size-change', size);
const onSelectionCornerRadiusChange = (event: Event) => {
  emit(
    'selection-corner-radius-change',
    Number((event.target as HTMLInputElement).value)
  );
};
const onUndo = () => emit('undo');
const onRedo = () => emit('redo');
const onDelete = () => emit('delete');
const onCancel = () => emit('cancel');

const selectColor = (color: string) => {
  onColorChange(color);
};

// 处理自定义颜色变化
const onCustomColorChange = (event: Event) => {
  const input = event.target as HTMLInputElement;
  if (input.value) {
    onColorChange(input.value);
    // 不关闭面板，用户可能想继续选择
  }
};

const getToolbarSize = () => {
  const rect = toolbarContainerRef.value?.getBoundingClientRect();
  return {
    width: rect?.width ?? 590,
    height: rect?.height ?? 50
  };
};

const menu = ref(false);
const menuSurface = ref<InstanceType<typeof ContextMenuSurface>>();
const menuPosition = ref({ left: '0px', top: '0px' });
let trigger: HTMLElement | null = null;
let observer: ResizeObserver | undefined;

function closeMenu(restoreFocus = false) {
  if (!menu.value) return false;
  menu.value = false;
  if (restoreFocus) trigger?.focus({ preventScroll: true });
  return true;
}
async function openMenu(event: Event) {
  if (menu.value) {
    closeMenu(true);
    return;
  }
  trigger = event.currentTarget as HTMLElement;
  menu.value = true;
  await nextTick();
  const element = menuSurface.value?.element;
  if (!element || !trigger) return;
  const anchor = trigger.getBoundingClientRect();
  const item = element.getBoundingClientRect();
  const top =
    anchor.bottom + item.height + 6 < window.innerHeight
      ? anchor.bottom + 4
      : anchor.top - item.height - 4;
  menuPosition.value = {
    left:
      Math.max(6, Math.min(anchor.left, window.innerWidth - item.width - 6)) +
      'px',
    top: Math.max(6, Math.min(top, window.innerHeight - item.height - 6)) + 'px'
  };
  (
    element.querySelector<HTMLElement>('.is-active') ||
    element.querySelector<HTMLElement>('button:enabled')
  )?.focus({ preventScroll: true });
}
function output(action: 'copy' | 'save', translated: boolean) {
  closeMenu(true);
  emit(action === 'copy' ? 'confirm' : 'save', translated);
}
function onOutsidePointer(event: PointerEvent) {
  const target = event.target as Node;
  if (
    !trigger?.contains(target) &&
    !menuSurface.value?.element?.contains(target)
  )
    closeMenu();
}
function onMenuFocusOut(event: FocusEvent) {
  const next = event.relatedTarget as Node | null;
  if (
    next &&
    !menuSurface.value?.element?.contains(next) &&
    !trigger?.contains(next)
  )
    closeMenu();
}
function onMenuKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
    return;
  }
  const items = Array.from(
    menuSurface.value?.element?.querySelectorAll<HTMLButtonElement>(
      'button:enabled'
    ) || []
  );
  const index = items.indexOf(document.activeElement as HTMLButtonElement);
  if (
    !items.length ||
    !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
  )
    return;
  event.preventDefault();
  const nextIndex =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) %
          items.length;
  items[nextIndex].focus();
}
const closeOnResize = () => closeMenu();
onMounted(() => {
  document.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('resize', closeOnResize);
  observer = new ResizeObserver(() =>
    window.dispatchEvent(
      new CustomEvent('screenshot-toolbar-resize', { detail: getToolbarSize() })
    )
  );
  if (toolbarContainerRef.value) observer.observe(toolbarContainerRef.value);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutsidePointer, true);
  window.removeEventListener('resize', closeOnResize);
  observer?.disconnect();
});
defineExpose({ getToolbarSize, closeMenu });
</script>

<style scoped lang="scss">
.toolbar-container {
  @apply flex flex-col items-start gap-1.5 font-ui text-ui-heading;

  --toolbar-active-bg: color-mix(
    in srgb,
    var(--workspace-nav-heading) 12%,
    var(--settings-surface)
  );
  --toolbar-active-border: color-mix(
    in srgb,
    var(--workspace-nav-heading) 16%,
    transparent
  );

  .toolbar-panel {
    @apply flex items-center border border-ui;

    max-width: calc(100vw - 20px);
    background: var(--settings-surface);
    border-radius: var(--workspace-panel-radius);
    box-shadow: var(--chat-shadow-overlay);

    &.first-panel {
      @apply flex-wrap gap-y-1 px-2 py-[5px];

      width: max-content;
    }

    &.second-panel {
      @apply min-h-[44px] overflow-x-auto overflow-y-hidden px-2.5 py-1.5;

      width: fit-content;
    }
  }

  :deep(.context-menu-surface) {
    z-index: 2;
  }

  select {
    @apply h-ui-icon-control-sm rounded-ui border border-ui bg-ui-card-soft px-1.5 text-ui-caption text-ui-main;

    color-scheme: inherit;
  }

  .tool-btn,
  .action-btn,
  .width-btn,
  .size-btn,
  .engine-btn {
    @apply flex cursor-pointer items-center justify-center rounded-ui border-0 bg-transparent text-ui-main;

    transition:
      background-color 120ms ease,
      box-shadow 120ms ease;

    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }

    &:enabled:hover:not(.active, [aria-expanded='true']) {
      @apply bg-ui-hover;
    }

    &.active,
    &[aria-expanded='true'] {
      @apply text-ui-heading;

      background: var(--toolbar-active-bg);
      box-shadow: inset 0 0 0 1px var(--toolbar-active-border);
    }

    &:enabled:active {
      background: var(--toolbar-active-bg);
    }
  }

  button:focus-visible,
  select:focus-visible,
  .custom-color-wrapper:has(input:focus-visible) {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 1px;
  }

  button:disabled {
    @apply cursor-default opacity-40;
  }

  .tool-section,
  .action-section {
    @apply flex flex-wrap gap-0.5 items-center;

    .tool-btn,
    .action-btn {
      @apply size-[34px];
    }
  }

  .toolbar-divider {
    @apply w-px h-5 mx-0.5;

    background: var(--search-border-color);
  }

  .style-section {
    @apply flex flex-wrap items-center gap-x-2 gap-y-1.5;

    .width-btn,
    .size-btn,
    .engine-btn {
      @apply size-ui-icon-control-sm;
    }

    .engine-btn.label-btn {
      @apply w-auto whitespace-nowrap px-2 text-ui-caption font-medium;
    }

    .style-group {
      @apply flex items-center gap-1.5;

      .line-width-selector,
      .text-size-selector,
      .mosaic-size-selector,
      .translate-engine-selector {
        @apply flex gap-[3px] items-center;
      }

      .line-preview {
        @apply w-[17px] min-h-[2px] rounded-full;
      }

      .size-text {
        @apply leading-none;

        color: inherit;
      }

      .mosaic-preview {
        @apply inline-block rounded-full;

        background: color-mix(
          in srgb,
          var(--search-info-text-color) 58%,
          transparent
        );
      }

      .color-btn {
        @apply flex h-ui-icon-control-sm w-6 cursor-pointer items-center justify-center rounded-ui border-0 bg-transparent p-0;

        &:hover {
          @apply bg-ui-hover;
        }

        &.active .color-swatch {
          box-shadow:
            0 0 0 2px var(--settings-surface),
            0 0 0 3px var(--workspace-nav-heading);
        }
      }

      .color-swatch {
        @apply size-4 rounded-full;

        box-shadow: inset 0 0 0 1px var(--toolbar-active-border);
      }

      &.color-picker-group {
        .color-row {
          @apply flex items-center gap-px;
        }
      }
    }
  }

  .style-label {
    @apply whitespace-nowrap text-ui-caption;

    color: var(--settings-muted);
  }

  .style-value {
    @apply min-w-[32px] whitespace-nowrap text-right text-ui-caption tabular-nums text-ui-main;
  }

  .style-divider {
    @apply h-5 w-px;

    background: var(--search-border-color);
  }

  .opacity-slider {
    @apply h-ui-icon-control-sm w-[72px] cursor-pointer rounded-full bg-transparent outline-none;

    appearance: none;

    &::-webkit-slider-runnable-track {
      @apply h-1 rounded-full;

      background: linear-gradient(
        to right,
        var(--opacity-color) var(--opacity-progress),
        var(--search-border-color) var(--opacity-progress)
      );
    }

    &::-webkit-slider-thumb {
      @apply w-[13px] h-[13px] cursor-pointer rounded-full;

      margin-top: -4.5px;
      appearance: none;
      background: var(--opacity-color);
      border: 2px solid var(--search-card-bg);
      box-shadow: 0 1px 4px rgb(16 24 40 / 24%);
    }

    &::-moz-range-track {
      @apply h-1 rounded-full;

      background: var(--search-border-color);
    }

    &::-moz-range-progress {
      @apply h-1 rounded-full;

      background: var(--opacity-color);
    }

    &::-moz-range-thumb {
      @apply w-[11px] h-[11px] cursor-pointer rounded-full;

      background: var(--opacity-color);
      border: 2px solid var(--search-card-bg);
      box-shadow: 0 1px 4px rgb(16 24 40 / 24%);
    }

    &:focus-visible {
      box-shadow: 0 0 0 3px
        color-mix(in srgb, var(--opacity-color) 22%, transparent);
    }
  }

  .custom-color-wrapper {
    @apply relative flex;

    .color-input-hidden {
      @apply absolute inset-0 z-[1] w-full h-full cursor-pointer opacity-0;
    }
  }

  .custom-color-swatch {
    @apply relative flex items-center justify-center pointer-events-none;

    color: var(--search-text-color);
    background: conic-gradient(
      #f04438,
      #fdb022,
      #12b76a,
      #2e90fa,
      #7a5af8,
      #f04438
    );

    &::before {
      @apply absolute inset-[3px];

      content: '';
      background: var(--search-card-bg);

      @apply rounded-full;
    }

    svg {
      @apply relative z-[1];
    }
  }
}
</style>
