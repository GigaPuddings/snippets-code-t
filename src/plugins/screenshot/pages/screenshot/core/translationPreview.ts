import {
  createOcrTextMeasurer,
  OCR_TEXT_FONT_SIZE
} from '../../../utils/ocrTextMetrics';
import type { TranslationParagraph } from './OcrLayoutReflow';
import type { OcrTextBlock, Rect } from './types';

interface TextSlot extends Rect {
  background: string;
  color: string;
  fontSize: number;
}

export interface TranslationPreview {
  lines: (TextSlot & { text: string })[];
  clipped: boolean;
}

// Sample two thin strips per real OCR box in one small canvas readback. This
// avoids reading the full-resolution capture or sampling again as results arrive.
function sampleSlots(
  canvas: HTMLCanvasElement,
  blocks: OcrTextBlock[],
  dpr: number
): Map<OcrTextBlock, TextSlot> {
  const slots = new Map<OcrTextBlock, TextSlot>();
  const valid = blocks.filter(
    (b) =>
      b.width >= 1 &&
      b.height >= 1 &&
      b.x >= 0 &&
      b.y >= 0 &&
      b.x + b.width <= canvas.width + 1 &&
      b.y + b.height <= canvas.height + 1
  );
  if (!valid.length) return slots;
  const samples = document.createElement('canvas');
  const columns = Math.min(valid.length, 64);
  const count = 9;
  samples.width = columns * count;
  samples.height = Math.ceil(valid.length / columns) * 2;
  const ctx = samples.getContext('2d', { willReadFrequently: true });
  if (!ctx) return slots;
  valid.forEach((b, i) => {
    const x = (i % columns) * count;
    const y = Math.floor(i / columns) * 2;
    ctx.drawImage(canvas, b.x, b.y, b.width, 1, x, y, count, 1);
    ctx.drawImage(
      canvas,
      b.x,
      b.y + b.height - 1,
      b.width,
      1,
      x,
      y + 1,
      count,
      1
    );
  });
  const pixels = ctx.getImageData(0, 0, samples.width, samples.height);
  samples.width = samples.height = 0;
  valid.forEach((b, i) => {
    const palette = samplePalette(
      pixels,
      (i % columns) * count,
      Math.floor(i / columns) * 2,
      count
    );
    if (!palette) return;
    slots.set(b, {
      x: b.x / dpr,
      y: b.y / dpr,
      width: b.width / dpr,
      height: b.height / dpr,
      fontSize: Math.min(b.fontSize || b.height * 0.8, b.height) / dpr,
      ...palette
    });
  });
  return slots;
}

function samplePalette(
  pixels: ImageData,
  x: number,
  y: number,
  count: number
): Pick<TextSlot, 'background' | 'color'> | undefined {
  const colors: { rgb: string; light: number }[] = [];
  for (let i = 0; i < count * 2; i++) {
    const offset =
      ((y + Math.floor(i / count)) * pixels.width + x + (i % count)) * 4;
    if (pixels.data[offset + 3] < 240) continue;
    const [r, g, b] = pixels.data.subarray(offset, offset + 3);
    const light = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    colors.push({ rgb: `rgb(${r} ${g} ${b})`, light });
  }
  if (!colors.length) return;
  colors.sort((a, b) => a.light - b.light);
  const bg = colors[Math.floor(colors.length / 2)];
  return { background: bg.rgb, color: bg.light > 0.179 ? '#000' : '#fff' };
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

type Measure = (text: string) => number;
const noLineStart = /^[\p{Pe}\p{Pf}、。，．！？；：?!,.;:%…]/u;
const noLineEnd = /[\p{Ps}\p{Pi}]$/u;

interface WrapText {
  chars: string[];
  wordEnds: Set<number>;
}

function segmentText(
  text: string,
  graphemes: Intl.Segmenter,
  words: Intl.Segmenter
): WrapText {
  const chars: string[] = [];
  const wordEnds = new Set<number>();
  for (const { segment } of words.segment(text)) {
    for (const grapheme of graphemes.segment(segment))
      chars.push(grapheme.segment);
    wordEnds.add(chars.length);
  }
  return { chars, wordEnds };
}

function lineEnd(
  chars: string[],
  start: number,
  width: number,
  measure: Measure
): number {
  const fits = (end: number): boolean =>
    measure(chars.slice(start, end).join('')) <= width;
  let lo = start;
  let hi = Math.min(chars.length, start + 1);
  // Bound each search to a line, even when a paragraph spans an entire page.
  while (hi < chars.length && fits(hi)) {
    lo = hi;
    hi = Math.min(chars.length, start + (hi - start) * 2);
  }
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function wrapAtWord(
  { chars, wordEnds }: WrapText,
  start: number,
  end: number
): number {
  if (end === chars.length) return end;
  for (let boundary = end; boundary > start; boundary--) {
    const next =
      chars[boundary] === ' ' ? (chars[boundary + 1] ?? '') : chars[boundary];
    const previous =
      chars[boundary - 1] === ' '
        ? (chars[boundary - 2] ?? '')
        : chars[boundary - 1];
    if (
      wordEnds.has(boundary) &&
      !noLineStart.test(next) &&
      !noLineEnd.test(previous)
    )
      return boundary;
  }
  // A very narrow box can still break an individual word at a grapheme.
  return end;
}

function fillSlots(
  text: WrapText,
  boxes: TextSlot[],
  fontSize: number,
  measure: Measure
): TranslationPreview {
  const { chars } = text;
  let start = 0;
  const lines = boxes.map((box, i) => {
    const width = (box.width * OCR_TEXT_FONT_SIZE) / fontSize;
    const last = i === boxes.length - 1;
    let end = lineEnd(chars, start, width, measure);
    if (!last) end = wrapAtWord(text, start, end);
    // Keep the separator in the DOM for selections spanning multiple lines.
    while (chars[end] === ' ') end++;
    let line = chars.slice(start, end).join('');
    if (last && end < chars.length) {
      const limit = Math.max(0, width - measure('…'));
      end = lineEnd(chars, start, limit, measure);
      line = chars.slice(start, end).join('').trimEnd() + '…';
    }
    start = end;
    return { ...box, fontSize, text: line };
  });
  return { lines, clipped: start < chars.length };
}

export function createTranslationLayout(
  canvas: HTMLCanvasElement,
  blocks: OcrTextBlock[],
  dpr: number
): (paragraph: TranslationParagraph) => TranslationPreview | null {
  const slots = sampleSlots(canvas, blocks, dpr);
  const measure = createOcrTextMeasurer();
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const words = new Intl.Segmenter(undefined, { granularity: 'word' });
  const fit = (text: string, boxes: TextSlot[]): TranslationPreview => {
    const content = segmentText(text.trim(), graphemes, words);
    // Small variations in OCR line heights should not make the font change
    // halfway through a paragraph. Each separate heading still has its own size.
    const sizes = boxes.map((box) => box.fontSize).sort((a, b) => a - b);
    const preferred = Math.min(
      sizes[Math.floor(sizes.length / 2)] * 1.12,
      Math.min(...boxes.map((box) => box.height)) * 0.96
    );
    let preview = fillSlots(content, boxes, preferred, measure.width);
    for (const scale of [0.94, 0.88, 0.82, 0.76]) {
      if (!preview.clipped) break;
      const size = Math.max(Math.min(preferred, 10), preferred * scale);
      preview = fillSlots(content, boxes, size, measure.width);
    }
    return preview;
  };

  return (paragraph: TranslationParagraph): TranslationPreview | null => {
    if (
      paragraph.translationStatus !== 'translated' ||
      !paragraph.translatedText
    )
      return null;
    const boxes: TextSlot[] = [];
    for (const block of paragraph.blocks) {
      const box = slots.get(block);
      // Only overlay boxes backed by captured pixels.
      if (
        !box ||
        box.height > box.width * 1.5 ||
        box.height < 7 ||
        (paragraph.isStructuredBlock && /\S\s{2,}\S/.test(block.text))
      )
        return null;
      boxes.push(box);
    }
    if (!boxes.length) return null;
    if (paragraph.translatedCells) {
      const cells = paragraph.translatedCells.flatMap((text, i) =>
        text === paragraph.blocks[i].text ? [] : [fit(text, [boxes[i]])]
      );
      return {
        lines: cells.flatMap((c) => c.lines),
        clipped: cells.some((c) => c.clipped)
      };
    }
    return fit(paragraph.translatedText.replace(/\s+/gu, ' '), boxes);
  };
}
