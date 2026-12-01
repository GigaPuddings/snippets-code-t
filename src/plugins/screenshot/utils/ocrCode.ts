const shellCommand =
  /^(?:sudo|npm|yarn|pip|git|cd|ls|cat|chmod|chown|mkdir|rm|cp|mv|curl|wget|brew|apt|yum|dnf|sh|bash|powershell|fish|pnpm|deno|bun|cargo)(?:\s+\S+|$)/;

export function isOcrCommand(text: string): boolean {
  return shellCommand.test(text.trim().replace(/^>\s*/, ''));
}

// A leading English keyword or a navigation chevron alone is ambiguous.
const codeSyntax = [
  /^(?:\$\s+\S|PS>|[A-Za-z]:\\|\/[\w.-]+\/)/,
  /^(?:const|let|var)\s+(?:[\w$]+|\{[^}]*\}|\[[^\]]*\])\s*(?:[=;:]|$)/,
  /^(?:export\s+)?(?:async\s+)?(?:function|def|fn)\s+[\w$]+\s*\(/,
  /^class\s+[\w$]+(?:\s+(?:extends|implements)\s+\w+)?\s*[:{(]/,
  /^(?:(?:if|for|while|catch)\s*\(|(?:else|try)\s*\{)/,
  /^(?:import|export)\s+(?:[{'"*]|.*\bfrom\s+['"])/,
  /^(?:import\s+\w+(?:\.\w+)*|from\s+[\w.]+\s+import\s+[\w*, ]+)$/,
  /^return(?:\s+.+)?;\s*$/,
  /^[\w.$]+\s*=(?!=)\s*.+[;{]$/,
  /^[{}()[\];,]+$/,
  /^<\/?[A-Za-z][^>]*>$/,
  /^[\w.-]+\([^)]*\)\s*[{;]?$/
];

export function isOcrCodeLine(text: string): boolean {
  const line = text.trim();
  return isOcrCommand(line) || codeSyntax.some((pattern) => pattern.test(line));
}

// Capture recognizable syntax, not arbitrary English words. A page image has
// no DOM or styling information to distinguish every bare name from prose.
const inlineCode =
  /`[^`\n]+`|\b(?:for\s*\.{2,3}\s*(?:in|of)|eval)\b|\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(\s*\)|\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\b|\b[A-Za-z]*[a-z][A-Z]\w*\b|\b[A-Za-z]\w*_\w+\b|\b[A-Z]{2,}-\d+\b|\b[A-Z][a-z]+(?=\s+(?:constructor|prototype|utilities|methods)\b)/g;

export async function translateWithInlineCode(
  source: string,
  translate: (text: string) => Promise<string>
): Promise<string> {
  const matches = Array.from(source.matchAll(inlineCode));
  if (!matches.length) return translate(source);
  const parts = source.split(inlineCode);
  const hasProse = (value: string): boolean => /\p{L}/u.test(value);
  if (!parts.some(hasProse)) return source;
  // Keep a full sentence for the translator. Accept reordered placeholders
  // only if every original span survives exactly once.
  if (!/[⟦⟧]/.test(source)) {
    let index = 0;
    const masked = source.replace(inlineCode, () => '⟦' + index++ + '⟧');
    const translated = await translate(masked);
    const seen = new Set<number>();
    let valid = true;
    const restored = translated.replace(/⟦(\d+)⟧/g, (token, digits: string) => {
      const id = Number(digits);
      if (!matches[id] || seen.has(id)) {
        valid = false;
        return token;
      }
      seen.add(id);
      return matches[id][0];
    });
    if (valid && seen.size === matches.length && !/[⟦⟧]/.test(restored))
      return restored;
  }
  // Some engines alter punctuation around placeholders. Reuse untouched
  // source spans and translate only their surrounding prose in that case.
  const pieces: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (hasProse(part)) {
      const output = await translate(part.trim());
      pieces.push(part.replace(part.trim(), () => output));
    } else pieces.push(part);
    if (matches[i]) pieces.push(matches[i][0]);
  }
  return pieces.join('');
}
