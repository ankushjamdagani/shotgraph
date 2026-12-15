import { expect, it } from 'vitest';
import { addAngle, angleOptions, coverageStacks, inCut, makeDefault, mergeAndNormalizePlans, storyboardPanelSignature, storyboardPanelSchema } from '../src/domain/storyboard.js';

const source = storyboardPanelSchema.parse({ id: 'a', beat: 'Turns', duration: 4, beatIds: ['turn'] });
const [lead, alternate] = addAngle([source], source, 'pov', 'b');

it('groups without invalidating the existing frame and signs the coverage role', () => {
  expect(storyboardPanelSignature(lead)).toBe(storyboardPanelSignature(source));
  expect(storyboardPanelSignature({ ...lead, coverage: 'master' })).not.toBe(storyboardPanelSignature(lead));
  expect(alternate).toMatchObject({ viewpoint: 'pov', shotSize: undefined, beatIds: ['turn'], duration: 4, beat: 'Turns' });
  expect(angleOptions([lead, alternate], 'b')).toEqual([lead, alternate]);
  expect([lead, alternate].filter(inCut)).toEqual([lead]);
});

it('rejects malformed groups and re-elects in board order only on removal', () => {
  expect(storyboardPanelSchema.safeParse({ ...source, coverageGroupId: ' ' }).success).toBe(false);
  expect(storyboardPanelSchema.safeParse({ ...source, coverageDefault: false }).success).toBe(false);
  expect(() => mergeAndNormalizePlans([], [alternate])).toThrow(/exactly one/);
  expect(() => mergeAndNormalizePlans([], [lead, { ...alternate, coverageDefault: true }])).toThrow(/exactly one/);
  expect(() => mergeAndNormalizePlans([], [{ ...source, coverageDefault: true }])).toThrow(/group/);
  expect(() => mergeAndNormalizePlans([lead], [{ ...lead, coverageDefault: undefined }])).toThrow(/exactly one/);
  const last = { ...alternate, id: 'c' };
  expect(mergeAndNormalizePlans([lead, alternate, last], [last, alternate]).filter(inCut).map(p => p.id)).toEqual(['c']);
  expect(mergeAndNormalizePlans([lead], [])).toEqual([]);
});

it('keeps the beat in place when promoting a collapsed alternate and rejects group renames', () => {
  const next = { ...source, id: 'next' };
  const board = [lead, next, alternate];
  expect(coverageStacks(board)).toEqual([[lead, alternate], [next]]);
  const promoted = makeDefault(board, 'b');
  expect(promoted.filter(inCut).map(panel => panel.id)).toEqual(['b', 'next']);
  expect(mergeAndNormalizePlans(board, promoted).filter(inCut)).toHaveLength(2);
  expect(() => mergeAndNormalizePlans([lead], [{ ...lead, coverageGroupId: 'renamed' }])).toThrow(/cannot change/);
});

it('lets a panel stand alone again when its last alternate is deleted', () => {
  const [kept] = mergeAndNormalizePlans([lead, alternate], [lead]);
  expect(kept.coverageGroupId).toBeUndefined();
  expect(kept.coverageDefault).toBeUndefined();
  expect(addAngle([kept], kept, 'insert', 'd').filter(inCut).map(panel => panel.id)).toEqual(['a']);
});
