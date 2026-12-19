<script lang="ts" setup>
import { createTranslationInput } from './translationInput';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import modal from '@/utils/modal';
import googleIcon from '@/assets/svg/google.svg';
import bingIcon from '@/assets/svg/bing.svg';
import { useI18n } from 'vue-i18n';
import { logger } from '@/utils/logger';
import { processTextForTranslation, detectLanguage } from '@/utils/text';
import { usePluginStore } from '@/store';
import { LOCAL_AI_PROVIDER_ID, translateWithAi } from '@/ai';
import { isLocalAiModelUnavailableError } from '@/api/localAi';
import {
  translateOffline,
  isTranslationInProgress,
  canUseOfflineTranslation,
  isModelCached,
  warmupOfflineTranslator,
  cancelOfflineTranslation
} from '@/plugins/translation/utils/offlineTranslator';
import Pushpin from '~icons/lucide/pin';
import CloseSmall from '~icons/lucide/x';
import SwitchIcon from '~icons/lucide/arrow-left-right';
import VolumeUp from '~icons/lucide/volume-2';
import Delete from '~icons/lucide/trash-2';
import Up from '~icons/lucide/chevron-up';
import Down from '~icons/lucide/chevron-down';
import Copy from '~icons/lucide/copy';

const { t } = useI18n();
const pluginStore = usePluginStore();

const appWindow = getCurrentWindow();

// 组件和状态
const sourceText = ref('');
const sourceLanguage = ref('auto');
const targetLanguage = ref('zh');
const isPinned = ref(false);
const sourceTextArea = ref<{ textarea?: HTMLTextAreaElement }>();
const offlineModelAvailable = ref(false);
const localAiAvailable = ref(false);

// 翻译请求代际标记，用于丢弃过期的翻译结果
let translateGeneration = 0;

// 多引擎翻译结果
interface TranslationResult {
  engine: string;
  name: string;
  text: string;
  loading: boolean;
  expanded: boolean;
}

const translationResults = ref<TranslationResult[]>([
  {
    engine: 'bing',
    name: '',
    text: '',
    loading: false,
    expanded: true
  },
  {
    engine: 'google',
    name: '',
    text: '',
    loading: false,
    expanded: true
  },
  {
    engine: 'offline',
    name: '',
    text: '',
    loading: false,
    expanded: true
  },
  {
    engine: 'local-ai',
    name: '',
    text: '',
    loading: false,
    expanded: true
  }
]);

// 过滤可用的翻译结果（离线翻译需要模型已下载）
const availableResults = computed(() => {
  return translationResults.value.filter((r) => {
    if (r.engine === 'offline') {
      return offlineModelAvailable.value;
    }
    if (r.engine === 'local-ai') {
      return localAiAvailable.value;
    }
    return true;
  });
});

// Computed translation names
const getEngineName = (engine: string) => {
  if (engine === 'bing') return t('translate.bingTranslate');
  if (engine === 'google') return t('translate.googleTranslate');
  if (engine === 'offline') return t('translate.offlineTranslate');
  if (engine === 'local-ai') return t('translate.localAiTranslate');
  return engine;
};

// Language options - computed for i18n
const languageOptions = computed(() => [
  { value: 'auto', label: t('translate.languages.auto') },
  { value: 'zh', label: t('translate.languages.zh') },
  { value: 'zh_tw', label: t('translate.languages.zh_tw') },
  { value: 'en', label: t('translate.languages.en') },
  { value: 'ja', label: t('translate.languages.ja') },
  { value: 'ko', label: t('translate.languages.ko') },
  { value: 'fr', label: t('translate.languages.fr') },
  { value: 'de', label: t('translate.languages.de') },
  { value: 'ru', label: t('translate.languages.ru') },
  { value: 'es', label: t('translate.languages.es') },
  { value: 'pt_pt', label: t('translate.languages.pt_pt') },
  { value: 'pt_br', label: t('translate.languages.pt_br') },
  { value: 'vi', label: t('translate.languages.vi') },
  { value: 'id', label: t('translate.languages.id') },
  { value: 'th', label: t('translate.languages.th') },
  { value: 'ar', label: t('translate.languages.ar') }
]);

// 监听窗口失焦
let blurTimeout: ReturnType<typeof setTimeout> | null = null;
let unlisten: (() => void) | null = null;

const translationInput = createTranslationInput(
  () => void translateAll(),
  () => {
    ++translateGeneration;
    cancelOfflineTranslation();
    for (const result of translationResults.value) result.loading = false;
  }
);

// 记录用户最近一次手动选择的目标语言
const userPreferredTarget = ref({
  forChinese: 'en',
  forEnglish: 'zh'
});

const setupListeners = async () => {
  // Window-scoped events avoid reacting to focus changes in other webviews.
  const unlistenBlur = await appWindow.listen('tauri://blur', () => {
    if (isPinned.value || translationInput.composing) return;
    if (blurTimeout) {
      clearTimeout(blurTimeout);
    }

    // 延迟关闭窗口，避免在拖动时关闭
    blurTimeout = setTimeout(async () => {
      if (
        !isPinned.value &&
        !translationInput.composing &&
        !(await appWindow.isFocused())
      ) {
        // 隐藏窗口时清理状态
        resetState();
        await appWindow.hide();
      }
    }, 100);
  });

  // 监听窗口获焦事件，取消延迟关闭
  const unlistenFocus = await appWindow.listen('tauri://focus', () => {
    if (blurTimeout) {
      clearTimeout(blurTimeout);
    }
    // 窗口获得焦点时，聚焦输入框
    focusSourceTextArea();
  });

  // 监听窗口显示事件
  const unlistenShow = await appWindow.listen('tauri://show', () => {
    // 窗口显示时，聚焦输入框
    focusSourceTextArea();
  });

  // 监听窗口移动事件，取消延迟关闭
  const unlistenMove = await appWindow.listen('tauri://move', () => {
    if (blurTimeout) {
      clearTimeout(blurTimeout);
    }
  });

  const unlistenSelectionText = await listen('selection-text', (event: any) => {
    if (event.payload && event.payload.text) {
      handleSelectionText(event.payload.text);
    }
  });

  const unlistenResetState = await listen('reset-state', () => {
    resetState();
  });

  // 在后台复用本地模型，不改变翻译窗口中的输入或触发其他在线引擎。
  const unlistenOfflineReplace = await appWindow.listen<{
    id: string;
    text: string;
  }>('offline-selection-translate', async ({ payload }) => {
    let result = '';
    try {
      if (!isTranslationInProgress()) {
        result = await translateOffline(payload.text);
      }
    } catch {
      logger.warn('[划词翻译并替换] 离线翻译失败');
    }
    await emitTo({ kind: 'App' }, `offline-replace-${payload.id}`, result);
  });

  unlisten = () => {
    unlistenBlur();
    unlistenFocus();
    unlistenMove();
    unlistenSelectionText();
    unlistenResetState();
    unlistenOfflineReplace();
    unlistenShow();
  };
};

// 设置窗口置顶
const togglePin = async () => {
  isPinned.value = !isPinned.value;
  await appWindow.setAlwaysOnTop(isPinned.value);

  if (blurTimeout) clearTimeout(blurTimeout);
};

// 重置所有状态
const resetState = () => {
  translationInput.reset();
  sourceText.value = '';
  translationResults.value.forEach((result) => {
    result.text = '';
    result.loading = false;
  });
};

// 关闭窗口
const closeWindow = async () => {
  resetState();
  await appWindow.close();
};

// 交换语言
const swapLanguages = () => {
  if (sourceLanguage.value !== 'auto') {
    [sourceLanguage.value, targetLanguage.value] = [
      targetLanguage.value,
      sourceLanguage.value
    ];
    translateAll();
  }
};

// 复制结果
const copyResult = async (text: string) => {
  if (text) {
    await navigator.clipboard.writeText(text);
    modal.success(t('translate.copiedToClipboard'));
  }
};

const updateResultText = (result: TranslationResult, event: Event) => {
  const target = event.target as HTMLElement | null;
  if (target) {
    result.text = target.innerText.trim();
  }
};

// 朗读文本
const speakText = (text: string, lang: string) => {
  if (!text) return;

  const utterance = new SpeechSynthesisUtterance(text);

  // 设置语言
  const langCode =
    lang === 'zh'
      ? 'zh-CN'
      : lang === 'zh_tw'
        ? 'zh-TW'
        : lang === 'en'
          ? 'en-US'
          : lang;

  utterance.lang = langCode;
  window.speechSynthesis.speak(utterance);
};

// 自动设置目标语言
const autoSetTargetLanguage = () => {
  // 只有当源语言为自动检测时才执行
  if (sourceLanguage.value !== 'auto') return;

  // 检测文本语言
  const detectedLang = detectLanguage(sourceText.value);

  // 根据检测到的语言类型设置目标语言
  if (detectedLang === 'zh') {
    // 中文输入，使用用户首选的英文目标语言
    targetLanguage.value = userPreferredTarget.value.forChinese;
  } else if (detectedLang === 'en') {
    // 英文输入，使用用户首选的中文目标语言
    targetLanguage.value = userPreferredTarget.value.forEnglish;
  }
};

// 目标语言变更处理函数
const onTargetLanguageChange = () => {
  // 记住用户的选择
  const detectedLang = detectLanguage(sourceText.value);
  if (detectedLang === 'zh') {
    userPreferredTarget.value.forChinese = targetLanguage.value;
  } else if (detectedLang === 'en') {
    userPreferredTarget.value.forEnglish = targetLanguage.value;
  }

  // 执行翻译
  translateAll();
};

// 执行单个引擎翻译
const translateWithEngine = async (
  engine: string,
  generation: number,
  textToTranslate: string
) => {
  const result = translationResults.value.find((r) => r.engine === engine);
  if (!result) return;

  // 离线翻译需要检查模型是否可用
  if (engine === 'offline' && !offlineModelAvailable.value) {
    return;
  }
  if (engine === 'local-ai' && !localAiAvailable.value) {
    return;
  }

  result.loading = true;
  result.text = '';

  // 设置目标语言，对于必应翻译不能用auto
  let currentTargetLang = targetLanguage.value;

  // 如果引擎是bing且目标语言是auto，则改为en(英语)
  if (engine === 'bing' && currentTargetLang === 'auto') {
    currentTargetLang = 'en';
  }

  try {
    let translatedText: string;

    if (engine === 'offline') {
      // 离线翻译 - 懒加载模型
      // 检查内存中是否已加载
      if (!canUseOfflineTranslation()) {
        // 检查缓存是否存在
        const cached = await isModelCached();
        if (generation !== translateGeneration) return;
        if (cached) {
          logger.info('[翻译窗口] 离线翻译懒加载：开始加载模型...');
          await warmupOfflineTranslator({ localFilesOnly: true });
          logger.info('[翻译窗口] 离线翻译懒加载：模型加载完成');
        } else {
          result.text = t('translate.offlineModelUnavailable');
          return;
        }
      }

      if (generation !== translateGeneration) return;
      translatedText = await translateOffline(textToTranslate);
    } else if (engine === 'local-ai') {
      const response = await translateWithAi(
        {
          text: textToTranslate,
          from: sourceLanguage.value,
          to: currentTargetLang
        },
        {
          providerId: LOCAL_AI_PROVIDER_ID,
          contextCollection: {
            kind: 'selection',
            input: {
              selectionText: textToTranslate,
              selectionSource: 'translation'
            }
          }
        }
      );
      translatedText = response.text;
    } else {
      // 调用Rust后端进行翻译
      translatedText = await invoke<string>('translate_text', {
        text: textToTranslate,
        from: sourceLanguage.value,
        to: currentTargetLang,
        engine: engine
      });
    }

    // 检查是否是最新的翻译请求，丢弃过期结果
    if (generation !== translateGeneration) return;
    result.text = translatedText;
  } catch (error) {
    // 过期的翻译请求出错时不处理
    if (generation !== translateGeneration) return;

    // 离线翻译被取消时不显示错误
    const errorMsg = String(error);
    if (errorMsg.includes('翻译已取消')) return;

    logger.error(`[翻译] ${engine}翻译出错`, error);

    if (engine === 'local-ai' && isLocalAiModelUnavailableError(error)) {
      result.text = t(
        'localAi.noAvailableModel',
        'No local AI model is available. Select a GGUF model folder in Settings → Local AI.'
      );
    } else if (
      errorMsg.includes('429') ||
      errorMsg.includes('Too Many Requests')
    ) {
      result.text = t('translate.tooManyRequests');
    } else if (errorMsg.includes('timeout') || errorMsg.includes('超时')) {
      result.text = t('translate.timeout');
    } else if (errorMsg.includes('network') || errorMsg.includes('网络')) {
      result.text = t('translate.networkError');
    } else if (
      errorMsg.includes('未下载') ||
      errorMsg.includes('未激活') ||
      errorMsg.includes('运行时未安装')
    ) {
      result.text = t('translate.offlineUnavailable');
    } else {
      result.text = t('translate.translateFailed');
    }
  } finally {
    // 只有最新的翻译才能清除 loading 状态
    if (generation === translateGeneration) {
      result.loading = false;
    }
  }
};

// Leave at most one inference running per model. A cancelled WASM call can
// only stop after the current paragraph, and a local AI request can outlive it.
const runningModels = new Map<string, Promise<void>>();
async function runEngine(engine: string, generation: number, text: string) {
  if (engine !== 'offline' && engine !== 'local-ai')
    return translateWithEngine(engine, generation, text);

  const previous = runningModels.get(engine);
  if (previous) await previous;
  if (generation !== translateGeneration) return;
  const task = translateWithEngine(engine, generation, text);
  runningModels.set(engine, task);
  try {
    await task;
  } finally {
    if (runningModels.get(engine) === task) runningModels.delete(engine);
  }
}

const translateAll = async () => {
  if (translationInput.composing) return;
  translationInput.reset();
  if (!sourceText.value.trim()) return;
  const generation = translateGeneration;
  autoSetTargetLanguage();
  const text = processTextForTranslation(sourceText.value);
  // The installed opus-mt-en-zh model only supports English to Chinese.
  const from =
    sourceLanguage.value === 'auto'
      ? detectLanguage(sourceText.value)
      : sourceLanguage.value;
  const offlineSupported =
    from === 'en' &&
    !/\p{Script=Han}/u.test(text) &&
    targetLanguage.value === 'zh';
  await Promise.all(
    availableResults.value.map((result) => {
      result.text = '';
      if (result.engine === 'offline' && !offlineSupported) return;
      return runEngine(result.engine, generation, text);
    })
  );
};

// 折叠/展开翻译结果
const toggleExpand = (result: TranslationResult) => {
  result.expanded = !result.expanded;
};

const handleInput = (value: string) => {
  if (translationInput.composing) return;
  if (value.trim()) translationInput.schedule(value);
  else {
    translationInput.reset();
    for (const result of translationResults.value) result.text = '';
  }
};

const onCompositionEnd = (event: CompositionEvent) => {
  // Element Plus updates v-model on the next tick. Its input event coalesces
  // with this one, including when WebView2 omits the final input event.
  if (!translationInput.composing) return;
  const value = (event.target as HTMLTextAreaElement).value;
  sourceText.value = value;
  translationInput.end(value);
  if (!value.trim()) resetState();
};

const handleSelectionText = (text: string) => {
  if (!text) return;
  if (translationInput.composing) translationInput.reset();
  sourceText.value = text;
  void translateAll();
  focusSourceTextArea();
};

// 翻译结果回来处理
const translateBack = (result: TranslationResult) => {
  // 设置结果文本为新的源文本
  sourceText.value = result.text;

  // 检测新源文本的语言，然后自动设置语言
  const detectedLang = detectLanguage(sourceText.value);

  // 保存当前源语言和目标语言
  const oldSourceLang = sourceLanguage.value;
  const oldTargetLang = targetLanguage.value;

  if (oldSourceLang === 'auto') {
    // 如果原来是自动检测，保持自动检测
    sourceLanguage.value = 'auto';

    // 根据检测到的语言设置新的目标语言
    if (detectedLang === 'zh') {
      targetLanguage.value = userPreferredTarget.value.forChinese;
    } else {
      targetLanguage.value = userPreferredTarget.value.forEnglish;
    }
  } else {
    // 如果原来不是自动检测，则交换语言
    sourceLanguage.value = oldTargetLang;
    targetLanguage.value =
      oldSourceLang === 'auto'
        ? detectedLang === 'zh'
          ? 'en'
          : 'zh'
        : oldSourceLang;
  }

  // 执行翻译
  translateAll();
};

const focusSourceTextArea = () => {
  const field = sourceTextArea.value?.textarea;
  if (
    field &&
    !translationInput.composing &&
    document.activeElement !== field
  ) {
    field.focus({ preventScroll: true });
  }
};

const onSourceLanguageChange = () => {
  autoSetTargetLanguage();
  translateAll();
};

onMounted(async () => {
  try {
    await pluginStore.initialize();
    localAiAvailable.value = pluginStore.isEnabled('local-ai');
  } catch (error) {
    logger.warn('[翻译窗口] 获取本地 AI 插件状态失败:', error);
    localAiAvailable.value = false;
  }

  // 从后端检查离线翻译模型是否已激活（不自动预热，使用懒加载）
  try {
    const backendActivated = await invoke<boolean>(
      'get_offline_model_activated'
    );
    logger.info(`[翻译窗口] 离线模型后端激活状态: ${backendActivated}`);
    // 只设置后端激活状态，不自动预热模型
    // 模型会在实际使用离线翻译时懒加载
    offlineModelAvailable.value = backendActivated;
  } catch (error) {
    logger.error('[翻译窗口] 获取离线模型激活状态失败:', error);
    offlineModelAvailable.value = false;
  }

  // 先设置监听器，等待所有监听器设置完成
  await setupListeners();

  // 组件挂载后自动设置目标语言（如果有文本）
  if (sourceText.value.trim()) {
    autoSetTargetLanguage();
  }

  // 组件挂载后也聚焦输入框
  focusSourceTextArea();

  await nextTick();

  setTimeout(() => {
    appWindow.emit('translate_ready');
  }, 100);
});

onUnmounted(() => {
  if (unlisten) {
    unlisten();
  }
  if (blurTimeout) {
    clearTimeout(blurTimeout);
  }
  resetState();
});
</script>

<template>
  <main class="translate-window">
    <div class="header" data-tauri-drag-region>
      <div class="left-buttons">
        <el-tooltip
          :content="$t('pin.pinWindow')"
          placement="bottom"
          :hide-after="1000"
          popper-class="themed-tooltip-popper"
        >
          <button
            type="button"
            :aria-label="$t('pin.pinWindow')"
            @mousedown.stop
            @click="togglePin"
            :class="['window-action', 'pin-button', isPinned ? 'pinned' : '']"
          >
            <Pushpin :width="18" :height="18" />
          </button>
        </el-tooltip>
      </div>
      <div class="window-title" data-tauri-drag-region>
        {{ $t('translate.title') }}
      </div>
      <div class="right-buttons">
        <el-tooltip
          :content="$t('pin.close')"
          placement="bottom"
          :hide-after="1000"
          popper-class="themed-tooltip-popper"
        >
          <button
            type="button"
            :aria-label="$t('pin.close')"
            @mousedown.stop
            @click="closeWindow"
            class="window-action material-close"
          >
            <CloseSmall :width="22" :height="22" />
          </button>
        </el-tooltip>
      </div>
    </div>

    <div class="translate-container">
      <!-- 语言选择区域 -->
      <div class="language-selector">
        <el-select
          v-model="sourceLanguage"
          size="small"
          @change="onSourceLanguageChange"
          class="lang-select"
        >
          <el-option
            v-for="item in languageOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>

        <el-tooltip
          :content="$t('translate.translateBack')"
          placement="top"
          :hide-after="1000"
          popper-class="themed-tooltip-popper"
        >
          <button
            type="button"
            :aria-label="$t('translate.translateBack')"
            :disabled="sourceLanguage === 'auto'"
            @click="swapLanguages"
            class="swap-button"
          >
            <SwitchIcon :width="22" :height="22" />
          </button>
        </el-tooltip>

        <el-select
          v-model="targetLanguage"
          size="small"
          @change="onTargetLanguageChange"
          class="lang-select"
        >
          <el-option
            v-for="item in languageOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </div>

      <!-- 源文本输入区域 -->
      <div class="source-area">
        <el-input
          ref="sourceTextArea"
          v-model="sourceText"
          type="textarea"
          :rows="2"
          :placeholder="$t('translate.inputPlaceholder')"
          resize="none"
          @input="handleInput"
          @compositionstart="translationInput.start"
          @compositionend="onCompositionEnd"
          class="source-textarea"
        />
        <div class="source-actions">
          <div class="source-material">
            <el-tooltip
              :content="$t('translate.speakText')"
              placement="top"
              :hide-after="1000"
              popper-class="themed-tooltip-popper"
            >
              <button
                type="button"
                @click="speakText(sourceText, sourceLanguage)"
                class="action-btn"
              >
                <VolumeUp :width="18" :height="18" />
              </button>
            </el-tooltip>
            <el-tooltip
              v-if="sourceText"
              :content="$t('translate.deleteText')"
              placement="top"
              :hide-after="1000"
              popper-class="themed-tooltip-popper"
            >
              <button type="button" @click="resetState" class="action-btn">
                <Delete :width="18" :height="18" />
              </button>
            </el-tooltip>
          </div>
        </div>
      </div>

      <!-- 多引擎翻译结果区域 -->
      <div class="translation-results">
        <div
          v-for="result in availableResults"
          :key="result.engine"
          class="result-card"
          :class="{ 'result-expanded': result.expanded }"
        >
          <button
            type="button"
            class="result-header"
            @click="toggleExpand(result)"
          >
            <div class="result-title">
              <img
                v-if="result.engine === 'google'"
                :src="googleIcon"
                class="engine-icon"
                alt="Google"
              />
              <img
                v-else-if="result.engine === 'bing'"
                :src="bingIcon"
                class="engine-icon"
                alt="Bing"
              />
              <span
                v-else-if="result.engine === 'offline'"
                class="offline-icon"
              >
                {{ $t('translate.offlineMark') }}
              </span>
              <span v-else class="offline-icon ai-icon">AI</span>
              <span>{{ getEngineName(result.engine) }}</span>
            </div>
            <div class="result-controls">
              <component
                :is="result.expanded ? Up : Down"
                width="18"
                height="18"
                class="expand-icon"
              />
            </div>
          </button>

          <div v-if="result.expanded" class="result-body">
            <el-skeleton v-if="result.loading" :rows="3" animated />
            <div
              v-else-if="result.text"
              class="result-text"
              contenteditable="plaintext-only"
              spellcheck="false"
              v-text="result.text"
              @blur="updateResultText(result, $event)"
            ></div>
            <div v-else class="result-empty">
              {{ $t('translate.resultPlaceholder') }}
            </div>

            <div class="result-actions">
              <el-tooltip
                :content="$t('translate.speakText')"
                placement="top"
                :hide-after="1000"
                popper-class="themed-tooltip-popper"
              >
                <button
                  type="button"
                  @click="speakText(result.text, targetLanguage)"
                  class="action-btn"
                >
                  <VolumeUp :width="18" :height="18" />
                </button>
              </el-tooltip>

              <el-tooltip
                :content="$t('translate.copyResult')"
                placement="top"
                :hide-after="1000"
                popper-class="themed-tooltip-popper"
              >
                <button
                  type="button"
                  @click="copyResult(result.text)"
                  class="action-btn"
                >
                  <Copy :width="18" :height="18" />
                </button>
              </el-tooltip>

              <el-tooltip
                :content="$t('translate.translateBack')"
                placement="top"
                :hide-after="1000"
                popper-class="themed-tooltip-popper"
              >
                <button
                  type="button"
                  @click="translateBack(result)"
                  class="action-btn rotate-icon"
                >
                  <SwitchIcon :width="18" :height="18" />
                </button>
              </el-tooltip>
            </div>
          </div>
        </div>
      </div>
    </div>
  </main>
</template>

<style lang="scss" scoped>
.translate-window {
  @apply w-full h-screen flex flex-col overflow-hidden rounded-lg;

  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
}

.header {
  @apply relative select-none w-full grid items-center z-50 h-10 px-2;

  grid-template-columns: 1fr auto 1fr;
  background: color-mix(in srgb, var(--el-bg-color) 94%, transparent);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.left-buttons,
.right-buttons {
  @apply flex items-center z-10;

  pointer-events: none;
}

.right-buttons {
  @apply justify-end;
}

.window-title {
  @apply text-sm font-semibold leading-none;

  pointer-events: none;
}

.window-action {
  @apply flex items-center justify-center cursor-pointer w-7 h-7 rounded;

  color: var(--el-text-color-secondary);
  pointer-events: auto;

  &:hover {
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-light);
  }
}

.pin-button,
.material-close {
  color: var(--el-text-color-secondary);
}

.pinned {
  @apply text-[var(--el-color-primary)];

  svg {
    transform: rotate(45deg);
  }
}

.translate-container {
  @apply flex flex-col flex-1 min-h-0 overflow-hidden;

  background: var(--el-bg-color);
}

.language-selector {
  @apply flex flex-shrink-0 items-center justify-between gap-2 min-h-12 py-[7px] px-3;

  border-bottom: 1px solid var(--el-border-color-lighter);
}

.lang-select {
  @apply flex-1 min-w-0;

  :deep(.el-select__wrapper) {
    min-height: 32px;
    background: var(--el-fill-color-lighter);
    border-radius: 4px;
    box-shadow: none;
  }
}

.swap-button {
  @apply flex flex-shrink-0 items-center justify-center cursor-pointer w-[30px] h-[30px] rounded;

  color: var(--el-color-primary);

  &:hover:not(:disabled) {
    background: var(--el-fill-color-light);
  }

  &:disabled {
    color: var(--el-text-color-placeholder);
    cursor: not-allowed;
  }
}

.source-area {
  @apply relative flex-shrink-0 pt-2.5 px-3 pb-2;

  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.source-textarea {
  :deep(.el-textarea__inner) {
    min-height: 90px !important;
    max-height: 150px;
    padding: 10px;
    color: var(--el-text-color-primary);
    resize: none;
    background: var(--el-fill-color-lighter);
    border: 0;
    border-radius: 4px;
    box-shadow: none;

    &:focus {
      background: var(--el-fill-color-light);
      box-shadow: inset 0 0 0 1px var(--el-color-primary-light-5);
    }
  }
}

.source-actions {
  @apply flex items-center justify-end min-h-[30px] pt-1;
}

.source-material {
  @apply flex items-center gap-1;
}

.translation-results {
  @apply flex flex-1 min-h-0 flex-col overflow-y-auto;
}

.result-card {
  @apply overflow-hidden flex-shrink-0 bg-transparent;

  border-bottom: 1px solid var(--el-border-color-lighter);
}

.result-header {
  @apply flex w-full items-center justify-between cursor-pointer min-h-[42px] py-2 px-3 bg-transparent transition-colors duration-150;

  color: var(--el-text-color-primary);

  &:hover {
    background: var(--el-fill-color-lighter);
  }
}

.result-title {
  @apply flex min-w-0 items-center gap-2 text-[13px] font-semibold;
}

.engine-icon {
  @apply w-4 h-4;
}

.offline-icon {
  @apply w-4 h-4 flex items-center justify-center text-xs text-white bg-[#21834a] rounded-[3px];
}

.ai-icon {
  @apply text-[9px];

  background: var(--el-color-primary);
}

.result-controls {
  @apply flex items-center;

  .expand-icon {
    @apply text-[var(--el-text-color-secondary)] transition-transform duration-300;
  }
}

.result-body {
  @apply px-3 pb-2.5;
}

.result-text {
  @apply min-h-[66px] max-h-[180px] overflow-y-auto py-2 px-2.5 rounded outline-none text-sm leading-[1.65] whitespace-pre-wrap break-words select-text;

  color: var(--el-text-color-primary);
  background: var(--el-fill-color-lighter);

  &:focus {
    background: var(--el-fill-color-light);
    box-shadow: inset 0 0 0 1px var(--el-color-primary-light-5);
  }
}

.result-empty {
  @apply min-h-16 flex items-center justify-center text-[13px];

  color: var(--el-text-color-placeholder);
}

.result-actions {
  @apply flex justify-end gap-1 pt-[5px];
}

.action-btn {
  @apply flex items-center justify-center cursor-pointer w-7 h-7 rounded;

  color: var(--el-text-color-secondary);

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-fill-color-light);
  }
}

.rotate-icon {
  @apply rotate-90;
}

@media (height <= 560px) {
  .source-textarea :deep(.el-textarea__inner) {
    min-height: 70px !important;
    max-height: 100px;
  }

  .result-text {
    min-height: 52px;
    max-height: 120px;
  }
}
</style>
