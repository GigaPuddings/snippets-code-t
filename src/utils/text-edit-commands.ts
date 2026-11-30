import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type TextEditAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'delete'
  | 'selectAll';
export type TextEditCommands = Partial<
  Record<TextEditAction, () => void | Promise<void>>
>;

/** Capture the document and selection before the menu takes keyboard focus. */
export function getEditorEditCommands(
  view: EditorView,
  isCurrent: () => boolean = (): boolean => true
): TextEditCommands {
  const { doc, selection } = view.state;
  const current = (): boolean =>
    isCurrent() &&
    view.dom.isConnected &&
    view.state.doc === doc &&
    view.state.selection.eq(selection);
  const writable = (): boolean => current() && !view.state.readOnly;
  const selected = selection.ranges.some((range) => !range.empty);
  const text = selection.ranges
    .map(({ from, to }) => view.state.sliceDoc(from, to))
    .join('\n');
  const replace = (value: string, action: string): void => {
    if (!writable()) return;
    view.dispatch({
      ...view.state.replaceSelection(Text.of(value.split(/\r\n?|\n/))),
      userEvent: action,
      scrollIntoView: true
    });
    view.focus();
  };
  const commands: TextEditCommands = {
    selectAll: (): void => {
      if (!current()) return;
      view.dispatch({ selection: { anchor: 0, head: doc.length } });
      view.focus();
    }
  };
  if (selected)
    commands.copy = async (): Promise<void> => {
      if (current()) await navigator.clipboard.writeText(text);
    };
  if (view.state.readOnly) return commands;
  if (undoDepth(view.state))
    commands.undo = (): void => {
      if (writable()) {
        undo(view);
        view.focus();
      }
    };
  if (redoDepth(view.state))
    commands.redo = (): void => {
      if (writable()) {
        redo(view);
        view.focus();
      }
    };
  commands.paste = async (): Promise<void> => {
    if (writable())
      replace(await navigator.clipboard.readText(), 'input.paste');
  };
  if (selected) {
    commands.cut = async (): Promise<void> => {
      if (!writable()) return;
      await navigator.clipboard.writeText(text);
      replace('', 'delete.cut');
    };
    commands.delete = (): void => replace('', 'delete.selection');
  }
  return commands;
}

/** Native inputs keep their own undo history; do not edit their value directly. */
export function getInputEditCommands(
  input: HTMLInputElement | HTMLTextAreaElement,
  isCurrent: () => boolean = (): boolean => true
): TextEditCommands {
  if (
    input.disabled ||
    input.selectionStart === null ||
    input.selectionEnd === null
  )
    return {};
  const value = input.value;
  const from = input.selectionStart;
  const to = input.selectionEnd;
  const direction = input.selectionDirection ?? undefined;
  const current = (): boolean =>
    isCurrent() &&
    input.isConnected &&
    !input.disabled &&
    input.value === value &&
    input.selectionStart === from &&
    input.selectionEnd === to;
  const restore = (): boolean => {
    if (!current()) return false;
    input.focus({ preventScroll: true });
    input.setSelectionRange(from, to, direction);
    return true;
  };
  const writable = (): boolean => current() && !input.readOnly;
  const commands: TextEditCommands = {
    selectAll: (): void => {
      if (restore()) input.select();
    }
  };
  // Password contents should stay within the input, matching native copy/cut.
  const canCopy = from !== to && input.type !== 'password';
  if (canCopy)
    commands.copy = async (): Promise<void> => {
      if (current()) await navigator.clipboard.writeText(value.slice(from, to));
    };
  if (input.readOnly) return commands;
  // Keyboard navigation may have moved focus to the menu trigger already.
  const previousFocus = document.activeElement;
  if (restore()) {
    for (const action of ['undo', 'redo'] as const) {
      if (document.queryCommandEnabled(action)) {
        commands[action] = (): void => {
          if (writable() && restore()) document.execCommand(action);
        };
      }
    }
    if (previousFocus instanceof HTMLElement && previousFocus !== input)
      previousFocus.focus({ preventScroll: true });
  }
  commands.paste = async (): Promise<void> => {
    if (!writable() || !restore()) return;
    const text = await navigator.clipboard.readText();
    if (writable() && document.activeElement === input)
      document.execCommand('insertText', false, text);
  };
  if (from !== to)
    commands.delete = (): void => {
      if (writable() && restore()) document.execCommand('delete');
    };
  if (canCopy)
    commands.cut = async (): Promise<void> => {
      if (!writable() || !restore()) return;
      await navigator.clipboard.writeText(value.slice(from, to));
      if (writable() && document.activeElement === input)
        document.execCommand('delete');
    };
  return commands;
}
