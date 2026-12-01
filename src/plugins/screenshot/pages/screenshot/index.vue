<template>
  <div class="screenshot-container" @mousedown.capture="commitOutsideEditor">
    <!-- 画布 -->
    <canvas ref="canvasRef" class="drawing-canvas"></canvas>
    <div
      v-if="state.isFraming && state.selectionRect"
      class="framing-mask"
      :style="selectionStyle"
      aria-hidden="true"
    ></div>
    <div
      v-if="translation?.isLoading && state.selectionRect"
      class="translation-outline"
      :style="selectionStyle"
      aria-hidden="true"
    ></div>
    <div
      v-if="translation?.isVisible && sourceLines.length && state.selectionRect"
      ref="sourceTextRef"
      class="source-text-layer"
      :style="selectionStyle"
      role="region"
      tabindex="0"
      :aria-label="$t('pin.selectableTextView')"
    >
      <span
        v-for="(line, index) in sourceLines"
        :key="index"
        :style="line.style"
      >
        {{ line.text }}
      </span>
    </div>

    <!-- 尺寸信息 -->
    <div
      v-if="state.selectionRect && showSizeInfo"
      class="size-info"
      :style="sizeInfoStyle"
    >
      <span class="size-text">{{ sizeInfoText }}</span>
    </div>

    <!-- 工具栏 -->
    <ToolbarSection
      ref="toolbarRef"
      v-if="state.selectionRect && !isDrawing"
      :style="toolbarStyle"
      class="toolbar"
      :current-tool="state.currentTool"
      :current-color="state.currentStyle.color"
      :current-line-width="state.currentStyle.lineWidth"
      :current-opacity="state.currentStyle.opacity"
      :current-text-size="state.textSize"
      :current-mosaic-size="state.mosaicSize"
      :current-selection-corner-radius="state.selectionCornerRadius"
      :busy="!!pendingAction"
      :current-mosaic-mode="state.mosaicMode"
      :translation-loading="!!translation?.isLoading"
      :target-preference="state.targetPreference"
      :can-undo="state.canUndo"
      :can-redo="state.canRedo"
      :can-delete="!!state.selectedAnnotation"
      :current-translate-engine="translateEngine"
      @tool-select="handleToolSelect"
      @color-change="handleColorChange"
      @line-width-change="handleLineWidthChange"
      @opacity-change="handleOpacityChange"
      @text-size-change="handleTextSizeChange"
      @mosaic-size-change="handleMosaicSizeChange"
      @mosaic-mode-change="(mode) => screenshotManager?.updateMosaicMode(mode)"
      @target-change="
        (target) => screenshotManager?.setTranslationTarget(target)
      "
      @translate="screenshotManager?.executeTranslation()"
      @selection-corner-radius-change="handleSelectionCornerRadiusChange"
      @translate-engine-change="handleTranslateEngineChange"
      @undo="handleUndo"
      @redo="handleRedo"
      @delete="handleDelete"
      @save="handleSave"
      @confirm="handleConfirm"
      @cancel="closeWindow"
    >
      <section
        v-if="translation?.isVisible"
        class="capture-feedback"
        :aria-label="m('screenshot.reading')"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span role="status" class="grow">{{ translationStatus }}</span>
          <button
            v-if="
              !translation.isLoading &&
              (translation.partialFailureCount || translation.errorMessage)
            "
            type="button"
            @click="
              translation.partialFailureCount
                ? screenshotManager?.retryFailedTranslation()
                : screenshotManager?.executeTranslation()
            "
          >
            {{
              translation.partialFailureCount
                ? m('screenshot.retryFailed')
                : $t('common.retry')
            }}
          </button>
          <button
            type="button"
            @click="screenshotManager?.clearTranslationOverlay()"
          >
            {{
              translation.isLoading ? $t('screenshot.cancel') : $t('pin.close')
            }}
          </button>
        </div>
        <p
          v-if="translation.partialFailureCount && translation.errorMessage"
          class="mt-1"
        >
          {{ translation.errorMessage }}
        </p>
        <div
          v-if="translation.readingText"
          ref="translatedTextRef"
          tabindex="0"
          class="reading-text"
        >
          {{ translation.readingText }}
        </div>
        <details
          v-for="(text, region) in translation.pageMargins"
          :key="region"
          name="capture-page-regions"
          class="mt-1"
        >
          <summary class="cursor-pointer">
            {{ m('screenshot.pageRegions.' + region) }}
          </summary>
          <div tabindex="0" class="reading-text">{{ text }}</div>
        </details>
        <details v-if="unpositionedSource" class="mt-1">
          <summary class="cursor-pointer">
            {{ m('screenshot.originalTranscript') }}
          </summary>
          <div tabindex="0" class="reading-text">{{ unpositionedSource }}</div>
        </details>
      </section>
      <p v-if="actionStatus" class="capture-feedback" role="status">
        {{ actionStatus }}
      </p>
    </ToolbarSection>
    <div
      v-if="state.backgroundError"
      class="capture-feedback absolute top-4 left-1/2 z-30 -translate-x-1/2"
      role="alert"
    >
      {{ m('screenshot.captureFailed') }}
      <button type="button" @click="closeWindow">{{ $t('pin.close') }}</button>
    </div>

    <!-- 文字输入框 -->
    <div
      v-if="isTextInputVisible"
      ref="editorRef"
      @focusout="onEditorFocusOut"
      class="text-input-container"
      :class="{ 'marker-editor': isEditingMarker }"
      :style="textInputStyle"
    >
      <input
        v-if="isEditingMarker"
        ref="markerInputRef"
        v-model="markerNumber"
        class="marker-badge-input"
        :style="markerBadgeStyle"
        type="text"
        inputmode="numeric"
        pattern="[1-9][0-9]*"
        required
        :aria-label="m('screenshot.markerNumber')"
        :title="m('screenshot.markerNumber')"
      />
      <textarea
        ref="textInputRef"
        v-model="textInput"
        :rows="Math.min(8, textInput.split('\n').length)"
        :aria-label="$t('screenshot.text')"
        wrap="off"
        :cols="
          isEditingMarker
            ? Math.min(24, Math.max(4, Array.from(textInput).length + 1))
            : 20
        "
        class="text-input"
        :style="{
          color: textInputColor,
          fontFamily: TEXT_FONT_FAMILY,
          fontSize: textInputFontSize + 'px',
          lineHeight: '1.25'
        }"
        autofocus
      ></textarea>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  shallowRef,
  onMounted,
  onUnmounted,
  computed,
  nextTick
} from 'vue';
import { Window } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { ScreenshotManager } from './core/ScreenshotManager';
import {
  copyTranslationText,
  selectTranslationText
} from './utils/translationSelection';
import type { BaseAnnotation } from './core/BaseAnnotation';
import {
  ToolType,
  type ColorInfo,
  type TranslationOverlay
} from './core/types';
import { getTextOrigin, TEXT_FONT_FAMILY } from './annotations/TextAnnotation';
import {
  getMarkerRadius,
  getMarkerTextOrigin
} from './annotations/MarkerAnnotation';
import {
  createOcrTextMeasurer,
  OCR_TEXT_FONT_FAMILY,
  OCR_TEXT_FONT_SIZE
} from '../../utils/ocrTextMetrics';
import ToolbarSection from './components/ToolbarSection.vue';
import { useI18n } from 'vue-i18n';
import { captureMessages } from './components/messages';
import { logger } from '@/utils/logger';

// 组件引用
const canvasRef = ref<HTMLCanvasElement>();
const { t: m } = useI18n({
  useScope: 'local',
  messages: captureMessages,
  missingWarn: false,
  fallbackWarn: false
});
const textInputRef = ref<HTMLTextAreaElement>();
const editorRef = ref<HTMLElement>();
const markerInputRef = ref<HTMLInputElement>();
const markerNumber = ref('1');
const toolbarRef = ref<InstanceType<typeof ToolbarSection> | null>(null);
const appWindow = ref<Window | null>(null);

// 截图管理器
let screenshotManager: ScreenshotManager | null = null;

// 组件状态
const showSizeInfo = ref(true);
const isTextInputVisible = ref(false);
const textInput = ref('');
const textInputPosition = ref({ x: 0, y: 0 });
const textInputFontSize = ref(16);
type CaptureAction = 'copy' | 'save' | 'pin' | 'ocr';
const pendingAction = ref<CaptureAction | null>(null);
const actionError = ref('');
const actionStatus = computed(() => {
  if (actionError.value) return actionError.value;
  const action = pendingAction.value;
  if (!action || action === 'copy') return '';
  return m('screenshot.working', { action: m('screenshot.' + action) });
});
const translation = shallowRef<TranslationOverlay>();
const sourceTextRef = ref<HTMLElement>();
const translatedTextRef = ref<HTMLElement>();
const sourceBlocks = computed(() => translation.value?.sourceBlocks);
const sourceLines = computed(() => {
  const measure = createOcrTextMeasurer();
  return (sourceBlocks.value || []).map((block) => {
    const width = measure.width(block.text);
    return {
      text: block.text,
      style: {
        left: `${block.x}px`,
        top: `${block.y}px`,
        font: `${OCR_TEXT_FONT_SIZE}px/${OCR_TEXT_FONT_SIZE}px ${OCR_TEXT_FONT_FAMILY}`,
        transform: `scale(${width ? block.width / width : 1}, ${block.height / OCR_TEXT_FONT_SIZE})`
      }
    };
  });
});
const unpositionedSource = computed(() =>
  translation.value?.unpositionedParagraphs?.map((p) => p.text).join('\n\n')
);
const translationStatus = computed(() => {
  const overlay = translation.value;
  if (!overlay) return '';
  if (overlay.partialFailureCount)
    return m('screenshot.failedParagraphs', {
      count: overlay.partialFailureCount
    });
  if (overlay.errorMessage) return overlay.errorMessage;
  if (overlay.total)
    return m('screenshot.progress', {
      done: overlay.completed || 0,
      total: overlay.total
    });
  if (!overlay.isLoading) return m('screenshot.reading');
  if (overlay.loadingStage === 'starting-service')
    return m('screenshotTool.startingAi');
  if (overlay.loadingStage === 'translating')
    return m('screenshotTool.translatingWithAi');
  return m('screenshotTool.recognizingTranslation');
});
let userChangedEngine = false;
let blurTimer: ReturnType<typeof setTimeout> | undefined;
const translateEngine = ref<'google' | 'bing' | 'offline' | 'local-ai'>('bing'); // 翻译引擎
const toolbarSize = ref({ width: 590, height: 50 });
let isClosing = false;
const editingAnnotation = shallowRef<BaseAnnotation | null>(null);

// 响应式状态
const state = shallowRef<ReturnType<ScreenshotManager['getState']>>({
  selectionRect: null,
  isFraming: false,
  annotations: [],
  backgroundError: false,
  canUndo: false,
  mosaicMode: 'pixelate',
  targetPreference: 'auto',
  nextMarkerNumber: 1,
  currentTool: ToolType.Select,
  currentStyle: { color: '#ff4444', lineWidth: 3, opacity: 1 },
  textSize: 16,
  mosaicSize: 8,
  selectionCornerRadius: 0,
  hasSelection: false,
  hasAnnotations: false,
  canRedo: false,
  selectedAnnotation: null,
  isDrawing: false // 将绘制状态也放到响应式状态中
});

const unlistenBlur = ref<() => void>();
const unlistenCloseRequested = ref<() => void>();

// 计算属性 - 从状态获取绘制状态
const isDrawing = computed(() => state.value.isDrawing);

const selectionStyle = computed(() => {
  const box = state.value.selectionRect;
  if (!box) return {};
  return {
    left: `${box.x}px`,
    top: `${box.y}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    borderRadius: `${state.value.selectionCornerRadius}px`
  };
});

// 工具栏样式
const toolbarStyle = computed(() => {
  if (!state.value.selectionRect) return {};

  const { x, y, width, height } = state.value.selectionRect;
  const edgeMargin = 10;
  const toolbarGap = 12;
  const toolbarWidth = Math.min(
    toolbarSize.value.width,
    Math.max(0, window.innerWidth - edgeMargin * 2)
  );
  const toolbarHeight = Math.min(
    toolbarSize.value.height,
    Math.max(0, window.innerHeight - edgeMargin * 2)
  );
  const maxTop = Math.max(
    edgeMargin,
    window.innerHeight - toolbarHeight - edgeMargin
  );
  const maxLeft = Math.max(
    edgeMargin,
    window.innerWidth - toolbarWidth - edgeMargin
  );

  // 决定工具栏位置
  let top: number;
  // 1. 优先尝试放在选区下方
  if (
    y + height + toolbarHeight + toolbarGap <=
    window.innerHeight - edgeMargin
  ) {
    top = y + height + toolbarGap;
  }
  // 2. 否则，尝试放在选区上方
  else if (y - toolbarHeight - toolbarGap >= edgeMargin) {
    top = y - toolbarHeight - toolbarGap;
  }
  // 3. 如果上下都没空间，则放在选区内部的底部
  else {
    top = y + height - toolbarHeight - edgeMargin;
  }
  top = Math.min(Math.max(top, edgeMargin), maxTop);

  // 与选区水平居中，空间不足时贴近屏幕安全边距。
  const left = Math.min(
    Math.max(x + (width - toolbarWidth) / 2, edgeMargin),
    maxLeft
  );

  return {
    left: `${left}px`,
    top: `${top}px`
  };
});

// 尺寸信息样式
const sizeInfoStyle = computed(() => {
  if (!state.value.selectionRect) return {};

  const { x, y, width, height } = state.value.selectionRect;
  const offset = 10;

  let left = x - offset;
  let top = y - offset;
  let transform = 'translateY(-100%)';

  if (left < 10) {
    left = x + width + offset;
    transform = 'translateY(-100%)';
  }

  if (top < 30) {
    top = y + height + offset;
    transform = 'translateY(0)';
  }

  return {
    left: `${left}px`,
    top: `${top}px`,
    transform: transform
  };
});

// 尺寸信息文本
const sizeInfoText = computed(() => {
  if (!state.value.selectionRect) return '';
  const { width, height } = state.value.selectionRect;
  return `${Math.round(width)} × ${Math.round(height)}`;
});

const textInputColor = computed(
  () =>
    editingAnnotation.value?.getData().style.color ||
    state.value.currentStyle.color
);

const isEditingMarker = computed(
  () => editingAnnotation.value?.getData().type === ToolType.Marker
);
const markerBadgeStyle = computed(() => {
  const size = textInputFontSize.value;
  const radius = getMarkerRadius(size);
  const origin = getMarkerTextOrigin(textInputPosition.value, size);
  return {
    left: `${textInputPosition.value.x - origin.x - radius}px`,
    top: `${textInputPosition.value.y - origin.y - radius}px`,
    width: `${2 * radius}px`,
    height: `${2 * radius}px`,
    fontSize: `${Math.min(size, (radius * 2.8) / Math.max(1, markerNumber.value.length))}px`,
    fontFamily: TEXT_FONT_FAMILY
  };
});

// 文字输入框样式
const textInputStyle = computed(() => {
  const origin = isEditingMarker.value
    ? getMarkerTextOrigin(textInputPosition.value, textInputFontSize.value)
    : getTextOrigin(textInputPosition.value);
  return {
    '--text-accent-color': textInputColor.value,
    left: `${origin.x}px`,
    top: `${origin.y}px`
  };
});

// 事件处理函数
const handleToolSelect = (tool: ToolType) => {
  if (pendingAction.value) return;
  actionError.value = '';
  if (tool === ToolType.Pin || tool === ToolType.Ocr) {
    void runOutput(tool === ToolType.Pin ? 'pin' : 'ocr');
    return;
  }
  screenshotManager?.setTool(tool);
};

const handleColorChange = (color: string) => {
  screenshotManager?.updateStyle({ color });
};

const handleLineWidthChange = (lineWidth: number) => {
  screenshotManager?.updateStyle({ lineWidth });
};

const handleOpacityChange = (opacity: number) => {
  screenshotManager?.updateStyle({ opacity });
};

const handleTextSizeChange = (size: number) => {
  screenshotManager?.updateTextSize(size);
};

const handleMosaicSizeChange = (size: number) => {
  screenshotManager?.updateMosaicSize(size);
};

const handleSelectionCornerRadiusChange = (radius: number) => {
  screenshotManager?.updateSelectionCornerRadius(radius);
};

const handleTranslateEngineChange = (
  engine: 'google' | 'bing' | 'offline' | 'local-ai'
) => {
  userChangedEngine = true;
  translateEngine.value = engine;
  screenshotManager?.setTranslationEngine(engine);
};

const handleUndo = () => {
  screenshotManager?.undoAnnotation();
};

const handleRedo = () => {
  screenshotManager?.redoAnnotation();
};

const handleDelete = () => {
  screenshotManager?.deleteSelectedAnnotation();
};

const runOutput = async (action: CaptureAction) => {
  const manager = screenshotManager;
  if (
    !manager ||
    !state.value.selectionRect ||
    pendingAction.value ||
    isClosing
  )
    return;
  const label = m('screenshot.' + action);
  pendingAction.value = action;
  actionError.value = '';
  clearTimeout(blurTimer);
  try {
    if (action === 'pin') await manager.createPinWindow();
    else if (action === 'ocr') await manager.createOcrPinWindow();
    else await manager.processScreenshot(action);
    await closeWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      action !== 'save' ||
      !/SAVE_CANCELLED|cancel[le]+d|保存已取消/i.test(message)
    )
      actionError.value = m('screenshot.failedAction', {
        action: label,
        error: message
      });
  } finally {
    pendingAction.value = null;
  }
};

const handleSave = () => runOutput('save');
const handleConfirm = () => runOutput('copy');

const startTextInput = (
  position: { x: number; y: number },
  existingAnnotation?: BaseAnnotation
) => {
  // 如果是编辑已有标注，使用标注的实际绘制位置
  if (
    existingAnnotation &&
    [ToolType.Text, ToolType.Marker].includes(existingAnnotation.getData().type)
  ) {
    const annotationData = existingAnnotation.getData();
    textInputPosition.value = {
      x: annotationData.points[0].x,
      y: annotationData.points[0].y
    };
    textInputFontSize.value = annotationData.fontSize || state.value.textSize;
  } else {
    // 新增时使用用户点击的位置
    textInputPosition.value = position;
    textInputFontSize.value = state.value.textSize;
  }

  isTextInputVisible.value = true;
  editingAnnotation.value = existingAnnotation || null;
  markerNumber.value = String(
    existingAnnotation?.getData().markerNumber || state.value.nextMarkerNumber
  );

  // 如果是编辑模式，隐藏原始注释
  if (existingAnnotation) {
    screenshotManager?.setEditingAnnotation(existingAnnotation);
  }

  // 如果是编辑已有标注，预填充文字
  if (existingAnnotation && existingAnnotation.getData().text) {
    textInput.value = existingAnnotation.getData().text || '';
  } else {
    textInput.value = '';
  }

  nextTick(() => {
    const center = textInputPosition.value;
    const onBadge =
      isEditingMarker.value &&
      Math.hypot(position.x - center.x, position.y - center.y) <=
        getMarkerRadius(textInputFontSize.value) + 2;
    const field = onBadge ? markerInputRef.value : textInputRef.value;
    field?.focus();
    if (editingAnnotation.value) field?.select();
  });
};

const confirmTextInput = () => {
  if (!isTextInputVisible.value) return;
  const annotation = editingAnnotation.value;
  const isMarker = annotation?.getData().type === ToolType.Marker;
  if (textInput.value.trim() || isMarker) {
    if (annotation) {
      // 更新已有的文字标注
      screenshotManager?.updateTextAnnotation(
        annotation,
        isMarker ? textInput.value.replace(/\r?\n/g, ' ') : textInput.value,
        isMarker && /^[1-9]\d*$/.test(markerNumber.value)
          ? Number(markerNumber.value)
          : undefined
      );
    } else {
      // 创建新的文字标注
      screenshotManager?.createTextAnnotation(
        textInputPosition.value,
        textInput.value
      );
    }
  } else if (annotation) {
    // 如果文字为空且是编辑模式，删除标注
    screenshotManager?.deleteAnnotation(annotation);
  }
  cancelTextInput();
};

const cancelTextInput = () => {
  isTextInputVisible.value = false;
  textInput.value = '';

  // 清除编辑状态，恢复显示原始注释
  if (editingAnnotation.value) {
    screenshotManager?.clearEditingAnnotation();
  }

  editingAnnotation.value = null;
};

const onEditorFocusOut = (event: FocusEvent) => {
  if (!editorRef.value?.contains(event.relatedTarget as Node | null))
    confirmTextInput();
};
function commitOutsideEditor(event: MouseEvent) {
  if (
    isTextInputVisible.value &&
    !editorRef.value?.contains(event.target as Node)
  )
    confirmTextInput();
}

const handleColorPicked = async (color: ColorInfo, format: 'hex' | 'rgb') => {
  const value =
    format === 'hex'
      ? color.hex
      : `rgb(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b})`;
  try {
    await navigator.clipboard.writeText(value);
    actionError.value = '';
  } catch (error) {
    actionError.value = m('pin.copyFailed');
    throw error;
  }
};

const cancelCaptureOnEscape = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey)
    return;
  event.preventDefault();
  event.stopPropagation();
  void closeWindow();
};

const handleKeydown = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229)
    return;
  if (
    isTextInputVisible.value &&
    editorRef.value?.contains(event.target as Node)
  ) {
    if (
      event.key === 'Enter' &&
      (!event.shiftKey ||
        editingAnnotation.value?.getData().type === ToolType.Marker)
    ) {
      if (
        isEditingMarker.value &&
        (!markerInputRef.value?.validity.valid ||
          !Number.isSafeInteger(Number(markerNumber.value)))
      ) {
        markerInputRef.value?.focus();
        markerInputRef.value?.select();
        event.preventDefault();
        return;
      }
      confirmTextInput();
    } else return;
    event.preventDefault();
    return;
  }
  if (pendingAction.value || isClosing) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (
    translation.value?.isVisible &&
    mod &&
    key === 'a' &&
    !event.altKey &&
    !event.shiftKey
  ) {
    selectTranslationText(
      event,
      translatedTextRef.value ?? sourceTextRef.value
    );
    return;
  }
  if (state.value.selectionRect && mod && key === 's') {
    event.preventDefault();
    void handleSave();
    return;
  }
  if (
    target?.closest(
      'input, select, textarea, summary, [contenteditable="true"], .reading-text, .source-text-layer'
    )
  )
    return;
  if (
    target?.closest('button') &&
    (key === 'enter' || key === ' ' || key.startsWith('arrow'))
  )
    return;
  if (screenshotManager?.handleKeyDown(event)) {
    event.preventDefault();
    return;
  }
  if (!state.value.selectionRect) return;
  if (mod && key === 'z') event.shiftKey ? handleRedo() : handleUndo();
  else if (mod && key === 'y') handleRedo();
  else if (
    (mod && key === 'c' && !document.getSelection()?.toString()) ||
    key === 'enter'
  )
    void handleConfirm();
  else if (key === 'delete' || key === 'backspace') handleDelete();
  else return;
  event.preventDefault();
};

function handleCopy(event: ClipboardEvent): void {
  if (translation.value?.isVisible)
    copyTranslationText(event, translatedTextRef.value ?? sourceTextRef.value);
}

// 关闭窗口
const closeWindow = async () => {
  if (isClosing) return;
  isClosing = true;

  // 先销毁截图管理器，清理所有资源
  screenshotManager?.destroy();
  screenshotManager = null;

  clearTimeout(blurTimer);
  isTextInputVisible.value = false;
  translation.value = undefined;
  editingAnnotation.value = null;

  // 关闭并销毁窗口，避免仅隐藏导致任务管理器残留
  try {
    await invoke('close_and_destroy_screenshot_window');
  } catch (error) {
    logger.error('[截图] 销毁截图窗口失败，回退到 close()', error);
    await appWindow.value?.destroy();
  } finally {
    isClosing = false;
  }
};

// 状态更新回调
const handleStateChange = () => {
  const newState = screenshotManager?.getState();
  if (newState) {
    state.value = newState;
    const overlay = screenshotManager?.getTranslationState();
    translation.value = overlay?.isVisible ? { ...overlay } : undefined;
  }
};

const updateToolbarSize = () => {
  const measured = toolbarRef.value?.getToolbarSize?.();
  if (!measured) return;
  toolbarSize.value = measured;
};

const handleToolbarResize = (event: Event) => {
  const detail = (event as CustomEvent<{ width: number; height: number }>)
    .detail;
  if (!detail) return;
  toolbarSize.value = detail;
};

// 生命周期
onMounted(async () => {
  if (!canvasRef.value) return;

  appWindow.value = new Window('screenshot');

  const manager = new ScreenshotManager(
    canvasRef.value,
    handleStateChange,
    startTextInput,
    handleColorPicked
  );
  screenshotManager = manager;
  handleStateChange();

  // 添加键盘事件监听
  document.addEventListener('keydown', cancelCaptureOnEscape, true);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('copy', handleCopy);
  window.addEventListener('resize', updateToolbarSize);
  window.addEventListener('screenshot-toolbar-resize', handleToolbarResize);

  // Registering listeners and uploading the first frame can proceed together.
  const closeListener = listen('screenshot-close-requested', () => {
    void closeWindow();
  });
  const blurListener = appWindow.value.onFocusChanged(
    ({ payload: focused }) => {
      if (focused) return;
      const keepCaptureOpen = () =>
        pendingAction.value ||
        isTextInputVisible.value ||
        screenshotManager?.getTranslationState().isVisible ||
        document.activeElement?.matches('input[type="color"], select');
      clearTimeout(blurTimer);
      if (!keepCaptureOpen()) {
        blurTimer = setTimeout(() => {
          if (!document.hasFocus() && !keepCaptureOpen() && !isClosing)
            void closeWindow();
        }, 150);
      }
    }
  );

  const [closeResult, blurResult] = await Promise.allSettled([
    closeListener,
    blurListener,
    manager.firstFrame
  ]);
  if (screenshotManager !== manager || !appWindow.value) {
    if (closeResult.status === 'fulfilled') closeResult.value();
    if (blurResult.status === 'fulfilled') blurResult.value();
    return;
  }
  if (closeResult.status === 'fulfilled')
    unlistenCloseRequested.value = closeResult.value;
  if (blurResult.status === 'fulfilled') unlistenBlur.value = blurResult.value;
  await appWindow.value.emit('screenshot_ready');

  // 非关键设置在窗口可安全退出后加载，避免单个 invoke 延迟 ready。
  try {
    const savedEngine = await invoke<string>('get_translation_engine');
    if (
      !userChangedEngine &&
      savedEngine &&
      ['google', 'bing', 'offline', 'local-ai'].includes(savedEngine)
    ) {
      translateEngine.value = savedEngine as
        | 'google'
        | 'bing'
        | 'offline'
        | 'local-ai';
      screenshotManager?.setTranslationEngine(
        savedEngine as 'google' | 'bing' | 'offline' | 'local-ai'
      );
    }
  } catch (error) {
    logger.error('[截图] 获取翻译引擎设置失败', error);
  }

  try {
    const backendActivated = await invoke<boolean>(
      'get_offline_model_activated'
    );
    screenshotManager?.setOfflineModelActivated(backendActivated);
  } catch (error) {
    logger.error('[截图] 获取离线模型激活状态失败', error);
  }
});

onUnmounted(() => {
  clearTimeout(blurTimer);
  // 确保所有资源都被清理
  screenshotManager?.destroy();
  screenshotManager = null;

  // 移除事件监听器
  document.removeEventListener('keydown', cancelCaptureOnEscape, true);
  document.removeEventListener('keydown', handleKeydown);
  document.removeEventListener('copy', handleCopy);
  window.removeEventListener('resize', updateToolbarSize);
  window.removeEventListener('screenshot-toolbar-resize', handleToolbarResize);

  // 清理Tauri事件监听器
  unlistenBlur.value?.();
  unlistenCloseRequested.value?.();

  // 清理引用
  unlistenBlur.value = undefined;
  unlistenCloseRequested.value = undefined;
  appWindow.value = null;

  // 清理DOM引用
  // canvasRef 和 textInputRef 会被Vue自动清理
});
</script>

<style scoped lang="scss">
.screenshot-container {
  @apply h-screen w-screen fixed inset-0 select-none z-[9999] overflow-hidden;
}

.framing-mask {
  @apply absolute z-[3] pointer-events-none border border-dashed border-white/90;

  box-shadow:
    0 0 0 100vmax rgb(0 0 0 / 50%),
    inset 0 0 0 1px rgb(0 0 0 / 60%);
}

.translation-outline {
  @apply pointer-events-none absolute z-[3];

  outline: 1px solid var(--el-color-primary);
  outline-offset: -1px;
  opacity: 0.45;
  animation: translation-outline-pulse 1.8s ease-in-out infinite alternate;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
}

@keyframes translation-outline-pulse {
  from {
    opacity: 0.3;
  }

  to {
    opacity: 0.7;
  }
}

.source-text-layer {
  @apply absolute z-[3] overflow-hidden cursor-text select-text;

  contain: layout paint;

  span {
    @apply absolute block w-max origin-top-left whitespace-pre select-text text-transparent;
  }

  ::selection {
    color: transparent;
    background: color-mix(in srgb, var(--el-color-primary) 38%, transparent);
  }
}

.drawing-canvas {
  @apply absolute inset-0 cursor-crosshair touch-none select-none z-[2];
}

.size-info {
  @apply absolute pointer-events-none z-10;

  .size-text {
    @apply text-sm font-medium whitespace-nowrap min-w-[60px] py-1 px-[7px] text-white bg-[rgb(16_24_40/82%)] border border-white/15 rounded;

    backdrop-filter: blur(8px);
    box-shadow: 0 4px 12px rgb(0 0 0 / 18%);
  }
}

.toolbar {
  @apply absolute z-10;
}

.capture-feedback {
  @apply max-w-[calc(100vw-20px)] rounded-lg border border-panel bg-panel px-3 py-2 text-sm shadow-md;

  width: max-content;
  max-width: min(31rem, calc(100vw - 20px));
  color: var(--panel-text);
  overflow-wrap: anywhere;

  button {
    @apply rounded-md px-2 py-1 text-xs hover:bg-panel-hover-bg focus-visible:outline;
  }

  .reading-text {
    @apply mt-1.5 max-h-[24vh] overflow-auto whitespace-pre-wrap select-text;
  }
}

.marker-badge-input {
  @apply absolute box-border rounded-full border border-white/90 p-0 text-center font-semibold tabular-nums text-white outline-none select-text;

  caret-color: currentcolor;
  background: var(--text-accent-color);

  &:focus-visible {
    outline: 1px solid var(--el-color-primary);
    outline-offset: 1px;
  }
}

.text-input-container {
  @apply absolute z-20;

  &::after {
    @apply absolute -inset-1 pointer-events-none rounded;

    content: '';
    border: 1px dashed
      color-mix(in srgb, var(--text-accent-color) 78%, transparent);
  }

  &.marker-editor .text-input {
    @apply overflow-y-hidden;

    min-width: 4ch;
  }

  .text-input {
    color: var(--text-accent-color);
    caret-color: var(--text-accent-color);
    resize: none;
    box-shadow: none;

    @apply block min-w-[136px] p-0 m-0 bg-transparent border-0 outline-none;

    &::placeholder {
      color: rgb(102 112 133 / 72%);
    }

    &:focus {
      box-shadow: none;
    }
  }
}
</style>
