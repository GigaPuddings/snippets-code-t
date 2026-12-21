// Only accept a literal text color, never a CSS declaration or variable. The
// data attribute in a rendered note may also have come directly from its HTML.
export function isMarkdownColor(value: string | undefined): value is string {
  return (
    !!value &&
    /^(?:#[\da-f]{3,4}|#[\da-f]{6}(?:[\da-f]{2})?|[a-z]+|(?:rgb|hsl)a?\([\d.,% /+-]+\))$/i.test(
      value
    ) &&
    (typeof CSS === 'undefined' || CSS.supports('color', value))
  );
}

export interface MarkdownColors {
  color: string;
  background: string;
}

interface ColorTag extends MarkdownColors {
  name: string;
  closing: boolean;
}

interface ColorRun extends MarkdownColors {
  raw: string;
  open: string;
  slash: string;
  text: string;
  close: string;
}

function inlineColors(source: string, name: string): MarkdownColors {
  let style = '';
  let color = '';
  let background = '';
  // Consume quoted attributes whole so e.g. title=" color=red" is ignored.
  for (const attr of source.matchAll(
    /\s([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g
  )) {
    const key = attr[1].toLowerCase();
    const value = (attr[2] ?? attr[3] ?? attr[4]).trim();
    if (key === 'style') style = value;
    if (key === 'color' && name === 'font') color = value;
  }
  if (!isMarkdownColor(color)) color = '';
  // The last valid inline declaration overrides the legacy color attribute.
  for (const [, key, candidate] of style.matchAll(
    /(?:^|;)\s*(color|background-color)\s*:([^;]+)/gi
  )) {
    const value = candidate.trim();
    if (!isMarkdownColor(value)) continue;
    if (key.toLowerCase() === 'color') color = value;
    else background = value;
  }
  return { color, background };
}

/** Read one inline HTML token from Lezer or marked, never the Markdown body. */
export function markdownColorTag(source: string): ColorTag | null {
  const tag = /^\\?<(\/?)(font|span)(?=[\s>])/i.exec(source);
  if (!tag || source.endsWith('/>')) return null;
  const name = tag[2].toLowerCase();
  if (tag[1]) return { name, closing: true, color: '', background: '' };
  return { name, closing: false, ...inlineColors(source, name) };
}

// A single styled text run, anchored at the parser's current position. Keep
// backslashes in the source ranges even for fully escaped exports.
const colorRun =
  /((\\?)<(font|span)[ \t][^<>\r\n]+>)([^<\r\n]+?)(\2<\/\3[ \t]*>)/iy;
function matchColorRun(source: string, from: number): ColorRun | null {
  colorRun.lastIndex = from;
  const match = colorRun.exec(source);
  if (!match) return null;
  const [raw, open, slash, , text, close] = match;
  const tag = markdownColorTag(open);
  if (!tag?.color) return null;
  return { ...tag, raw, open, slash, text, close };
}

// CommonMark treats the angle brackets as punctuation, so emphasis flanked
// by prose on either side can be skipped, or attach to the surrounding text.
const boldMarkers = /(?:\*\*){1,2}|(?:\\\*\\\*){1,2}/y;
export function matchBoldColor(
  source: string,
  from = 0
): (ColorRun & { marker: string }) | null {
  boldMarkers.lastIndex = from;
  const marker = boldMarkers.exec(source)?.[0];
  if (!marker) return null;
  const run = matchColorRun(source, from + marker.length);
  if (!run || !!run.slash !== marker.startsWith('\\')) return null;
  if (!source.startsWith(marker, from + marker.length + run.raw.length))
    return null;
  return { ...run, marker, raw: marker + run.raw + marker };
}

// Only a whole code span with both exported ink and background is styled.
// Leave ordinary HTML examples and partial tags literal.
export function matchColoredCode(source: string): ColorRun | null {
  const run = matchColorRun(source, 0);
  return run?.background && !run.slash && run.raw === source ? run : null;
}
