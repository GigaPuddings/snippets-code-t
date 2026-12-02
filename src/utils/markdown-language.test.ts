import { ensureSyntaxTree } from '@codemirror/language';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { createDocumentState } from '@/components/MarkdownEditor/document';
import { renderNoteMarkdown } from './markdown';
import { markdownHighlightStyle } from './markdown-language';

function codeTokens(
  marker: string,
  code: string,
  fence = '```',
  highlighter = classHighlighter
): string[] {
  const prefix = fence + marker + '\n';
  const state = createDocumentState(prefix + code + '\n' + fence);
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  if (!tree) throw new Error('Markdown parse did not finish');
  const tokens: string[] = [];
  highlightTree(
    tree,
    highlighter,
    (from, to, classes) => {
      tokens.push(classes + ':' + state.sliceDoc(from, to));
    },
    prefix.length,
    prefix.length + code.length
  );
  return tokens;
}

describe('Markdown fenced code highlighting', () => {
  it.each([
    ['rust', 'fn main() {}', 'tok-keyword:fn'],
    ['tauri', 'fn main() {}', 'tok-keyword:fn'],
    ['PY title="sample"', 'def run(): pass', 'tok-keyword:def'],
    ['yMl', 'name: "sample"', 'tok-string:"sample"'],
    ['pwsh', 'if ($true) { Get-Process }', 'tok-keyword:if'],
    ['Node.js', 'const n = 2', 'tok-keyword:const'],
    ['React', 'const node = <button />', 'tok-typeName:button'],
    ['TSX', 'const node: JSX.Element = <button />', 'tok-typeName:button'],
    ['TypeScript', 'interface User {}', 'tok-keyword:interface'],
    ['vue', '<template>{{ 42 }}</template>', 'tok-number:42'],
    [
      'vue',
      '<script setup lang="ts">interface User {}</script>',
      'tok-keyword:interface'
    ],
    ['html', '<div></div>', 'tok-typeName:div'],
    ['scss', '.item { width: 42px }', 'tok-number:42'],
    ['go', 'func main() {}', 'tok-keyword:func'],
    ['sh', 'if true; then echo yes; fi', 'tok-keyword:if'],
    ['sql', 'SELECT id FROM users', 'tok-keyword:SELECT'],
    ['js', 'const n = 2', 'tok-keyword:const'],
    ['js', 'const el = <button />', 'tok-typeName:button'],
    ['java', 'class Demo {}', 'tok-keyword:class'],
    ['json', '{"answer":42}', 'tok-number:42'],
    ['css', '.box { width: 42px }', 'tok-number:42']
  ])('highlights %s using its declared grammar', (marker, source, token) => {
    expect(codeTokens(marker, source)).toContain(token);
  });

  it.each(['rs', 'PYTHON', 'ps1', 'powershell', 'node', 'jsx', 'ts', 'yaml'])(
    'accepts the %s spelling in a tilde fence',
    (marker) => {
      expect(codeTokens(marker, '"sample"', '~~~~')).toContain(
        'tok-string:"sample"'
      );
    }
  );

  it.each(['', 'text', 'unknown-python-tool'])(
    'keeps %j as plain code even when the body looks like JavaScript',
    (marker) => {
      expect(codeTokens(marker, 'const n = 42')).toEqual([]);
    }
  );
});

it('passes the fence marker and literal code to the reading-view highlighter', () => {
  const html = renderNoteMarkdown(
    '~~~~TSX title="demo"\nconst el = <button />\n~~~~',
    '',
    ''
  );
  expect(html).toContain(
    '<code class="language-TSX">const el = &lt;button /&gt;'
  );
});

it.each([false, true])(
  'colors the Tauri method with dark theme set to %s',
  (dark) => {
    const palette = markdownHighlightStyle(dark);
    const source = 'builder.disable_drag_drop_handler();';
    const highlight = codeTokens('TAURI', source, '```', palette).find(
      (token) => token.endsWith(':disable_drag_drop_handler')
    );

    expect(highlight).toBeTruthy();
    expect(codeTokens('rust', source, '```', palette)).toContain(highlight);
    // Reading view uses the same palette after extracting this class.
    expect(
      renderNoteMarkdown('```tauri\n' + source + '\n```', '', '')
    ).toContain('<code class="language-tauri">' + source);
    const field = codeTokens(
      'tauri',
      'builder.disable_drag_drop_handler;',
      '```',
      palette
    );
    expect(field).not.toContain(highlight);
  }
);
