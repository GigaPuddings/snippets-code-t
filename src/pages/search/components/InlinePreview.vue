<template>
  <aside class="preview-panel glass-content">
    <div v-if="item" class="preview-body">
      <section
        v-if="item.searchAction"
        class="flex h-full min-h-0 flex-col gap-4 p-4"
      >
        <span class="text-ui-caption font-medium text-search-secondary">
          {{
            item.summarize === 'conversation'
              ? t('searchResult.conversations')
              : t('searchResult.navigate')
          }}
        </span>
        <h2
          class="search-preview-title break-words text-ui font-medium text-search"
          v-html="getDisplayTitle(item)"
        ></h2>
        <span
          v-if="item.updated_at"
          class="text-ui-caption text-search-secondary"
        >
          {{ new Date(item.updated_at).toLocaleString(locale) }}
        </span>
        <p
          class="min-h-0 overflow-y-auto whitespace-pre-wrap break-words text-ui leading-relaxed text-search-secondary"
        >
          {{ item.content }}
        </p>
        <CustomButton
          class="self-start"
          size="small"
          @click="$emit('primaryAction', item)"
        >
          {{
            item.searchAction.kind === 'new-chat'
              ? t('searchResult.newChatAction')
              : t('searchResult.open')
          }}
        </CustomButton>
      </section>
      <section
        v-else-if="isQuickToolResult && itemMetadata.action === 'status'"
        class="flex min-h-0 flex-col gap-3 p-4"
      >
        <h2 class="text-ui font-medium text-search">{{ displayTitle }}</h2>
        <p class="text-ui text-search-secondary">{{ displayContent }}</p>
      </section>
      <template v-else-if="isQuickToolResult">
        <div class="quick-tool-preview">
          <div class="quick-tool-scroll">
            <div class="quick-tool-header">
              <div class="quick-tool-title-wrap">
                <div class="quick-tool-icon">
                  <component
                    v-if="heroIconState.component"
                    :is="heroIconState.component"
                    width="20"
                    height="20"
                  />
                  <img
                    v-else-if="heroIconSrc"
                    :src="heroIconSrc"
                    :alt="quickToolTitle"
                  />
                  <span v-else>{{ heroFallbackText }}</span>
                </div>
                <div class="quick-tool-heading">
                  <div class="quick-tool-title">{{ quickToolTitle }}</div>
                  <div class="quick-tool-subtitle">
                    {{ t('searchPreview.quickTools.subtitle') }}
                  </div>
                </div>
              </div>
              <div class="quick-tool-actions">
                <button
                  class="quick-tool-icon-button"
                  type="button"
                  :title="t('searchPreview.quickTools.copyResult')"
                  :aria-label="t('searchPreview.quickTools.copyResult')"
                  @click="copyQuickToolResult"
                >
                  <Copy width="15" height="15" />
                </button>
              </div>
            </div>

            <div class="quick-tool-answer">
              <div class="quick-tool-answer-label">
                {{ t('searchPreview.quickTools.result') }}
              </div>
              <div class="quick-tool-answer-value">
                <span class="quick-tool-number">
                  {{ quickToolOutputValue }}
                </span>
                <span v-if="quickToolOutputUnit" class="quick-tool-unit">
                  {{ quickToolOutputUnit }}
                </span>
              </div>
              <div class="quick-tool-source">{{ quickToolSourceText }}</div>
            </div>

            <div class="quick-tool-rows">
              <div
                v-for="row in quickToolRows"
                :key="`${row.label}-${row.value}`"
                class="quick-tool-row"
              >
                <span class="quick-tool-row-label">{{ row.label }}</span>
                <span class="quick-tool-row-value">{{ row.value }}</span>
              </div>
            </div>
          </div>

          <div class="quick-tool-command-strip">
            <button
              class="quick-tool-command"
              type="button"
              @click="copyQuickToolResult"
            >
              <span class="quick-tool-key">↵</span>
              <span>{{ t('searchPreview.quickTools.copyResult') }}</span>
            </button>
            <button
              class="quick-tool-command"
              type="button"
              @click="copyQuickToolDetails"
            >
              <span class="quick-tool-key">⌘C</span>
              <span>{{ t('searchPreview.quickTools.copyDetails') }}</span>
            </button>
          </div>
        </div>
      </template>

      <template v-else-if="!isPreviewVisible">
        <!-- 是否预览 -->
        <div v-if="canPreview" class="preview-header-actions">
          <button
            class="preview-config-button"
            type="button"
            @click="togglePreviewVisible()"
            :aria-label="t('searchPreview.expandPreview')"
            :title="t('searchPreview.expandPreview')"
          >
            <preview-close-one width="14" height="14" />
          </button>
        </div>

        <div class="info-header">
          <div class="info-icon" :class="infoIconClass">
            <component
              v-if="heroIconState.component"
              :is="heroIconState.component"
              width="36"
              height="36"
            />
            <img
              v-else-if="heroIconSrc"
              :src="heroIconSrc"
              :alt="previewTitle"
            />
            <span v-else>{{ heroFallbackText }}</span>
          </div>
          <div class="header-meta">
            <div
              class="title search-preview-title"
              :title="previewTitle"
              v-html="getDisplayTitle(item, previewTitle)"
            ></div>
            <div class="subtitle" :title="previewSubtitle">
              {{ previewSubtitle }}
            </div>
          </div>
        </div>
        <div v-if="item.summarize === 'file'" class="action-panel">
          <PreviewMetadata
            :entries="[
              { label: t('searchPreview.createdAt'), value: fileCreatedText },
              { label: t('searchPreview.category'), value: fileSizeText }
            ]"
          />
        </div>

        <div
          v-if="item.summarize === 'code' || item.summarize === 'note'"
          class="action-panel"
        >
          <div class="info">
            <PreviewMetadata
              :class="displayTags.length ? 'justify-start' : 'justify-center'"
              :entries="[
                { label: t('searchPreview.type'), value: displayTypeText },
                {
                  label: t('searchPreview.category'),
                  value: displayCategoryText
                }
              ]"
            />

            <div
              v-if="displayTags.length"
              class="detail-row"
              :title="displayTagsText"
            >
              <span class="detail-key">{{ t('searchPreview.tags') }}</span>
              <span class="detail-text">{{ displayTagsText }}</span>
            </div>
          </div>
        </div>
        <div v-if="hasSpecialActions" class="action-panel mt-1">
          <div
            class="special-action-list"
            :aria-label="t('searchPreview.availableActions')"
          >
            <button
              v-for="action in specialActions"
              :key="action.key"
              type="button"
              class="special-action-button"
              :class="{ 'special-action-button-primary': action.primary }"
              :disabled="action.disabled"
              @click="action.run"
            >
              <div class="flex items-center gap-2">
                <span class="file-action-icon">
                  <component :is="action.icon" width="16" height="16" />
                </span>
                <span class="file-action-text">{{ action.label }}</span>
              </div>
              <span v-if="action.shortcut" class="file-action-shortcut">
                {{ action.shortcut }}
              </span>
            </button>
          </div>
        </div>
      </template>

      <!-- 预览内容 -->
      <template v-else>
        <div v-if="canPreview" class="preview-expanded-header">
          <div class="expanded-title-wrap">
            <div
              class="expanded-title search-preview-title"
              v-html="getDisplayTitle(item, displayTitle)"
            ></div>
            <div class="expanded-subtitle" :title="previewSubtitle">
              {{ previewSubtitle }}
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1">
            <button
              v-if="
                (item.type === 'code' || item.type === 'note') &&
                canOpenInConfig
              "
              type="button"
              class="ui-action ui-icon-button ui-action--muted"
              :title="t('searchPreview.openInConfig')"
              :aria-label="t('searchPreview.openInConfig')"
              @mousedown.prevent
              @click="openInConfig"
            >
              <Home width="15" height="15" />
            </button>
            <button
              class="preview-toggle preview-toggle-expanded"
              type="button"
              @click="togglePreviewVisible()"
              :aria-label="t('searchPreview.collapsePreview')"
            >
              <PreviewOpen width="14" height="14" />
            </button>
          </div>
        </div>
        <div
          v-if="previewMatchCount > 1"
          class="flex shrink-0 items-center justify-end gap-1 pb-1 text-ui-caption text-search-secondary"
          @keydown.enter.stop
          @keydown.space.stop
        >
          <button
            type="button"
            class="ui-action ui-icon-button ui-icon-button--small ui-action--muted"
            :title="t('searchPreview.previousMatch')"
            :aria-label="t('searchPreview.previousMatch')"
            @mousedown.prevent
            @click="movePreviewMatch(-1)"
          >
            <ChevronUp width="14" height="14" />
          </button>
          <span
            class="tabular-nums"
            role="status"
            :aria-label="
              t('searchPreview.matchStatus', {
                current: activePreviewMatch + 1,
                total: previewMatchCount
              })
            "
          >
            {{ activePreviewMatch + 1 }} / {{ previewMatchCount }}
          </span>
          <button
            type="button"
            class="ui-action ui-icon-button ui-icon-button--small ui-action--muted"
            :title="t('searchPreview.nextMatch')"
            :aria-label="t('searchPreview.nextMatch')"
            @mousedown.prevent
            @click="movePreviewMatch(1)"
          >
            <ChevronDown width="14" height="14" />
          </button>
        </div>
        <template v-if="canPreview">
          <div
            v-if="desktopPreview?.previewType === 'image'"
            class="preview-visual preview-image-area preview-shell"
          >
            <img
              v-if="filePreviewUrl"
              :src="filePreviewUrl"
              :alt="displayTitle"
              class="preview-image"
              @error="desktopPreviewImageFailed = true"
            />
            <div v-else class="preview-empty-inline">
              {{ t('searchPreview.imagePreviewFailed') }}
            </div>
          </div>

          <div
            v-else-if="isNotePreview || (isMarkdownFile && previewContent)"
            class="preview-visual preview-note-area preview-shell"
          >
            <p
              v-if="desktopPreviewLoading || !previewContent"
              class="p-3 text-ui-caption text-search-secondary"
            >
              {{ displayContent }}
            </p>
            <MarkdownPreview
              v-else
              ref="notePreviewRef"
              :key="item.id"
              :content="previewContent"
              :format="item.format"
              :note-file-path="noteFilePath"
              :dark="isDark"
              :line-height="store.editorLineHeight"
              @wikilink-click="openWikiLink"
            />
          </div>

          <div
            v-else-if="
              isCodePreview ||
              (desktopPreview?.previewType === 'text' && previewContent)
            "
            class="preview-visual preview-code-area preview-shell preview-scroll-area"
          >
            <CodeMirrorEditor
              ref="codePreviewRef"
              :key="item.id"
              :code="previewContent || displayContent"
              :language="snippetLanguage"
              :tags="props.item?.tags"
              :dark="isDark"
              :disabled="true"
              :autoDestroy="true"
              :codeStyle="{ height: '100%' }"
              background="var(--search-preview-editor-bg)"
              status-background="var(--search-preview-status-bg)"
            />
          </div>
          <div
            v-else
            class="preview-visual preview-text-area preview-shell preview-scroll-area"
          >
            {{ displayContent }}
          </div>
          <p
            v-if="desktopPreview?.truncated"
            class="px-3 text-ui-caption text-search-secondary"
            role="status"
          >
            {{ t('searchPreview.filePreviewTruncated') }}
          </p>
        </template>
      </template>
    </div>

    <div v-else class="preview-empty-state">
      <div class="preview-empty-icon">⌘</div>
      <p class="preview-empty-title">{{ t('searchPreview.noPreviewItem') }}</p>
      <p class="preview-empty-description">
        {{ t('searchPreview.selectResultHint') }}
      </p>
    </div>
  </aside>
</template>

<script lang="ts" setup>
import PreviewCloseOne from '~icons/lucide/eye';
import PreviewOpen from '~icons/lucide/eye-off';
import ArrowRight from '~icons/lucide/arrow-right';
import Home from '~icons/lucide/house';
import More from '~icons/lucide/ellipsis-vertical';
import Copy from '~icons/lucide/copy';
import Search from '~icons/lucide/search';
import LinkTwo from '~icons/lucide/link';
import Share from '~icons/lucide/share-2';
import FolderOpen from '~icons/lucide/folder-open';
import Permissions from '~icons/lucide/shield-check';
import ChevronUp from '~icons/lucide/chevron-up';
import ChevronDown from '~icons/lucide/chevron-down';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { setSearchQuery } from '@codemirror/search';
import { createEditorSearchQuery } from '@/utils/editorSearchHighlights';
import { EditorView } from '@codemirror/view';
import {
  openFileWithDefaultApp,
  openFileWithOtherWays,
  revealFileInFolder
} from '@/utils/file-system';
import { closeWindowByLabel } from '@/utils/window-shortcuts';
import { openSearchResultInConfig } from '../composables/openConfigContent';
import { useI18n } from 'vue-i18n';
import { useConfigurationStore } from '@/store';
import { extractPlainText, literalSearchPattern } from '@/utils/text';
import { getAllFiles, getWorkspaceRoot } from '@/api/markdown';
import { indexWikiLinkTitles } from '@/utils/wikilink-titles';
import modal from '@/utils/modal';
import type { ContentType } from '@/types/models';
import CodeMirrorEditor from '@/components/CodeMirrorEditor/index.vue';
import MarkdownPreview from '@/components/MarkdownPreview/index.vue';
import { getSearchResultIcon } from '../composables/useSearchResultIcon';
import { useSearchResultDisplay } from '../composables/useSearchResultDisplay';
import {
  getMarkdownPreviewSourceMatch,
  useMarkdownPreviewMatches
} from '../composables/useMarkdownPreviewMatches';
import { getContentSearchMatchContext } from '@/utils/config-navigation';
import { getPrimarySearchHistoryKey } from '@/search/ranking';
import { CustomButton } from '@/components/UI';
import { formatDate, formatTime } from '@/utils/time-format';
import PreviewMetadata from './PreviewMetadata.vue';
import {
  getSearchResultDisplayPath,
  getSearchResultLaunchPath,
  toDisplayText
} from '../composables/useSearchResultPaths';

const props = defineProps<{
  item: ContentType | null;
  searchQuery?: string;
  panelVisible?: boolean;
}>();
const emit = defineEmits<{ primaryAction: [item: ContentType] }>();

const { t, te, locale } = useI18n();
const { getDisplayTitle } = useSearchResultDisplay(() => props.searchQuery, t);
const store = useConfigurationStore();
const isPreviewVisible = ref(false);

type QuickToolRow = {
  label: string;
  value: string;
};

const isDark = computed(() => store.effectiveDark);
const itemMetadata = computed<Record<string, unknown>>(
  () => props.item?.metadata ?? {}
);
const snippetLanguage = computed(() => {
  const language = itemMetadata.value.language;
  return typeof language === 'string' ? language : undefined;
});
const displayTitle = computed(
  () => props.item?.title?.trim() || getFallbackTitle(props.item)
);
const displayBookmarkUrl = computed(() => props.item?.content?.trim() || '');
const displayTypeText = computed(() => {
  const item = props.item;
  if (!item) return '';
  if (item.type === 'code') return t('searchResult.code');
  if (item.type === 'note') return t('searchResult.notes');
  if (item.summarize === 'file') return t('searchResult.files');
  if (item.summarize === 'search') return t('searchResult.search');
  return item.summarize || '';
});
const previewTitle = computed(
  () => displayTitle.value || filePreviewTitle.value
);
const previewSubtitle = computed(
  () =>
    displayPath.value ||
    fileSubtitle.value ||
    displayBookmarkUrl.value ||
    displayTypeText.value
);
const appLaunchPath = computed(() => getSearchResultLaunchPath(props.item));
const canOpenApp = computed(() => Boolean(appLaunchPath.value));
const canOpenAppAsAdmin = computed(() => Boolean(appLaunchPath.value));
const canRevealAppFolder = computed(() =>
  Boolean(appLaunchPath.value || displayPath.value)
);
const canOpenBookmark = computed(() => Boolean(displayBookmarkUrl.value));
const canCopyBookmarkUrl = computed(() => Boolean(displayBookmarkUrl.value));
const canSearchBookmark = computed(() =>
  Boolean(displayTitle.value || displayBookmarkUrl.value)
);
const canOpenFile = computed(() => Boolean(displayPath.value));
const canRevealFile = computed(() => Boolean(displayPath.value));
const canOpenFileWithOtherWays = computed(() => Boolean(displayPath.value));
const canOpenInConfig = computed(() => Boolean(displayPath.value));
const canCopyCodeSnippet = computed(
  () => props.item?.type === 'code' && Boolean(normalizedContent.value)
);
const hasSpecialActions = computed(() => specialActions.value.length > 0);
const displayTagsText = computed(() => displayTags.value.join(', '));
const fileName = computed(() => {
  const content = props.item?.content ?? '';
  const segments = content.split(/[\\/]/).filter(Boolean);
  return segments.at(-1) || displayTitle.value;
});
const fileExtension = computed(
  () => fileName.value.split('.').pop()?.toLowerCase() || ''
);
const isFilePreview = computed(() => props.item?.summarize === 'file');
const isImageFile = computed(
  () =>
    isFilePreview.value &&
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(
      fileExtension.value
    )
);
const isNotePreview = computed(() => props.item?.type === 'note');
const isMarkdownFile = computed(
  () => isFilePreview.value && ['md', 'markdown'].includes(fileExtension.value)
);
const isTextFile = computed(
  () =>
    isFilePreview.value &&
    [
      'txt',
      'text',
      'json',
      'log',
      'csv',
      'toml',
      'yaml',
      'yml',
      'xml',
      'html',
      'css',
      'scss',
      'less',
      'js',
      'ts',
      'tsx',
      'jsx',
      'vue',
      'py',
      'rs',
      'go',
      'java',
      'c',
      'cc',
      'cpp',
      'h',
      'hpp',
      'sql',
      'sh',
      'bash',
      'ini',
      'env'
    ].includes(fileExtension.value)
);
const isAppOrBookmark = computed(
  () => props.item?.summarize === 'app' || props.item?.summarize === 'bookmark'
);
const canPreview = computed(() => {
  if (isFilePreview.value) {
    return isImageFile.value || isMarkdownFile.value || isTextFile.value;
  }
  return (
    !!props.item &&
    !isAppOrBookmark.value &&
    (isNotePreview.value || isCodePreview.value)
  );
});
const isCodePreview = computed(
  () =>
    props.item?.type === 'code' ||
    (!isFilePreview.value &&
      !isNotePreview.value &&
      props.item?.summarize !== 'app' &&
      props.item?.summarize !== 'bookmark' &&
      props.item?.summarize !== 'search')
);
const displayTags = computed(() => props.item?.tags?.filter(Boolean) ?? []);
const displayPath = computed(() => getSearchResultDisplayPath(props.item));
const fileSubtitle = computed(() => {
  if (!props.item || props.item.summarize !== 'file') return '';
  const path = displayPath.value;
  const name = displayTitle.value;
  return path && name && path !== name ? path : path || name;
});
const filePreviewTitle = computed(
  () => displayTitle.value || fileSubtitle.value || t('searchPreview.fileLabel')
);
const fileCreatedText = computed(() => {
  const metadata = props.item?.metadata as Record<string, unknown> | undefined;
  const raw =
    metadata?.created_at || metadata?.created || props.item?.created_at;
  return formatDateText(raw);
});
const fileSizeText = computed(() => {
  const metadata = props.item?.metadata as Record<string, unknown> | undefined;
  const rawSize = metadata?.size;
  if (typeof rawSize === 'number') return formatFileSize(rawSize);
  if (typeof rawSize === 'string' && rawSize.trim()) {
    const parsed = Number(rawSize);
    return Number.isFinite(parsed) ? formatFileSize(parsed) : rawSize;
  }
  return '';
});

const displayCategoryText = computed(() => {
  const item = props.item;
  if (!item) return '';
  const category = toDisplayText(item.category_name);
  if (category) return category;
  const categoryId = item.category_id;
  return categoryId === undefined || categoryId === null
    ? ''
    : String(categoryId);
});

const specialActions = computed(() => {
  if (!props.item) return [];

  const actionSets: Record<
    string,
    Array<{
      key: string;
      label: string;
      shortcut: string;
      icon: any;
      disabled: boolean;
      primary?: boolean;
      run: () => void | Promise<void>;
    }>
  > = {
    app: [
      {
        key: 'open',
        label: t('searchPreview.openApp'),
        shortcut: 'Enter',
        icon: Share,
        disabled: !canOpenApp.value,
        primary: true,
        run: openApp
      },
      {
        key: 'admin',
        label: t('searchPreview.openAppAsAdmin'),
        shortcut: 'F1',
        icon: Permissions,
        disabled: !canOpenAppAsAdmin.value,
        run: openAppAsAdmin
      },
      {
        key: 'folder',
        label: t('searchPreview.openAppFolder'),
        shortcut: 'F2',
        icon: FolderOpen,
        disabled: !canRevealAppFolder.value,
        run: revealAppFolder
      }
    ],
    bookmark: [
      {
        key: 'open',
        label: t('searchPreview.openWebpage'),
        shortcut: 'Enter',
        icon: LinkTwo,
        disabled: !canOpenBookmark.value,
        primary: true,
        run: openBookmark
      },
      {
        key: 'copy',
        label: t('searchPreview.copyUrl'),
        shortcut: 'F1',
        icon: Copy,
        disabled: !canCopyBookmarkUrl.value,
        run: copyBookmarkUrl
      },
      {
        key: 'search',
        label: t('searchPreview.search'),
        shortcut: 'F2',
        icon: Search,
        disabled: !canSearchBookmark.value,
        run: searchBookmark
      }
    ],
    file: [
      {
        key: 'open',
        label: t('searchPreview.open'),
        shortcut: 'Enter',
        icon: ArrowRight,
        disabled: !canOpenFile.value,
        run: openFile
      },
      {
        key: 'reveal',
        label: t('searchPreview.revealFileLocation'),
        shortcut: 'F1',
        icon: Home,
        disabled: !canRevealFile.value,
        run: revealFile
      },
      {
        key: 'other',
        label: t('searchPreview.openWithOtherWays'),
        shortcut: 'F2',
        icon: More,
        disabled: !canOpenFileWithOtherWays.value,
        run: openFileWithOtherWaysAction
      }
    ],
    code: [
      {
        key: 'insert',
        label: t('searchResult.insertSnippet'),
        shortcut: 'Enter',
        icon: ArrowRight,
        disabled: !canCopyCodeSnippet.value,
        primary: true,
        run: () => {
          if (props.item) emit('primaryAction', props.item);
        }
      },
      {
        key: 'copyRaw',
        label: t('searchPreview.copyCode'),
        shortcut: '',
        icon: Copy,
        disabled: !canCopyCodeSnippet.value,
        run: copySnippet
      },
      {
        key: 'openInConfig',
        label: t('searchPreview.openInConfig'),
        shortcut: 'F1',
        icon: Home,
        disabled: !canOpenInConfig.value,
        run: openInConfig
      }
    ],
    note: [
      {
        key: 'openInConfig',
        label: t('searchResult.openNote'),
        shortcut: 'Enter',
        icon: Home,
        disabled: !canOpenInConfig.value,
        primary: true,
        run: openInConfig
      }
    ]
  };

  return actionSets[props.item.summarize ?? ''] ?? [];
});

const actionButtonRefs = ref<Array<HTMLElement | null>>([]);
const activeActionIndex = ref(-1);
interface DesktopFilePreview {
  previewType: 'text' | 'image' | 'unsupported';
  textContent: string | null;
  imageUrl: string | null;
  truncated: boolean;
  message: string | null;
}

const desktopPreview = shallowRef<DesktopFilePreview>();
const desktopPreviewFailed = ref(false);
const desktopPreviewImageFailed = ref(false);
const desktopPreviewLoading = ref(false);
const desktopPreviewText = computed(() =>
  desktopPreview.value?.previewType === 'text'
    ? (desktopPreview.value.textContent ?? '')
    : ''
);
const previewContent = computed(() =>
  props.item?.summarize === 'file'
    ? desktopPreviewText.value
    : props.item?.content || ''
);
const notePreviewRef = ref<InstanceType<typeof MarkdownPreview>>();
const codePreviewRef = ref<InstanceType<typeof CodeMirrorEditor>>();
const activePreviewMatch = ref(0);
const previewSearchText = computed(() =>
  isPreviewVisible.value &&
  props.panelVisible !== false &&
  previewContent.value &&
  (props.item?.type === 'note' || props.item?.type === 'code')
    ? (props.searchQuery ?? '')
    : ''
);
const previewPattern = computed(() =>
  literalSearchPattern(previewSearchText.value)
);
const noteMatches = useMarkdownPreviewMatches(
  () => notePreviewRef.value?.getElement(),
  previewPattern,
  activePreviewMatch
);
const codeView = computed(() => codePreviewRef.value?.getView());
const codeMatches = shallowRef<{ from: number; to: number }[]>([]);
const previewMatchCount = computed(() =>
  props.item?.type === 'note'
    ? noteMatches.value.length
    : codeMatches.value.length
);

watch([() => props.item?.id, previewContent, previewPattern], () => {
  activePreviewMatch.value = 0;
});

watch(
  [codeView, previewSearchText, previewContent],
  ([view, text]) => {
    if (!view || props.item?.type !== 'code' || props.panelVisible === false) {
      codeMatches.value = [];
      return;
    }
    const query = createEditorSearchQuery(text, { quickSearch: true });
    const matches: typeof codeMatches.value = [];
    if (query.valid) {
      const cursor = query.getCursor(view.state);
      for (let hit = cursor.next(); !hit.done; hit = cursor.next()) {
        matches.push(hit.value);
      }
    }
    codeMatches.value = matches;
    const match = matches[0];
    view.dispatch({
      selection: { anchor: match?.from ?? 0, head: match?.to ?? 0 },
      effects: [
        setSearchQuery.of(query),
        EditorView.scrollIntoView(match?.from ?? 0, {
          y: 'center',
          x: 'center'
        })
      ]
    });
  },
  { flush: 'post' }
);

function movePreviewMatch(direction: number) {
  const count = previewMatchCount.value;
  if (count < 2) return;
  activePreviewMatch.value =
    (activePreviewMatch.value + direction + count) % count;
  const match = codeMatches.value[activePreviewMatch.value];
  if (props.item?.type === 'code' && match) {
    codeView.value?.dispatch({
      selection: { anchor: match.from, head: match.to },
      effects: EditorView.scrollIntoView(match.from, {
        y: 'center',
        x: 'center'
      })
    });
  }
}

const noteFilePath = computed(() =>
  isFilePreview.value
    ? displayPath.value
    : toDisplayText(props.item?.file_path) ||
      toDisplayText(itemMetadata.value.file_path) ||
      (typeof props.item?.id === 'string' ? props.item.id : '')
);

const normalizedContent = computed(() => {
  const item = props.item;
  if (!item) return '';

  if (item.summarize === 'file') {
    return desktopPreviewText.value.replace(/\r\n/g, '\n').trim();
  }

  if (!item.content) return '';
  if (item.type === 'note' && item.format === 'html')
    return extractPlainText(item.content).replace(/\r\n/g, '\n').trim();
  return item.content.replace(/\r\n/g, '\n').trim();
});

const displayContent = computed(() => {
  if (desktopPreviewLoading.value) return t('searchPreview.loading');

  const normalized = normalizedContent.value;
  if (normalized) return normalized;

  if (props.item?.summarize === 'file')
    return desktopPreviewFailed.value
      ? t('searchPreview.previewLoadFailed')
      : desktopPreview.value?.message || t('searchPreview.noPreviewContent');
  return t('searchPreview.noContent');
});

const isQuickToolResult = computed(() => {
  const source = itemMetadata.value.source;
  return props.item?.summarize === 'tool' && source === 'quick-tools';
});

const quickToolTitle = computed(() => {
  const keys: Record<string, string> = {
    calculator: 'searchPreview.quickTools.calculator',
    'unit-converter': 'searchPreview.quickTools.unitConverter',
    'currency-converter': 'searchPreview.quickTools.currencyConverter'
  };
  const key = keys[toDisplayText(itemMetadata.value.tool)];
  return key
    ? t(key)
    : toDisplayText(itemMetadata.value.toolName) ||
        displayTypeText.value ||
        t('searchPreview.quickTools.title');
});
const quickToolOutputValue = computed(
  () =>
    toDisplayText(itemMetadata.value.outputValue) ||
    normalizedContent.value ||
    displayTitle.value
);
const quickToolOutputUnit = computed(() =>
  toDisplayText(itemMetadata.value.outputUnit)
);
const quickToolInput = computed(
  () =>
    toDisplayText(itemMetadata.value.input) ||
    toDisplayText(itemMetadata.value.query)
);
const quickToolProvider = computed(() =>
  toDisplayText(itemMetadata.value.provider)
);
const quickToolDate = computed(() => toDisplayText(itemMetadata.value.date));
const quickToolRows = computed<QuickToolRow[]>(() => {
  const rows = itemMetadata.value.rows;
  if (Array.isArray(rows)) {
    return rows
      .map((row) => {
        if (!row || typeof row !== 'object') return null;
        const sourceRow = row as Record<string, unknown>;
        const rawLabel = toDisplayText(sourceRow.label);
        // Installed quick-tools runtimes can still return the original labels.
        const legacyKeys: Record<string, string> = {
          原始输入: 'searchPreview.quickTools.input',
          工具类型: 'searchPreview.quickTools.toolType',
          展示策略: 'searchPreview.quickTools.displayPolicy',
          表达式: 'searchPreview.quickTools.expression',
          识别单位: 'searchPreview.quickTools.recognizedUnits',
          识别币种: 'searchPreview.quickTools.recognizedCurrencies'
        };
        const labelKey =
          toDisplayText(sourceRow.labelKey) || legacyKeys[rawLabel];
        const label = labelKey && te(labelKey) ? t(labelKey) : rawLabel;
        const rawValue = toDisplayText(sourceRow.value);
        const valueKey = toDisplayText(sourceRow.valueKey);
        const value =
          valueKey && te(valueKey)
            ? t(valueKey)
            : rawLabel === '工具类型'
              ? quickToolTitle.value
              : rawLabel === '展示策略'
                ? t('searchPreview.quickTools.summaryPolicy')
                : rawValue;
        return label && value ? { label, value } : null;
      })
      .filter((row): row is QuickToolRow => Boolean(row));
  }

  return [
    {
      label: t('searchPreview.quickTools.input'),
      value: quickToolInput.value || displayTitle.value
    },
    {
      label: t('searchPreview.quickTools.toolType'),
      value: quickToolTitle.value
    },
    {
      label: t('searchPreview.quickTools.displayPolicy'),
      value: t('searchPreview.quickTools.summaryPolicy')
    }
  ];
});
const quickToolSourceText = computed(() => {
  const parts = [
    quickToolInput.value,
    quickToolDate.value
      ? t('searchPreview.quickTools.date', { date: quickToolDate.value })
      : '',
    t('searchPreview.quickTools.provider', {
      provider: quickToolProvider.value || 'quick-tools'
    })
  ].filter(Boolean);

  return parts.join(' · ');
});

const getQuickToolResultText = (): string => {
  const value = [quickToolOutputValue.value, quickToolOutputUnit.value]
    .filter(Boolean)
    .join(' ');
  return value || props.item?.content || '';
};

async function copyQuickToolResult() {
  const text = getQuickToolResultText();
  if (!text) return;
  await navigator.clipboard.writeText(text);
}

async function copyQuickToolDetails() {
  const lines = [
    `${quickToolTitle.value}: ${getQuickToolResultText()}`,
    quickToolSourceText.value,
    ...quickToolRows.value.map((row) => `${row.label}: ${row.value}`)
  ].filter(Boolean);

  await navigator.clipboard.writeText(lines.join('\n'));
}

const filePreviewUrl = computed(() => {
  const path = desktopPreview.value?.imageUrl;
  if (!path || desktopPreviewImageFailed.value) return '';
  try {
    return convertFileSrc(path);
  } catch {
    return '';
  }
});

const desktopPreviewPath = computed(() =>
  isFilePreview.value &&
  canPreview.value &&
  isPreviewVisible.value &&
  props.panelVisible !== false
    ? displayPath.value
    : ''
);

watch(
  [desktopPreviewPath, () => itemMetadata.value.modified],
  async ([path], _, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    desktopPreview.value = undefined;
    desktopPreviewFailed.value = false;
    desktopPreviewImageFailed.value = false;
    desktopPreviewLoading.value = false;

    if (!path) return;

    desktopPreviewLoading.value = true;
    try {
      const preview = await invoke<DesktopFilePreview>('preview_desktop_file', {
        filePath: path
      });
      if (!cancelled) desktopPreview.value = preview;
    } catch {
      if (!cancelled) desktopPreviewFailed.value = true;
    } finally {
      if (!cancelled) desktopPreviewLoading.value = false;
    }
  },
  { immediate: true }
);

const heroIconState = computed(() => getSearchResultIcon(props.item));
const heroIconSrc = computed(() => heroIconState.value.src);

const infoIconClass = computed(() => {
  if (props.item?.summarize !== 'file') return '';
  return 'file-preview-icon';
});

const heroFallbackText = computed(() => {
  if (props.item?.summarize === 'file') return 'F';
  return heroIconState.value.fallbackText || '∎';
});

/**
 * 记录当前预览项的使用历史。
 *
 * 预览面板上的专用操作不经过结果列表的 runPrimaryAction。
 */
async function recordUsageHistory() {
  if (!props.item) return;
  try {
    await invoke('add_search_history', {
      id: getPrimarySearchHistoryKey(props.item)
    });
  } catch (error) {
    console.error('[搜索预览] 记录使用历史失败:', error);
  }
}

async function closeAndRun(action: () => Promise<void> | void) {
  if (!props.item) return;
  void recordUsageHistory();
  // Closing main emits reset-search-state, so callers must capture their target first.
  await closeWindowByLabel('main');
  await action();
}

async function openApp() {
  const appPath = appLaunchPath.value;
  if (!appPath) return;
  await closeAndRun(() => invoke('open_app_command', { appPath }));
}

async function openAppAsAdmin() {
  const appPath = appLaunchPath.value;
  if (!appPath) return;
  await closeAndRun(() => invoke('open_app_as_admin_command', { appPath }));
}

async function revealAppFolder() {
  const targetPath = appLaunchPath.value || displayPath.value;
  if (!targetPath) return;
  await closeAndRun(() =>
    invoke('open_app_file_location_command', { appPath: targetPath })
  );
}

async function openBookmark() {
  const url = displayBookmarkUrl.value;
  if (!url) return;
  await closeAndRun(() => invoke('open_url', { url }));
}

async function openFile() {
  const path = displayPath.value;
  if (!path) return;
  await closeAndRun(() => openFileWithDefaultApp(path));
}

async function revealFile() {
  const path = displayPath.value;
  if (!path) return;
  await closeAndRun(() => revealFileInFolder(path));
}

async function openFileWithOtherWaysAction() {
  const path = displayPath.value;
  if (!path) return;
  await closeAndRun(() => openFileWithOtherWays(path));
}

async function copySnippet() {
  if (!canCopyCodeSnippet.value || !props.item) return;
  const content = normalizedContent.value;
  await recordUsageHistory();
  await navigator.clipboard.writeText(content);
}

async function copyBookmarkUrl() {
  const url = displayBookmarkUrl.value;
  if (!url) return;
  await recordUsageHistory();
  await navigator.clipboard.writeText(url);
}

async function searchBookmark() {
  if (!canSearchBookmark.value) return;
  const keyword = (displayTitle.value || displayBookmarkUrl.value).trim();
  if (!keyword) return;
  await invoke('open_url', {
    url: `https://www.google.com/search?q=${encodeURIComponent(keyword)}`
  });
}

async function openInConfig() {
  if (!canOpenInConfig.value || !props.item) return;
  const item = props.item;
  const searchQuery = props.searchQuery;
  const searchMatch = getSearchMatch(item);

  try {
    void recordUsageHistory();
    await openSearchResultInConfig({
      item,
      preview: item.type !== 'note',
      searchQuery,
      searchMatch,
      closeSearchWindow: () => closeWindowByLabel('main')
    });
  } catch (err) {
    console.error('[搜索预览] 打开 config 失败:', err);
  }
}

function getSearchMatch(item: ContentType) {
  if (item.id !== props.item?.id || !previewPattern.value) return;
  if (item.type === 'note' && noteMatches.value.length) {
    const preview = notePreviewRef.value;
    const host = preview?.getElement();
    if (preview && host) {
      return getMarkdownPreviewSourceMatch(
        host,
        preview.renderContent,
        item.content.replace(/\r\n?/g, '\n'),
        previewPattern.value,
        activePreviewMatch.value,
        noteMatches.value.length
      );
    }
  }
  if (item.type === 'code') {
    const match = codeMatches.value[activePreviewMatch.value];
    const document = codeView.value?.state.doc;
    if (match && document)
      return {
        ...match,
        context: getContentSearchMatchContext(
          document.toString(),
          match.from,
          match.to
        )
      };
  }
  return undefined;
}

async function openWikiLink(title: string, wiki: boolean) {
  const itemId = props.item?.id;
  try {
    const [notes, root] = await Promise.all([
      getAllFiles({ includeContent: false }),
      getWorkspaceRoot()
    ]);
    if (props.item?.id !== itemId) return;
    const resolved = indexWikiLinkTitles(notes, root).resolve(
      title,
      noteFilePath.value,
      wiki
    );
    if (resolved === 'ambiguous') {
      modal.warning(t('backlinks.ambiguousTarget'));
      return;
    }
    const target =
      resolved &&
      notes.find((note) => (note.filePath || note.id) === resolved.path);
    if (!target) {
      modal.warning(t('searchPreview.noteNotFound', { name: title }));
      return;
    }
    await openSearchResultInConfig({
      item: {
        id: target.id,
        title: target.title,
        content: target.content,
        category_id: target.categoryId
      },
      closeSearchWindow: () => closeWindowByLabel('main')
    });
  } catch {
    modal.error(t('content.handleLinkFailed'));
  }
}

function togglePreviewVisible(visible = !isPreviewVisible.value): boolean {
  if (!canPreview.value || props.item?.searchAction || isQuickToolResult.value)
    return false;
  isPreviewVisible.value = visible;
  return visible;
}

function handleActionShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    !/^F[1-3]$/.test(event.key)
  )
    return;
  const action = specialActions.value.find(
    ({ shortcut }) => shortcut === event.key
  );
  if (!action || action.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  void action.run();
}

watch(
  () => props.item,
  () => {
    activeActionIndex.value = -1;
    actionButtonRefs.value = [];
    if (!canPreview.value) {
      isPreviewVisible.value = false;
    }
  }
);

onMounted(() => {
  window.addEventListener('keydown', handleActionShortcut, true);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleActionShortcut, true);
});

defineExpose({
  togglePreview: togglePreviewVisible,
  getSearchMatch
});

function getFallbackTitle(item: ContentType | null): string {
  if (!item) return t('searchPreview.previewTitle');
  const content = toDisplayText(item.content);
  return content.split('/')[2] || content || t('searchPreview.unnamedTitle');
}

function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = size;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const precision = value >= 10 || unitIndex === 0 ? 0 : 1;
  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

function formatDateText(value: unknown): string {
  const raw = toDisplayText(value);
  if (!raw) return '';

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  return `${formatDate(parsed, '/')} ${formatTime(parsed).slice(0, 5)}`;
}
</script>

<style lang="scss" scoped>
.search-preview-title :deep(.highlight) {
  @apply rounded-sm bg-search-highlight font-semibold text-search-accent;
}

.preview-panel {
  @apply bg-search px-2 pt-2 h-full min-h-0 flex flex-col overflow-hidden;

  .preview-body {
    @apply relative flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden;
  }

  .quick-tool-preview {
    @apply flex h-full min-h-0 flex-col pb-1;
  }

  .quick-tool-scroll {
    @apply min-h-0 flex-1 overflow-y-auto overflow-x-hidden;
  }

  .quick-tool-header {
    @apply flex items-start justify-between gap-2 flex-shrink-0;
  }

  .quick-tool-title-wrap {
    @apply flex items-center gap-2 min-w-0;
  }

  .quick-tool-icon {
    @apply flex items-center justify-center w-8 h-8 flex-shrink-0 rounded-lg bg-search-hover text-xs font-semibold text-search-secondary overflow-hidden;

    img {
      @apply w-full h-full object-contain p-2;
    }
  }

  .quick-tool-heading {
    @apply min-w-0;
  }

  .quick-tool-title {
    @apply text-[17px] leading-snug font-semibold text-search truncate;
  }

  .quick-tool-subtitle {
    @apply mt-0.5 text-xs leading-5 text-search-secondary truncate;
  }

  .quick-tool-actions {
    @apply flex items-center gap-2 flex-shrink-0;
  }

  .quick-tool-icon-button {
    @apply flex items-center justify-center w-8 h-8 rounded-md bg-search-hover text-search-secondary hover:text-search transition-colors;
  }

  .quick-tool-answer {
    @apply mt-2 rounded-lg border border-search bg-search-hover p-2;
  }

  .quick-tool-answer-label {
    @apply text-xs font-semibold text-search-secondary;
  }

  .quick-tool-answer-value {
    @apply mt-1 flex items-baseline gap-3 min-w-0;
  }

  .quick-tool-number {
    @apply text-search font-semibold leading-none truncate;

    font-size: 28px;
    letter-spacing: 0;
  }

  .quick-tool-unit {
    @apply text-sm font-semibold text-search-secondary;
  }

  .quick-tool-source {
    @apply mt-1 text-xs text-search-secondary truncate;
  }

  .quick-tool-rows {
    @apply mt-2 overflow-hidden rounded-xl border border-search;
  }

  .quick-tool-row {
    @apply grid grid-cols-[72px_minmax(0,1fr)] items-center bg-search border-b border-search text-xs;

    min-height: 26px;
    padding: 0 10px;

    &:last-child {
      @apply border-b-0;
    }
  }

  .quick-tool-row-label {
    @apply text-search-secondary;
  }

  .quick-tool-row-value {
    @apply text-search font-semibold truncate;
  }

  .quick-tool-command-strip {
    @apply my-1 flex flex-shrink-0 flex-wrap gap-2;
  }

  .quick-tool-command {
    @apply inline-flex items-center gap-2 h-7 px-2.5 rounded-md border border-search bg-search text-xs text-search-secondary hover:text-search hover:bg-search-hover transition-colors;
  }

  .quick-tool-key {
    @apply inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded border border-search bg-search-hover text-xs text-search-secondary;
  }

  .preview-header-actions {
    @apply absolute right-0 top-0 z-10 flex items-center justify-end gap-2;
  }

  .preview-config-button {
    @apply flex items-center justify-center w-8 h-8 rounded-md border border-search bg-search text-search-secondary flex-shrink-0 hover:text-search transition-colors;

    &:hover {
      background-color: var(--search-result-hover);
      border-color: var(--search-result-active-border);
    }

    &:focus-visible {
      @apply outline-none;

      box-shadow: 0 0 0 2px
        color-mix(in srgb, var(--search-result-accent) 28%, transparent);
    }
  }

  .special-action-button,
  .file-action-button {
    &:focus-visible {
      @apply outline-none;
    }
  }

  .special-action-button.active,
  .file-action-button.active {
    @apply bg-search-hover text-search border-search;
  }

  .info-header {
    @apply relative flex items-center justify-center flex-col flex-shrink-0;

    min-height: 118px;
    padding: 0 0 8px;

    .info-icon {
      @apply w-[72px] h-[72px] rounded-xl flex items-center justify-center text-base font-semibold text-search-secondary overflow-hidden;

      background-color: var(--search-card-bg);
      border: 1px solid var(--search-border-color);
      box-shadow: 0 10px 24px rgb(15 23 42 / 8%);

      img {
        @apply w-full h-full object-contain;

        padding: 10px;
      }

      &.file-preview-icon {
        @apply text-search-secondary rounded-xl;

        background-color: var(--search-card-bg);
        border-color: var(--search-border-color);
      }
    }

    .header-meta {
      @apply mt-2 flex flex-col items-center gap-0.5 min-w-0 w-full px-4;

      .title {
        @apply w-full text-[17px] leading-snug font-semibold text-search text-center overflow-hidden whitespace-nowrap text-ellipsis;

        direction: rtl;
        unicode-bidi: plaintext;
      }

      .subtitle {
        @apply w-full text-xs leading-5 text-search-secondary text-center overflow-hidden whitespace-nowrap text-ellipsis;

        direction: rtl;
        unicode-bidi: plaintext;
      }
    }
  }

  .special-chip {
    @apply inline-flex items-center h-8 rounded-full px-3 text-sm text-search border border-search bg-search-hover;
  }

  .special-actions,
  .special-action-list {
    @apply grid gap-2 mb-2;

    min-height: 0;
  }

  .special-action-button {
    @apply w-full inline-flex items-center justify-between rounded-xl bg-search-hover text-sm text-search transition-colors hover:bg-search border border-search px-4 flex-shrink-0;

    min-height: 36px;
    padding-top: 7px;
    padding-bottom: 7px;

    .file-action-shortcut,
    .shortcut {
      @apply text-search-secondary text-xs;
    }
  }

  .special-action-button-primary {
    @apply bg-search-hover text-search border-search hover:bg-search;

    .shortcut {
      @apply text-search-secondary;
    }
  }

  .special-action-button:disabled {
    @apply opacity-40 cursor-not-allowed hover:bg-search-hover;
  }

  .action-button {
    @apply flex-1 inline-flex items-center justify-center h-8 rounded-md bg-search-hover text-[11px] text-search-secondary transition-colors hover:text-search hover:bg-search border border-search px-2;
  }

  .action-button:disabled {
    @apply opacity-40 cursor-not-allowed hover:bg-search-hover hover:text-search-secondary;
  }

  .expanded-title-wrap {
    @apply flex flex-col min-w-0;
  }

  .preview-expanded-header {
    @apply flex items-start justify-between gap-3 flex-shrink-0 rounded-lg border border-search;

    min-height: 48px;
    padding: 8px 8px 8px 10px;
    margin-bottom: 8px;
    background-color: var(--search-soft-bg);
  }

  .expanded-title {
    @apply text-sm font-semibold text-search truncate;

    max-width: 100%;
  }

  .expanded-subtitle {
    @apply mt-0.5 text-xs leading-4 text-search-secondary truncate;

    max-width: 100%;
  }

  .preview-toggle {
    @apply inline-flex items-center justify-center w-8 h-8 rounded-md border border-search bg-search text-search-secondary flex-shrink-0 hover:text-search transition-colors;

    &:hover {
      background-color: var(--search-result-hover);
      border-color: var(--search-result-active-border);
    }

    &:focus-visible {
      @apply outline-none;

      box-shadow: 0 0 0 2px
        color-mix(in srgb, var(--search-result-accent) 28%, transparent);
    }
  }

  .action-panel {
    @apply flex flex-col gap-3;

    min-height: 0;

    .info {
      @apply flex flex-col gap-2 mx-4;
    }

    .detail-row {
      @apply flex items-center gap-2 rounded-xl min-w-0;

      .detail-key {
        @apply flex-shrink-0 text-[11px] leading-4 text-search-secondary whitespace-nowrap;
      }

      .detail-text {
        @apply flex-1 min-w-0 text-sm leading-5 text-search truncate;
      }
    }

    .action-list {
      @apply grid gap-2;
    }

    .action-button {
      @apply w-full inline-flex items-center gap-3 rounded-xl border border-search bg-search-hover px-4 py-2 text-left text-sm text-search transition-colors hover:bg-search;

      &:focus-visible {
        @apply outline-none ring-2 ring-blue-400/60;
      }
    }

    .action-button-primary {
      @apply bg-search-hover border-search text-search hover:bg-search;
    }

    .action-icon {
      @apply w-5 text-base leading-none opacity-90 flex-shrink-0;
    }

    .action-text {
      @apply flex-1 min-w-0;
    }

    .action-shortcut {
      @apply text-xs text-search-secondary flex-shrink-0 whitespace-nowrap;
    }
  }

  .preview-shell,
  .preview-visual {
    @apply min-w-0 min-h-0 overflow-y-auto overflow-x-hidden flex-1;

    border-radius: 8px;
  }

  .preview-image-area {
    @apply flex items-center justify-center;
  }

  .preview-image {
    @apply max-w-full max-h-full object-contain rounded-md;

    background-color: var(--search-card-bg);
    box-shadow: 0 8px 22px rgb(15 23 42 / 8%);
  }

  .preview-text-area,
  .preview-scroll-area {
    @apply text-xs leading-5 text-search whitespace-pre-wrap break-words overflow-y-auto overflow-x-hidden;

    overflow-wrap: anywhere;
    background-color: var(--search-preview-editor-bg);
    border: 1px solid var(--search-border-color);
  }

  .preview-text-area {
    @apply max-h-full;

    padding: 10px;
  }

  .preview-note-area {
    background: var(--editor-surface-bg);
    border: 1px solid var(--search-border-color);

    :deep(::highlight(quick-search-note-match)) {
      background-color: var(--el-color-warning-light-7);
    }

    :deep(::highlight(quick-search-note-match-active)) {
      color: var(--search-highlight-text);
      background-color: var(--search-highlight-bg);
    }

    :deep(.markdown-preview) {
      padding: 12px;
    }
  }

  .preview-code-area {
    @apply min-w-0 min-h-0 overflow-hidden;

    :deep(.editor-container),
    :deep(.editor-content),
    :deep(.cm-editor),
    :deep(.cm-scroller) {
      min-width: 0;
    }

    :deep(.editor-container) {
      background-color: var(--search-preview-editor-bg);
    }

    :deep(.editor-status) {
      color: var(--search-info-text-color);
      border-top-color: var(--search-border-color);
    }

    :deep(.cm-editor),
    :deep(.cm-scroller) {
      @apply h-full;
    }

    :deep(.cm-scroller) {
      overflow-x: hidden;
    }

    :deep(.cm-editor) {
      border: 0;
    }

    :deep(.cm-gutters) {
      background-color: var(--search-preview-status-bg);
      border-right-color: var(--search-border-color);
    }
  }

  .preview-empty-inline {
    @apply text-xs text-search-secondary;
  }

  .preview-empty-state {
    @apply flex-1 flex flex-col items-center justify-center text-center px-4;

    .preview-empty-icon {
      @apply w-10 h-10 rounded-full bg-search-hover text-search flex items-center justify-center text-lg mb-3;
    }

    .preview-empty-title {
      @apply text-sm font-medium text-search mb-2;
    }

    .preview-empty-description {
      @apply text-xs leading-5 text-search-secondary max-w-[220px];
    }
  }
}

.preview-fade-enter-active,
.preview-fade-leave-active {
  transition: all 0.15s ease;
}

.preview-fade-enter-from,
.preview-fade-leave-to {
  opacity: 0;
  transform: translateY(-2px);
}
</style>
