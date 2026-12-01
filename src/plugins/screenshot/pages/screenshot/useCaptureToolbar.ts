import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import type { Point, Rect } from './core/types';
import { clampPointToRect } from './utils/geometry';

export function useCaptureToolbar(
  container: Ref<HTMLElement | undefined>,
  getToolbar: () => HTMLElement | null | undefined,
  getSelection: () => Rect | null,
  canDrag: Ref<boolean>
) {
  const size = ref({ width: 0, height: 0, barWidth: 0, barHeight: 0 });
  const manual = ref<Point | null>(null);
  const dragging = ref(false);
  let pointer: { id: number; target: HTMLElement; offset: Point } | null = null;

  function constrain(point: Point): Point {
    const { width, height, barWidth, barHeight } = size.value;
    return clampPointToRect(point, {
      x: -barWidth / 2,
      y: 0,
      width,
      height: Math.max(0, height - barHeight)
    });
  }

  const position = computed(() => {
    if (manual.value) return constrain(manual.value);
    const rect = getSelection();
    if (!rect) return { x: 0, y: 0 };
    const { width, height, barWidth, barHeight } = size.value;
    const spareY = Math.max(0, height - barHeight);
    const marginY = Math.min(10, spareY / 2);
    const below = rect.y + rect.height + 12;
    const above = rect.y - barHeight - 12;
    let y = rect.y + rect.height - barHeight - 10;
    if (below <= spareY - marginY) y = below;
    else if (above >= marginY) y = above;
    const spareX = Math.max(0, width - barWidth);
    const marginX = Math.min(10, spareX / 2);
    return clampPointToRect(
      { x: rect.x + (rect.width - barWidth) / 2, y },
      {
        x: marginX,
        y: marginY,
        width: spareX - marginX * 2,
        height: spareY - marginY * 2
      }
    );
  });

  function endDrag(event?: PointerEvent): void {
    if (!pointer || (event && pointer.id !== event.pointerId)) return;
    if (event?.type === 'pointerup') moveDrag(event);
    const { target, id } = pointer;
    pointer = null;
    dragging.value = false;
    window.removeEventListener('blur', cancelDrag);
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
  }
  const cancelDrag = (): void => endDrag();

  watch(
    [container, getToolbar],
    ([area, bar], _, onCleanup) => {
      if (!area || !bar) return;
      const measure = (): void => {
        const bounds = bar.getBoundingClientRect();
        size.value = {
          width: area.clientWidth,
          height: area.clientHeight,
          barWidth: bounds.width,
          barHeight: bounds.height
        };
        if (manual.value) manual.value = constrain(manual.value);
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(area);
      observer.observe(bar);
      onCleanup(() => {
        observer.disconnect();
        endDrag();
      });
    },
    { flush: 'post', immediate: true }
  );
  watch(
    canDrag,
    (ready) => {
      if (!ready) endDrag();
    },
    { flush: 'sync' }
  );
  onBeforeUnmount(cancelDrag);

  function startDrag(event: PointerEvent): void {
    if (!canDrag.value || pointer || !event.isPrimary || event.button !== 0)
      return;
    if (
      !(event.target instanceof Element) ||
      !event.target.closest('[data-toolbar-drag-edge]')
    )
      return;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    event.preventDefault();
    pointer = {
      id: event.pointerId,
      target,
      offset: {
        x: event.clientX - position.value.x,
        y: event.clientY - position.value.y
      }
    };
    dragging.value = true;
    window.addEventListener('blur', cancelDrag);
  }

  function moveDrag(event: PointerEvent): void {
    if (!pointer || pointer.id !== event.pointerId) return;
    manual.value = constrain({
      x: event.clientX - pointer.offset.x,
      y: event.clientY - pointer.offset.y
    });
  }

  function nudge(event: KeyboardEvent): void {
    const delta: Record<string, Point> = {
      ArrowLeft: { x: -12, y: 0 },
      ArrowRight: { x: 12, y: 0 },
      ArrowUp: { x: 0, y: -12 },
      ArrowDown: { x: 0, y: 12 }
    };
    const step = delta[event.key];
    if (!canDrag.value || !step) return;
    event.preventDefault();
    event.stopPropagation();
    manual.value = constrain({
      x: position.value.x + step.x,
      y: position.value.y + step.y
    });
  }

  const resetPosition = (): void => {
    endDrag();
    manual.value = null;
  };
  const style = computed(() => ({
    left: position.value.x + 'px',
    top: position.value.y + 'px'
  }));
  const needsScroll = computed(
    () => size.value.height > 0 && size.value.barHeight >= size.value.height
  );
  return {
    style,
    needsScroll,
    dragging,
    startDrag,
    moveDrag,
    endDrag,
    nudge,
    resetPosition
  };
}
