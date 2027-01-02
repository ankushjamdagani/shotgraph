import { describe, expect, it } from 'vitest';
import type { ProjectSaveSnapshot } from './projectSaveState';
import { calmSaveState } from './calmSaveState';

const at = (patch: Partial<ProjectSaveSnapshot>): ProjectSaveSnapshot => ({ status: 'saved', pending: 0, dirty: 0, byHand: 0, retryable: false, ...patch });

describe('calmSaveState', () => {
  it('stays on Saved while a normal save runs its course', () => {
    expect(calmSaveState(at({ status: 'dirty', dirty: 1 }), false).status).toBe('saved');
    expect(calmSaveState(at({ status: 'saving', pending: 1 }), false).status).toBe('saved');
  });
  it('says Saving once it takes long, and Unsaved only for what nobody saves by itself', () => {
    expect(calmSaveState(at({ status: 'saving', pending: 1 }), true).status).toBe('saving');
    expect(calmSaveState(at({ status: 'dirty', dirty: 1 }), true).status).toBe('saving');
    expect(calmSaveState(at({ status: 'dirty', dirty: 1, byHand: 1 }), true).status).toBe('dirty');
  });
  it('speaks up at once when something is wrong', () => {
    for (const status of ['error', 'conflict', 'invalid'] as const) expect(calmSaveState(at({ status }), false).status).toBe(status);
  });
  it('keeps the real state beside the shown one', () => {
    expect(calmSaveState(at({ status: 'dirty', dirty: 1 }), false).actual).toBe('dirty');
  });
});
