export const OCR_TEXT_FONT_SIZE = 14;
export const OCR_TEXT_FONT_FAMILY =
  '"Microsoft YaHei", "PingFang SC", "Segoe UI", Arial, sans-serif';

/** Match the selectable DOM text to the width of the OCR box, including spaces. */
export function createOcrTextMeasurer(): {
  width(text: string): number;
  clear(): void;
} {
  let context: CanvasRenderingContext2D | null | undefined;
  const widths = new Map<string, number>();
  return {
    width(text: string): number {
      const cached = widths.get(text);
      if (cached !== undefined) return cached;
      if (context === undefined)
        context = document.createElement('canvas').getContext('2d');
      if (!context) return 0;
      context.font = `${OCR_TEXT_FONT_SIZE}px ${OCR_TEXT_FONT_FAMILY}`;
      const width = context.measureText(text).width;
      widths.set(text, width);
      return width;
    },
    clear: (): void => widths.clear()
  };
}
