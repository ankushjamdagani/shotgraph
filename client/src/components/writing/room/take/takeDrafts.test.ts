import { describe, expect, it } from 'vitest';
import {
  addTakeNote,
  afterSaveNotes,
  removeTakeNote,
  resolveChangeTakeArrival,
  resolveNewTakeArrival,
  toggleKeepWords,
  updateTakeNote,
} from './takeDrafts';

describe('takeDrafts', () => {
  it('moves kept words between next-take note and lasting words without doubling', () => {
    expect(toggleKeepWords(true, 'Flicker once', '')).toEqual({
      keep: true, noteText: '', lastingText: 'Flicker once',
    });
    expect(toggleKeepWords(false, '', 'Flicker once')).toEqual({
      keep: false, noteText: 'Flicker once', lastingText: '',
    });
    expect(toggleKeepWords(true, 'Slower', 'Warm light')).toEqual({
      keep: true, noteText: '', lastingText: 'Warm light\nSlower',
    });
  });

  it('drops sent words on arrival only when unchanged', () => {
    const arrived = new Set(['j1']);
    expect(resolveNewTakeArrival({
      text: 'Slower', leaveOut: 'blur', sent: { text: 'Slower', leaveOut: 'blur', jobIds: ['j1'] },
    }, arrived)).toEqual({ text: '', leaveOut: '', sent: undefined });

    // Typed more while take was being made: keep the new words.
    expect(resolveNewTakeArrival({
      text: 'Slower, darker', leaveOut: 'blur', sent: { text: 'Slower', leaveOut: 'blur', jobIds: ['j1'] },
    }, arrived)).toEqual({ text: 'Slower, darker', leaveOut: '', sent: undefined });

    expect(resolveChangeTakeArrival({
      text: 'Pause longer', sent: { text: 'Pause longer', jobIds: ['j1'] },
    }, arrived)).toEqual({ text: '', sent: undefined });

    expect(resolveChangeTakeArrival({
      text: 'Pause much longer', sent: { text: 'Pause longer', jobIds: ['j1'] },
    }, arrived)).toEqual({ text: 'Pause much longer', sent: undefined });
  });

  it('adds, updates, removes, and rebases take notes', () => {
    let notes = addTakeNote([], 2.45, 'n1', 3.0);
    notes = addTakeNote(notes, 0.8, 'n2', 3.0);
    expect(notes.map((n) => n.atSec)).toEqual([0.8, 2.5]);

    notes = updateTakeNote(notes, 'n2', 'Lift slower');
    expect(notes[0]!.text).toBe('Lift slower');

    notes = removeTakeNote(notes, 'n1');
    expect(notes).toHaveLength(1);

    // Clamps to take duration.
    expect(addTakeNote([], 5.2, 'n3', 2.8)[0]!.atSec).toBe(2.8);

    // Rebasing keeps edits typed while saving.
    const sent = { notes, base: '[]' };
    expect(afterSaveNotes(sent, sent, notes)).toBeUndefined();
    const newer = { notes: updateTakeNote(notes, 'n2', 'Lift much slower'), base: '[]' };
    expect(afterSaveNotes(newer, sent, notes)).toEqual({
      notes: newer.notes,
      base: JSON.stringify(notes),
    });
  });
});
