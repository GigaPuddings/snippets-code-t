<template>
  <div
    :class="['pin-container', { 'ocr-mode': mode === 'ocr' }]"
    ref="containerRef"
    @contextmenu.prevent="handleContextMenu"
    @wheel.capture="handleContainerWheel"
  >
    <!-- 图片容器 -->
    <div
      v-if="imageBlobUrl && mode === 'pin'"
      class="image-wrapper"
      :class="{ 'is-dragging': isPinDragging }"
      :style="{ '--pin-shadow-inset': pinShadowInset }"
      @pointerdown="startPinDrag"
      @pointermove="movePinDrag"
      @pointerup="endPinDrag"
      @pointercancel="endPinDrag"
      @lostpointercapture="endPinDrag"
      @wheel.capture="handleWheel"
      @contextmenu.prevent="handleContextMenu"
    >
      <img
        :src="imageBlobUrl"
        :alt="$t('screenshot.pin')"
        @load="handleImageLoad"
        draggable="false"
      />
    </div>

    <section
      v-if="mode === 'ocr'"
      class="ocr-shell"
      @contextmenu.prevent="handleContextMenu"
    >
      <header class="ocr-header">
        <div class="ocr-titlebar" data-tauri-drag-region="deep">
          <div class="ocr-title-copy">
            <div class="ocr-window-title">
              <text-recognition width="18" height="18" />
              <span>{{ $t('pin.ocrResult') }}</span>
            </div>
            <div class="ocr-source-inline">
              <span class="ocr-source-name">
                {{ ocrFileName }}
              </span>
              <span class="ocr-meta-dot">·</span>
              <span>{{ ocrImageMeta }}</span>
            </div>
          </div>

          <div class="ocr-title-actions">
            <div
              class="ocr-engine-status"
              :class="`is-${recognitionEngine}`"
              :title="recognitionModelTitle"
            >
              <Loading
                v-if="ocrLoading || isTranslating"
                class="ocr-loading-icon"
                width="14"
                height="14"
              />
              <Magic v-else width="14" height="14" />
              <span>{{ recognitionSourceLabel }}</span>
            </div>

            <div class="ocr-window-controls">
              <button
                class="ocr-window-btn"
                :title="
                  isAlwaysOnTop ? $t('pin.togglePin') : $t('pin.pinWindow')
                "
                @click.stop="handleToggleAlwaysOnTop"
              >
                <Pushpin
                  :class="{ 'app-icon--filled': isAlwaysOnTop }"
                  width="18"
                  height="18"
                />
              </button>
              <span class="ocr-window-divider"></span>
              <button
                class="ocr-window-btn"
                :title="$t('pin.minimize')"
                @click.stop="handleMinimize"
              >
                <Minus width="18" height="18" />
              </button>
              <button
                class="ocr-window-btn"
                :title="$t('pin.maximize')"
                @click.stop="handleToggleMaximize"
              >
                <Square width="14" height="14" />
              </button>
              <button
                class="ocr-window-btn"
                :title="$t('pin.close')"
                @click.stop="handleClose"
              >
                <Close width="14" height="14" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main class="ocr-reading-surface" @mousedown.stop>
        <Splitter
          class="ocr-result-layout"
          default-size="44%"
          min-size="26%"
          max-size="72%"
          :second-collapsed="isResultPaneCollapsed"
        >
          <template #first>
            <section class="ocr-preview-pane">
              <header class="ocr-pane-header">
                <div class="ocr-pane-heading">
                  <strong>{{ $t('pin.sourceImage') }}</strong>
                  <span>{{ imageSelectionHint }}</span>
                </div>
                <div class="ocr-pane-header-actions">
                  <button
                    v-if="isResultPaneCollapsed"
                    type="button"
                    class="ocr-panel-toggle"
                    :title="$t('pin.showAiPanel')"
                    @click.stop="isResultPaneCollapsed = false"
                  >
                    <Left width="14" height="14" />
                    <span>{{ $t('pin.showAiPanel') }}</span>
                  </button>
                </div>
              </header>

              <div class="ocr-preview-canvas">
                <div
                  ref="ocrPreviewStageRef"
                  class="ocr-preview-stage"
                  :class="{ 'has-text-overlay': ocrTextBlocks.length > 0 }"
                >
                  <img
                    ref="ocrPreviewImageRef"
                    :src="imageBlobUrl || imageData"
                    :alt="$t('pin.ocrSourceAlt')"
                    @load="handleImageLoad"
                  />
                  <!-- 透明可选文字层：每个 RapidOCR 文字块按真实 bbox 坐标定位在图片上，
                       文字透明不可见但可选，参考 Umi-OCR 的实现 -->
                  <div
                    v-if="ocrTextBlocks.length > 0"
                    class="ocr-text-block-layer"
                    :aria-label="$t('pin.selectableTextView')"
                  >
                    <span
                      v-for="(block, index) in ocrTextBlocks"
                      :key="`ocr-block-${index}`"
                      class="ocr-text-block-item"
                      :class="{ 'is-linked': linkedBlockIndices.has(index) }"
                      :style="getOcrBlockStyle(block)"
                      @click="handleBlockClick(index)"
                      :tabindex="blockToRecordMap.get(index) ? 0 : undefined"
                      :role="blockToRecordMap.get(index) ? 'button' : undefined"
                      @keydown.enter.prevent="handleBlockClick(index)"
                      @keydown.space.prevent="handleBlockClick(index)"
                    >
                      <span
                        class="ocr-text-block-text"
                        :style="getOcrBlockTextStyle(block)"
                      >
                        {{ block.text }}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </template>

          <template #second>
            <section class="ocr-record-pane">
              <header class="ocr-pane-header result-header">
                <div class="ocr-pane-heading">
                  <strong>{{ m('reader') }}</strong>
                  <span v-if="ocrText.trim()">
                    {{
                      $t('pin.resultStats', {
                        sections: ocrRecords.length,
                        characters: ocrText.length
                      })
                    }}
                  </span>
                  <span v-else>{{ ocrStatusText }}</span>
                </div>
                <div class="ocr-pane-header-actions">
                  <CustomButton
                    class="ocr-inline-copy"
                    type="text"
                    :title="$t('pin.copyText')"
                    :disabled="!ocrText.trim()"
                    @mousedown.prevent
                    @click.stop="
                      copyOcrTextToClipboard(
                        buildDisplayTextFromRecords(ocrRecords)
                      )
                    "
                  >
                    <Copy width="15" height="15" />
                    <span>{{ $t('pin.copyAll') }}</span>
                  </CustomButton>
                  <button
                    type="button"
                    class="ocr-panel-toggle icon-only"
                    :title="$t('pin.hideAiPanel')"
                    @click.stop="isResultPaneCollapsed = true"
                  >
                    <Right width="14" height="14" />
                  </button>
                </div>
              </header>

              <div v-if="ocrRecords.length" class="reader-controls">
                <label class="flex items-center gap-1">
                  <input
                    type="checkbox"
                    :checked="selectedOcrRecordCount === ocrRecords.length"
                    :indeterminate="
                      selectedOcrRecordCount > 0 &&
                      selectedOcrRecordCount < ocrRecords.length
                    "
                    @change="toggleAllRecords"
                  />
                  <span>{{ m('selectAll') }}</span>
                </label>
                <select
                  v-model="readerView"
                  :aria-label="m('views')"
                  class="reader-select"
                >
                  <option
                    v-for="view in viewModes"
                    :key="view"
                    :value="view"
                    :disabled="view !== 'source' && !hasTranslations"
                  >
                    {{ m(view) }}
                  </option>
                </select>
              </div>
              <div
                v-if="ocrError && ocrText.trim()"
                class="reader-notice"
                role="alert"
              >
                {{ ocrError }}
              </div>
              <div
                v-if="failedRecords.length && !isTranslating"
                class="reader-notice"
                role="status"
              >
                <span>{{ m('failed') }} ({{ failedRecords.length }})</span>
                <button
                  type="button"
                  class="reader-link"
                  @click="handleTranslateOcr(true)"
                >
                  {{ m('retry') }}
                </button>
              </div>
              <div
                v-if="isTranslating"
                class="flex shrink-0 items-center gap-2 border-b border-ocr px-4 py-2 text-ui-caption text-ocr-secondary"
                role="status"
                aria-live="polite"
              >
                <Loading
                  class="animate-spin motion-reduce:animate-none"
                  width="14"
                  height="14"
                  aria-hidden="true"
                />
                <span>
                  {{ translationProgressLabel }}
                </span>
                <button
                  type="button"
                  class="reader-link ml-auto"
                  @click="cancelTranslation"
                >
                  {{ m('cancel') }}
                </button>
              </div>

              <div v-if="ocrLoading && !ocrText.trim()" class="ocr-state">
                <div class="ocr-ai-orbit">
                  <Magic width="22" height="22" />
                </div>
                <strong>{{ $t('pin.recognizing') }}</strong>
              </div>
              <div
                v-else-if="ocrError && !ocrText.trim()"
                class="ocr-state error"
              >
                <strong>{{ ocrError }}</strong>
                <span>{{ $t('pin.aiOcrRetryHint') }}</span>
              </div>
              <div v-else-if="!ocrText.trim()" class="ocr-state muted">
                {{ $t('pin.noTextRecognized') }}
              </div>

              <div ref="ocrResultScrollRef" v-else class="ocr-result-scroll">
                <details v-if="alternate" class="reader-alt">
                  <summary>{{ m('alt') }}</summary>
                  <strong>{{ m('altText') }} · {{ alternate.engine }}</strong>
                  <pre>{{ alternate.text }}</pre>
                  <button
                    type="button"
                    class="reader-link"
                    @click="copyOcrTextToClipboard(alternate.text)"
                  >
                    {{ $t('pin.copyText') }}
                  </button>
                </details>
                <section
                  v-if="ocrSelectionTranslation"
                  class="ocr-selection-translation"
                >
                  <div class="ocr-translation-section">
                    <span class="ocr-translation-label">
                      {{ $t('pin.selectedText') }}
                    </span>
                    <div class="ocr-translation-source">
                      {{ ocrSelectionTranslation.sourceText }}
                    </div>
                  </div>
                  <div class="ocr-translation-section result">
                    <span class="ocr-translation-label">
                      {{ translationResultLabel }}
                    </span>
                    <div
                      class="ocr-selection-translation-editor"
                      contenteditable="plaintext-only"
                      spellcheck="false"
                      v-text="ocrSelectionTranslation.translatedText"
                      @blur="handleSelectionTranslationInput"
                    ></div>
                  </div>
                </section>

                <article
                  v-for="(record, index) in ocrRecords"
                  :key="record.id"
                  :ref="(element) => setOcrRecordElement(record.id, element)"
                  class="ocr-record-item"
                  :class="[
                    `is-${record.kind}`,
                    {
                      selected: record.selected,
                      'is-linked': activeRecordId === record.id
                    }
                  ]"
                  @click="handleRecordLinkClick(record.id)"
                >
                  <div class="record-actions">
                    <label @click.stop>
                      <input
                        type="checkbox"
                        v-model="record.selected"
                        :aria-label="m('select') + ' ' + (index + 1)"
                      />
                    </label>
                    <details @click.stop>
                      <summary>{{ m('meta') }}</summary>
                      <span>
                        {{ recognitionModelTitle }} · {{ m('score') }}
                        {{
                          record.confidence === null
                            ? m('unknown')
                            : record.confidence.toFixed(1) + ' / 100'
                        }}
                      </span>
                    </details>
                  </div>
                  <div
                    v-if="
                      readerView !== 'translated' ||
                      !record.translatedText ||
                      record.translationStatus === 'original'
                    "
                    class="ocr-record-text"
                    v-text="record.text"
                  ></div>
                  <small
                    v-if="record.translationStatus === 'failed'"
                    class="text-ui-muted"
                  >
                    {{ m('failed') }}
                  </small>
                  <small
                    v-else-if="
                      readerView !== 'source' &&
                      record.translationStatus === 'original'
                    "
                    class="text-ui-muted"
                  >
                    {{ m('original') }}
                  </small>
                  <small
                    v-else-if="
                      readerView === 'translated' && !record.translatedText
                    "
                    class="text-ui-muted"
                  >
                    {{ m('noTranslation') }}
                  </small>

                  <div
                    v-if="
                      readerView !== 'source' &&
                      record.translatedText &&
                      record.translationStatus !== 'original'
                    "
                    :class="
                      readerView === 'bilingual'
                        ? 'ocr-record-translation'
                        : 'mt-1'
                    "
                  >
                    <span class="ocr-translation-label">
                      {{ translationResultLabel }} · {{ record.translatedBy }}
                    </span>
                    <div
                      class="ocr-record-text"
                      v-text="record.translatedText"
                    ></div>
                  </div>
                </article>
              </div>
            </section>
          </template>
        </Splitter>
      </main>

      <footer class="ocr-action-bar">
        <CustomButton
          class="ocr-action-btn primary"
          type="text"
          :title="$t('pin.copyText')"
          :disabled="!ocrText.trim()"
          @mousedown.prevent
          @click.stop="handleCopyOcrText"
        >
          <Copy width="18" height="18" />
          <span>
            {{
              selectedOcrRecordCount > 0
                ? `${m('selectCopy')} (${selectedOcrRecordCount})`
                : $t('pin.copyText')
            }}
          </span>
        </CustomButton>
        <div ref="translateMenuAnchorRef" class="translate-btn-group relative">
          <CustomButton
            class="ocr-action-btn translate-main"
            type="text"
            :title="isTranslating ? translatingLabel : $t('pin.translate')"
            :loading="isTranslating"
            :disabled="!ocrText.trim() || ocrLoading"
            @mousedown.prevent
            @click.stop="handleTranslateOcr()"
          >
            <Translate v-if="!isTranslating" width="18" height="18" />
            <span>
              {{ isTranslating ? translatingLabel : $t('pin.translate') }}
            </span>
          </CustomButton>
          <CustomButton
            class="ocr-action-btn translate-arrow"
            type="text"
            :disabled="!ocrText.trim() || ocrLoading || isTranslating"
            :aria-label="$t('pin.translate') + ' · ' + m('target')"
            :aria-expanded="showTranslateMenu"
            @click.stop="toggleTranslateMenu"
          >
            <Down width="14" height="14" />
          </CustomButton>
          <!-- 翻译引擎菜单 -->
          <div
            v-if="showTranslateMenu"
            class="translate-menu ocr-floating-menu"
            :style="translateMenuStyle"
          >
            <label class="target-choice">
              <span>{{ m('target') }}</span>
              <select
                class="reader-select"
                v-model="translateTarget"
                @change="saveScreenshotTranslationTarget(translateTarget)"
              >
                <option value="auto">{{ m('auto') }}</option>
                <option
                  v-for="language in ocrLanguages.filter(
                    (l) => l.value !== 'auto' && l.value !== 'zh-tw'
                  )"
                  :key="language.value"
                  :value="language.value"
                >
                  {{ language.label }}
                </option>
              </select>
            </label>
            <button
              type="button"
              v-for="engine in translateEngines"
              :key="engine.value"
              class="menu-item"
              @click="selectTranslateEngine(engine.value)"
              :class="{ active: currentTranslateEngine === engine.value }"
            >
              <span class="engine-label">
                {{ engine.label }} ·
                {{
                  m(
                    ['google', 'bing'].includes(engine.value)
                      ? 'online'
                      : 'local'
                  )
                }}
              </span>
              <component
                v-if="currentTranslateEngine === engine.value"
                :is="Check"
                class="menu-item-icon"
                width="16"
                height="16"
              />
            </button>
          </div>
        </div>
        <div
          ref="ocrLanguageMenuAnchorRef"
          class="ocr-engine-btn-group relative"
        >
          <CustomButton
            class="ocr-action-btn ocr-engine-main"
            type="text"
            :title="$t('pin.ocrLanguage')"
            :disabled="ocrLoading || isTranslating"
            :aria-label="$t('pin.ocrLanguage')"
            :aria-expanded="showOcrLanguageMenu"
            @click.stop="toggleOcrLanguageMenu"
          >
            <TextRecognition width="18" height="18" />
            <span>{{ currentOcrLanguageLabel }}</span>
          </CustomButton>
          <CustomButton
            class="ocr-action-btn ocr-engine-arrow"
            type="text"
            :disabled="ocrLoading || isTranslating"
            :aria-label="$t('pin.ocrLanguage')"
            :aria-expanded="showOcrLanguageMenu"
            @click.stop="toggleOcrLanguageMenu"
          >
            <Down width="14" height="14" />
          </CustomButton>
          <div
            v-if="showOcrLanguageMenu"
            class="ocr-engine-menu ocr-floating-menu"
            :style="ocrLanguageMenuStyle"
          >
            <button
              type="button"
              v-for="language in ocrLanguages"
              :key="language.value"
              class="menu-item"
              @click="selectOcrLanguage(language.value)"
              :class="{ active: currentOcrLanguage === language.value }"
            >
              <span class="engine-label">{{ language.label }}</span>
              <component
                v-if="currentOcrLanguage === language.value"
                :is="Check"
                class="menu-item-icon"
                width="16"
                height="16"
              />
            </button>
          </div>
        </div>
        <div class="ocr-engine-btn-group relative">
          <CustomButton
            class="ocr-action-btn ocr-engine-main"
            type="text"
            :title="$t('pin.recognizeAgain')"
            :disabled="ocrLoading || isTranslating || !imageData"
            @click.stop="recognizeCurrentImage"
          >
            <Magic width="17" height="17" />
            <span>{{ $t('pin.recognizeAgain') }}</span>
          </CustomButton>
        </div>
        <CustomButton
          class="ocr-action-btn"
          type="text"
          :title="$t('pin.saveAsText')"
          :disabled="!ocrText.trim()"
          @click.stop="handleSaveOcrText"
        >
          <Save width="18" height="18" />
          <span>{{ $t('pin.saveAsText') }}</span>
        </CustomButton>
        <span class="ocr-action-divider"></span>
        <CustomButton
          class="ocr-action-btn more"
          type="text"
          :title="$t('pin.more')"
          @click.stop="handleContextMenu"
        >
          <More width="18" height="18" />
        </CustomButton>
      </footer>
    </section>

    <div v-if="showZoomInfo" class="zoom-info">
      {{ Math.round(scale * 100) }}%
    </div>

    <!-- 右键菜单 -->
    <ContextMenuSurface
      v-if="showContextMenu"
      ref="contextMenuRef"
      class="pin-context-menu z-[9999]"
      :style="contextMenuStyle"
      tabindex="-1"
      @contextmenu.prevent.stop
    >
      <ContextMenuItem @click="handleToggleAlwaysOnTop">
        <component :is="isAlwaysOnTop ? Pin : Pushpin" width="16" height="16" />
        <span>
          {{ isAlwaysOnTop ? $t('pin.togglePin') : $t('pin.pinWindow') }}
        </span>
      </ContextMenuItem>
      <ContextMenuItem @click="handleResetZoom">
        <Redo width="16" height="16" />
        <span>{{ $t('pin.resetZoom') }}</span>
      </ContextMenuItem>
      <ContextMenuItem @click="handleCopyImage">
        <Copy width="16" height="16" />
        <span>{{ $t('pin.copyImage') }}</span>
      </ContextMenuItem>
      <ContextMenuItem @click="handleSaveImage">
        <Save width="16" height="16" />
        <span>{{ $t('pin.saveImage') }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        v-if="mode === 'ocr' && ocrText.trim()"
        @click="handleCopyOcrText"
      >
        <Copy width="16" height="16" />
        <span>{{ $t('pin.copyText') }}</span>
      </ContextMenuItem>
      <hr class="context-menu-divider" />
      <ContextMenuItem danger @click="handleClose">
        <Trash width="16" height="16" />
        <span>{{ destroyPinLabel }}</span>
      </ContextMenuItem>
    </ContextMenuSurface>
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  onMounted,
  onUnmounted,
  computed,
  nextTick,
  type CSSProperties
} from 'vue';
import { Window, LogicalSize, LogicalPosition } from '@tauri-apps/api/window';
import { Menu } from '@tauri-apps/api/menu';
import { invoke } from '@tauri-apps/api/core';
import { useI18n } from 'vue-i18n';
import Pin from '~icons/lucide/pin-off';
import Pushpin from '~icons/lucide/pin';
import Redo from '~icons/lucide/rotate-ccw';
import Copy from '~icons/lucide/copy';
import Save from '~icons/lucide/save';
import Close from '~icons/lucide/x';
import Trash from '~icons/lucide/trash-2';
import Loading from '~icons/lucide/loader-circle';
import TextRecognition from '~icons/lucide/scan-text';
import Minus from '~icons/lucide/minus';
import Square from '~icons/lucide/square';
import Down from '~icons/lucide/chevron-down';
import Translate from '~icons/lucide/languages';
import More from '~icons/lucide/ellipsis-vertical';
import Check from '~icons/lucide/check';
import Magic from '~icons/lucide/sparkles';
import Left from '~icons/lucide/chevron-left';
import Right from '~icons/lucide/chevron-right';
import { logger } from '@/utils/logger';
import modal from '@/utils/modal';
import ContextMenuSurface from '@/components/UI/ContextMenuSurface.vue';
import ContextMenuItem from '@/components/UI/ContextMenuItem.vue';
import CustomButton from '@/components/UI/CustomButton.vue';
import Splitter from '@/components/Splitter/index.vue';
import { detectTranslationLanguage } from '@/utils/text';
import {
  type AiOcrSectionKind,
  type ScreenshotRecognitionResult,
  type RecognitionSection,
  transcriptSections
} from '../../utils/ocrTranscript';
import {
  getScreenshotTranslationTarget,
  saveScreenshotTranslationTarget,
  resolveScreenshotTarget
} from '../../utils/translationLanguages';
import { translateParagraphs } from '../screenshot/core/translateParagraphs';
import type { TranslationParagraph } from '../screenshot/core/OcrLayoutReflow';
import { readerMessages } from './messages';
import { createOcrTextMeasurer } from '../../utils/ocrTextMetrics';
import {
  type OcrTextBlock,
  sortOcrTextBlocksByReadingOrder
} from '@/plugins/screenshot/utils/ocr';
import {
  recognizeScreenshotText,
  requireScreenshotPlugin,
  screenshotCapabilityError
} from '@/plugins/screenshot/utils/recognition';
import { PIN_SHADOW_INSET } from '@/plugins/screenshot/utils/pinWindow';
import { usePinDrag } from './usePinDrag';

const { t, te, locale } = useI18n({ useScope: 'global' });
const { t: m } = useI18n({ useScope: 'local', messages: readerMessages });

const containerRef = ref<HTMLDivElement>();
const appWindow = ref<Window | null>(null);
const pinShadowInset = `${PIN_SHADOW_INSET}px`;
const { isPinDragging, startPinDrag, movePinDrag, endPinDrag } = usePinDrag(
  () => appWindow.value
);
const ocrPreviewStageRef = ref<HTMLDivElement>();
const ocrPreviewImageRef = ref<HTMLImageElement>();
const ocrResultScrollRef = ref<HTMLDivElement>();
const ocrRecordElements = new Map<string, HTMLElement>();

const imageData = ref<string>('');
const imageBlobUrl = ref<string>('');
const mode = ref<'pin' | 'ocr'>('pin');
const ocrText = ref('');
const ocrRecords = ref<OcrRecord[]>([]);
const ocrTextBlocks = ref<OcrTextBlock[]>([]);
const activeRecordId = ref<string | null>(null);
const ocrLoading = ref(false);
const ocrError = ref('');
const recognitionEngine = ref<'pending' | 'ai' | 'rapidocr'>('pending');
const recognitionModelName = ref('');
const ocrFileName = ref('');
const imageWidth = ref(0);
const imageHeight = ref(0);
const initialWindowSize = ref({ width: 0, height: 0 });
const ocrPreviewScale = ref(1);

let ocrPreviewResizeObserver: ResizeObserver | null = null;

const ocrSelectionTranslation = ref<{
  sourceText: string;
  translatedText: string;
} | null>(null);
const isResultPaneCollapsed = ref(false);

const isTranslating = ref(false);
const translatedRecordCount = ref(0);
const translationRecordCount = ref(0);
// Installed plugins can run on a host whose locale catalog predates these keys.
const translatingLabel = computed(() =>
  te('pin.translating') ? t('pin.translating') : t('common.loading')
);
const translationProgressLabel = computed(() => {
  const progress = {
    completed: translatedRecordCount.value,
    total: translationRecordCount.value
  };
  return te('pin.translationProgress')
    ? t('pin.translationProgress', progress)
    : `${translatingLabel.value} ${progress.completed}/${progress.total}`;
});
const showTranslateMenu = ref(false);
const translateMenuAnchorRef = ref<HTMLElement>();
const translateMenuStyle = ref<CSSProperties>({});
type TranslateEngine = 'google' | 'bing' | 'offline' | 'local-ai';
const currentTranslateEngine = ref<TranslateEngine>('bing');
const showOcrLanguageMenu = ref(false);
const ocrLanguageMenuAnchorRef = ref<HTMLElement>();
const ocrLanguageMenuStyle = ref<CSSProperties>({});
type OcrLanguageValue = 'auto' | 'zh' | 'zh-tw' | 'en' | 'ja' | 'ko';
const currentOcrLanguage = ref<OcrLanguageValue>('auto');

interface OcrRecord extends TranslationParagraph {
  id: string;
  kind: AiOcrSectionKind;
  confidence: number | null;
  sourceBlockIds: string[];
  translatedBy?: string;
  selected: boolean;
}
const viewModes = ['source', 'translated', 'bilingual'] as const;
const readerView = ref<(typeof viewModes)[number]>('source');
const alternate = ref<{ text: string; engine: string } | null>(null);
const translateTarget = ref(getScreenshotTranslationTarget());
const failedRecords = computed(() =>
  ocrRecords.value.filter((record) => record.translationStatus === 'failed')
);
const hasTranslations = computed(() =>
  ocrRecords.value.some((record) => record.translatedText !== undefined)
);
let recognitionJob: AbortController | undefined;
let translationJob: AbortController | undefined;

const translateEngines = computed(() => [
  { value: 'google' as const, label: 'Google', short: 'G' },
  { value: 'bing' as const, label: t('translate.bingTranslate'), short: 'B' },
  {
    value: 'offline' as const,
    label: t('translate.offlineTranslate'),
    short: t('translate.offlineMark')
  },
  {
    value: 'local-ai' as const,
    label: t('translate.localAiTranslate'),
    short: 'AI'
  }
]);

const ocrLanguages = computed(() => [
  { value: 'auto' as const, label: t('pin.ocrLanguageAuto') },
  { value: 'zh' as const, label: t('pin.ocrLanguageZh') },
  { value: 'zh-tw' as const, label: t('pin.ocrLanguageZhTw') },
  { value: 'en' as const, label: t('pin.ocrLanguageEn') },
  { value: 'ja' as const, label: t('pin.ocrLanguageJa') },
  { value: 'ko' as const, label: t('pin.ocrLanguageKo') }
]);

const normalizeOcrLanguage = (language: unknown): OcrLanguageValue => {
  const normalized =
    typeof language === 'string' ? language.trim().toLowerCase() : '';
  if (
    normalized === 'auto' ||
    normalized === 'zh' ||
    normalized === 'zh-tw' ||
    normalized === 'en' ||
    normalized === 'ja' ||
    normalized === 'ko'
  ) {
    return normalized;
  }
  return 'auto';
};

const currentOcrLanguageLabel = computed(() => {
  return (
    ocrLanguages.value.find((item) => item.value === currentOcrLanguage.value)
      ?.label || t('pin.ocrLanguageAuto')
  );
});

const translationResultLabel = computed(() => t('pin.translationResult'));

const updateFloatingMenuStyle = (
  anchor: HTMLElement | undefined,
  target: typeof translateMenuStyle
) => {
  if (!anchor) {
    target.value = {};
    return;
  }

  const rect = anchor.getBoundingClientRect();
  const estimatedMenuWidth = 180;
  const viewportPadding = 8;
  const left = Math.min(
    Math.max(
      rect.left + rect.width / 2,
      viewportPadding + estimatedMenuWidth / 2
    ),
    window.innerWidth - viewportPadding - estimatedMenuWidth / 2
  );

  target.value = {
    left: `${left}px`,
    bottom: `${Math.max(8, window.innerHeight - rect.top + 8)}px`
  };
};

const updateFloatingMenuStyles = () => {
  if (showTranslateMenu.value) {
    updateFloatingMenuStyle(translateMenuAnchorRef.value, translateMenuStyle);
  }
  if (showOcrLanguageMenu.value) {
    updateFloatingMenuStyle(
      ocrLanguageMenuAnchorRef.value,
      ocrLanguageMenuStyle
    );
  }
};

const scale = ref(1);
const showZoomInfo = ref(false);
const isResizing = ref(false);
let zoomInfoTimer: ReturnType<typeof setTimeout> | null = null;

const showContextMenu = ref(false);
const contextMenuRef = ref<InstanceType<typeof ContextMenuSurface>>();
const contextMenuStyle = ref<CSSProperties>();
const isAlwaysOnTop = ref(true);

// An updated plugin can also be installed on a host with the older catalog.
const destroyPinLabel = computed(() => {
  if (te('pin.destroyPin')) return t('pin.destroyPin');
  return locale.value === 'en-US' ? 'Destroy Pin' : '销毁贴图';
});

let unlistenImageData: (() => void) | null = null;
let ocrRequestId = 0;

const ocrImageMeta = computed(() => {
  if (imageWidth.value > 0 && imageHeight.value > 0) {
    return `${imageWidth.value} × ${imageHeight.value}`;
  }
  return t('pin.screenshotPreview');
});

const ocrStatusText = computed(() => {
  if (ocrLoading.value) return t('pin.recognizing');
  if (ocrError.value) return t('pin.recognizeFailed');
  if (ocrText.value.trim()) return t('pin.recognizeSuccess');
  return t('pin.noTextRecognized');
});

const recognitionSourceLabel = computed(() => {
  if (ocrLoading.value) return t('pin.recognizing');
  if (recognitionEngine.value === 'rapidocr') return 'RapidOCR';
  if (recognitionEngine.value === 'ai') return t('pin.aiVision');
  return ocrError.value ? t('pin.recognizeFailed') : m('reader');
});

const recognitionModelTitle = computed(() => {
  const source = recognitionSourceLabel.value;
  return recognitionModelName.value
    ? `${source} · ${recognitionModelName.value}`
    : source;
});

const selectedOcrRecords = computed(() =>
  ocrRecords.value.filter((record) => record.selected)
);

const imageSelectionHint = computed(() => {
  if (
    ocrLoading.value &&
    !ocrText.value.trim() &&
    ocrTextBlocks.value.length === 0
  ) {
    return t('pin.selectableTextPreparing');
  }
  if (ocrTextBlocks.value.length > 0) {
    return t('pin.nativeTextSelectionHint');
  }
  if (ocrText.value.trim()) {
    return m('missingBoxes');
  }
  return '';
});

const ocrTextMeasure = createOcrTextMeasurer();

const syncOcrPreviewScale = (): void => {
  const image = ocrPreviewImageRef.value;
  const naturalWidth = image?.naturalWidth || imageWidth.value;
  const renderedWidth = image?.getBoundingClientRect().width || 0;
  if (naturalWidth <= 0 || renderedWidth <= 0) return;

  const nextScale = renderedWidth / naturalWidth;
  if (Math.abs(ocrPreviewScale.value - nextScale) > 0.001) {
    ocrPreviewScale.value = nextScale;
  }
};

const observeOcrPreviewSize = (): void => {
  ocrPreviewResizeObserver?.disconnect();
  if (!ocrPreviewStageRef.value) return;

  ocrPreviewResizeObserver = new ResizeObserver(syncOcrPreviewScale);
  ocrPreviewResizeObserver.observe(ocrPreviewStageRef.value);
  syncOcrPreviewScale();
};

/**
 * 计算每个 RapidOCR 文字块在图片上的定位样式。
 * 使用百分比坐标，无论图片如何缩放都能正确定位。
 */
const getOcrBlockStyle = (block: OcrTextBlock): CSSProperties => {
  if (imageWidth.value <= 0 || imageHeight.value <= 0) {
    return { display: 'none' };
  }
  return {
    position: 'absolute',
    left: `${(block.x / imageWidth.value) * 100}%`,
    top: `${(block.y / imageHeight.value) * 100}%`,
    width: `${(block.width / imageWidth.value) * 100}%`,
    height: `${(block.height / imageHeight.value) * 100}%`
  };
};

/**
 * 透明文本本身保持可选择，并沿 X 轴匹配 RapidOCR 的实际文字框。
 * 不能用固定宽度裁剪文本，否则图片缩放后拖选会在一行文字中途结束。
 */
const getOcrBlockTextStyle = (block: OcrTextBlock): CSSProperties => {
  const textWidth = ocrTextMeasure.width(block.text);
  const renderedBlockWidth = block.width * ocrPreviewScale.value;
  const scaleX =
    textWidth > 0 && renderedBlockWidth > 0
      ? renderedBlockWidth / textWidth
      : 1;

  return {
    transform: `scaleX(${scaleX})`
  };
};

const blockToRecordMap = computed(() => {
  const ids = new Map<string, string>();
  for (const record of ocrRecords.value) {
    for (const blockId of record.sourceBlockIds) ids.set(blockId, record.id);
  }
  return new Map(
    ocrTextBlocks.value.map((block, index) => [index, ids.get(block.id)])
  );
});

/**
 * 预计算：当前联动高亮的文字块索引集合。
 * 只在 activeRecordId 或 blockToRecordMap 变化时重新计算。
 */
const linkedBlockIndices = computed(() => {
  const set = new Set<number>();
  if (!activeRecordId.value) return set;
  for (const [index, recordId] of blockToRecordMap.value) {
    if (recordId === activeRecordId.value) {
      set.add(index);
    }
  }
  return set;
});

const setOcrRecordElement = (recordId: string, element: unknown): void => {
  if (element instanceof HTMLElement) {
    ocrRecordElements.set(recordId, element);
  } else {
    ocrRecordElements.delete(recordId);
  }
};

const revealOcrRecord = (recordId: string): void => {
  void nextTick(() => {
    const container = ocrResultScrollRef.value;
    const record = ocrRecordElements.get(recordId);
    if (!container || !record) return;

    const containerRect = container.getBoundingClientRect();
    const recordRect = record.getBoundingClientRect();
    const padding = 8;
    const visibleTop = containerRect.top + padding;
    const visibleBottom = containerRect.bottom - padding;

    if (recordRect.top < visibleTop) {
      container.scrollBy({
        top: recordRect.top - visibleTop,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth'
      });
    } else if (recordRect.bottom > visibleBottom) {
      container.scrollBy({
        top: recordRect.bottom - visibleBottom,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth'
      });
    }
  });
};

/**
 * 点击左侧图片上的文字块时，找到右侧对应的 AI 记录并高亮。
 */
const handleBlockClick = (index: number) => {
  const matchedId = blockToRecordMap.value.get(index);
  if (matchedId && activeRecordId.value === matchedId) {
    activeRecordId.value = null;
  } else {
    activeRecordId.value = matchedId ?? null;
    if (matchedId) {
      revealOcrRecord(matchedId);
    }
  }
};

/**
 * 点击右侧 AI 记录时，高亮左侧图片上对应的文字块。
 */
const handleRecordLinkClick = (recordId: string) => {
  activeRecordId.value = activeRecordId.value === recordId ? null : recordId;
};

const selectedOcrRecordCount = computed(() => selectedOcrRecords.value.length);

const buildDisplayTextFromRecords = (records: OcrRecord[]): string => {
  if (
    readerView.value === 'source' &&
    records.length === ocrRecords.value.length
  )
    return ocrText.value;
  return records
    .map((record) => {
      if (
        readerView.value === 'source' ||
        !record.translatedText ||
        record.translatedText === record.text
      )
        return record.text;
      return readerView.value === 'bilingual'
        ? record.text + '\n' + record.translatedText
        : record.translatedText;
    })
    .join('\n\n');
};
const toggleAllRecords = () => {
  const select = selectedOcrRecordCount.value !== ocrRecords.value.length;
  for (const record of ocrRecords.value) record.selected = select;
};

const formatOcrFileName = () => {
  const date = new Date();
  const pad = (value: number) => value.toString().padStart(2, '0');
  return `${t('pin.screenshotPrefix')} ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}.png`;
};

interface PinWindowDataPayload {
  mode?: 'pin' | 'ocr';
  imageData?: string;
  text?: string;
  blocks?: unknown[];
}

const updateImageData = (base64Data: string) => {
  imageData.value = base64Data;
  imageWidth.value = 0;
  imageHeight.value = 0;
  initialWindowSize.value = { width: 0, height: 0 };
  if (mode.value === 'ocr') {
    ocrFileName.value = formatOcrFileName();
  }

  if (imageBlobUrl.value) {
    URL.revokeObjectURL(imageBlobUrl.value);
    imageBlobUrl.value = '';
  }

  try {
    const base64String = base64Data.split(',')[1] || base64Data;
    const mimeMatch = base64Data.match(/data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';

    const binaryString = atob(base64String);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const blob = new Blob([bytes], { type: mimeType });
    imageBlobUrl.value = URL.createObjectURL(blob);
  } catch (error) {
    logger.error('[PIN窗口] 转换 Blob URL 失败', error);
    imageBlobUrl.value = base64Data;
  }
};

const notifyPinWindowReady = async () => {
  await nextTick();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  try {
    await appWindow.value?.emit('pin-window-ready');
  } catch (error) {
    logger.error('[PIN窗口] 发送 ready 事件失败', error);
  }
};

const applyPinWindowData = (payload: PinWindowDataPayload): boolean => {
  if (!payload?.imageData) {
    logger.error('[PIN窗口] 收到的事件数据格式不正确');
    return false;
  }

  const nextMode = payload.mode === 'ocr' ? 'ocr' : 'pin';
  if (mode.value === nextMode && payload.imageData === imageData.value) {
    return false;
  }

  recognitionJob?.abort();
  cancelTranslation();
  endPinDrag();
  mode.value = nextMode;
  updateImageData(payload.imageData);
  closeContextMenu();

  if (mode.value === 'ocr') {
    setOcrTextFromPlainText(payload.text || '');
    ocrTextMeasure.clear();
    ocrError.value = '';
    recognizeCurrentImage();
  } else {
    ocrRequestId++;
    ocrLoading.value = false;
    ocrError.value = '';
    ocrText.value = '';
    ocrRecords.value = [];
    ocrTextBlocks.value = [];
    activeRecordId.value = null;
  }

  return true;
};

const toRecords = (
  sections: RecognitionSection[],
  blocks: OcrTextBlock[]
): OcrRecord[] => {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  return sections.map((section, index) => ({
    id: `record-${index}`,
    kind: section.type,
    text: section.text,
    sourceBlockIds: section.sourceBlockIds,
    confidence: section.confidence,
    selected: false,
    blocks: section.sourceBlockIds.flatMap((id) => byId.get(id) ?? []),
    isCodeBlock: section.type === 'code',
    isStructuredBlock:
      section.type === 'table' && section.sourceBlockIds.length > 0
  }));
};
const applyRecognitionResult = (result: ScreenshotRecognitionResult) => {
  ocrText.value = result.text;
  ocrRecords.value = toRecords(result.sections, result.blocks);
  ocrTextBlocks.value = sortOcrTextBlocksByReadingOrder(
    result.blocks.filter((b) => b.width > 0 && b.height > 0)
  );
  recognitionEngine.value = result.engine;
  recognitionModelName.value = result.modelName;
  const other = result.engine === 'ai' ? 'rapidocr' : 'ai';
  const otherText = result.originals[other];
  alternate.value =
    otherText && otherText !== result.text
      ? {
          text: otherText,
          engine: other === 'rapidocr' ? 'RapidOCR' : t('pin.aiVision')
        }
      : null;
};

const recognizeCurrentImage = async () => {
  if (!imageData.value) return;
  recognitionJob?.abort();
  cancelTranslation();
  const job = new AbortController();
  recognitionJob = job;
  const requestId = ++ocrRequestId;
  ocrSelectionTranslation.value = null;
  readerView.value = 'source';
  ocrLoading.value = true;
  ocrError.value = '';
  activeRecordId.value = null;
  const startedAt = Date.now();
  try {
    const result = await recognizeScreenshotText(
      imageData.value,
      currentOcrLanguage.value,
      (blocks) => {
        if (!job.signal.aborted && !ocrText.value.trim())
          ocrTextBlocks.value = sortOcrTextBlocksByReadingOrder(
            blocks.filter((b) => b.width > 0 && b.height > 0)
          );
      },
      job.signal
    );
    job.signal.throwIfAborted();
    applyRecognitionResult(result);
    logger.debug('[Pin OCR] recognize success', {
      durationMs: Date.now() - startedAt,
      engine: result.engine,
      blocks: result.blocks.length
    });
  } catch (error) {
    if (job.signal.aborted || requestId !== ocrRequestId) return;
    ocrError.value =
      error instanceof Error ? error.message : t('pin.recognizeFailed');
    logger.debug('[Pin OCR] recognize failed', {
      durationMs: Date.now() - startedAt
    });
  } finally {
    if (requestId === ocrRequestId) ocrLoading.value = false;
  }
};

const setOcrTextFromPlainText = (text: string) => {
  ocrText.value = text;
  ocrRecords.value = toRecords(
    transcriptSections(text).map((section) => ({
      ...section,
      confidence: null,
      sourceBlockIds: []
    })),
    []
  );
  alternate.value = null;
  recognitionEngine.value = 'pending';
  recognitionModelName.value = '';
  ocrTextBlocks.value = [];
  activeRecordId.value = null;
};

const handleCopyOcrText = async () => {
  const text = getCopyCandidateText();
  if (!text) return;

  await copyOcrTextToClipboard(text);
};

const copyOcrTextToClipboard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    modal.success(t('pin.copySuccess'));
  } catch (error) {
    logger.error('[PIN窗口] 复制识别文本失败', error);
    modal.error(t('pin.copyFailed'));
  } finally {
    closeContextMenu();
  }
};

const handleSaveOcrText = async () => {
  const text = buildDisplayTextFromRecords(ocrRecords.value);
  if (!text) return;

  try {
    await invoke('save_text_to_file', { text });
    modal.success(t('pin.saveSuccess'));
  } catch (error: any) {
    if (error !== 'SAVE_CANCELLED') {
      logger.error('[PIN窗口] 保存文本失败', error);
      modal.error(t('pin.saveFailed'));
    }
  }
};

const getCopyCandidateText = (): string => {
  const selectedText = getSelectedTextInsideOcrSurface();
  if (selectedText) {
    return selectedText;
  }

  const selectedRecordsText = buildDisplayTextFromRecords(
    selectedOcrRecords.value
  );
  if (selectedRecordsText) {
    return selectedRecordsText;
  }

  return buildDisplayTextFromRecords(ocrRecords.value);
};

const getSelectedTextInsideOcrSurface = (): string => {
  const selection = window.getSelection();
  const surface = containerRef.value?.querySelector('.ocr-reading-surface');
  if (!selection || selection.rangeCount === 0 || !surface) {
    return '';
  }

  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index);
    const ancestor = range.commonAncestorContainer;
    if (surface.contains(ancestor)) {
      return selection.toString();
    }
  }

  return '';
};

const handleSelectionTranslationInput = (event: Event) => {
  const target = event.target as HTMLElement | null;
  if (!target || !ocrSelectionTranslation.value) {
    return;
  }

  ocrSelectionTranslation.value.translatedText = target.innerText.trim();
};

const toggleTranslateMenu = async () => {
  showTranslateMenu.value = !showTranslateMenu.value;
  showOcrLanguageMenu.value = false;
  if (showTranslateMenu.value) {
    await nextTick();
    updateFloatingMenuStyles();
  }
};

const selectTranslateEngine = (engine: TranslateEngine) => {
  currentTranslateEngine.value = engine;
  showTranslateMenu.value = false;
  // 将用户选择保存到后端或本地（可选，这里先简单调用）
  invoke('set_translation_engine', { engine }).catch((err) => {
    logger.error('[PIN窗口] 保存翻译引擎设置失败', err);
  });
};

const toggleOcrLanguageMenu = async () => {
  showOcrLanguageMenu.value = !showOcrLanguageMenu.value;
  showTranslateMenu.value = false;
  if (showOcrLanguageMenu.value) {
    await nextTick();
    updateFloatingMenuStyles();
  }
};

const selectOcrLanguage = (language: OcrLanguageValue) => {
  currentOcrLanguage.value = language;
  showOcrLanguageMenu.value = false;
  invoke('set_ocr_language', { language }).catch((err) => {
    logger.error('[PIN窗口] 保存 OCR 语言设置失败', err);
  });
  if (imageData.value) {
    recognizeCurrentImage();
  }
};

const handleTranslateOcr = async (retryFailed = false) => {
  closeContextMenu();
  showTranslateMenu.value = false;
  showOcrLanguageMenu.value = false;

  if (!ocrText.value.trim() || ocrLoading.value || isTranslating.value) return;

  const selection = retryFailed ? '' : getSelectedTextInsideOcrSurface();
  const queued: TranslationParagraph[] = selection
    ? [{ text: selection, blocks: [], translationStatus: 'pending' }]
    : retryFailed
      ? failedRecords.value
      : selectedOcrRecordCount.value
        ? selectedOcrRecords.value
        : ocrRecords.value;
  if (!queued.length) return;

  const job = new AbortController();
  translationJob = job;
  const signal = job.signal;
  const engine = currentTranslateEngine.value;
  const target = translateTarget.value;
  const provider =
    translateEngines.value.find((item) => item.value === engine)?.label ||
    engine;
  for (const record of queued) {
    if ('id' in record) {
      const targetCode = resolveScreenshotTarget(
        detectTranslationLanguage(record.text),
        target
      );
      (record as OcrRecord).translatedBy =
        provider +
        ' · ' +
        (ocrLanguages.value.find((item) => item.value === targetCode)?.label ||
          targetCode);
    }
  }
  translatedRecordCount.value = 0;
  translationRecordCount.value = queued.length;
  isTranslating.value = true;
  for (const paragraph of queued) {
    paragraph.translationStatus = 'pending';
    paragraph.translationError = undefined;
    paragraph.translatedText = undefined;
  }
  const progress = () => {
    if (signal.aborted) return;
    translatedRecordCount.value++;
    if (
      translatedRecordCount.value === 1 &&
      !selection &&
      readerView.value === 'source'
    )
      readerView.value = 'bilingual';
  };
  try {
    await requireScreenshotPlugin(
      engine === 'local-ai' ? 'local-ai' : 'translation'
    );
    signal.throwIfAborted();
    const activated =
      engine === 'offline' &&
      (await invoke<boolean>('get_offline_model_activated'));
    signal.throwIfAborted();
    await translateParagraphs(
      queued,
      engine,
      target,
      activated,
      signal,
      progress
    );
    signal.throwIfAborted();
    if (selection) {
      if (queued[0].translationStatus === 'failed')
        throw new Error(t('pin.translateFailed'));
      ocrSelectionTranslation.value = {
        sourceText: selection,
        translatedText: queued[0].translatedText || selection
      };
    }
    if (queued.every((p) => p.translationStatus !== 'failed'))
      modal.success(t('pin.translateSuccess'));
  } catch (error) {
    if (signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    for (const paragraph of queued)
      if (paragraph.translationStatus === 'pending')
        paragraph.translationStatus = 'failed';
    modal.error(screenshotCapabilityError(message) ?? message);
  } finally {
    if (translationJob === job) {
      translationJob = undefined;
      isTranslating.value = false;
    }
  }
};

const cancelTranslation = () => {
  translationJob?.abort();
  translationJob = undefined;
  isTranslating.value = false;
  for (const record of ocrRecords.value) {
    if (record.translationStatus === 'pending')
      record.translationStatus = undefined;
  }
};

const handleMinimize = async () => {
  if (!appWindow.value) return;
  const windowRef = appWindow.value as any;
  if (typeof windowRef.minimize === 'function') {
    await windowRef.minimize();
  }
};

const handleToggleMaximize = async () => {
  if (!appWindow.value) return;
  const windowRef = appWindow.value as any;
  const isMaximized =
    typeof windowRef.isMaximized === 'function'
      ? await windowRef.isMaximized()
      : false;

  if (isMaximized && typeof windowRef.unmaximize === 'function') {
    await windowRef.unmaximize();
  } else if (typeof windowRef.maximize === 'function') {
    await windowRef.maximize();
  }
};

const handleImageLoad = async (event: Event) => {
  const img = event.target as HTMLImageElement;
  imageWidth.value = img.naturalWidth;
  imageHeight.value = img.naturalHeight;

  if (mode.value === 'ocr') {
    await nextTick();
    observeOcrPreviewSize();
  }

  if (appWindow.value && initialWindowSize.value.width === 0) {
    try {
      const currentSizeRaw = await appWindow.value.innerSize();
      const scaleFactor = await appWindow.value.scaleFactor();
      const logicalSize = currentSizeRaw.toLogical(scaleFactor);
      initialWindowSize.value = {
        width: logicalSize.width,
        height: logicalSize.height
      };
    } catch (error) {
      logger.error('[PIN窗口] 获取窗口初始尺寸失败', error);
    }
  }
};

const handleWheel = (event: WheelEvent): void => {
  if (!event.ctrlKey) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  void scaleWindow(event.deltaY > 0 ? 0.95 : 1.05);
};

const handleContainerWheel = (event: WheelEvent) => {
  if (mode.value === 'ocr' && event.ctrlKey) {
    handleWheel(event);
  }
};

const showZoomIndicator = () => {
  showZoomInfo.value = true;

  if (zoomInfoTimer) {
    clearTimeout(zoomInfoTimer);
  }

  zoomInfoTimer = setTimeout(() => {
    showZoomInfo.value = false;
  }, 1000);
};

const handleContextMenu = async (event: MouseEvent): Promise<void> => {
  event.preventDefault();
  event.stopPropagation();
  contextMenuStyle.value = { visibility: 'hidden' };
  showContextMenu.value = true;
  await nextTick();

  const menu = contextMenuRef.value?.element;
  if (!menu) return;

  const inset = 4;
  const { innerWidth, innerHeight } = window;
  const { offsetWidth, offsetHeight } = menu;
  // A native popup can extend beyond a tiny webview while retaining normal
  // desktop hit targets. The HTML menu stays scrollable if native menus fail.
  if (mode.value === 'pin' && (innerWidth < 156 || innerHeight < 132)) {
    try {
      const native = await Menu.new({
        items: [
          {
            text: isAlwaysOnTop.value ? t('pin.togglePin') : t('pin.pinWindow'),
            action: handleToggleAlwaysOnTop
          },
          { text: t('pin.resetZoom'), action: handleResetZoom },
          { text: t('pin.copyImage'), action: handleCopyImage },
          { text: t('pin.saveImage'), action: handleSaveImage },
          { text: destroyPinLabel.value, action: handleClose }
        ]
      });
      try {
        showContextMenu.value = false;
        await native.popup(
          new LogicalPosition(event.clientX, event.clientY),
          appWindow.value ?? undefined
        );
        return;
      } finally {
        await native.close();
      }
    } catch {
      showContextMenu.value = true;
      await nextTick();
    }
  }
  contextMenuStyle.value = {
    left:
      Math.max(
        inset,
        Math.min(event.clientX, innerWidth - inset - offsetWidth)
      ) + 'px',
    top:
      Math.max(
        inset,
        Math.min(event.clientY, innerHeight - inset - offsetHeight)
      ) + 'px'
  };
  if (event.button !== 2) {
    await nextTick();
    contextMenuRef.value?.element
      ?.querySelector<HTMLButtonElement>('button')
      ?.focus({ preventScroll: true });
  }
};

const closeContextMenu = () => {
  showContextMenu.value = false;
  showTranslateMenu.value = false;
  showOcrLanguageMenu.value = false;
};

const handleWindowBlur = (): void => {
  endPinDrag();
  closeContextMenu();
};

// 切换置顶状态
const handleToggleAlwaysOnTop = async () => {
  if (!appWindow.value) return;

  isAlwaysOnTop.value = !isAlwaysOnTop.value;
  await appWindow.value.setAlwaysOnTop(isAlwaysOnTop.value);
  closeContextMenu();
};

const scaleWindow = async (factor: number): Promise<void> => {
  if (appWindow.value && !isResizing.value) {
    isResizing.value = true;
    try {
      const currentSizeRaw = await appWindow.value.innerSize();
      const currentSize = currentSizeRaw.toLogical(
        await appWindow.value.scaleFactor()
      );
      const isPin = mode.value === 'pin';
      const shadowSpace = isPin ? 2 * PIN_SHADOW_INSET : 0;
      const newWidth = Math.round((currentSize.width - shadowSpace) * factor);
      const newHeight = Math.round((currentSize.height - shadowSpace) * factor);

      const minSize = 50;
      const maxSize = 3000;

      if (
        newWidth >= minSize &&
        newWidth <= maxSize &&
        newHeight >= minSize &&
        newHeight <= maxSize
      ) {
        await appWindow.value.setSize(
          new LogicalSize(newWidth + shadowSpace, newHeight + shadowSpace)
        );
        const originalWidth = isPin
          ? initialWindowSize.value.width - shadowSpace
          : imageWidth.value;
        if (originalWidth > 0) {
          scale.value = newWidth / originalWidth;
        }

        showZoomIndicator();
      }
    } catch (error) {
      logger.error('[PIN窗口] 窗口缩放失败', error);
    } finally {
      setTimeout(() => {
        isResizing.value = false;
      }, 100);
    }
  }
};

const handleResetZoom = async () => {
  if (
    appWindow.value &&
    initialWindowSize.value.width > 0 &&
    initialWindowSize.value.height > 0
  ) {
    try {
      await appWindow.value.setSize(
        new LogicalSize(
          initialWindowSize.value.width,
          initialWindowSize.value.height
        )
      );
      scale.value = 1;
      showZoomIndicator();
    } catch (error) {
      logger.error('[PIN窗口] 重置缩放失败', error);
    }
  }
  closeContextMenu();
};

const handleCopyImage = async () => {
  closeContextMenu();
  try {
    await invoke('copy_image_to_clipboard', { imageData: imageData.value });
    modal.success(t('pin.copySuccess'));
    await appWindow.value?.close();
  } catch {
    modal.error(t('pin.copyFailed'));
  }
};

const handleSaveImage = async () => {
  closeContextMenu();
  try {
    await appWindow.value?.hide();
    await invoke('save_pin_image', { imageData: imageData.value });
    modal.success(t('pin.saveSuccess'));
    await appWindow.value?.close();
  } catch (error) {
    await appWindow.value?.show();
    if (error !== 'SAVE_CANCELLED') modal.error(t('pin.saveFailed'));
  }
};

const handleClose = async () => {
  if (appWindow.value) {
    recognitionJob?.abort();
    cancelTranslation();
    await appWindow.value.close();
  }
};

const globalContextMenuHandler = (e: MouseEvent) => {
  e.preventDefault();
};

const handleClickOutside = (event: MouseEvent) => {
  const target = event.target as HTMLElement;
  if (
    !contextMenuRef.value?.element?.contains(target) &&
    !target.closest('.ocr-engine-btn-group') &&
    !target.closest('.translate-btn-group') &&
    !target.closest('.ocr-floating-menu')
  ) {
    closeContextMenu();
  }
};

const handleKeydown = (event: KeyboardEvent): void => {
  if (event.isComposing) return;
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    event.preventDefault();
    void handleContextMenu(
      new MouseEvent('contextmenu', {
        clientX: window.innerWidth / 2,
        clientY: window.innerHeight / 2
      })
    );
    return;
  }
  if (
    showContextMenu.value &&
    ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
  ) {
    const items = Array.from(
      contextMenuRef.value?.element?.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)'
      ) ?? []
    );
    if (items.length) {
      const current = items.indexOf(
        document.activeElement as HTMLButtonElement
      );
      const index =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : event.key === 'ArrowDown'
              ? (current + 1) % items.length
              : current <= 0
                ? items.length - 1
                : current - 1;
      items[index].focus();
      event.preventDefault();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (
      showContextMenu.value ||
      showTranslateMenu.value ||
      showOcrLanguageMenu.value
    )
      closeContextMenu();
    else if (isTranslating.value) cancelTranslation();
    else void handleClose();
    event.preventDefault();
  } else if (event.ctrlKey || event.metaKey) {
    if (event.key === '0') {
      // Ctrl/Cmd + 0 重置缩放到原始尺寸
      event.preventDefault();
      handleResetZoom();
    } else if (event.key === '=' || event.key === '+') {
      // Ctrl/Cmd + + 放大（增加 5%）
      event.preventDefault();
      void scaleWindow(1.05);
    } else if (event.key === '-') {
      // Ctrl/Cmd + - 缩小（减少 5%）
      event.preventDefault();
      void scaleWindow(0.95);
    }
  }
};

const hydratePinWindowData = async () => {
  if (!appWindow.value) return;

  try {
    const payload = await invoke<PinWindowDataPayload | null>(
      'get_pin_window_data',
      { label: appWindow.value.label }
    );
    if (payload) {
      const applied = applyPinWindowData(payload);
      if (applied) {
        await notifyPinWindowReady();
      }
    }
  } catch (error) {
    logger.error('[PIN窗口] 主动获取窗口数据失败', error);
  }
};

onMounted(async () => {
  if (!containerRef.value) {
    return;
  }

  try {
    const [translationEngine, ocrLanguage] = await Promise.all([
      invoke<string>('get_translation_engine'),
      invoke<string>('get_ocr_language')
    ]);

    if (
      translationEngine === 'google' ||
      translationEngine === 'bing' ||
      translationEngine === 'offline' ||
      translationEngine === 'local-ai'
    ) {
      currentTranslateEngine.value = translationEngine;
    }
    currentOcrLanguage.value = normalizeOcrLanguage(ocrLanguage);
  } catch (error) {
    logger.error('[PIN窗口] 读取默认 OCR/翻译设置失败', error);
  }

  try {
    appWindow.value = Window.getCurrent();

    try {
      unlistenImageData = await appWindow.value.listen(
        'pin-window-data',
        (event: any) => {
          const applied = applyPinWindowData(event.payload);
          if (applied) {
            void notifyPinWindowReady();
          }
        }
      );
      await hydratePinWindowData();
    } catch (error) {
      logger.error('[PIN窗口] 设置事件监听失败', error);
    }
  } catch (error) {
    logger.error('[PIN窗口] 初始化错误', error);
    if (appWindow.value) {
      try {
        await appWindow.value.show();
      } catch (showError) {
        logger.error('[PIN窗口] 显示窗口失败', showError);
      }
    }
  }

  document.addEventListener('click', handleClickOutside);
  document.addEventListener('keydown', handleKeydown, true);
  document.addEventListener('contextmenu', globalContextMenuHandler, true);
  window.addEventListener('resize', updateFloatingMenuStyles);
  window.addEventListener('resize', syncOcrPreviewScale);
  window.addEventListener('scroll', updateFloatingMenuStyles, true);
  window.addEventListener('blur', handleWindowBlur);

  if (document.body) {
    document.body.oncontextmenu = (e) => {
      e.preventDefault();
      return false;
    };
  }
});

onUnmounted(() => {
  ocrRequestId++;
  recognitionJob?.abort();
  cancelTranslation();
  ocrTextMeasure.clear();
  endPinDrag();
  if (imageBlobUrl.value) {
    URL.revokeObjectURL(imageBlobUrl.value);
  }

  if (unlistenImageData) {
    unlistenImageData();
  }

  document.removeEventListener('click', handleClickOutside);
  document.removeEventListener('keydown', handleKeydown, true);
  document.removeEventListener('contextmenu', globalContextMenuHandler, true);
  window.removeEventListener('resize', updateFloatingMenuStyles);
  window.removeEventListener('resize', syncOcrPreviewScale);
  window.removeEventListener('scroll', updateFloatingMenuStyles, true);
  window.removeEventListener('blur', handleWindowBlur);

  ocrPreviewResizeObserver?.disconnect();

  if (document.body) {
    document.body.oncontextmenu = null;
  }

  if (zoomInfoTimer) {
    clearTimeout(zoomInfoTimer);
  }
});
</script>

<style scoped lang="scss">
.pin-container {
  @apply w-full h-full relative overflow-hidden select-none;

  --primary-color: var(--el-color-primary);

  user-select: none;

  &.ocr-mode {
    @apply flex flex-col;

    background: transparent;
  }

  .reader-controls,
  .reader-notice,
  .target-choice {
    @apply flex flex-wrap items-center justify-between gap-2 border-b border-ocr px-3 py-1.5 text-ui-caption text-ocr-secondary;
  }

  .reader-select {
    @apply cursor-pointer rounded-ui border border-ocr bg-ocr-panel px-1.5 py-1 text-ocr;
  }

  .reader-link {
    @apply rounded-ui border-0 bg-transparent px-1 text-primary hover:bg-ui-hover focus-visible:outline;
  }

  .reader-alt {
    @apply mb-2 rounded-ui border border-ocr p-2 text-ui-caption text-ocr-secondary;
  }

  .reader-alt summary,
  .record-actions summary {
    @apply cursor-pointer;
  }

  .reader-alt pre {
    @apply my-2 whitespace-pre-wrap select-text;
  }

  .record-actions {
    @apply mb-1 flex items-start justify-between gap-2 text-ui-caption text-ocr-muted;
  }

  .record-actions input,
  .reader-controls input {
    accent-color: var(--primary-color);
  }

  .pin-context-menu
    :deep(.context-menu-item:not(:disabled):is(:hover, :focus-visible)) {
    color: var(--workspace-nav-heading);
    background-color: color-mix(
      in srgb,
      var(--workspace-nav-heading) 10%,
      var(--settings-surface)
    );
  }

  .pin-context-menu
    :deep(.context-menu-item.is-danger:is(:hover, :focus-visible)) {
    color: var(--el-color-danger);
    background-color: color-mix(
      in srgb,
      var(--el-color-danger) 12%,
      var(--settings-surface)
    );
  }

  .image-wrapper {
    @apply absolute z-10 cursor-grab;

    --pin-outline-color: color-mix(
      in srgb,
      var(--el-color-white) 34%,
      transparent
    );
    --pin-shadow-color: color-mix(
      in srgb,
      var(--el-color-black) 16%,
      transparent
    );

    inset: var(--pin-shadow-inset);
    box-shadow:
      0 0 0 1px var(--pin-outline-color),
      0 2px 8px var(--pin-shadow-color);

    &.is-dragging {
      @apply cursor-grabbing;

      --pin-outline-color: color-mix(
        in srgb,
        var(--el-color-primary-light-3) 34%,
        transparent
      );
      --pin-shadow-color: color-mix(
        in srgb,
        var(--el-color-primary) 16%,
        transparent
      );
    }

    img {
      @apply block h-full w-full select-none object-contain;

      user-select: none;
      -webkit-user-drag: none;
    }
  }

  // AI OCR workspace: compact source metadata, selectable image, structured result.
  .ocr-shell {
    @apply flex flex-1 flex-col min-h-0 overflow-hidden bg-ocr-shell text-ocr border border-ocr;

    backdrop-filter: blur(16px);
    border-radius: 12px;

    .ocr-header {
      @apply flex flex-shrink-0 flex-col;

      border-bottom: 1px solid
        color-mix(in srgb, var(--ocr-border) 72%, transparent);

      .ocr-titlebar {
        @apply flex items-center justify-between;

        gap: 12px;
        height: 54px;
        padding: 7px 10px 7px 14px;
      }

      .ocr-title-copy {
        @apply flex min-w-0 flex-1 items-center;

        gap: 12px;
      }

      .ocr-window-title {
        @apply flex items-center text-ocr;

        flex: 0 0 auto;
        gap: 8px;
        font-size: 14px;
        font-weight: 650;
      }

      .ocr-source-inline {
        @apply flex min-w-0 items-center text-ocr-muted;

        gap: 5px;
        font-size: 11px;
        line-height: 1;

        .ocr-source-name {
          @apply truncate;

          max-width: min(32vw, 240px);
        }

        .ocr-meta-dot {
          opacity: 0.72;
        }
      }

      .ocr-title-actions {
        @apply flex flex-shrink-0 items-center;

        gap: 10px;
      }

      .ocr-engine-status {
        @apply flex items-center rounded-full;

        gap: 5px;
        max-width: 180px;
        height: 26px;
        padding: 0 9px;
        font-size: 11px;
        font-weight: 650;
        color: var(--primary-color);
        background: color-mix(in srgb, var(--primary-color) 10%, transparent);
        border: 1px solid
          color-mix(in srgb, var(--primary-color) 22%, transparent);

        span {
          @apply truncate;
        }

        .ocr-loading-icon {
          flex: 0 0 auto;
          animation: spin 0.8s linear infinite;
        }
      }

      .ocr-window-controls {
        @apply flex flex-shrink-0 items-center text-ocr;

        gap: 6px;

        .ocr-window-divider {
          width: 1px;
          height: 16px;
          margin: 0 1px;
          background: var(--ocr-border);
        }

        .ocr-window-btn {
          @apply flex items-center justify-center rounded-md transition-colors duration-150;

          width: 24px;
          height: 24px;

          &:hover {
            @apply bg-ocr-panel-hover;
          }
        }
      }
    }

    .ocr-reading-surface {
      @apply relative flex-1 min-h-0 overflow-hidden;

      padding: 10px 10px 0;
      margin-top: 0;
      background: transparent;
      border: 0;
      border-radius: 0;
      box-shadow: none;

      .ocr-result-layout {
        gap: 10px;
        height: 100%;

        :deep(.splitter-divider) {
          top: 0;
          width: 10px;
          height: 100%;
          background: transparent;
        }

        :deep(.splitter-divider-line) {
          left: 5px;
          width: 2px;
          height: 28px;
          background: color-mix(in srgb, var(--ocr-border) 88%, transparent);
          border-radius: 999px;
          transition:
            height 0.15s ease,
            background-color 0.15s ease;
        }

        :deep(.splitter-divider:hover .splitter-divider-line) {
          height: 44px;
          background: var(--primary-color);
        }
      }

      .ocr-preview-pane,
      .ocr-record-pane {
        @apply min-h-0 overflow-hidden bg-ocr-panel border border-ocr;

        width: 100%;
        height: 100%;
        padding: 0;
        border-radius: 9px;
        box-shadow: var(--ocr-panel-shadow);
      }

      .ocr-preview-pane {
        @apply flex flex-col;

        position: relative;
        background: color-mix(
          in srgb,
          var(--ocr-panel-bg) 92%,
          var(--ocr-shell-bg)
        );
      }

      .ocr-pane-header {
        @apply flex flex-shrink-0 items-center justify-between;

        gap: 10px;
        min-height: 51px;
        padding: 9px 12px;
        border-bottom: 1px solid
          color-mix(in srgb, var(--ocr-border) 64%, transparent);

        .ocr-pane-heading {
          @apply flex min-w-0 flex-col;

          gap: 3px;
        }

        strong {
          font-size: 12px;
          font-weight: 650;
          color: var(--ocr-text);
        }

        span {
          font-size: 10px;
          line-height: 1.3;
          color: var(--ocr-text-muted);
        }
      }

      .ocr-pane-header-actions {
        @apply flex flex-shrink-0 items-center;

        gap: 5px;
      }

      .ocr-panel-toggle {
        @apply flex flex-shrink-0 items-center justify-center rounded-md text-ocr-secondary;

        gap: 4px;
        height: 27px;
        padding: 0 7px;
        font-size: 10px;
        background: color-mix(
          in srgb,
          var(--ocr-panel-hover-bg) 55%,
          transparent
        );
        border: 1px solid color-mix(in srgb, var(--ocr-border) 72%, transparent);

        &:hover {
          color: var(--primary-color);
          background: color-mix(
            in srgb,
            var(--primary-color) 8%,
            var(--ocr-panel-bg)
          );
          border-color: color-mix(
            in srgb,
            var(--primary-color) 28%,
            var(--ocr-border)
          );
        }

        &.icon-only {
          width: 27px;
          padding: 0;
        }
      }

      .ocr-preview-canvas {
        @apply flex min-h-0 flex-1 items-center justify-center overflow-hidden;

        padding: 12px;
        background:
          linear-gradient(
              135deg,
              color-mix(in srgb, var(--ocr-border) 17%, transparent) 25%,
              transparent 25%
            )
            0 0 / 16px 16px,
          linear-gradient(
              315deg,
              color-mix(in srgb, var(--ocr-border) 17%, transparent) 25%,
              transparent 25%
            )
            0 0 / 16px 16px;
      }

      .ocr-preview-stage {
        position: relative;
        width: fit-content;
        max-width: 100%;
        margin: auto;

        img {
          display: block;
          max-width: 100%;
          max-height: calc(100vh - 194px);
          user-select: none;
          border-radius: 5px;
          box-shadow: 0 8px 24px
            color-mix(in srgb, var(--ocr-text) 12%, transparent);
        }

        &.has-text-overlay img {
          pointer-events: none;
        }
      }

      .ocr-text-block-layer {
        position: absolute;
        inset: 0;
        overflow: hidden;
        cursor: text;
        user-select: text;
        border-radius: 5px;

        // 选中高亮：半透明主题色，让用户看到选中了哪些文字块
        ::selection {
          background: color-mix(in srgb, var(--primary-color) 32%, transparent);
        }
      }

      .ocr-text-block-item {
        // 文字透明不可见，但可选——参考 Umi-OCR 的透明文字层实现
        display: block;
        overflow: visible;
        font-family: 'Microsoft YaHei', 'PingFang SC', 'Segoe UI', Arial,
          sans-serif;
        font-size: 14px;
        line-height: 1.6;
        color: transparent;
        word-break: break-word;
        pointer-events: auto;
        cursor: pointer;
        user-select: text;
        transition: background-color 0.12s ease;

        .ocr-text-block-text {
          display: inline-block;
          white-space: pre;
          transform-origin: top left;
        }

        // 悬停时显示半透明背景框，提示此处有可选文字
        &:hover {
          background: color-mix(in srgb, var(--primary-color) 18%, transparent);
        }

        // 与右侧记录联动时，显示明显的主题色背景
        &.is-linked {
          background: color-mix(in srgb, var(--primary-color) 24%, transparent);
          outline: 1px solid
            color-mix(in srgb, var(--primary-color) 40%, transparent);
        }
      }

      .ocr-record-pane {
        @apply flex flex-col;

        gap: 0;
      }

      .result-header {
        padding-left: 15px;
      }

      .ocr-inline-copy {
        @apply flex flex-shrink-0 items-center text-ocr-secondary;

        gap: 5px;
        height: 30px;
        padding: 0 9px;
        font-size: 10px;
        border-radius: 6px;

        &:hover:not(:disabled) {
          color: var(--primary-color);
          background: color-mix(in srgb, var(--primary-color) 9%, transparent);
        }
      }

      .ocr-state {
        @apply static flex min-h-0 flex-1 flex-col items-center justify-center text-center;

        gap: 7px;
        padding: 28px;
        color: var(--ocr-text-muted);
        pointer-events: auto;

        strong {
          font-size: 13px;
          font-weight: 650;
          color: var(--ocr-text-secondary);
        }

        span {
          max-width: 260px;
          font-size: 11px;
          line-height: 1.55;
        }

        &.error strong {
          color: var(--el-color-danger);
        }
      }

      .ocr-ai-orbit {
        @apply flex items-center justify-center rounded-2xl;

        width: 46px;
        height: 46px;
        color: var(--primary-color);
        background: color-mix(in srgb, var(--primary-color) 10%, transparent);
        border: 1px solid
          color-mix(in srgb, var(--primary-color) 18%, transparent);
        animation: ai-breathe 1.6s ease-in-out infinite;
      }

      .ocr-result-scroll {
        @apply min-h-0 flex-1 overflow-y-auto;

        padding: 12px 13px 16px;
        user-select: text;
        scrollbar-width: thin;
      }

      .ocr-selection-translation {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        margin: 0 0 10px;
        overflow: hidden;
        border: 1px solid
          color-mix(in srgb, var(--primary-color) 18%, var(--ocr-border));
        border-radius: 8px;

        .ocr-translation-section {
          min-width: 0;
          padding: 11px 12px;

          &.result {
            border-left: 1px solid
              color-mix(in srgb, var(--ocr-border) 62%, transparent);
          }
        }
      }

      .ocr-translation-label {
        display: block;
        margin-bottom: 5px;
        font-size: 9px;
        font-weight: 650;
        line-height: 1.2;
        color: var(--ocr-text-muted);
      }

      .ocr-translation-source,
      .ocr-selection-translation-editor {
        font-size: 12px;
        line-height: 1.65;
        color: var(--ocr-text);
        word-break: break-word;
        white-space: pre-wrap;
        user-select: text;
      }

      .ocr-selection-translation-editor {
        min-height: 22px;
        color: var(--ocr-text-secondary);
        outline: none;
      }

      .ocr-record-item {
        padding: 11px 12px 12px;
        margin-bottom: 9px;
        cursor: pointer;
        background: color-mix(
          in srgb,
          var(--ocr-panel-hover-bg) 38%,
          var(--ocr-panel-bg)
        );
        border: 1px solid color-mix(in srgb, var(--ocr-border) 66%, transparent);
        border-radius: 8px;
        transition:
          border-color 0.15s ease,
          background-color 0.15s ease;

        &:last-child {
          margin-bottom: 0;
          border-bottom: 1px solid
            color-mix(in srgb, var(--ocr-border) 66%, transparent);
        }

        &:hover,
        &.selected {
          background: color-mix(
            in srgb,
            var(--primary-color) 5%,
            var(--ocr-panel-bg)
          );
          border-color: color-mix(
            in srgb,
            var(--primary-color) 22%,
            var(--ocr-border)
          );
        }

        // 与左侧图片文字块联动时，显示明显的主题色边框和背景
        &.is-linked {
          background: color-mix(
            in srgb,
            var(--primary-color) 12%,
            var(--ocr-panel-bg)
          );
          border-color: color-mix(
            in srgb,
            var(--primary-color) 50%,
            var(--ocr-border)
          );
          box-shadow: 0 0 0 1px
            color-mix(in srgb, var(--primary-color) 30%, transparent);
        }

        &.is-title .ocr-record-text {
          font-size: 16px;
          font-weight: 700;
          line-height: 1.5;
        }

        &.is-list .ocr-record-text {
          padding-left: 4px;
        }

        &.is-code .ocr-record-text,
        &.is-table .ocr-record-text {
          padding: 9px 10px;
          overflow-x: auto;
          font-family: var(--font-mono, 'Cascadia Code', Consolas, monospace);
          font-size: 11px;
          line-height: 1.6;
          background: color-mix(in srgb, var(--ocr-shell-bg) 70%, transparent);
          border-radius: 6px;
        }
      }

      .ocr-record-text {
        font-size: 13px;
        line-height: 1.72;
        color: var(--ocr-text);
        word-break: break-word;
        white-space: pre-wrap;
        user-select: text;

        &.translated {
          color: var(--ocr-text-secondary);
        }
      }

      .ocr-record-translation {
        padding: 9px 10px;
        margin-top: 9px;
        background: color-mix(in srgb, var(--primary-color) 5%, transparent);
        border-radius: 6px;
      }

      @media (width <= 620px) {
        .ocr-result-layout {
          flex-direction: column;
          gap: 8px;

          :deep(.first-panel) {
            width: 100% !important;
            min-width: 100% !important;
            height: 42%;
          }

          :deep(.second-panel) {
            height: 58%;
          }

          :deep(.splitter-divider) {
            display: none;
          }
        }

        .ocr-pane-header {
          min-height: 44px;
          padding-block: 7px;
        }

        .ocr-preview-canvas {
          padding: 8px;
        }

        .ocr-preview-stage img {
          max-height: 28vh;
        }
      }
    }

    .ocr-action-bar {
      @apply flex flex-shrink-0 items-center;

      gap: 4px;
      height: 46px;
      padding: 6px 8px;
      margin-bottom: 0;
      overflow: auto hidden;
      white-space: nowrap;
      background: color-mix(in srgb, var(--ocr-shell-bg) 86%, transparent);
      border-top: 1px solid
        color-mix(in srgb, var(--ocr-border) 68%, transparent);
      scrollbar-width: thin;

      .translate-btn-group,
      .ocr-engine-btn-group {
        @apply flex flex-shrink-0 items-center bg-transparent;

        border-radius: 6px;
        box-shadow: var(--ocr-panel-shadow);

        &:hover {
          @apply bg-ocr-panel-hover;
        }

        .translate-main,
        .ocr-engine-main {
          min-width: 64px;
          padding-right: 4px;
          border-right: 0;
          border-top-right-radius: 0;
          border-bottom-right-radius: 0;
          box-shadow: none;
        }

        .translate-arrow,
        .ocr-engine-arrow {
          width: 26px;
          min-width: 26px;
          padding-inline: 4px;
          border-left: 0;
          border-top-left-radius: 0;
          border-bottom-left-radius: 0;
          box-shadow: none;
        }

        .translate-menu,
        .ocr-engine-menu {
          position: absolute;
          bottom: 100%;
          left: 50%;
          z-index: 50;
          min-width: 130px;
          padding-block: 6px;
          margin-bottom: 8px;
          background: var(--panel-bg);
          border: 1px solid var(--panel-border);
          border-radius: 8px;
          box-shadow: 0 4px 12px rgb(0 0 0 / 15%);
          transform: translateX(-50%);

          &.ocr-floating-menu {
            position: fixed;
            top: auto;
            right: auto;
            z-index: 9999;
          }

          .menu-item {
            @apply flex w-[calc(100%_-_12px)] cursor-pointer items-center justify-between whitespace-nowrap rounded-md border-0 bg-transparent text-ocr text-sm transition-colors hover:bg-ocr-panel-hover focus-visible:bg-ocr-panel-hover;

            padding: 6px 12px;
            margin: 2px 6px;

            &.active {
              @apply text-primary font-medium;
            }

            .engine-label {
              margin-right: 16px;
            }
          }
        }
      }

      .ocr-action-btn {
        @apply flex flex-shrink-0 items-center justify-center text-ocr-secondary bg-ocr-panel border border-ocr shadow-ocr-panel;

        gap: 5px;
        min-width: 0;
        height: 32px;
        padding: 0 8px;
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        border-radius: 6px;

        span {
          word-break: keep-all;
          white-space: nowrap;
        }

        &:hover:not(:disabled) {
          @apply bg-ocr-panel-hover text-ocr;
        }

        &:disabled {
          cursor: not-allowed;
          opacity: 0.42;
        }

        &.more {
          width: 32px;
          min-width: 32px;
          padding: 0;
          background: transparent;
          border-color: transparent;
          box-shadow: none;
        }
      }

      .ocr-action-btn.primary {
        color: var(--primary-color);
        background: color-mix(
          in srgb,
          var(--primary-color) 10%,
          var(--ocr-panel-bg)
        );
        border-color: color-mix(
          in srgb,
          var(--primary-color) 24%,
          var(--ocr-border)
        );
      }

      .ocr-action-divider {
        flex: 0 0 auto;
        width: 1px;
        height: 20px;
        margin-left: 1px;
        background: var(--ocr-border);
      }

      @media (width <= 560px) {
        .ocr-action-btn:not(.more) span {
          display: none;
        }

        .translate-btn-group .translate-main,
        .ocr-engine-btn-group .ocr-engine-main,
        .ocr-action-btn {
          width: 32px;
          min-width: 32px;
          padding: 0;
        }

        .translate-btn-group .translate-arrow,
        .ocr-engine-btn-group .ocr-engine-arrow {
          width: 24px;
          min-width: 24px;
        }
      }
    }

    @media (width <= 780px) {
      .ocr-header {
        .ocr-source-inline {
          display: none;
        }

        .ocr-engine-status {
          max-width: 112px;
        }
      }
    }
  }

  .zoom-info {
    @apply absolute top-4 right-4 bg-black/70 text-white px-3 py-1 rounded-md text-sm z-30;

    pointer-events: none;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes ai-breathe {
  0%,
  100% {
    opacity: 0.78;
    transform: scale(0.96);
  }

  50% {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pin-container :deep(*) {
    transition-duration: 0s !important;
    animation-duration: 0s !important;
  }
}
</style>
