import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode, Tree } from '@lezer/common';
import { isNetworkImageLink } from '@/utils/url';
import { renderNoteMarkdown } from '@/utils/markdown';
import {
  markdownColorTag,
  matchColoredCode,
  type MarkdownColors
} from '@/utils/markdown-color';
import { configurePreviewImage } from '@/components/MarkdownPreview/rendering';
import { TableWidget, tableSearchHighlights } from './table';
import { trailingCodeParagraph } from './document';
import { editorComposing, trackEditorComposition } from './composition';

export interface PreviewTarget {
  kind: 'image' | 'table';
  from: number;
  to: number;
  source: string;
  prefix?: string;
}

export function previewTarget(
  state: EditorState,
  kind: PreviewTarget['kind'],
  from: number,
  to: number
): PreviewTarget {
  return {
    kind,
    from,
    to,
    source: state.doc.sliceString(from, to),
    ...(kind === 'table'
      ? { prefix: state.doc.sliceString(state.doc.lineAt(from).from, from) }
      : {})
  };
}

export interface PreviewOptions {
  workspaceRoot: string;
  noteFilePath?: string;
  onImage: (target: PreviewTarget, event: MouseEvent) => void;
  onLink: (href: string, wiki: boolean) => void;
  tableCellLabel?: (row: number, column: number) => string;
  onTableCommand?: (command: string) => void;
  imageScale: number;
  responsiveImages: boolean;
  showImagePath: boolean;
  onCodeLanguage?: (target: CodeTarget) => void;
  onCopyCode?: (code: string) => void;
  codeLanguageLabel: string;
  copyCodeLabel: string;
  plainTextLabel: string;
}

export interface CodeTarget {
  from: number;
  to: number;
  source: string;
}

class CodeToolbar extends WidgetType {
  constructor(
    readonly target: CodeTarget,
    readonly options: PreviewOptions
  ) {
    super();
  }
  eq(other: CodeToolbar) {
    return (
      this.target.from === other.target.from &&
      this.target.source === other.target.source &&
      this.options === other.options
    );
  }
  toDOM(view: EditorView) {
    const toolbar = document.createElement('span');
    toolbar.className = 'md-code-toolbar';
    const language = document.createElement('button');
    language.type = 'button';
    language.textContent =
      this.target.source
        .replace(/^[ \t]*(?:`{3,}|~{3,})[ \t]*/, '')
        .split('\n')[0] || this.options.plainTextLabel;
    language.title = this.options.codeLanguageLabel;
    language.setAttribute('aria-label', language.title);
    language.addEventListener('click', () => {
      if (!view.state.readOnly) this.options.onCodeLanguage?.(this.target);
    });
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = this.options.copyCodeLabel;
    copy.addEventListener('click', () => {
      const lines = this.target.source.split('\n');
      lines.shift();
      if (/^\s*(?:`{3,}|~{3,})\s*$/.test(lines.at(-1) || '')) lines.pop();
      this.options.onCopyCode?.(lines.join('\n'));
    });
    toolbar.append(language, copy);
    return toolbar;
  }
  ignoreEvent() {
    return true;
  }
}

class ListMarker extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: ListMarker) {
    return this.text === other.text;
  }
  toDOM() {
    const marker = document.createElement('span');
    marker.className = 'md-list-marker md-list-marker-preview';
    marker.textContent = this.text;
    return marker;
  }
}

export function sourceRangeIsActive(
  state: EditorState,
  from: number,
  to: number
) {
  if (state.readOnly || !state.field(previewHasFocus, false)) return false;
  return state.selection.ranges.some((range) => {
    if (!range.empty) return false;
    const first = state.doc.lineAt(range.from);
    const last = state.doc.lineAt(range.to);
    return first.from <= to && last.to >= from;
  });
}

export const setPreviewFocus = StateEffect.define<boolean>();
export const setPreviewDragging = StateEffect.define<boolean>();
const previewDragging = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    if (transaction.docChanged || transaction.state.readOnly) return false;
    for (const effect of transaction.effects)
      if (effect.is(setPreviewDragging)) value = effect.value;
    return value;
  }
});
const previewHasFocus = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects)
      if (effect.is(setPreviewFocus)) value = effect.value;
    if (transaction.isUserEvent('select') || transaction.isUserEvent('input'))
      value = true;
    return !transaction.state.readOnly && value;
  }
});

function isImageLink(state: EditorState, node: SyntaxNode) {
  if (node.name === 'Link' || node.name === 'Autolink') {
    if (node.getChild('Image')) return false;
    const url = node.getChild('URL');
    return (
      !!url &&
      isNetworkImageLink(
        state.doc.sliceString(url.from, url.to).replace(/^<|>$/g, '')
      )
    );
  }
  return (
    node.name === 'URL' &&
    node.parent?.name === 'Paragraph' &&
    isNetworkImageLink(state.doc.sliceString(node.from, node.to))
  );
}

export function previewTargets(
  state: EditorState,
  tree: Tree = syntaxTree(state)
): PreviewTarget[] {
  const targets: PreviewTarget[] = [];
  tree.iterate({
    enter(node) {
      const source = state.doc.sliceString(node.from, node.to);
      if (node.name === 'Table') {
        targets.push(previewTarget(state, 'table', node.from, node.to));
      }
      if (
        node.name === 'Image' ||
        isImageLink(state, node.node) ||
        (['HTMLBlock', 'HTMLTag'].includes(node.name) &&
          /^<img\b[^>]*>\s*$/i.test(source))
      ) {
        targets.push({ kind: 'image', from: node.from, to: node.to, source });
        return false;
      }
      return undefined;
    }
  });
  return targets;
}

class TaskWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly checked: boolean
  ) {
    super();
  }
  eq(other: TaskWidget) {
    return this.from === other.from && this.checked === other.checked;
  }
  toDOM(view: EditorView) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.checked;
    checkbox.className = 'md-task-checkbox';
    checkbox.setAttribute(
      'aria-label',
      view.state.doc
        .lineAt(this.from)
        .text.replace(/^\s*[-+*]\s+\[[ xX]\]\s*/, '')
    );
    checkbox.addEventListener('change', () => {
      if (view.state.readOnly) {
        checkbox.checked = this.checked;
        return;
      }
      const marker = view.state.doc.sliceString(this.from, this.from + 3);
      if (!/^\[[ xX]\]$/.test(marker)) return;
      view.dispatch({
        changes: {
          from: this.from + 1,
          to: this.from + 2,
          insert: checkbox.checked ? 'x' : ' '
        },
        userEvent: 'input'
      });
    });
    return checkbox;
  }
  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly target: PreviewTarget,
    readonly options: PreviewOptions
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return (
      this.target.source === other.target.source &&
      this.target.from === other.target.from &&
      this.target.prefix === other.target.prefix &&
      this.options === other.options
    );
  }
  toDOM(view: EditorView) {
    const wrapper = document.createElement('span');
    wrapper.className = 'md-preview-widget md-preview-image';
    wrapper.dataset.sourceFrom = String(this.target.from);
    const content = document.createElement('span');
    content.className = 'md-rendered';
    // Shared renderer sanitizes HTML; original Markdown remains in EditorState.
    content.innerHTML = renderNoteMarkdown(
      this.target.source,
      this.options.workspaceRoot,
      this.options.noteFilePath || ''
    );
    wrapper.append(content);
    const reveal = () => {
      view.dispatch({
        selection: { anchor: this.target.from },
        scrollIntoView: true
      });
      view.focus();
    };
    content.addEventListener('click', (event) => {
      const link = (event.target as Element).closest('a');
      if (link) {
        event.preventDefault();
        if (event.ctrlKey || event.metaKey) {
          this.options.onLink(link.href, false);
          return;
        }
      }
      reveal();
    });
    content.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Enter') reveal();
    });
    content.tabIndex = 0;
    wrapper.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.options.onImage(this.target, event);
    });
    const image = content.querySelector('img');
    if (image) {
      configurePreviewImage(image, this.options, () => view.requestMeasure());
      if (this.options.showImagePath) {
        const path = document.createElement('span');
        path.className = 'md-image-path';
        path.textContent =
          image.dataset.originalPath || image.getAttribute('src');
        wrapper.prepend(path);
      }
    }
    return wrapper;
  }
  ignoreEvent() {
    return true;
  }
}

// Keep the plugin identity stable when attachment/locale options reconfigure
// live preview, so an in-progress gesture retains its mouseup listener.
const previewDragGesture = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {}
    stop = (): void => {
      document.removeEventListener('mouseup', this.stop, true);
      window.removeEventListener('blur', this.stop);
      if (this.view.state.field(previewDragging))
        this.view.dispatch({ effects: setPreviewDragging.of(false) });
    };
    destroy(): void {
      document.removeEventListener('mouseup', this.stop, true);
      window.removeEventListener('blur', this.stop);
    }
  },
  {
    eventHandlers: {
      mousedown(event): boolean {
        if (
          event.button !== 0 ||
          this.view.state.readOnly ||
          !(event.target instanceof Element) ||
          !this.view.contentDOM.contains(event.target) ||
          event.target.closest('button,input,textarea,.md-preview-table')
        )
          return false;
        // Keep DOM geometry stable until CodeMirror has finished the drag.
        this.view.dispatch({ effects: setPreviewDragging.of(true) });
        document.addEventListener('mouseup', this.stop, true);
        window.addEventListener('blur', this.stop);
        return false;
      }
    }
  }
);

function childMarks(node: SyntaxNode, names: string[]) {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (names.includes(child.name)) children.push(child);
  }
  return children;
}

interface OrderedListLayout {
  nextOrdinal: number;
  markerColumns: number;
}

function orderedListLayout(
  state: EditorState,
  list: SyntaxNode
): OrderedListLayout {
  const first = list.getChild('ListItem');
  const firstMark = first?.getChild('ListMark');
  const start = firstMark
    ? Number(state.doc.sliceString(firstMark.from, firstMark.to - 1))
    : 1;
  let itemCount = 0;
  let sourceColumns = 0;
  for (let item = first; item; item = item.nextSibling) {
    if (item.name !== 'ListItem') continue;
    itemCount++;
    const mark = item.getChild('ListMark');
    // The original marker is visible when the user selects its source.
    if (mark) sourceColumns = Math.max(sourceColumns, mark.to - mark.from);
  }
  return {
    nextOrdinal: start,
    markerColumns: Math.max(
      sourceColumns,
      String(start + itemCount - 1).length + 1
    )
  };
}

function listGutter(layout?: OrderedListLayout): string {
  const minimum = 'var(--markdown-list-indent)';
  return layout
    ? `max(${minimum}, calc(${layout.markerColumns}ch + var(--md-list-marker-gap)))`
    : minimum;
}

function colorAttributes({
  color,
  background
}: MarkdownColors): Record<string, string> {
  const attributes: Record<string, string> = {
    'data-md-color': color,
    style: `--md-inline-color:${color}`
  };
  if (background) {
    attributes['data-md-background'] = background;
    attributes.style += `;--md-inline-background:${background}`;
  }
  return attributes;
}

export function livePreview(options: PreviewOptions): Extension {
  const sourceKinds = new Set([
    'HTMLBlock',
    'HTMLTag',
    'FencedCode',
    'WikiLink',
    'TaskMarker'
  ]);
  const build = (
    state: EditorState,
    start = 0,
    end = state.doc.length
  ): DecorationSet => {
    const ranges: Range<Decoration>[] = [];
    const codeLines = new Set<number>();
    const headingLines = new Set<number>();
    const quoteLines = new Set<number>();
    const listLines = new Set<number>();
    const orderedLists = new Map<number, OrderedListLayout>();
    const colorTags: Array<
      MarkdownColors & { name: string; from: number; to: number }
    > = [];
    const activeQuotes: Array<{ from: number; to: number; line: number }> = [];
    const hide = (from: number, to: number) => {
      if (to > from) ranges.push(Decoration.replace({}).range(from, to));
    };
    const hideListIndent = (to: number) => {
      const line = state.doc.lineAt(to);
      const prefix = state.doc.sliceString(line.from, to);
      // Quote marks have their own decorations; only replace the list indent.
      const quote = /^(?:[ \t]*>[ \t]?)+/.exec(prefix)?.[0].length || 0;
      hide(line.from + quote, to);
    };
    syntaxTree(state).iterate({
      from: start,
      to: end,
      enter(ref) {
        const { node, from, to, name } = ref;
        const active = sourceRangeIsActive(state, from, to);
        const source = sourceKinds.has(name)
          ? state.doc.sliceString(from, to)
          : '';
        // Tags may enclose emphasis and soft breaks, but never another block.
        if (colorTags.length && node.type.is('LeafBlock')) colorTags.length = 0;
        if (name === 'OrderedList') {
          orderedLists.set(from, orderedListLayout(state, node));
        }
        if (
          name === 'Table' ||
          name === 'Image' ||
          isImageLink(state, node) ||
          (['HTMLBlock', 'HTMLTag'].includes(name) &&
            /^<img\b[^>]*>\s*$/i.test(source))
        ) {
          if (!active || name === 'Table') {
            const kind = name === 'Table' ? 'table' : 'image';
            ranges.push(
              Decoration.replace({
                widget:
                  kind === 'table'
                    ? new TableWidget(
                        previewTarget(state, kind, from, to),
                        options,
                        state.readOnly
                      )
                    : new ImageWidget(
                        previewTarget(state, kind, from, to),
                        options
                      ),
                block: kind === 'table'
              }).range(
                kind === 'table' ? state.doc.lineAt(from).from : from,
                to
              )
            );
          }
          return false;
        }
        if (name === 'HTMLTag') {
          const tag = markdownColorTag(source);
          if (!tag) return;
          if (!tag.closing) {
            colorTags.push({ ...tag, from, to });
            return false;
          }
          const open = colorTags.at(-1);
          if (open?.name !== tag.name) return false;
          colorTags.pop();
          if (!open.color) return false;
          if (!sourceRangeIsActive(state, open.from, to)) {
            hide(open.from, open.to);
            hide(from, to);
          }
          if (open.to < from)
            ranges.push(
              Decoration.mark({
                attributes: colorAttributes(open)
              }).range(open.to, from)
            );
          return false;
        }
        if (/^(ATX|Setext)Heading[1-6]$/.test(name)) {
          const first = state.doc.lineAt(from),
            last = state.doc.lineAt(to);
          for (let number = first.number; number <= last.number; number++)
            headingLines.add(number);
          ranges.push(
            Decoration.line({
              class: `md-heading md-heading-${name.at(-1)}`,
              attributes: {
                style: `padding-top:${first.number > 1 && state.doc.line(first.number - 1).text.trim() ? 'var(--markdown-heading-gap)' : '0'};padding-bottom:${last.number < state.doc.lines && state.doc.line(last.number + 1).text.trim() ? 'var(--markdown-heading-bottom-gap)' : '0'}`
              }
            }).range(first.from)
          );
          if (name.startsWith('Setext') && !active)
            ranges.push(
              Decoration.line({ class: 'md-heading-underline' }).range(
                last.from
              )
            );
          if (!active)
            for (const mark of childMarks(node, ['HeaderMark'])) {
              hide(
                mark.from,
                mark.to +
                  (state.doc.sliceString(mark.to, mark.to + 1) === ' ' ? 1 : 0)
              );
            }
        }
        if (name === 'FencedCode' || name === 'CodeBlock') {
          const first = state.doc.lineAt(from),
            last = state.doc.lineAt(to);
          const marks = childMarks(node, ['CodeMark']);
          for (let line = first.number; line <= last.number; line++) {
            codeLines.add(line);
            const fence =
              !active &&
              marks.some((mark) => state.doc.lineAt(mark.from).number === line);
            ranges.push(
              Decoration.line({
                class: `md-code-line${line === first.number ? ' md-code-first' : ''}${line === last.number ? ' md-code-last' : ''}${fence ? ' md-code-fence' : ''}`,
                attributes: { 'data-code-from': String(first.from) }
              }).range(state.doc.line(line).from)
            );
            if (fence) hide(state.doc.line(line).from, state.doc.line(line).to);
          }
          if (name === 'FencedCode')
            ranges.push(
              Decoration.widget({
                widget: new CodeToolbar({ from, to, source }, options),
                side: -1
              }).range(first.from)
            );
          return false;
        }
        const inlineClass: Record<string, string> = {
          StrongEmphasis: 'md-strong',
          Emphasis: 'md-emphasis',
          Strikethrough: 'md-strike',
          InlineCode: 'md-inline-code'
        };
        if (inlineClass[name]) {
          let attributes: Record<string, string> | undefined;
          if (name === 'InlineCode' && !active) {
            const [first, last] = node.getChildren('CodeMark');
            const run =
              last &&
              matchColoredCode(state.doc.sliceString(first.to, last.from));
            if (run) {
              hide(first.to, first.to + run.open.length);
              hide(last.from - run.close.length, last.from);
              attributes = colorAttributes(run);
            }
          }
          ranges.push(
            Decoration.mark({ class: inlineClass[name], attributes }).range(
              from,
              to
            )
          );
          if (!active)
            for (const mark of childMarks(node, [
              'EmphasisMark',
              'StrikethroughMark',
              'CodeMark'
            ]))
              hide(mark.from, mark.to);
          if (name === 'InlineCode') return false;
        }
        if (name === 'WikiLink') {
          const title = source.slice(2, -2);
          ranges.push(
            Decoration.mark({
              class: 'md-link md-wikilink',
              attributes: { 'data-wikilink': title }
            }).range(from, to)
          );
          if (!active) {
            const separator = title.indexOf('|');
            hide(
              from,
              from +
                2 +
                (separator >= 0 && title.slice(separator + 1).trim()
                  ? separator + 1
                  : 0)
            );
            hide(to - 2, to);
          }
          return false;
        }
        if (name === 'Link') {
          const url = node.getChild('URL');
          if (url) {
            ranges.push(
              Decoration.mark({
                class: 'md-link',
                attributes: {
                  'data-href': state.doc.sliceString(url.from, url.to)
                }
              }).range(from, to)
            );
            if (!active) {
              const marks = childMarks(node, ['LinkMark']);
              if (marks.length >= 3) {
                hide(marks[0].from, marks[0].to);
                hide(marks[1].from, to);
              }
            }
          }
        }
        if (name === 'TaskMarker' && !active)
          ranges.push(
            Decoration.replace({
              widget: new TaskWidget(from, /x/i.test(source))
            }).range(
              from,
              to + (state.doc.sliceString(to, to + 1) === ' ' ? 1 : 0)
            )
          );
        if (name === 'QuoteMark') {
          const line = state.doc.lineAt(from);
          const quote = node.parent;
          quoteLines.add(line.number);
          ranges.push(
            Decoration.line({
              class: 'md-quote-line',
              attributes: {
                style: `padding-top:${quote && state.doc.lineAt(quote.from).number === line.number ? '4px' : '0'};padding-bottom:${quote && state.doc.lineAt(quote.to).number === line.number ? '4px' : '0'}`
              }
            }).range(line.from)
          );
          if (!active)
            hide(
              from,
              to + (state.doc.sliceString(to, to + 1) === ' ' ? 1 : 0)
            );
          else activeQuotes.push({ from, to, line: line.number });
        }
        if (name === 'ListItem') {
          const mark = node.getChild('ListMark');
          if (mark) {
            const layout = orderedLists.get(node.parent!.from);
            const ordinal = layout ? layout.nextOrdinal++ : 0;
            const gutters = [];
            for (let parent = node.parent; parent; parent = parent.parent) {
              if (parent.name === 'ListItem')
                gutters.push(listGutter(orderedLists.get(parent.parent!.from)));
            }
            const nested = gutters.length > 0;
            const first = state.doc.lineAt(from);
            const task = /^\s*[-+*]\s+\[[ xX]\]/.test(first.text);
            const markerWidth = listGutter(layout);
            if (!task) gutters.push(markerWidth);
            const padding = gutters.length
              ? `calc(${gutters.join(' + ')})`
              : '0px';
            const previous =
              node.prevSibling?.name === 'ListItem' ? node.prevSibling : null;
            const sameListKind =
              previous &&
              /^\s*[-+*]\s+\[[ xX]\]/.test(
                state.doc.lineAt(previous.from).text
              ) === task;
            const paragraphs = new Set([first.number]);
            for (
              let child = node.firstChild;
              child;
              child = child.nextSibling
            ) {
              if (child.name !== 'Paragraph') continue;
              for (
                let number = state.doc.lineAt(child.from).number;
                number <= state.doc.lineAt(child.to).number;
                number++
              )
                paragraphs.add(number);
            }
            for (const number of paragraphs) {
              if (listLines.has(number)) continue;
              listLines.add(number);
              ranges.push(
                Decoration.line({
                  class: 'md-list-line',
                  attributes: {
                    style: `--md-list-padding:${padding};--md-list-marker-width:${markerWidth};--md-list-hang:${number === first.number && !task ? 1 : 0};padding-top:${number === first.number ? (sameListKind ? 'var(--markdown-list-item-gap)' : nested ? 'var(--markdown-heading-bottom-gap)' : '0') : '0'}`
                  }
                }).range(state.doc.line(number).from)
              );
              const line = state.doc.line(number);
              const lineActive = sourceRangeIsActive(state, line.from, line.to);
              if (number === first.number) {
                if (!task || !lineActive) {
                  const end =
                    mark.to +
                    (/^[ \t]*/.exec(
                      state.doc.sliceString(mark.to, line.to)
                    )?.[0].length || 0);
                  hideListIndent(mark.from);
                  hide(mark.to, end);
                  if (lineActive)
                    ranges.push(
                      Decoration.mark({
                        class: 'md-list-marker md-list-marker-preview'
                      }).range(mark.from, mark.to)
                    );
                  else {
                    ranges.push(
                      Decoration.replace({
                        widget: task
                          ? undefined
                          : new ListMarker(
                              /^[-+*]$/.test(
                                state.doc.sliceString(mark.from, mark.to)
                              )
                                ? '•'
                                : `${ordinal}.`
                            )
                      }).range(mark.from, mark.to)
                    );
                  }
                }
              } else {
                const prefix = state.doc.sliceString(line.from, line.to);
                const indent =
                  /^(?:[ \t]*>[ \t]?)*[ \t]*/.exec(prefix)?.[0].length || 0;
                hideListIndent(line.from + indent);
              }
            }
          }
        }
        if (name === 'HorizontalRule' && !active)
          ranges.push(
            Decoration.mark({ class: 'md-horizontal-rule' }).range(from, to)
          );
        return undefined;
      }
    });
    for (const quote of activeQuotes) {
      if (listLines.has(quote.line))
        hide(
          quote.from,
          quote.to +
            (state.doc.sliceString(quote.to, quote.to + 1) === ' ' ? 1 : 0)
        );
    }
    for (
      let number = state.doc.lineAt(start).number;
      number <= state.doc.lineAt(end).number;
      number++
    ) {
      const line = state.doc.line(number);
      // CodeMirror samples short, unmarked text lines for its default metrics.
      // These lines have different fonts, heights or vertical padding. Wrap
      // their text so scrolling cannot use them to re-estimate the entire
      // document and discard the heights already measured for normal prose.
      if (
        line.text &&
        (codeLines.has(number) ||
          headingLines.has(number) ||
          quoteLines.has(number))
      )
        ranges.push(
          Decoration.mark({ class: 'md-formatted-text' }).range(
            line.from,
            line.to
          )
        );
      if (line.text || codeLines.has(number)) continue;
      ranges.push(
        Decoration.line({
          class: 'md-empty-line',
          attributes: {
            style: `--md-empty-height:${headingLines.has(number + 1) ? 'var(--markdown-heading-gap)' : headingLines.has(number - 1) ? 'var(--markdown-heading-bottom-gap)' : 'var(--markdown-block-gap)'}`
          }
        }).range(line.from)
      );
    }
    return Decoration.set(ranges, true);
  };
  // A caret move changes source visibility only in the old/new active blocks.
  // Keep complete top-level blocks so nested lists retain numbering/indentation
  // and multiline code, quotes and tables retain all of their decorations.
  const rebuildSelection = (
    value: DecorationSet,
    before: EditorState,
    state: EditorState
  ): DecorationSet => {
    const lines = [before, state].flatMap((document) =>
      document.readOnly || !document.field(previewHasFocus)
        ? []
        : document.selection.ranges
            .filter((range) => range.empty)
            .map((range) => document.doc.lineAt(range.head))
    );
    const blocks: Array<{ from: number; to: number }> = [];
    for (
      let node = syntaxTree(state).topNode.firstChild;
      node;
      node = node.nextSibling
    ) {
      if (!lines.some((line) => line.from <= node!.to && line.to >= node!.from))
        continue;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      const previous = blocks.at(-1);
      if (previous && from <= previous.to)
        previous.to = Math.max(previous.to, to);
      else blocks.push({ from, to });
    }
    if (!blocks.length) return value;
    const add: Range<Decoration>[] = [];
    for (const block of blocks)
      build(state, block.from, block.to).between(
        block.from,
        block.to,
        (from, to, decoration) => {
          add.push(decoration.range(from, to));
        }
      );
    return value.update({
      filterFrom: blocks[0].from,
      filterTo: blocks[blocks.length - 1].to,
      filter: (from, to) =>
        !blocks.some((block) => from <= block.to && to >= block.from),
      add,
      sort: true
    });
  };
  return [
    previewHasFocus,
    previewDragging,
    previewDragGesture,
    trackEditorComposition,
    tableSearchHighlights,
    EditorView.focusChangeEffect.of((_state, focused) =>
      setPreviewFocus.of(focused)
    ),
    StateField.define<DecorationSet>({
      create: (state) => build(state),
      update(value, transaction) {
        // Keep the DOM ranges that the IME is editing stable until it commits.
        if (transaction.state.field(editorComposing))
          return value.map(transaction.changes);
        if (transaction.startState.field(editorComposing, false))
          return build(transaction.state);
        if (
          !transaction.docChanged &&
          transaction.startState.readOnly === transaction.state.readOnly &&
          transaction.state.field(previewDragging)
        )
          return value;
        if (
          transaction.docChanged ||
          transaction.startState.readOnly !== transaction.state.readOnly ||
          transaction.startState.field(previewHasFocus, false) !==
            transaction.state.field(previewHasFocus, false) ||
          transaction.startState.field(previewDragging, false) !==
            transaction.state.field(previewDragging) ||
          syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
        )
          return build(transaction.state);
        if (!transaction.selection) return value;
        const previous = transaction.startState.selection.ranges;
        const next = transaction.state.selection.ranges;
        const sameLines =
          previous.length === next.length &&
          previous.every(
            (range, index) =>
              range.empty === next[index].empty &&
              transaction.state.doc.lineAt(range.from).number ===
                transaction.state.doc.lineAt(next[index].from).number &&
              transaction.state.doc.lineAt(range.to).number ===
                transaction.state.doc.lineAt(next[index].to).number
          );
        return sameLines
          ? value
          : rebuildSelection(value, transaction.startState, transaction.state);
      },
      provide: (field) => EditorView.decorations.from(field)
    }),
    EditorView.domEventHandlers({
      mouseup(event, view) {
        // A note can be replaced while this same editor DOM still has focus.
        // An explicit click starts editing even if the caret stays at zero.
        if (
          event.button === 0 &&
          view.hasFocus &&
          !view.state.readOnly &&
          !view.state.field(previewHasFocus)
        )
          view.dispatch({ effects: setPreviewFocus.of(true) });
        return false;
      },
      mousedown(event, view) {
        if (
          event.button !== 0 ||
          event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.target !== view.contentDOM
        )
          return false;
        const last = view.contentDOM.lastElementChild;
        if (
          !last?.classList.contains('md-code-last') ||
          event.clientY < last.getBoundingClientRect().bottom
        )
          return false;
        const paragraph = trailingCodeParagraph(view.state);
        if (!paragraph) return false;
        event.preventDefault();
        // Establish the click position before editing, so redo maps the caret
        // from the fence end into the new paragraph instead of the old code.
        view.dispatch({
          selection: { anchor: view.state.doc.length },
          userEvent: 'select.pointer'
        });
        view.dispatch(paragraph);
        view.focus();
        return true;
      },
      mouseover(event, view) {
        const line = (event.target as HTMLElement).closest<HTMLElement>(
          '.md-code-line'
        );
        const first = line
          ? view.contentDOM.querySelector<HTMLElement>(
              `.md-code-first[data-code-from="${line.dataset.codeFrom}"]`
            )
          : null;
        view.contentDOM
          .querySelectorAll('.md-code-hover')
          .forEach((element) => {
            if (element !== first) element.classList.remove('md-code-hover');
          });
        first?.classList.add('md-code-hover');
        return false;
      },
      click(event) {
        const element = (event.target as HTMLElement).closest<HTMLElement>(
          '[data-wikilink], [data-href]'
        );
        if (!element || !(event.ctrlKey || event.metaKey)) return false;
        event.preventDefault();
        options.onLink(
          element.dataset.wikilink || element.dataset.href || '',
          Boolean(element.dataset.wikilink)
        );
        return true;
      }
    })
  ];
}
