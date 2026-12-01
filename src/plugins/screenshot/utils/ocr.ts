import { invoke } from '@tauri-apps/api/core';
import { logger } from '@/utils/logger';
import { detectLanguage } from '@/utils/text';
import type { Rect } from '../pages/screenshot/core/types';
import {
  findPageBody,
  groupPageColumns,
  mergeBodyDetections
} from './ocrPageLayout';

export interface OcrTextBlock {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  angle: number;
  confidence: number | null;
}

export interface OcrResult {
  blocks: OcrTextBlock[];
  full_text: string;
  text: string;
  language: string;
  confidence: number | null;
  engine: string;
}

export interface PageOcrResult extends Pick<OcrResult, 'blocks' | 'full_text'> {
  region?: Rect;
}

interface OcrTextBlockRow {
  centerY: number;
  blocks: OcrTextBlock[];
}

/**
 * Sort OCR blocks into the same visual reading order as the image.
 * OCR engines may return portions of one line out of order, which makes
 * browser text ranges skip content when the overlay is dragged across them.
 */
export function sortOcrTextBlocksByReadingOrder(
  blocks: OcrTextBlock[]
): OcrTextBlock[] {
  if (blocks.length <= 1) return [...blocks];

  const heights = blocks
    .map((block) => Math.max(block.height, block.lineHeight, block.fontSize, 1))
    .sort((left, right) => left - right);
  const medianHeight = heights[Math.floor(heights.length / 2)];
  const rowTolerance = Math.max(4, medianHeight * 0.6);
  const rows: OcrTextBlockRow[] = [];

  const blocksByVerticalCenter = [...blocks].sort((left, right) => {
    const leftCenter = left.y + Math.max(left.height, 1) / 2;
    const rightCenter = right.y + Math.max(right.height, 1) / 2;
    return leftCenter - rightCenter || left.x - right.x;
  });

  for (const block of blocksByVerticalCenter) {
    const centerY = block.y + Math.max(block.height, 1) / 2;
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.centerY - centerY) <= rowTolerance) {
      const count = row.blocks.length;
      row.blocks.push(block);
      row.centerY = (row.centerY * count + centerY) / (count + 1);
      continue;
    }

    rows.push({ centerY, blocks: [block] });
  }

  return rows.flatMap((row) =>
    row.blocks.sort((left, right) => left.x - right.x || left.y - right.y)
  );
}

/**
 * 直接从 base64 图片数据调用 RapidOCR，返回带 bbox 的文字块。
 * 用于 Pin 窗口的透明文字选择层（参考 Umi-OCR 的实现方式）。
 */
export async function recognizeFromImageData(
  imageData: string,
  language: string = 'auto',
  signal?: AbortSignal
): Promise<OcrResult> {
  signal?.throwIfAborted();
  const requestId = crypto.randomUUID();
  const cancel = () => {
    // Legacy hosts still discard late results via the caller's abort signal.
    void invoke('cancel_screenshot_ocr', { requestId }).catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const startedAt = Date.now();

  logger.debug('[RapidOCR] recognizeFromImageData start', {
    imageDataLength: imageData.length,
    language
  });

  try {
    const rawResult = await invoke<Record<string, unknown>>(
      'recognize_text_from_image',
      {
        imageData,
        requestId,
        engine: 'rapidocr',
        language
      }
    );

    signal?.throwIfAborted();
    const blocks = normalizeBlocks(rawResult.blocks);
    const fullText =
      (typeof rawResult.full_text === 'string' && rawResult.full_text) ||
      (typeof rawResult.text === 'string' && rawResult.text) ||
      blocks.map((block) => block.text).join('\n');

    const result: OcrResult = {
      blocks,
      full_text: fullText,
      text: fullText,
      language:
        (typeof rawResult.language === 'string' && rawResult.language) ||
        detectLanguage(fullText),
      confidence: readConfidence(rawResult.confidence),
      engine:
        typeof rawResult.engine === 'string' ? rawResult.engine : 'rapidocr'
    };

    logger.debug('[RapidOCR] recognizeFromImageData success', {
      durationMs: Date.now() - startedAt,
      confidence: result.confidence,
      blocks: result.blocks.length,
      textLength: result.full_text.length
    });

    return result;
  } catch (error) {
    logger.debug('[RapidOCR] recognizeFromImageData failed', {
      durationMs: Date.now() - startedAt
    });
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

function readConfidence(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeBlocks(blocks: unknown): OcrTextBlock[] {
  if (!Array.isArray(blocks)) {
    return [];
  }

  return blocks
    .map((block, index) => {
      if (!block || typeof block !== 'object') {
        return null;
      }

      const candidate = block as Record<string, unknown>;
      const text = typeof candidate.text === 'string' ? candidate.text : '';
      if (!text.trim()) {
        return null;
      }

      return {
        id: `rapidocr-${index}`,
        text,
        x: Number(candidate.x || 0),
        y: Number(candidate.y || 0),
        width: Number(candidate.width || 0),
        height: Number(candidate.height || 0),
        fontSize: Number(candidate.fontSize || 0),
        lineHeight: Number(candidate.lineHeight || 0),
        angle: Number(candidate.angle || 0),
        confidence: readConfidence(candidate.confidence)
      };
    })
    .filter((block): block is OcrTextBlock => Boolean(block));
}

export async function recognizePageFromCanvas(
  canvas: HTMLCanvasElement,
  signal?: AbortSignal
): Promise<PageOcrResult> {
  signal?.throwIfAborted();
  const first = await recognizeFromImageData(
    canvas.toDataURL('image/png'),
    'auto',
    signal
  );
  const region = findPageBody(first.blocks, canvas.width, canvas.height);
  const page = { blocks: first.blocks, full_text: first.full_text, region };
  // Only repeat detection if cropping substantially reduces detector downsampling.
  if (
    !region ||
    Math.max(canvas.width, canvas.height) < 1440 ||
    Math.max(region.width, region.height) * 1.35 >
      Math.max(canvas.width, canvas.height)
  )
    return page;
  const crop = document.createElement('canvas');
  crop.width = region.width;
  crop.height = region.height;
  try {
    const ctx = crop.getContext('2d');
    if (!ctx) return page;
    ctx.drawImage(canvas, -region.x, -region.y);
    const [article] = groupPageColumns(first.blocks, region);
    const prose = article.blocks.map((b) => b.text).join(' ');
    const language =
      detectLanguage(prose) === 'en' &&
      !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
        prose
      )
        ? 'en'
        : first.language;
    const refined = await recognizeFromImageData(
      crop.toDataURL('image/png'),
      language,
      signal
    );
    if (refined.blocks.length) {
      page.blocks = mergeBodyDetections(first.blocks, refined.blocks, region);
      page.full_text = page.blocks.map((b) => b.text).join('\n');
    }
  } catch (error) {
    signal?.throwIfAborted();
    logger.debug('[RapidOCR] Keeping full-page detections after column retry', {
      error: String(error)
    });
  } finally {
    crop.width = crop.height = 0;
  }
  return page;
}

export async function warmupOcr(): Promise<void> {
  return Promise.resolve();
}

export async function terminateOcr(): Promise<void> {
  return Promise.resolve();
}
