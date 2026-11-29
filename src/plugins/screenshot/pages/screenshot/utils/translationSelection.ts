const regionSelector = '.source-text-layer, .reading-text';

function textRegion(node: Node | null): HTMLElement | null {
  const element = node instanceof Element ? node : node?.parentElement;
  const region = element?.closest<HTMLElement>(regionSelector);
  return region && !region.closest('details:not([open])') ? region : null;
}

function isTextEditor(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (!!target.closest('input, textarea') || target.isContentEditable)
  );
}

export function selectTranslationText(
  event: KeyboardEvent,
  fallback?: HTMLElement
): void {
  if (isTextEditor(event.target)) return;
  event.preventDefault();
  const selection = document.getSelection();
  if (!selection) return;
  const target = event.target instanceof Node ? event.target : null;
  const region =
    textRegion(target) || textRegion(selection.anchorNode) || fallback;
  if (!region) return;
  region.focus({ preventScroll: true });
  selection.selectAllChildren(region);
}

function selectedText(range: Range, element: Element): string {
  if (!range.intersectsNode(element)) return '';
  const part = element.ownerDocument.createRange();
  part.selectNodeContents(element);
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0)
    part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0)
    part.setEnd(range.endContainer, range.endOffset);
  return part.toString();
}

export function copyTranslationText(
  event: ClipboardEvent,
  fallback?: HTMLElement
): void {
  if (isTextEditor(event.target) || !event.clipboardData) return;
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  // A backwards drag belongs to the pane where it started as well.
  const region =
    textRegion(selection.anchorNode) ||
    textRegion(selection.focusNode) ||
    fallback;
  const range = selection.getRangeAt(0);
  if (!region || !range.intersectsNode(region)) return;
  // Positioned OCR spans have no DOM newline between them. Preserve their reading order.
  const text = region.matches('.source-text-layer')
    ? Array.from(region.children, (line) => selectedText(range, line))
        .filter(Boolean)
        .join('\n')
    : selectedText(range, region);
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
}
