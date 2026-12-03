import { shallowRef, watch, type Ref } from 'vue';
import { getContentSearchMatchContext } from '@/utils/config-navigation';

const blockTags = new Set(
  'BLOCKQUOTE BR DD DIV DL DT H1 H2 H3 H4 H5 H6 HR LI OL P PRE SECTION TABLE TD TH TR UL'.split(
    ' '
  )
);

function findRenderedMatches(host: HTMLElement, pattern: string): Range[] {
  const regex = new RegExp(pattern, 'giu');
  const ranges: Range[] = [];
  let nodes: { text: Text; start: number; end: number }[] = [];
  let text = '';

  function flushText() {
    let index = 0;
    for (const match of text.matchAll(regex)) {
      const start = match.index;
      const end = start + match[0].length;
      while (nodes[index].end <= start) index++;
      const first = nodes[index];
      while (nodes[index].end < end) index++;
      const last = nodes[index];
      const range = host.ownerDocument.createRange();
      range.setStart(first.text, start - first.start);
      range.setEnd(last.text, end - last.start);
      ranges.push(range);
    }
    nodes = [];
    text = '';
  }

  function visit(node: Node) {
    if (node instanceof Text && node.length) {
      const start = text.length;
      text += node.data;
      nodes.push({ text: node, start, end: text.length });
    } else if (node instanceof Element && !node.matches('button, [hidden]')) {
      const block = blockTags.has(node.tagName);
      if (block) flushText();
      node.childNodes.forEach(visit);
      if (block) flushText();
    }
  }

  host.childNodes.forEach(visit);
  flushText();
  return ranges;
}

/** Map visible matches to source offsets through the same Markdown renderer. */
export function getMarkdownPreviewSourceMatch(
  host: HTMLElement,
  render: (source: string) => string,
  source: string,
  pattern: string,
  index: number,
  count: number
) {
  const marker = /\uE000(\d+)\uE001/g;
  if (!pattern || source.includes('\uE000')) return;

  // A marker inside a link destination stays in its attribute and cannot be
  // counted as visible text. Matches spanning Markdown syntax may have no marker.
  const marked = source.replace(
    new RegExp(pattern, 'giu'),
    (text, offset: number) => `\uE000${offset}\uE001${text}`
  );
  const rendered = host.ownerDocument.createElement('div');
  rendered.innerHTML = render(marked);
  const original = host.cloneNode(true) as HTMLElement;
  original
    .querySelectorAll('.md-reading-code-copy')
    .forEach((button) => button.remove());
  if (rendered.textContent?.replace(marker, '') !== original.textContent)
    return;

  const hits = findRenderedMatches(rendered, `(?:${marker.source})?${pattern}`);
  if (hits.length !== count) return;
  const selected = hits[index]?.toString();
  const offset = /^\uE000(\d+)\uE001/.exec(selected ?? '');
  if (!offset || !selected) return;
  const from = Number(offset[1]);
  const to = from + selected.length - offset[0].length;
  return { from, to, context: getContentSearchMatchContext(source, from, to) };
}

export function useMarkdownPreviewMatches(
  getHost: () => HTMLElement | undefined,
  pattern: Readonly<Ref<string>>,
  matchIndex: Readonly<Ref<number>>
) {
  const matches = shallowRef<Range[]>([]);
  const matchHighlight = 'quick-search-note-match';
  const activeHighlight = 'quick-search-note-match-active';

  function paintActiveMatch() {
    const registry = globalThis.CSS?.highlights;
    if (!registry || typeof Highlight === 'undefined') return;
    const active = matches.value[matchIndex.value];
    const selected = active ? new Highlight(active) : new Highlight();
    selected.priority = 1;
    registry.set(activeHighlight, selected);
  }

  function scrollToMatch() {
    const viewport = getHost()?.parentElement;
    const match = matches.value[matchIndex.value];
    const rect = match?.getClientRects()[0];
    if (viewport && rect) {
      viewport.scrollTop +=
        rect.top -
        viewport.getBoundingClientRect().top -
        viewport.clientHeight * 0.35;
    }
  }

  watch(
    [getHost, pattern],
    ([host, literal], _, onCleanup) => {
      matches.value = [];
      if (!host || !literal) return;

      const refresh = (resetScroll: boolean) => {
        const hadMatches = matches.value.length > 0;
        matches.value = findRenderedMatches(host, literal);
        const registry = globalThis.CSS?.highlights;
        if (registry && typeof Highlight !== 'undefined') {
          const highlight = new Highlight();
          for (const match of matches.value) highlight.add(match);
          registry.set(matchHighlight, highlight);
          paintActiveMatch();
        }
        if (resetScroll || !hadMatches) {
          if (matches.value.length) scrollToMatch();
          else if (host.parentElement) host.parentElement.scrollTop = 0;
        }
      };
      refresh(true);

      // Markdown renders some code blocks lazily, replacing their text nodes.
      const observer = new MutationObserver((records) =>
        refresh(records.some(({ target }) => target === host))
      );
      observer.observe(host, {
        childList: true,
        characterData: true,
        subtree: true
      });
      onCleanup(() => {
        observer.disconnect();
        globalThis.CSS?.highlights?.delete(matchHighlight);
        globalThis.CSS?.highlights?.delete(activeHighlight);
      });
    },
    { flush: 'post' }
  );

  watch(
    matchIndex,
    () => {
      if (!matches.value.length) return;
      paintActiveMatch();
      scrollToMatch();
    },
    { flush: 'post' }
  );

  return matches;
}
