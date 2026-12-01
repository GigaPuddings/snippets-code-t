import type { OcrTextBlock } from './ocr';
import type { Rect } from '../pages/screenshot/core/types';

export type PageRegion = 'article' | 'header' | 'left' | 'right' | 'footer';
export interface PageColumn {
  name: PageRegion;
  blocks: OcrTextBlock[];
}

// Infer a reading column only when long, aligned lines are accompanied by
// shorter text in a separate gutter. Ordinary selections keep their own flow.
export function findPageBody(
  blocks: OcrTextBlock[],
  width: number,
  height: number
): Rect | undefined {
  if (blocks.length < 8 || blocks.some((b) => !(b.width > 0 && b.height > 0)))
    return;
  const heights = blocks.map((b) => b.height).sort((a, b) => a - b);
  const line = heights[Math.floor(heights.length / 2)];
  const wide = blocks
    .filter((b) => b.width >= Math.max(width * 0.26, line * 11))
    .sort((a, b) => a.x - b.x);
  let aligned: OcrTextBlock[] = [];
  for (let start = 0, end = 0; start < wide.length; start++) {
    while (end < wide.length && wide[end].x - wide[start].x <= line) end++;
    if (end - start > aligned.length) aligned = wide.slice(start, end);
  }
  if (aligned.length < 5) return;
  const left = aligned[0].x;
  const right = Math.max(...aligned.map((b) => b.x + b.width));
  const first = Math.min(...aligned.map((b) => b.y));
  const last = Math.max(...aligned.map((b) => b.y + b.height));
  if (right - left > width * 0.8 || last - first < 5 * line) return;

  const beside = blocks.filter(
    (b) =>
      b.y + b.height >= first &&
      b.y < last &&
      (b.x + b.width < left - line * 0.5 || b.x > right + line * 0.5)
  );
  // Comparable columns (e.g. a newspaper spread) have no dominant article.
  if (beside.filter((b) => b.width >= (right - left) * 0.65).length >= 3)
    return;
  const hasSidebar = [
    beside.filter((b) => b.x < left),
    beside.filter((b) => b.x > right)
  ].some(
    (side) =>
      side.length >= 3 &&
      Math.max(...side.map((b) => b.y)) - Math.min(...side.map((b) => b.y)) >
        line * 2
  );
  if (!hasSidebar) return;

  // Include a heading missed above the first detected line. All geometry is
  // measured in the frozen capture's pixels, before applying display scaling.
  const x = Math.max(0, Math.floor(left - line * 0.5));
  const y = Math.max(0, Math.floor(first - line * 2.7));
  return {
    x,
    y,
    width: Math.min(width, Math.ceil(right + line * 0.5)) - x,
    height: Math.min(height, Math.ceil(last + line * 2.7)) - y
  };
}

export function groupPageColumns(
  blocks: OcrTextBlock[],
  body: Rect
): PageColumn[] {
  const article: OcrTextBlock[] = [];
  const header: OcrTextBlock[] = [];
  const left: OcrTextBlock[] = [];
  const right: OcrTextBlock[] = [];
  const footer: OcrTextBlock[] = [];
  for (const block of blocks) {
    const x = block.x + block.width / 2;
    const y = block.y + block.height / 2;
    if (y < body.y) header.push(block);
    else if (y >= body.y + body.height) footer.push(block);
    else if (x < body.x) left.push(block);
    else if (x >= body.x + body.width) right.push(block);
    else article.push(block);
  }
  return [
    { name: 'article', blocks: article },
    { name: 'header', blocks: header },
    { name: 'left', blocks: left },
    { name: 'right', blocks: right },
    { name: 'footer', blocks: footer }
  ];
}

export function mergeBodyDetections(
  original: OcrTextBlock[],
  crop: OcrTextBlock[],
  region: Rect
): OcrTextBlock[] {
  const merged = [...original];
  for (const block of crop) {
    if (!(block.width > 0 && block.height > 0)) continue;
    const refined = {
      ...block,
      id: 'body-' + block.id,
      x: block.x + region.x,
      y: block.y + region.y
    };
    const matches = original.filter((old) => {
      const overlapX =
        Math.min(old.x + old.width, refined.x + refined.width) -
        Math.max(old.x, refined.x);
      const overlapY =
        Math.min(old.y + old.height, refined.y + refined.height) -
        Math.max(old.y, refined.y);
      return (
        overlapX > Math.min(old.width, refined.width) * 0.35 &&
        overlapY > Math.min(old.height, refined.height) * 0.55
      );
    });
    if (matches.length === 0) {
      merged.push(refined);
    } else if (matches.length === 1) {
      // A clipped or split line must not displace a complete original line.
      const old = matches[0];
      if (
        refined.width >= old.width * 0.8 &&
        old.width >= refined.width * 0.8 &&
        refined.text.length >= old.text.length * 0.8 &&
        (refined.confidence ?? 100) >= (old.confidence ?? 0) - 8
      ) {
        merged[original.indexOf(old)] = {
          ...refined,
          text: retainTechnicalSpelling(old.text, refined.text)
        };
      }
    }
  }
  return merged;
}

// A smaller crop can recover a word while losing a dot or misreading a
// digit elsewhere on that line. Reuse a spelling only when the other pass
// independently saw its letters at an unambiguous token boundary.
function retainTechnicalSpelling(original: string, refined: string): string {
  const tokens = original.match(
    /\b[A-Za-z]\w*(?:\.[A-Za-z]\w*)+\b|\b[A-Z]{2,}-\d+\b|\([A-Z]{2,6}\)/g
  );
  for (const token of new Set(tokens)) {
    if (refined.includes(token)) continue;
    const pattern = token.startsWith('(')
      ? '\\(' + token.slice(1, -1) + '\\)'
      : '\\b' +
        token
          .replace(/\./g, '[.\\s]')
          .replace(/0/g, '[0o]')
          .replace(/1/g, '[1il]') +
        '\\b';
    const alternatives = new RegExp(pattern, 'gi');
    if (refined.match(alternatives)?.length === 1)
      refined = refined.replace(alternatives, () => token);
  }
  return refined;
}
