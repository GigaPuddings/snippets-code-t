import { describe, expect, it } from 'vitest';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import { detectCodeLanguage } from './codeFormatter';
import { resolveSnippetLanguage } from './fragmentLanguage';
import { getCodeLanguage } from './markdown-language';

const legacyExamples = [
  [
    'tsx',
    'interface Props extends React.HTMLAttributes<HTMLDivElement> { i: number }\n' +
      'export const Item = React.forwardRef<HTMLDivElement, Props>((props, ref) => {\n' +
      '  return <div className="item" ref={ref} />;\n' +
      '});'
  ],
  [
    'javascript',
    '    // 获取 URL 参数\n' +
      '    const params = new URLSearchParams(window.location.search);\n' +
      '    if (!params.get("appId")) throw new Error("缺少必要参数");'
  ],
  [
    'html',
    '<div class="table-wrapper"><table><tr><td>列 1</td></tr></table></div>\n' +
      '<style>table { border-collapse: collapse; }</style>'
  ],
  ['bash', 'git checkout main'],
  ['typescript', 'interface Props extends Record<string, number> {}'],
  ['jsx', 'export const render = () => <div className="item" />;']
];

describe('automatic language detection for existing snippets', () => {
  it.each(legacyExamples)(
    'detects %s with the legacy plain value',
    (language, code) => {
      expect(detectCodeLanguage(code, 'plain', [])).toBe(language);
      expect(resolveSnippetLanguage(code, 'plain', [])).toBe(language);
    }
  );

  it('keeps ordinary prose as plain text', () => {
    const text =
      'A note about the type of package being delivered.\n请补充后续说明。';
    expect(detectCodeLanguage(text, 'plain')).toBe('plain');
    expect(resolveSnippetLanguage(text)).toBeUndefined();
  });

  it('respects explicit language tags and plaintext markers', () => {
    expect(
      detectCodeLanguage('git checkout main', 'plain', ['PowerShell'])
    ).toBe('powershell');
    expect(detectCodeLanguage('const value = 1;', 'plaintext')).toBe(
      'plaintext'
    );
    expect(detectCodeLanguage('```plain\nconst value = 1;\n```')).toBe(
      'plaintext'
    );
  });

  it('highlights Git commands with the shared shell syntax', () => {
    const code = 'git checkout main';
    const language = getCodeLanguage(detectCodeLanguage(code, 'plain'));
    expect(language).not.toBeNull();
    if (!language) return;
    const tokens: string[] = [];
    highlightTree(language.parser.parse(code), classHighlighter, (from, to) => {
      tokens.push(code.slice(from, to));
    });
    expect(tokens).toContain('git');
  });
});
