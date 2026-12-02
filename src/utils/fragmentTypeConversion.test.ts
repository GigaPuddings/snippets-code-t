import { describe, expect, it } from 'vitest';
import { convertFragmentContent } from './fragmentTypeConversion';
import { detectCodeLanguage, formatCodeText } from './codeFormatter';
import { buildFragmentTypeConversionUpdate } from '@/api/fragmentTypeConversion';
import type { MarkdownFile } from '@/types/models';

describe('convertFragmentContent', () => {
  it('wraps a snippet in a fenced Markdown block with its language', () => {
    expect(
      convertFragmentContent('const value = 1;', 'code', 'note', 'ts')
    ).toBe('```ts\nconst value = 1;\n```');
  });

  it('uses a longer fence when the snippet already contains backtick fences', () => {
    expect(convertFragmentContent('```\nvalue\n```', 'code', 'note')).toBe(
      '````\n```\nvalue\n```\n````'
    );
  });

  it('converts Markdown notes to plain text snippets', () => {
    expect(
      convertFragmentContent('# Title\n\n**Hello** world', 'note', 'code')
    ).toBe('Title\n\nHello world');
  });

  it('extracts the contents of a single marked fence without rewriting the code', () => {
    const code = '  <div> &amp; </div>  \n\n';
    expect(
      convertFragmentContent(`\n~~~html\n${code}\n~~~\n`, 'note', 'code')
    ).toBe(code);
  });

  it('saves the language from the latest note text during conversion', () => {
    const file: MarkdownFile = {
      id: 'example',
      filePath: 'example.md',
      title: 'Example',
      content: '```js\nconsole.log("old");\n```',
      type: 'note',
      language: 'javascript',
      tags: ['javascript'],
      categoryId: 0,
      categoryName: 'Inbox',
      created: '2026-12-01T00:00:00Z',
      modified: '2026-12-01T00:00:00Z'
    };
    const sourceContent = '```py\nprint("new")\n```';
    const content = convertFragmentContent(sourceContent, 'note', 'code');
    const update = buildFragmentTypeConversionUpdate(file, 'code', {
      sourceContent,
      content
    });

    expect(update.content).toBe('print("new")');
    expect(update.metadata).toMatchObject({ type: 'code', language: 'python' });
    expect(
      detectCodeLanguage(
        update.content,
        update.metadata.language,
        update.metadata.tags
      )
    ).toBe('python');
  });
});

describe('code editor language detection', () => {
  it('uses a stored language even if the body matches JavaScript heuristics', () => {
    expect(detectCodeLanguage('unmarked text', 'PY', ['Rust'])).toBe('python');
  });

  it('preserves an explicitly marked language outside the built-in formatters', async () => {
    const code = 'fn main() {}';
    expect(await formatCodeText(code, { language: 'rust' })).toMatchObject({
      formatted: code,
      supported: false
    });
  });
});
