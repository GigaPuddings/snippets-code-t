import { BaseAnnotation } from '../core/BaseAnnotation';
import {
  AnnotationStyle,
  DrawingContext,
  Point,
  ToolType
} from '../core/types';

export const TEXT_FONT_FAMILY = 'sans-serif';
export const getTextOrigin = (position: Point): Point => ({
  x: position.x + 4,
  y: position.y - 8
});

export class TextAnnotation extends BaseAnnotation {
  private measuredTextKey = '';
  private measuredTextWidth = 0;
  constructor(
    position: Point,
    text: string,
    style: AnnotationStyle,
    fontSize: number = 16
  ) {
    super({
      id: Math.random().toString(36).substr(2, 9),
      type: ToolType.Text,
      points: [position],
      style,
      text,
      fontSize
    });
  }

  protected getMinPoints(): number {
    return 1;
  }

  // 更新文字内容
  updateText(text: string): void {
    this.data.text = text;
  }

  // 更新字体大小
  updateFontSize(fontSize: number): void {
    this.data.fontSize = fontSize;
  }

  draw(context: DrawingContext): void {
    if (!this.data.text || this.data.points.length === 0) return;

    const { ctx } = context;
    this.drawText(ctx, 1, { x: 0, y: 0 }, context.bounds);
  }

  drawToScreenshot(context: DrawingContext): void {
    if (!this.data.text || this.data.points.length === 0) return;

    const { ctx, scale, offset, bounds } = context;
    this.drawText(ctx, scale, offset, bounds);
  }

  private drawText(
    ctx: CanvasRenderingContext2D,
    scale: number,
    offset: Point,
    _bounds: { x: number; y: number; width: number; height: number }
  ): void {
    const fontSize = (this.data.fontSize || 16) * scale;
    const position = this.data.points[0];

    ctx.save();
    this.applyOpacity(ctx);
    ctx.font = `${fontSize}px ${TEXT_FONT_FAMILY}`;
    ctx.fillStyle = this.data.style.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // 计算文本位置
    const origin = getTextOrigin(position);
    const textX = origin.x * scale - offset.x;
    const textY = origin.y * scale - offset.y;

    this.data.text!.split('\n').forEach((line, index) => {
      ctx.fillText(line, textX, textY + index * fontSize * 1.25);
    });
    ctx.restore();
  }

  hitTest(point: Point, tolerance: number = 8): boolean {
    const bounds = this.getBounds();
    return (
      !!bounds &&
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.width + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.height + tolerance
    );
  }

  getBounds() {
    if (!this.data.text || this.data.points.length === 0) return null;

    const position = this.data.points[0];
    const fontSize = this.data.fontSize || 16;

    // Measure once per text/font change rather than allocating a canvas on every hover.
    const key = `${fontSize}:${this.data.text}`;
    if (key !== this.measuredTextKey) {
      const tempCtx = document.createElement('canvas').getContext('2d');
      if (!tempCtx) return null;
      tempCtx.font = `${fontSize}px ${TEXT_FONT_FAMILY}`;
      this.measuredTextWidth = this.data.text
        .split('\n')
        .reduce(
          (width, line) => Math.max(width, tempCtx.measureText(line).width),
          0
        );
      this.measuredTextKey = key;
    }

    const { x: textX, y: textY } = getTextOrigin(position);

    return {
      x: textX,
      y: textY,
      width: this.measuredTextWidth,
      height: fontSize * (1 + (this.data.text.split('\n').length - 1) * 1.25)
    };
  }

  drawSelection(context: DrawingContext): void {
    this.drawOutline(context, true);
  }

  drawHover(context: DrawingContext): void {
    this.drawOutline(context, false);
  }

  private drawOutline(
    { ctx, scale, offset }: DrawingContext,
    selected: boolean
  ): void {
    const bounds = this.getBounds();
    if (!bounds) return;
    ctx.save();
    if (selected) ctx.setLineDash([2, 2]);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = selected ? 1 : 2;
    ctx.strokeRect(
      bounds.x * scale - offset.x,
      bounds.y * scale - offset.y,
      bounds.width * scale,
      bounds.height * scale
    );
    ctx.restore();
  }

  // 获取文字内容
  getText(): string {
    return this.data.text || '';
  }

  // 获取字体大小
  getFontSize(): number {
    return this.data.fontSize || 16;
  }

  // 检查是否为空文字
  isEmpty(): boolean {
    return !this.data.text || this.data.text.trim().length === 0;
  }

  // 重写isValid方法
  isValid(): boolean {
    return this.data.points.length >= this.getMinPoints() && !this.isEmpty();
  }
}
