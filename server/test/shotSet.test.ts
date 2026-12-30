import { oneCamera } from './helpers/cameras.js';
import { expect, it } from 'vitest';
import {
  type ShotSetChanges,
  applyChanges,
  inheritedLayout,
  shotChanges,
  shotLayout,
  withItemIds,
} from '../src/domain/shotSet.js';
import type { ShotPlan } from '../src/domain/storyboard.js';
import { previsLayoutSchema, type PrevisLayout, type PrevisObject } from '../src/services/previsLayout.js';

const item = (name: string, x: number, kind: PrevisObject['kind'] = 'actor'): PrevisObject => ({
  name,
  kind,
  shape: 'box',
  size: [1, 1, 1],
  color: '#112233',
  position: [x, 0, 0],
});
const base = withItemIds({ objects: [item('A', 0), item('B', 1), item('Desk', 2, 'table')] });
const camera = { subjects: ['Desk'], angle: 'eye', side: 'front', reveal: { subject: 'Desk', at: 0.5 } } as const;
it('inherits other positions and colours but keeps its own placement', () => {
  const next = structuredClone(base);
  next.objects[2].position[0] = 5;
  const set = structuredClone(base);
  set.objects[0].position[0] = 3;
  set.objects[2].position[0] = 6;
  set.objects[2].color = '#ffffff';
  const resolved = shotLayout(
    { nodes: {} },
    { previsBlocking: set, previsShots: { a: oneCamera({ changes: shotChanges(base, next) }) } },
    [],
    'a',
  )!;
  expect(resolved.objects[0]).toEqual(set.objects[0]);
  expect(resolved.objects[2]).toEqual({ ...set.objects[2], position: [5, 0, 0] });
});
it('carries end poses through hidden performers and skips alternates', () => {
  const plans = [
    { id: 'a' },
    { id: 'b' },
    { id: 'c', coverageGroupId: 'g', coverageDefault: true },
    { id: 'd', coverageGroupId: 'g' },
    { id: 'e' },
  ] as ShotPlan[];
  const move = (x: number): { changes: ShotSetChanges } => ({
    changes: { items: { a: { place: { position: [0, 0, 0], endPosition: [x, 0, 0] } } } },
  });
  const source = {
    previsBlocking: base,
    previsShots: { a: oneCamera(move(3)), b: oneCamera({ changes: { hidden: ['a'] } }), c: oneCamera(move(4)), d: oneCamera(move(5)) },
  };
  const start = (id: string) => inheritedLayout({ nodes: {} }, source, plans, id)!.objects[0];
  expect(start('d')).toMatchObject({ position: [3, 0, 0], facingDeg: 90 });
  expect(start('d').endPosition).toBeUndefined();
  expect(start('e').position[0]).toBe(4);
});
it('round trips edits, additions, removal, motion, axis and camera', () => {
  const before = { ...base, axis: { a: 'A', b: 'B' } };
  const next: PrevisLayout = {
    objects: [
      {
        ...base.objects[0],
        name: 'New',
        color: '#abcdef',
        motion: [
          { at: 0, position: [0, 0, 0] },
          { at: 1, position: [1, 0, 0] },
        ],
      },
      base.objects[2],
      item('C', 4),
    ],
    camera: { ...camera, subjects: ['Desk'] },
  };
  expect(applyChanges(before, shotChanges(before, next))).toEqual(withItemIds(next));
  const still = withItemIds(next);
  delete still.objects[0].motion;
  expect(applyChanges(withItemIds(next), shotChanges(next, still))).toEqual(still);
  expect(shotChanges(base, base)).toBeUndefined();
});
it('repairs hidden references without altering the set', () => {
  const set = { ...structuredClone(base), axis: { a: 'A', b: 'Desk' }, camera: { ...camera, subjects: ['Desk'] } };
  set.objects[0].lookAt = 'Desk';
  const resolved = applyChanges(set, { hidden: ['desk'] })!;
  expect(resolved.axis).toBeUndefined();
  expect(resolved.objects[0].lookAt).toBeUndefined();
  expect(resolved.camera).toEqual({ subjects: ['A', 'B'], angle: 'eye', side: 'front' });
  expect(previsLayoutSchema.safeParse(resolved).success).toBe(true);
  expect(set.objects[0].lookAt).toBe('Desk');
});

it('matches model names to stored ids and disambiguates duplicates', () => {
  const set = withItemIds({ objects: [item('A', 0), item('A!', 1), { ...item('Renamed', 2), id: 'fixed' }] });
  expect(set.objects.map((o) => o.id)).toEqual(['a', 'a-2', 'fixed']);
  expect(shotChanges(set, { objects: [item('A', 0), item('A!', 1), item('Renamed', 2)] })).toBeUndefined();
});
it('recomputes gaze after movement and ignores overrides for removed pieces', () => {
  const set = structuredClone(base);
  set.objects[0].lookAt = 'Desk';
  const next = structuredClone(set);
  next.objects[2].position = [0, 0, 2];
  next.objects[0].facingDeg = 90;
  const changes = shotChanges(set, next);
  expect(Object.keys(changes!.items!)).toEqual(['desk']);
  expect(applyChanges(set, changes)!.objects[0].facingDeg).toBe(0);
  set.objects.pop();
  expect(applyChanges(set, changes)!.objects).toEqual(base.objects.slice(0, 2));
});
