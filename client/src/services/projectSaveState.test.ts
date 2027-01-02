import { describe, expect, it, vi } from 'vitest';
import { ProjectSaveState } from './projectSaveState';
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
describe('project-wide saving', () => {
  it('serializes writes and waits for all of them before recording an explicit save', async () => {
    const state = new ProjectSaveState();
    const gate = deferred<void>();
    const order: string[] = [];
    const started = deferred<void>();
    const first = state.enqueue(async () => { order.push('first'); started.resolve(); await gate.promise; });
    const second = state.enqueue(async () => { order.push('second'); });
    const saved = state.save(async () => { order.push('checkpoint'); });
    await started.promise;
    expect(order).toEqual(['first']);
    expect(state.getSnapshot().status).toBe('saving');
    gate.resolve();
    await Promise.all([first, second, saved]);
    expect(order).toEqual(['first', 'second', 'checkpoint']);
    expect(state.getSnapshot().status).toBe('saved');
  });
  it('validates every dirty draft before committing any of them', async () => {
    const state = new ProjectSaveState();
    const save = vi.fn(async () => true);
    const focus = vi.fn();
    const checkpoint = vi.fn(async () => {});
    state.register('good', { dirty: () => true, valid: () => true, save });
    state.register('invalid', { dirty: () => true, valid: () => false, save, focus });
    expect(await state.save(checkpoint)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(checkpoint).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledOnce();
    expect(state.getSnapshot().status).toBe('invalid');
  });
  it('does not mark edits made during the save as saved', async () => {
    const state = new ProjectSaveState();
    const gate = deferred<void>();
    let dirty = false;
    state.register('editor', { dirty: () => dirty, valid: () => true, save: async () => true });
    const saving = state.save(() => gate.promise);
    dirty = true;
    state.refresh();
    gate.resolve();
    await saving;
    expect(state.getSnapshot().status).toBe('dirty');
  });
  it('keeps conflicts visible after unrelated successful requests and blocks Save', async () => {
    const state = new ProjectSaveState();
    state.fail('Changed elsewhere', true);
    state.acknowledge();
    const checkpoint = vi.fn(async () => {});
    expect(await state.save(checkpoint)).toBe(false);
    expect(checkpoint).not.toHaveBeenCalled();
    expect(state.getSnapshot().status).toBe('conflict');
  });
  it('retains failed direct writes instead of claiming an unchanged Save repaired them', async () => {
    const state = new ProjectSaveState();
    state.fail('Drive disconnected');
    expect(await state.save(async () => {})).toBe(false);
    expect(state.getSnapshot().error).toBe('Drive disconnected');
  });

  it('tells drafts that save themselves from those that wait for a button', () => {
    const state = new ProjectSaveState();
    const draft = { dirty: () => true, valid: () => true, save: async () => true };
    state.register('typing', { ...draft, autosaves: true });
    expect(state.getSnapshot()).toMatchObject({ status: 'dirty', dirty: 1, byHand: 0 });
    state.register('form', draft);
    expect(state.getSnapshot()).toMatchObject({ status: 'dirty', dirty: 2, byHand: 1 });
  });
  it('lets an editor clear only the failure it caused itself', () => {
    const state = new ProjectSaveState();
    state.fail('Mine');
    const mine = state.currentFailure();
    state.fail('Another one');
    state.clearFailure(mine);
    expect(state.getSnapshot().error).toBe('Another one');
    state.clearFailure(state.currentFailure());
    expect(state.getSnapshot().status).toBe('saved');
  });
});
