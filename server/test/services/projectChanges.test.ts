import { describe, expect, it } from 'vitest';
import { diffProject, mergeOrder, revertChanges, type RevertRules } from '../../src/services/projectChanges.js';

const isLeft: RevertRules['same'] = (change, current) => JSON.stringify(current) === JSON.stringify(change.after);
const strict: RevertRules = { yields: () => false, untouched: isLeft, same: isLeft };
const line = (id: string, text: string) => ({ id, text });
const doc = (...lines: ReturnType<typeof line>[]) => ({ scene: { lines } });
/** Undoes `before → after` in `now`. */
function undo(before: unknown, after: unknown, now: unknown = after) {
  const target = structuredClone(now);
  return { ...revertChanges(target, [diffProject(before, after)], strict), target };
}

describe('project changes', () => {
  it('returns to exactly what was there, with keys and items in their old places', () => {
    const before = { nodes: { a: { id: 'a' }, b: { id: 'b' }, c: { id: 'c' } }, list: [line('1', 'x'), line('2', 'y'), line('3', 'z')], tags: ['p', 'q'], gone: { deep: [1, 2] } };
    const after = { nodes: { a: { id: 'a', stale: true }, c: { id: 'c' } }, list: [line('3', 'z'), line('1', 'new')], tags: ['q', 'r'], extra: null };
    const { target, conflicts } = undo(before, after);
    expect(conflicts).toEqual([]);
    expect(JSON.stringify(target)).toBe(JSON.stringify(before));
  });

  it('keeps edits made elsewhere since', () => {
    const { target, conflicts } = undo(
      doc(line('1', 'old'), line('2', 'two')),
      doc(line('1', 'new'), line('2', 'two')),
      doc(line('0', 'theirs'), line('1', 'new'), line('2', 'their two')),
    );
    expect(conflicts).toEqual([]);
    expect(target).toEqual(doc(line('0', 'theirs'), line('1', 'old'), line('2', 'their two')));
  });

  it('puts a deleted item back beside its old neighbour when others were added since', () => {
    const { target } = undo(doc(line('1', 'a'), line('2', 'b')), doc(line('1', 'a')), doc(line('9', 'n'), line('1', 'a'), line('8', 'm')));
    expect((target as ReturnType<typeof doc>).scene.lines.map(({ id }) => id)).toEqual(['9', '1', '8', '2']);
  });

  it('refuses when the same field, or an item it would take away, changed since', () => {
    expect(undo(doc(line('1', 'old')), doc(line('1', 'new')), doc(line('1', 'theirs'))).conflicts).toHaveLength(1);
    expect(undo(doc(), doc(line('1', 'new')), doc(line('1', 'theirs'))).conflicts).toHaveLength(1);
    expect(undo(doc(line('1', 'old')), doc(line('1', 'new')), doc()).conflicts).toHaveLength(1);
  });

  it('undoes several saves of one step from the newest back', () => {
    const states = ['a', 'ab', 'abc'].map((text) => doc(line('1', text)));
    const target = structuredClone(states[2]);
    const commits = [diffProject(states[0], states[1]), diffProject(states[1], states[2])];
    expect(revertChanges(target, commits, strict).conflicts).toEqual([]);
    expect(target).toEqual(states[0]);
  });

  it('merges names added in two places and refuses a move that was moved again', () => {
    expect(mergeOrder(['kitten', 'cat'], [], ['kitten'])).toEqual(['cat']);
    expect(mergeOrder(['b', 'x', 'a'], ['a', 'b'], ['b', 'a'])).toEqual(['a', 'b', 'x']);
    expect(mergeOrder(['a', 'c', 'b'], ['a', 'b', 'c'], ['c', 'a', 'b'])).toBeUndefined();
  });
});
