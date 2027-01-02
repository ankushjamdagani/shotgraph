// What one take is made from, in parts a person can read. Built beside the prompt from the same words, kept with the
// take, and shared with the page.

/** The parts of the prompt, in the order they are shown. */
export const TAKE_ROWS = ['action', 'every', 'this', 'notes', 'scene', 'moves', 'heard', 'people', 'camera', 'look', 'continuity', 'negative', 'length'] as const;
export type TakeRowKey = (typeof TAKE_ROWS)[number];
export interface TakeRow { key: TakeRowKey; text: string }

/** `other` goes in the frame's place, when somebody chose another picture for the workflow. */
export interface TakePicture { role: 'frame' | 'end' | 'other' | 'move' | 'move_clean'; path: string }

export interface TakeRequest {
  rows: TakeRow[];
  pictures: TakePicture[];
  /** What was wanted and has no input in this workflow, in words. */
  cannot: string[];
  model: string;
  seed?: number;
}

/** Rows with something in them, in their order. */
export const takeRows = (parts: Partial<Record<TakeRowKey, string | undefined>>): TakeRow[] =>
  TAKE_ROWS.flatMap((key) => { const text = parts[key]?.trim(); return text ? [{ key, text }] : []; });

/** What the workflow has no input for, in words. Sizes and lengths it does not take come from the workflow itself. */
export function takeCannot({ unsupported, negative, notes }: { unsupported: readonly string[]; negative: string; notes: readonly string[] }): string[] {
  const none = (...keys: string[]) => keys.every((key) => unsupported.includes(key));
  return [
    ...notes,
    ...(negative.trim() && none('negativePrompt') ? ['What to leave out is not sent.'] : []),
    ...(none('width', 'height') ? ['It uses its own picture size.'] : []),
    ...(none('frames', 'durationSec') ? ['It uses its own length.'] : []),
  ];
}

export type TakeChange = { kind: 'row'; key: TakeRowKey; text?: string } | { kind: 'picture'; role: TakePicture['role']; gone?: boolean } | { kind: 'model'; text: string };

/** What another take would be sent that the earlier one was not. A row without text was taken away. */
export function newSince(before: TakeRequest, now: TakeRequest): TakeChange[] {
  const textIn = (request: TakeRequest, key: TakeRowKey) => request.rows.find((row) => row.key === key)?.text;
  const pathIn = (request: TakeRequest, role: TakePicture['role']) => request.pictures.find((picture) => picture.role === role)?.path;
  const roles = [...new Set([...now.pictures, ...before.pictures].map(({ role }) => role))];
  return [
    ...(before.model === now.model ? [] : [{ kind: 'model' as const, text: now.model }]),
    ...TAKE_ROWS.flatMap((key): TakeChange[] => {
      const text = textIn(now, key);
      return text === textIn(before, key) ? [] : [{ kind: 'row', key, ...(text ? { text } : {}) }];
    }),
    ...roles.flatMap((role): TakeChange[] => {
      const path = pathIn(now, role);
      return path === pathIn(before, role) ? [] : [{ kind: 'picture', role, ...(path ? {} : { gone: true }) }];
    }),
  ];
}
