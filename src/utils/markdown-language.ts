import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { MarkdownConfig } from '@lezer/markdown';
import {
  defaultHighlightStyle,
  HighlightStyle,
  StreamLanguage,
  type Language,
  type LanguageSupport
} from '@codemirror/language';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { styleTags, Tag, tags } from '@lezer/highlight';
import {
  javascriptLanguage,
  jsxLanguage,
  tsxLanguage,
  typescriptLanguage
} from '@codemirror/lang-javascript';
import { javaLanguage } from '@codemirror/lang-java';
import { jsonLanguage } from '@codemirror/lang-json';
import { htmlLanguage } from '@codemirror/lang-html';
import { cssLanguage } from '@codemirror/lang-css';
import { vueLanguage } from '@codemirror/lang-vue';
import { pythonLanguage } from '@codemirror/lang-python';
import { rustLanguage } from '@codemirror/lang-rust';
import { yamlLanguage } from '@codemirror/lang-yaml';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { go } from '@codemirror/legacy-modes/mode/go';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { normalizeSnippetLanguage } from './fragmentLanguage';
import { matchBoldColor } from './markdown-color';

// Lezer's Rust grammar groups method names and ordinary field names together.
const rustMethodName = tags.function(
  Tag.define('rustMethod', tags.propertyName)
);
const markdownRustLanguage = rustLanguage.configure({
  props: [
    styleTags({
      'CallExpression/FieldExpression/FieldIdentifier': rustMethodName
    })
  ]
});

const markdownLightHighlightStyle = HighlightStyle.define([
  ...defaultHighlightStyle.specs,
  { tag: rustMethodName, color: '#256' }
]);
const markdownDarkHighlightStyle = HighlightStyle.define([
  ...oneDarkHighlightStyle.specs,
  { tag: rustMethodName, color: '#61afef' }
]);

export function markdownHighlightStyle(dark: boolean): HighlightStyle {
  return dark ? markdownDarkHighlightStyle : markdownLightHighlightStyle;
}

const powershellLanguage = StreamLanguage.define(powerShell);
const bashLanguage = StreamLanguage.define(shell);
const fenceLanguages = new Map<string, Language>([
  // Existing notes also use js fences for JavaScript containing JSX.
  ['javascript', jsxLanguage],
  ['node', javascriptLanguage],
  ['nodejs', javascriptLanguage],
  ['node.js', javascriptLanguage],
  ['mjs', javascriptLanguage],
  ['cjs', javascriptLanguage],
  ['jsx', jsxLanguage],
  ['react', jsxLanguage],
  ['javascriptreact', jsxLanguage],
  ['typescript', typescriptLanguage],
  ['tsx', tsxLanguage],
  ['typescriptreact', tsxLanguage],
  ['vue', vueLanguage],
  ['html', htmlLanguage],
  ['css', cssLanguage],
  ['scss', cssLanguage],
  ['java', javaLanguage],
  ['json', jsonLanguage],
  ['rust', markdownRustLanguage],
  ['tauri', markdownRustLanguage],
  ['python', pythonLanguage],
  ['python3', pythonLanguage],
  ['yaml', yamlLanguage],
  ['powershell', powershellLanguage],
  ['pwsh', powershellLanguage],
  ['bash', bashLanguage],
  ['shell', bashLanguage],
  ['go', StreamLanguage.define(go)],
  ['sql', StreamLanguage.define(standardSQL)]
]);

export function getCodeLanguage(name: string): Language | null {
  return fenceLanguages.get(normalizeSnippetLanguage(name) ?? '') ?? null;
}

// The parser recognizes links only in Markdown inline content, never in code.
const wikilinks: MarkdownConfig = {
  defineNodes: ['WikiLink'],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos): number {
        if (next !== 91 || cx.char(pos + 1) !== 91) return -1;
        const end = cx.text.indexOf(']]', pos + 2 - cx.offset);
        if (end < 0) return -1;
        const to = cx.offset + end + 2;
        const title = cx.slice(pos + 2, to - 2);
        if (!title.trim() || /[\r\n\]]/.test(title)) return -1;
        return cx.addElement(cx.elt('WikiLink', pos, to));
      }
    }
  ]
};

// Keep punctuation-adjacent emphasis in sync with the reading renderer.
const inlineStrong: MarkdownConfig = {
  parseInline: [
    {
      name: 'ColoredStrong',
      before: 'Escape',
      parse(cx, next, pos): number {
        if (next !== 42 && next !== 92) return -1;
        const run = matchBoldColor(cx.text, pos - cx.offset);
        if (!run) return -1;
        const end = pos + run.raw.length;
        const open = pos + run.marker.length;
        const text = open + run.open.length;
        const close = text + run.text.length;
        const last = end - run.marker.length;
        return cx.addElement(
          cx.elt('StrongEmphasis', pos, end, [
            cx.elt('EmphasisMark', pos, open),
            cx.elt('HTMLTag', open, text),
            ...cx.parser.parseInline(run.text, text),
            cx.elt('HTMLTag', close, last),
            cx.elt('EmphasisMark', last, end)
          ])
        );
      }
    },
    {
      name: 'FullwidthParenthesisStrong',
      before: 'Emphasis',
      parse(cx, next, pos): number {
        if (next !== 42 || cx.char(pos + 1) !== 42 || cx.char(pos + 2) === 42)
          return -1;
        const close = cx.text.indexOf('**', pos + 2 - cx.offset);
        if (close < 0) return -1;
        const to = cx.offset + close + 2;
        const content = cx.slice(pos + 2, to - 2);
        if (
          !content ||
          content !== content.trim() ||
          !/（[^\n]*）/u.test(content)
        )
          return -1;
        return cx.addElement(
          cx.elt('StrongEmphasis', pos, to, [
            cx.elt('EmphasisMark', pos, pos + 2),
            ...cx.parser.parseInline(content, pos + 2),
            cx.elt('EmphasisMark', to - 2, to)
          ])
        );
      }
    }
  ]
};

export function markdownLanguageSupport(): LanguageSupport {
  return markdown({
    base: markdownLanguage,
    extensions: [wikilinks, inlineStrong],
    addKeymap: false,
    codeLanguages: getCodeLanguage
  });
}
