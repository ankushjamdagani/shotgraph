import { expect, it } from 'vitest';
import { activePrevis, activeShot, plansWithShots, planShots, withPrevis } from '../../src/domain/activeChoices.js';
import { planById, resolvePlan } from '../../src/domain/shotPlan.js';
import { addAngle, mergeAndNormalizePlans, shotPlanSchema } from '../../src/domain/storyboard.js';

const plan = shotPlanSchema.parse({
  id: 'p', action: 'Turn', duration: 2,
  frame: { id: 'f', source: 'imported', mediaUrl: 'frame.png', createdAt: 'today' },
});
const record = { plannedDurationSec: 2 };
const scene = { id: 'script', stage: 'script' };
const board = { id: 'board', stage: 'scene', parentId: scene.id, shotList: [plan] };
const previs = { id: 'previs', stage: 'previs', parentId: board.id, previsShots: { [plan.id]: record } };
const shot = { id: 'shot', stage: 'shot', parentId: previs.id, artifacts: { metadata: { planId: plan.id } } };
const nodes = { scene, board, previs, shot };
const project = { nodes };
const expected = { scene: board, planOwner: board, plan, previs, previsShot: record, shot };

it('resolves the same plan by shot, Scene, Previs and plan ID', () => {
  expect(resolvePlan(project, shot.id)).toEqual(expected);
  expect(planById(project, board.id, plan.id)).toEqual(expected);
  expect(planById(project, previs.id, plan.id)).toEqual(expected);
  expect(planById(project, board.id, 'missing')).toBeUndefined();
  expect(resolvePlan(project, scene.id)).toBeUndefined();
  expect(resolvePlan(project, previs.id)).toBeUndefined();
  expect(resolvePlan(project, board.id)).toEqual(expected);
});

it('prefers the parent Previs variant, and otherwise the chosen variant of the Scene\'s Previs', () => {
  const variant = { ...previs, id: 'variant', versionOfId: previs.id, previsShots: {} };
  const child = { ...shot, parentId: variant.id };
  expect(resolvePlan({ nodes: { ...nodes, variant, shot: child } }, shot.id)).toEqual({ ...expected, previs: variant, previsShot: undefined, shot: child });
  const both = { nodes: { ...nodes, variant }, variantChoices: { cut: { [previs.id]: variant.id } } };
  expect(activePrevis(both, board.id)).toBe(previs);
  expect(activePrevis({ ...both, activeWorkingCutId: 'cut' }, board.id)).toBe(variant);
  expect(activePrevis({ ...both, activeWorkingCutId: 'other' }, board.id)).toBe(previs);
  expect(planById({ ...both, activeWorkingCutId: 'cut' }, board.id, plan.id)?.previs).toBe(variant);
});

it('gives each Previs its own Shot for a plan', () => {
  const variant = { ...previs, id: 'variant', versionOfId: previs.id };
  const own = { ...shot, id: 'own', parentId: variant.id };
  const both = { nodes: { ...nodes, variant, own }, activeWorkingCutId: 'cut', variantChoices: { cut: { [previs.id]: variant.id } } };
  expect(planById(both, board.id, plan.id)?.shot).toBe(own);
  expect(planById(both, previs.id, plan.id)?.shot).toBe(shot);
  expect(resolvePlan(both, shot.id)?.previs).toBe(previs);
  expect(activeShot(withPrevis(both, previs), board.id, plan.id)).toBe(shot);
  expect(planShots(both, board.id, plan.id)).toEqual([shot, own]);
  delete (both.nodes as Record<string, unknown>).own;
  expect(activeShot(both, board.id, plan.id)).toBeUndefined();
  expect([...plansWithShots(both, board.id)]).toEqual([plan.id]);
});

it('branches valid coverage with independent artwork ', () => {
  const panels = addAngle([plan], plan, 'pov', 'alternate');
  const branch = mergeAndNormalizePlans([], panels, { branch: true });
  expect(branch).toEqual(panels);
  expect(branch[0].frame).not.toBe(plan.frame);
  expect(branch[0].frame).toEqual(plan.frame);
  expect(mergeAndNormalizePlans([], [panels[0]], { branch: true })[0].coverageGroupId).toBeUndefined();
  expect(() => mergeAndNormalizePlans([plan], [], { withShots: new Set([plan.id]) })).toThrow(expect.objectContaining({ statusCode: 409 }));
  expect(mergeAndNormalizePlans([plan], [], { branch: true })).toEqual([]);
});
