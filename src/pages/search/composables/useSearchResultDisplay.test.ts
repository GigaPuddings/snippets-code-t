import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import type { ContentType } from '@/types';
import { useSearchResultDisplay } from './useSearchResultDisplay';

const { t } = createI18n({ legacy: false }).global;

beforeEach(() => {
  // escapeHtml uses a detached DOM element. Model the text-only serialization
  // needed by these fixtures in the Node test environment.
  vi.stubGlobal('document', {
    createElement() {
      return {
        textContent: '',
        get innerHTML() {
          return this.textContent
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;');
        }
      };
    }
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('quick search keyword highlighting', () => {
  const { getDisplayTitle, getDisplayContentHighlighted } =
    useSearchResultDisplay(() => '插件', t);

  it.each([
    [
      { summarize: 'settings', title: '插件管理' },
      '<span class="highlight">插件</span>管理'
    ],
    [
      { type: 'code', title: '插件更新检查' },
      '<span class="highlight">插件</span>更新检查'
    ],
    [
      { type: 'note', title: '打包zip插件包' },
      '打包zip<span class="highlight">插件</span>包'
    ],
    [
      { type: 'code', title: '发布单个插件' },
      '发布单个<span class="highlight">插件</span>'
    ],
    [
      { type: 'code', title: '测试环境插件打包' },
      '测试环境<span class="highlight">插件</span>打包'
    ]
  ] satisfies [Pick<ContentType, 'title' | 'summarize' | 'type'>, string][])(
    'highlights the match in $title',
    (item, expected) => {
      expect(getDisplayTitle({ id: 'result', content: '', ...item })).toBe(
        expected
      );
    }
  );

  it('highlights matching text in a short summary', () => {
    expect(
      getDisplayContentHighlighted({
        id: 'snippet',
        title: '发布指令',
        type: 'code',
        content: '打包插件'
      })
    ).toBe('打包<span class="highlight">插件</span>');
  });

  it('leaves fuzzy matches in titles and summaries unmarked', () => {
    const display = useSearchResultDisplay(() => 'readLine', t);
    const item: ContentType = {
      id: 'snippet',
      title: 'Readonly 只读 (interface)',
      type: 'code',
      content: 'Readonly (inline example)'
    };

    expect(display.getDisplayTitle(item)).toBe(item.title);
    expect(display.getDisplayContentHighlighted(item)).toBe(item.content);
  });

  it('highlights each full match, regardless of case', () => {
    const display = useSearchResultDisplay(() => 'readLine()', t);
    const item: ContentType = {
      id: 'snippet',
      title: 'readLine() and READLINE()',
      type: 'code',
      content: ''
    };

    expect(display.getDisplayTitle(item)).toBe(
      '<span class="highlight">readLine()</span> and <span class="highlight">READLINE()</span>'
    );
  });

  it('escapes result text and leaves a title matched only by aliases unmarked', () => {
    expect(
      getDisplayTitle({
        id: 'setting:extensions',
        title: '<扩展>',
        content: '',
        summarize: 'settings',
        metadata: { search_aliases: ['插件'] }
      })
    ).toBe('&lt;扩展&gt;');
  });
});
