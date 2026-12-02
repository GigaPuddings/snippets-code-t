<template>
  <div class="settings-panel">
    <!-- 固定标题 -->
    <div class="panel-header">
      <h3 class="panel-title">{{ $t('settings.attachment.title') }}</h3>
    </div>

    <!-- 可滚动内容 -->
    <main class="panel-content">
      <div class="settings-card attachment-settings-card">
        <!-- 编辑器行距 -->
        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.editorLineHeight') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.editorLineHeightDesc') }}
            </div>
          </div>
          <div class="summarize-input-wrapper line-height-control">
            <el-slider
              v-model="editorLineHeightDraft"
              :min="1.2"
              :max="2"
              :step="0.05"
              :show-tooltip="false"
              :disabled="configurationStore.editorSettingsSaving"
              @change="changeEditorLineHeight"
            />
            <span class="line-height-value">
              {{ editorLineHeightDraft.toFixed(2) }}
            </span>
          </div>
        </section>

        <!-- 滚动时显示当前标题 -->
        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.editorStickyHeadings') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.editorStickyHeadingsDesc') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <CustomSwitch
              :model-value="configurationStore.editorStickyHeadings"
              :disabled="configurationStore.editorSettingsSaving"
              :aria-label="$t('settings.editorStickyHeadings')"
              :active-text="$t('common.on')"
              :inactive-text="$t('common.off')"
              @change="changeEditorStickyHeadings"
            />
          </div>
        </section>

        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.editorAiAssist') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.editorAiAssistDesc') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <CustomSwitch
              :model-value="configurationStore.editorAiAssistEnabled"
              :disabled="configurationStore.editorSettingsSaving"
              :aria-label="$t('settings.editorAiAssist')"
              :active-text="$t('common.on')"
              :inactive-text="$t('common.off')"
              @change="changeEditorAiAssist"
            />
          </div>
        </section>

        <!-- 图片默认缩放 -->
        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.defaultImageScale') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.defaultImageScaleHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper image-scale-control">
            <el-slider
              v-model="config.defaultImageScalePercent"
              :min="25"
              :max="200"
              :step="5"
              :show-tooltip="false"
              :disabled="isSaving"
              @change="changeDefaultImageScale"
            />
            <span class="image-scale-value">
              {{ config.defaultImageScalePercent }}%
            </span>
          </div>
        </section>

        <!-- 图片响应式适配 -->
        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.responsiveImages') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.responsiveImagesHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <CustomSwitch
              :model-value="config.responsiveImages"
              :disabled="isSaving"
              :active-text="$t('common.on')"
              :inactive-text="$t('common.off')"
              @change="
                (value) => toggleAttachmentOption('responsiveImages', value)
              "
            />
          </div>
        </section>

        <!-- 图片附件路径 -->
        <section class="summarize-section">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.showImagePath') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.showImagePathHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <CustomSwitch
              :model-value="config.showImagePath"
              :disabled="isSaving"
              :active-text="$t('common.on')"
              :inactive-text="$t('common.off')"
              @change="
                (value) => toggleAttachmentOption('showImagePath', value)
              "
            />
          </div>
        </section>

        <!-- 附件路径模板 -->
        <section class="summarize-section transparent-input">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.pathTemplate') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.pathTemplateHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <el-input
              class="summarize-input"
              v-model="config.pathTemplate"
              :placeholder="$t('settings.attachment.pathTemplatePlaceholder')"
              :disabled="isSaving"
              @blur="handleConfigChange"
            />
          </div>
        </section>

        <!-- 文件名生成格式 -->
        <section class="summarize-section transparent-input">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.filenameFormat') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.filenameFormatHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <el-select
              class="summarize-input !w-64"
              v-model="config.filenameFormat"
              :disabled="isSaving"
              @change="handleConfigChange"
            >
              <el-option
                :label="$t('settings.attachment.formatObsidian')"
                value="snippets-code"
              />
              <el-option
                :label="$t('settings.attachment.formatSimple')"
                value="simple"
              />
              <el-option
                :label="$t('settings.attachment.formatUuid')"
                value="uuid"
              />
            </el-select>
          </div>
        </section>

        <!-- 路径预览 -->
        <section class="summarize-section transparent-input">
          <div class="summarize-label">
            <div class="summarize-label-title">
              {{ $t('settings.attachment.pathPreview') }}
            </div>
            <div class="summarize-label-desc">
              {{ $t('settings.attachment.pathPreviewHint') }}
            </div>
          </div>
          <div class="summarize-input-wrapper">
            <div class="preview-box">
              <code>{{ previewPath }}</code>
            </div>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import {
  getAttachmentConfig,
  updateAttachmentConfig
} from '@/plugins/attachments/api';
import { CustomSwitch } from '@/components/UI';
import { useConfigurationStore } from '@/store';
import type { AttachmentConfig } from '@/types/models';
import modal from '@/utils/modal';
import { useI18n } from 'vue-i18n';

defineOptions({
  name: 'EditorAndAttachmentsSettings'
});

const { t } = useI18n();
const configurationStore = useConfigurationStore();

const config = ref<AttachmentConfig>({
  pathTemplate: 'assets/${noteFileName}/',
  filenameFormat: 'snippets-code',
  defaultImageScalePercent: 100,
  responsiveImages: true,
  showImagePath: true
});

const isLoading = ref(false);
const isSaving = ref(false);
const editorLineHeightDraft = ref(configurationStore.editorLineHeight);

const previewPath = computed(() => {
  const exampleName = t('settings.attachment.exampleNoteName');
  const exampleFile = generateExampleFilename(config.value.filenameFormat);
  return (
    config.value.pathTemplate.replace('${noteFileName}', exampleName) +
    exampleFile
  );
});

function generateExampleFilename(format: string): string {
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const timeStr = now.toTimeString().slice(0, 8).replace(/:/g, '');

  switch (format) {
    case 'snippets-code':
    case 'obsidian':
      return `Pasted image ${dateStr}${timeStr}.png`;
    case 'simple':
      return `image-${dateStr}-${timeStr}.png`;
    case 'uuid':
      return `${crypto.randomUUID()}.png`;
    default:
      return 'image.png';
  }
}

async function handleConfigChange() {
  if (isSaving.value) return; // 防止重复保存

  isSaving.value = true;
  try {
    await updateAttachmentConfig(config.value);
    modal.msg(t('settings.attachment.configSaved'));
  } catch (error) {
    console.error('保存配置失败:', error);
    modal.msg(t('settings.attachment.configSaveFailed'), 'error');
  } finally {
    isSaving.value = false;
  }
}

const changeDefaultImageScale = async (value: number | number[]) => {
  const nextValue = Array.isArray(value) ? value[0] : value;
  config.value.defaultImageScalePercent = Math.min(
    200,
    Math.max(25, Math.round(nextValue))
  );
  await handleConfigChange();
};

const toggleAttachmentOption = async (
  key: 'responsiveImages' | 'showImagePath',
  value: boolean
) => {
  config.value[key] = value;
  await handleConfigChange();
};

const changeEditorLineHeight = async (value: number | number[]) => {
  const nextValue = Array.isArray(value) ? value[0] : value;
  try {
    await configurationStore.updateEditorLineHeight(nextValue);
  } catch (error) {
    editorLineHeightDraft.value = configurationStore.editorLineHeight;
    modal.msg(`${t('settings.settingFailed')}: ${error}`, 'error');
  }
};

const changeEditorStickyHeadings = async (value: boolean): Promise<void> => {
  try {
    await configurationStore.updateEditorStickyHeadings(value);
  } catch (error) {
    modal.msg(`${t('settings.settingFailed')}: ${error}`, 'error');
  }
};

const changeEditorAiAssist = async (value: boolean): Promise<void> => {
  try {
    await configurationStore.updateEditorAiAssistEnabled(value);
  } catch (error) {
    modal.msg(`${t('settings.settingFailed')}: ${error}`, 'error');
  }
};

watch(
  () => configurationStore.editorLineHeight,
  (value) => {
    editorLineHeightDraft.value = value;
  }
);

onMounted(async () => {
  isLoading.value = true;
  try {
    config.value = await getAttachmentConfig(true);
  } catch (error) {
    console.error('加载配置失败:', error);
    // 使用默认配置
  } finally {
    isLoading.value = false;
  }
});
</script>

<style lang="scss" scoped>
@media (width <= 960px) {
  // This private breakpoint takes precedence over the shared settings row.
  .attachment-settings-card.settings-card
    > .summarize-section:not(.transparent-input),
  .attachment-settings-card > .summarize-section.transparent-input {
    @apply flex-col items-stretch gap-2;
  }
}

.preview-box {
  @apply bg-content border border-panel rounded px-3 py-2;

  code {
    @apply text-sm text-blue-600 dark:text-blue-400 font-mono;
  }
}

.line-height-control {
  display: grid;
  grid-template-columns: minmax(120px, 180px) 44px;
  gap: 12px;
  align-items: center;
}

.line-height-value {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--panel-text-secondary);
  text-align: right;
}

.image-scale-control {
  display: grid;
  grid-template-columns: minmax(140px, 220px) 48px;
  gap: 12px;
  align-items: center;
}

.image-scale-value {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--panel-text-secondary);
  text-align: right;
}
</style>
