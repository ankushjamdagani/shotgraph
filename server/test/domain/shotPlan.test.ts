import { expect, it } from 'vitest';
import { planById, resolvePlan, scenePrevis } from '../../src/domain/shotPlan.js';
import { addAngle, mergeAndNormalizePlans, shotPlanSchema } from '../../src/domain/storyboard.js';

const plan = shotPlanSchema.parse({
  id: 'p', action: 'Turn', duration: 2, linkedShotId: 'shot',
  frame: { id: 'f', source: 'imported', mediaUrl: 'frame.png', createdAt: 'today' },
});
const record = { plannedDurationSec: 2 };
const scene = { id: 'script', stage: 'script' };
const board = { id: 'board', stage: 'scene', parentId: scene.id, shotList: [plan] };
const previs = { id: 'previs', stage: 'previs', parentId: board.id, previsShots: { [plan.id]: record } };
const shot = { id: 'shot', stage: 'shot', parentId: previs.id };
const nodes = { scene, board, previs, shot };
const expected = { scene: board, planOwner: board, plan, previs, previsShot: record, shot };

it('resolves the same plan by shot, Scene, Previs and plan ID', () => {
  expect(resolvePlan(nodes, shot.id)).toEqual(expected);
  expect(planById(nodes, board.id, plan.id)).toEqual(expected);
  expect(planById(nodes, previs.id, plan.id)).toEqual(expected);
  expect(planById(nodes, board.id, 'missing')).toBeUndefined();
  expect(resolvePlan(nodes, scene.id)).toBeUndefined();
  expect(resolvePlan(nodes, previs.id)).toBeUndefined();
  expect(resolvePlan(nodes, board.id)).toEqual(expected);
});

it('prefers the parent Previs variant, and otherwise the chosen variant of the Scene\'s Previs', () => {
  const variant = { ...previs, id: 'variant', versionOfId: previs.id, previsShots: {} };
  const child = { ...shot, parentId: variant.id };
  expect(resolvePlan({ ...nodes, variant, shot: child }, shot.id)).toEqual({ ...expected, previs: variant, previsShot: undefined, shot: child });
  expect(scenePrevis({ ...nodes, variant }, board.id)).toBe(previs);
  expect(scenePrevis({ ...nodes, variant }, board.id, { [previs.id]: variant.id })).toBe(variant);
});

it('resolves a shot made directly under its Scene through its plan ID and the Scene\'s Previs', () => {
  const direct = { ...shot, id: 'direct', parentId: board.id, artifacts: { metadata: { planId: plan.id } } };
  expect(resolvePlan({ ...nodes, direct }, direct.id)).toEqual({ ...expected, shot: direct });
  expect(resolvePlan({ ...nodes, direct: { ...direct, artifacts: {} } }, direct.id)).toBeUndefined();
});

it('branches valid coverage with independent artwork and no production links', () => {
  const panels = addAngle([plan], plan, 'pov', 'alternate');
  const branch = mergeAndNormalizePlans([], panels, { branch: true });
  expect(branch).toStrictEqual(panels.map(panel => ({ ...panel, linkedShotId: undefined })));
  expect(branch[0].frame).not.toBe(plan.frame);
  expect(branch[0].frame).toEqual(plan.frame);
  expect(mergeAndNormalizePlans([], [panels[0]], { branch: true })[0].coverageGroupId).toBeUndefined();
  expect(() => mergeAndNormalizePlans([plan], [])).toThrow(expect.objectContaining({ statusCode: 409 }));
  expect(mergeAndNormalizePlans([plan], [], { branch: true })).toEqual([]);
});
