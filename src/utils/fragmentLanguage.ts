import { parser } from '@lezer/markdown';
import { tsxLanguage } from '@codemirror/lang-javascript';

const aliases = new Map([
  ['js', 'javascript'],
  ['ts', 'typescript'],
  ['htm', 'html'],
  ['py', 'python'],
  ['rs', 'rust'],
  ['yml', 'yaml'],
  ['sh', 'bash'],
  ['c++', 'cpp'],
  ['c#', 'csharp'],
  ['golang', 'go'],
  ['kt', 'kotlin'],
  ['rb', 'ruby'],
  ['ps1', 'powershell'],
  ['md', 'markdown'],
  ['text', 'plaintext'],
  ['txt', 'plaintext']
]);

const languageTags = new Set([
  ...aliases.values(),
  'c',
  'css',
  'dart',
  'dockerfile',
  'ini',
  'java',
  'json',
  'jsonc',
  'jsx',
  'less',
  'lua',
  'php',
  'scss',
  'sql',
  'swift',
  'toml',
  'tsx',
  'vue',
  'xml'
]);

export function normalizeSnippetLanguage(
  language?: string | null
): string | undefined {
  const marker = language?.trim().toLowerCase();
  if (!marker || !/^[a-z0-9][a-z0-9#+._-]*$/.test(marker)) return undefined;
  return aliases.get(marker) ?? marker;
}

/** A single marked Markdown fence can name the language of the entire snippet. */
export function readSnippetCodeFence(
  content: string
): { language: string; code: string } | undefined {
  const source = content.replace(/^\uFEFF/, '');
  if (!/^(?:[ \t]*\r?\n)* {0,3}(?:`{3,}|~{3,})/.test(source)) return undefined;

  const block = parser.parse(source).topNode.firstChild;
  if (block?.name !== 'FencedCode' || block.nextSibling) return undefined;
  const info = block.getChild('CodeInfo');
  if (!info || block.getChildren('CodeMark').length !== 2) return undefined;
  const language = normalizeSnippetLanguage(
    source.slice(info.from, info.to).trim().split(/\s+/, 1)[0]
  );
  if (!language) return undefined;
  const body = block.getChild('CodeText');
  return {
    language: language === 'plain' ? 'plaintext' : language,
    code: body ? source.slice(body.from, body.to).replace(/\r$/, '') : ''
  };
}

const typescriptNodes = new Set([
  'InterfaceDeclaration',
  'TypeAliasDeclaration',
  'EnumDeclaration',
  'NamespaceDeclaration',
  'AmbientDeclaration',
  'TypeAnnotation',
  'TypeArgList'
]);
const javascriptStatements = new Set([
  'VariableDeclaration',
  'FunctionDeclaration',
  'ClassDeclaration',
  'ImportDeclaration',
  'ExportDeclaration',
  'IfStatement',
  'ForStatement',
  'WhileStatement',
  'TryStatement',
  'ReturnStatement',
  'ThrowStatement'
]);

function inferEcmaScriptLanguage(code: string): string | undefined {
  let hasJsx = false;
  let hasTypes = false;
  let hasStatement = false;
  let hasExpression = false;
  let hasError = false;
  tsxLanguage.parser.parse(code).iterate({
    enter({ type, name, node }) {
      hasJsx ||= name === 'JSXElement';
      // Recovery nodes can interpret words in prose as incomplete declarations.
      hasTypes ||= typescriptNodes.has(name) && !node.getChild('⚠');
      hasStatement ||= javascriptStatements.has(name) && !node.getChild('⚠');
      hasExpression ||=
        name === 'CallExpression' ||
        name === 'ArrowFunction' ||
        name === 'AssignmentExpression' ||
        name === 'NewExpression';
      hasError ||= type.isError;
    }
  });
  if (hasJsx) return hasTypes ? 'tsx' : 'jsx';
  if (hasTypes) return 'typescript';
  if (hasStatement || (hasExpression && !hasError)) return 'javascript';
  return undefined;
}

function inferSnippetLanguage(content: string): string | undefined {
  const code = content.trim();
  // Inference runs while typing. Bound the syntax checks for untyped documents.
  const sample = code.slice(0, 16_384);

  if (
    /^#![^\r\n]*\b(?:bash|sh|dash|zsh|ksh)\b/.test(sample) ||
    /^(?:git|npm|npx|pnpm|yarn|cargo|docker|kubectl)\s+\S/.test(sample)
  ) {
    return 'bash';
  }
  if (/^<(?:template\b|script\s+setup\b)/i.test(sample)) return 'vue';
  if (/^<(?:!doctype\s+html\b|!--|\/?[a-z][\w:-]*(?=[\s/>]))/i.test(sample)) {
    return 'html';
  }
  if (
    /^@(?:import|media|supports|keyframes)\b/.test(sample) ||
    /^(?:[.#][a-z][\w-]*|[a-z][\w-]*(?=\s*\{))[^{}\n]*\{\s*[\w-]+\s*:/i.test(
      sample
    )
  ) {
    return 'css';
  }
  if (/^(?:\{|\[)/.test(sample)) {
    try {
      JSON.parse(code);
      return 'json';
    } catch {}
  }
  if (
    /^\s*package\s+[\w.]+\s*;/m.test(sample) ||
    /^\s*(?:public|protected|private)\s+(?:(?:abstract|final)\s+)?class\s+\w+/m.test(
      sample
    )
  ) {
    return 'java';
  }
  if (/^\s*(?:pub\s+)?(?:async\s+)?fn\s+\w+[ \t]*[<(]/m.test(sample)) {
    return 'rust';
  }
  if (
    /^\s*(?:async\s+)?def\s+\w+\([^\n]*\)\s*(?:->[^\n:]+)?\s*:/m.test(sample)
  ) {
    return 'python';
  }
  return inferEcmaScriptLanguage(sample);
}

export function resolveSnippetLanguage(
  content: string,
  storedLanguage?: string | null,
  tags?: readonly string[] | null
): string | undefined {
  const fence = readSnippetCodeFence(content);
  if (fence) return fence.language;

  // Older snippets use "plain" as a default. Explicit fences and "plaintext"
  // still allow a snippet containing source code to opt out of highlighting.
  const stored = normalizeSnippetLanguage(storedLanguage);
  if (stored && stored !== 'plain' && stored !== 'javascript') return stored;

  const languages = new Set<string>();
  for (const tag of tags ?? []) {
    const language = normalizeSnippetLanguage(tag);
    if (language && languageTags.has(language)) languages.add(language);
  }
  if (languages.size === 1) return languages.values().next().value;

  if (stored === 'javascript') return stored;
  return inferSnippetLanguage(content) ?? stored;
}
