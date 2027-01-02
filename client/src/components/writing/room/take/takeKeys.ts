export interface TakeKeyInput {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  isEditing: boolean;
  hasOverlayOrDialog: boolean;
  isButtonOrSummaryFocused: boolean;
  takeCount: number;
  canAddNote: boolean;
}

export type TakeKeyAction =
  | { type: 'toggle-play' }
  | { type: 'step'; frames: -1 | 1 }
  | { type: 'add-note' }
  | { type: 'select-take'; index: number };

/**
 * Resolves a keyboard shortcut in the Take step, or `undefined` when nothing should happen
 * (for example while typing in a field or when a dialog/overlay is open).
 */
export function resolveTakeKey(input: TakeKeyInput): TakeKeyAction | undefined {
  if (
    input.defaultPrevented ||
    input.isComposing ||
    input.metaKey ||
    input.ctrlKey ||
    input.altKey ||
    input.isEditing ||
    input.hasOverlayOrDialog
  ) {
    return undefined;
  }

  if (input.key === ' ') {
    return input.isButtonOrSummaryFocused ? undefined : { type: 'toggle-play' };
  }
  if (input.key === ',') return { type: 'step', frames: -1 };
  if (input.key === '.') return { type: 'step', frames: 1 };
  if (input.key.toLowerCase() === 'n') {
    return input.canAddNote ? { type: 'add-note' } : undefined;
  }
  if (/^[1-9]$/.test(input.key)) {
    const index = Number(input.key) - 1;
    return index < input.takeCount ? { type: 'select-take', index } : undefined;
  }
  return undefined;
}
