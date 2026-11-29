import type { BaseAnnotation } from './BaseAnnotation';
import { MosaicAnnotation } from '../annotations/MosaicAnnotation';
import { clampCornerRadius } from '../utils/geometry';
import type { DrawingContext, Rect } from './types';

export type ScreenshotOutput = 'image' | 'recognition' | 'translation';

/** Render synchronously from one frozen capture before handing any pixels to IPC. */
export function composeScreenshot(
  image: CanvasImageSource,
  bounds: Rect,
  scale: number,
  annotations: readonly BaseAnnotation[],
  radius: number,
  output: ScreenshotOutput,
  drawTranslation?: (ctx: CanvasRenderingContext2D) => void
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const left = Math.round(bounds.x * scale);
  const top = Math.round(bounds.y * scale);
  canvas.width = Math.max(
    1,
    Math.round((bounds.x + bounds.width) * scale) - left
  );
  canvas.height = Math.max(
    1,
    Math.round((bounds.y + bounds.height) * scale) - top
  );
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, -left, -top);
  const context: DrawingContext = {
    ctx,
    scale,
    bounds,
    offset: { x: left, y: top }
  };
  for (const annotation of annotations) {
    if (output === 'recognition' && annotation instanceof MosaicAnnotation)
      continue;
    annotation.drawToScreenshot(context);
  }
  if (output === 'recognition') {
    // Cover every masked pixel after all other drawing, even when the decorative
    // pixelation has a low opacity or an annotation was added after the mask.
    for (const annotation of annotations) {
      if (annotation instanceof MosaicAnnotation)
        annotation.drawOpaqueMask(context);
    }
  }
  if (output === 'translation') {
    if (!drawTranslation) throw new Error('Translation unavailable');
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -left, -top);
    drawTranslation(ctx);
    ctx.restore();
  }
  const corner = clampCornerRadius(radius, bounds.width, bounds.height) * scale;
  if (corner) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, corner);
    ctx.fillStyle = '#000';
    ctx.fill();
  }
  return canvas;
}
