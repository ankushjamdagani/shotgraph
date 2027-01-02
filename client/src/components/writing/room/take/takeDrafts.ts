import type { TakeNote } from '../../../../../../server/src/services/projectService';

export interface SentTakeDraft {
  text: string;
  leaveOut?: string;
  jobIds: string[];
}

export interface NewTakeDraft {
  text: string;
  leaveOut: string;
  keep?: boolean;
  sent?: SentTakeDraft;
}

export interface ChangeTakeDraft {
  text: string;
  sent?: { text: string; jobIds: string[] };
}

export interface TakeNotesDraft {
  notes: TakeNote[];
  base: string;
}

/** Moves words between "only for the next take" and "keep for later takes" so they are never sent twice. */
export function toggleKeepWords(keep: boolean, noteText: string, lastingText: string) {
  if (keep) {
    return {
      keep: true,
      noteText: '',
      lastingText: [lastingText, noteText].filter(Boolean).join('\n'),
    };
  }
  return {
    keep: false,
    noteText: [lastingText, noteText].filter(Boolean).join('\n'),
    lastingText: '',
  };
}

/** Drops sent words for New take when a take from that press arrives, unless the user changed them meanwhile. */
export function resolveNewTakeArrival(draft: NewTakeDraft, arrivedJobIds: ReadonlySet<string>): NewTakeDraft {
  if (!draft.sent || !draft.sent.jobIds.some((id) => arrivedJobIds.has(id))) return draft;
  return {
    ...draft,
    text: draft.text === draft.sent.text ? '' : draft.text,
    leaveOut: draft.leaveOut === (draft.sent.leaveOut ?? '') ? '' : draft.leaveOut,
    sent: undefined,
  };
}

/** Drops sent words for a selected take when the take asked from it arrives, unless changed meanwhile. */
export function resolveChangeTakeArrival(draft: ChangeTakeDraft, arrivedJobIds: ReadonlySet<string>): ChangeTakeDraft {
  if (!draft.sent || !draft.sent.jobIds.some((id) => arrivedJobIds.has(id))) return draft;
  return {
    ...draft,
    text: draft.text === draft.sent.text ? '' : draft.text,
    sent: undefined,
  };
}

export function clampNoteTime(atSec: number, durationSec?: number) {
  const safe = Math.max(0, Number.isFinite(atSec) ? atSec : 0);
  const clamped = durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
    ? Math.min(safe, durationSec)
    : safe;
  return Number(clamped.toFixed(1));
}

export function addTakeNote(notes: readonly TakeNote[], atSec: number, id: string, durationSec?: number): TakeNote[] {
  if (notes.length >= 8) return [...notes];
  return [...notes, { id, atSec: clampNoteTime(atSec, durationSec), text: '' }].sort((a, b) => a.atSec - b.atSec);
}

export function updateTakeNote(notes: readonly TakeNote[], id: string, text: string): TakeNote[] {
  return notes.map((note) => (note.id === id ? { ...note, text } : note));
}

export function removeTakeNote(notes: readonly TakeNote[], id: string): TakeNote[] {
  return notes.filter((note) => note.id !== id);
}

/** Keeps any edits typed while a note save was in flight, rebasing them onto what was just stored. */
export function afterSaveNotes(
  current: TakeNotesDraft | undefined,
  sent: TakeNotesDraft,
  savedNotes: readonly TakeNote[] | undefined,
): TakeNotesDraft | undefined {
  if (!current || current === sent) return undefined;
  return { notes: current.notes, base: JSON.stringify(savedNotes ?? []) };
}
