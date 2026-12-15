import { expect, it } from 'vitest';
import { planById, resolvePlan } from '../../src/domain/shotPlan.js';
import { addAngle, mergeAndNormalizePlans, storyboardPanelSchema } from '../../src/domain/storyboard.js';

const plan = storyboardPanelSchema.parse({
  id: 'p', beat: 'Turn', duration: 2, linkedPrevisId: 'previs', linkedShotId: 'shot',
  frame: { id: 'f', source: 'imported', mediaUrl: 'frame.png', createdAt: 'today' },
});
const scene = { id: 'scene', stage: 'scene' };
const board = { id: 'board', stage: 'storyboard', parentId: scene.id, storyboardPanels: [plan] };
const previs = { id: 'previs', stage: 'previs', parentId: board.id };
const shot = { id: 'shot', stage: 'shot', parentId: previs.id };
const nodes = { scene, board, previs, shot };
const expected = { scene, planOwner: board, plan, previs, shot };

it('resolves the same plan by previs, shot and owner with panel ID', () => {
  expect(resolvePlan(nodes, previs.id)).toEqual(expected);
  expect(resolvePlan(nodes, shot.id)).toEqual(expected);
  expect(planById(nodes, board.id, plan.id)).toEqual(expected);
  expect(planById(nodes, board.id, 'missing')).toBeUndefined();
  expect(resolvePlan(nodes, scene.id)).toBeUndefined();
  expect(resolvePlan(nodes, board.id)).toBeUndefined();
});

it('prefers the parent previs variant over another board linking the shot', () => {
  const variant = { ...previs, id: 'variant', artifacts: { metadata: { storyboardPanelId: plan.id } } };
  const child = { ...shot, parentId: variant.id };
  const other = { ...board, id: 'other', storyboardPanels: [{ ...plan, id: 'other' }] };
  expect(resolvePlan({ other, ...nodes, variant, shot: child }, shot.id)).toEqual({ ...expected, previs: variant, shot: child });
});

it('resolves a direct shot without inferring a previs parent or non-scene ancestor', () => {
  const direct = { ...shot, parentId: board.id };
  expect(resolvePlan({ ...nodes, shot: direct, scene: { ...scene, stage: 'script' } }, shot.id))
    .toEqual({ ...expected, shot: direct, previs: undefined, scene: undefined });
});

it('branches valid coverage with independent artwork and no production links', () => {
  const panels = addAngle([plan], plan, 'pov', 'alternate');
  const branch = mergeAndNormalizePlans([], panels, { branch: true });
  expect(branch).toStrictEqual(panels.map(panel => ({ ...panel, linkedPrevisId: undefined, linkedShotId: undefined })));
  expect(branch[0].frame).not.toBe(plan.frame);
  expect(branch[0].frame).toEqual(plan.frame);
  expect(mergeAndNormalizePlans([], [panels[0]], { branch: true })[0].coverageGroupId).toBeUndefined();
  expect(() => mergeAndNormalizePlans([plan], [])).toThrow(expect.objectContaining({ statusCode: 409 }));
  expect(mergeAndNormalizePlans([plan], [], { branch: true })).toEqual([]);
});
