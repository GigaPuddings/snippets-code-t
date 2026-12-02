import { formatIncompleteJavaScript } from './formatIncompleteCode';
import {
  readSnippetCodeFence,
  resolveSnippetLanguage
} from './fragmentLanguage';

export type PrettierParser =
  | 'babel'
  | 'typescript'
  | 'vue'
  | 'html'
  | 'css'
  | 'scss'
  | 'less'
  | 'json-stringify';

export interface FormatCodeTextOptions {
  language?: string | null;
  tabSize?: number;
}

export interface FormatCodeTextResult {
  formatted: string;
  parser: PrettierParser | null;
  supported: boolean;
}

export function detectCodeLanguage(
  code: string,
  language?: string | null,
  tags?: readonly string[] | null
): string {
  return resolveSnippetLanguage(code, language, tags) ?? 'plain';
}

export function getPrettierParser(language: string): PrettierParser | null {
  switch (language) {
    case 'javascript':
    case 'jsx':
    case 'react':
      return 'babel';
    case 'typescript':
    case 'tsx':
      return 'typescript';
    case 'vue':
      return 'vue';
    case 'html':
      return 'html';
    case 'css':
    case 'scss':
    case 'less':
      return language;
    case 'json':
      return 'json-stringify';
    default:
      return null;
  }
}

export async function formatCodeText(
  code: string,
  options: FormatCodeTextOptions = {}
): Promise<FormatCodeTextResult> {
  const tabSize = Math.max(1, options.tabSize ?? 2);
  const parser = readSnippetCodeFence(code)
    ? null
    : getPrettierParser(detectCodeLanguage(code, options.language));

  if (!parser) {
    return { formatted: code, parser, supported: false };
  }

  try {
    const [prettier, babel, estree, typescript, html, postcss] =
      await Promise.all([
        import('prettier/standalone'),
        import('prettier/plugins/babel'),
        import('prettier/plugins/estree'),
        import('prettier/plugins/typescript'),
        import('prettier/plugins/html'),
        import('prettier/plugins/postcss')
      ]);

    const formatted = await prettier.format(code, {
      parser,
      plugins: [
        babel.default,
        estree.default,
        typescript.default,
        html.default,
        postcss.default
      ],
      tabWidth: tabSize,
      useTabs: false,
      singleQuote: true
    });

    return { formatted, parser, supported: true };
  } catch (error) {
    if (parser === 'babel' || parser === 'typescript') {
      return {
        formatted: formatIncompleteJavaScript(code, tabSize),
        parser,
        supported: true
      };
    }

    throw error;
  }
}
