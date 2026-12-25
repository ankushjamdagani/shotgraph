export type UndoDirection = 'undo' | 'redo';

type Press = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>;
/** What a key press asks of the project. In a text field the keys belong to the browser or its editor. */
export function undoShortcut(event: Press, inText: boolean): UndoDirection | undefined {
  if (event.defaultPrevented || event.altKey || inText || !(event.metaKey || event.ctrlKey)) return undefined;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey ? 'redo' : undefined;
}

const TEXT = 'textarea, [contenteditable="true"], input:not([type=checkbox], [type=radio], [type=range], [type=button])';
export const isTextField = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(TEXT));

/** "Linked “the kitten”" as it reads after "Undo: ". */
export const midSentence = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);
