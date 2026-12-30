import { cameraOf } from './helpers/cameras.js';
import { applyChanges, withItemIds } from '../src/domain/shotSet.js';
import { expect, it } from 'vitest';
import { cutIssues, screenFactsForPanel } from '../src/domain/cutContinuity.js';
import { currentApprovedRehearsal } from '../src/domain/shotRehearsal.js';
import { normalizeGeneratedPrevis, previsLayoutSchema, sceneStageSchema, type PrevisLayout, type PrevisObject } from '../src/services/previsLayout.js';
import { shotProject } from './helpers/shotProject.js';

const a: PrevisObject = { name: 'Mara', kind: 'actor', shape: 'box', color: '#abcdef', size: [1, 2, 1],
  position: [0, 1, 0], marks: [{ label: 'Entry', position: [-1, 1, 0] }], lookAt: 'Jo' };
const b: PrevisObject = { ...a, name: 'Jo', position: [2, 1, 0], marks: undefined, lookAt: undefined };
const stage: PrevisLayout = { objects: [a, b], axis: { a: a.name, b: b.name } };
const camera = { subjects: ['Mara'], side: 'front', angle: 'eye' } as const;

it('resolves gaze from the first pose on generated and edited layouts and respects authored facing', () => {
  for (const parse of [normalizeGeneratedPrevis, (raw: unknown) => previsLayoutSchema.parse(raw)]) {
    expect(parse(stage).objects[0].facingDeg).toBe(90);
    expect(parse({ objects: [{ ...a, facingDeg: 0 }, b] }).objects[0].facingDeg).toBe(0);
    expect(parse({ objects: [a, { ...b, motion: [{ at: 0, position: [0, 1, -1] }, { at: 1, position: b.position }] }] }).objects[0].facingDeg).toBe(180);
  }
});

it('rejects invalid links, paths, degenerate ground axes and shot-only fields', () => {
  for (const lookAt of ['Mara', 'unknown']) expect(previsLayoutSchema.safeParse({ objects: [{ ...a, lookAt }, b] }).success).toBe(false);
  for (const patch of [{ path: [a.position] }, { endPosition: b.position }, { motion: [{ at: 0, position: a.position }, { at: 1, position: b.position }] }]) {
    expect(sceneStageSchema.safeParse({ objects: [{ ...a, ...patch }, b] }).success).toBe(false);
  }
  for (const axis of [{ a: 'Jo', b: 'Jo' }, { a: 'Mara', b: 'missing' }]) expect(sceneStageSchema.safeParse({ ...stage, axis }).success).toBe(false);
  expect(sceneStageSchema.safeParse({ ...stage, camera }).success).toBe(false);
  for (const kind of ['wall', 'building', 'road'] as const) expect(sceneStageSchema.safeParse({ objects: [{ ...a, lookAt: undefined, kind }] }).success).toBe(false);
  for (const x of [0.49, 0.5]) expect(sceneStageSchema.safeParse({ ...stage, objects: [a, { ...b, position: [x, 9, 0] }] }).success).toBe(x === 0.5);
});

it('invalidates inherited approvals for axis, marks and gaze edits', () => {
  const project = shotProject();
  const node = project.nodes.previs_1;
  const shot = cameraOf(node.previsShots!.panel_1);
  const approved = shot.approvedRehearsal!;
  shot.camera = approved.camera;
  approved.context = undefined;
  approved.referenceUrl = project.nodes.board_1.shotList![0].frame?.mediaUrl;
  shot.changes = approved.ownChanges = undefined;
  approved.blocking = applyChanges(withItemIds(stage));
  node.previsBlocking = structuredClone(stage);
  expect(currentApprovedRehearsal(project, node, 'panel_1')).toBe(approved);
  for (const change of [{ axis: undefined }, { objects: [{ ...a, marks: [] }, b] }, { objects: [{ ...a, lookAt: undefined }, b] }]) {
    node.previsBlocking = { ...stage, ...change };
    expect(currentApprovedRehearsal(project, node, 'panel_1')).toBeUndefined();
  }
});

it('uses outgoing and incoming cameras and treats rigs, overheads, unmeasured and near-line views as neutral', () => {
  const panel = { id: 'a', action: '', notes: '' };
  const measure = (z: number, patch = {}) => screenFactsForPanel(panel, {
    id: 'r', aspectRatio: '16:9', durationSec: 2, fps: 24, detailLevel: 'look', camera: {},
    blocking: { objects: [a, b], camera: { ...camera, subjects: ['Mara'], ...patch } },
  }, undefined, () => [1, -1].map((sign, timeSec) => ({ position: [0, 2, sign * z], target: [0, 1, 0], timeSec, fov: 45 })), stage);
  const issues = (incoming: ReturnType<typeof measure>['incoming']) =>
    cutIssues([measure(1).outgoing, { ...incoming, planId: 'b' }], [panel, { ...panel, id: 'b' }]).filter(issue => issue.kind === 'axis');
  expect(issues(measure(1).incoming)[0].message).toBe('the camera crosses the line between Mara and Jo.');
  for (const other of [measure(-1), measure(0.2), measure(1, { angle: 'overhead' }), measure(1, { mount: 'pov' }), screenFactsForPanel(panel)]) {
    expect(issues(other.incoming)).toEqual([]);
  }
});

it('flags axis edits only when the shot inherits the axis', async () => {
  const { resolveRehearsalContext } = await import('../src/services/rehearsalContext.js');
  const project = shotProject();
  const node = project.nodes.previs_1;
  const board = project.nodes.board_1;
  node.previsBlocking = structuredClone(stage);
  const shot = cameraOf(node.previsShots!.panel_1);
  const approved = shot.approvedRehearsal!;
  shot.camera = approved.camera;
  approved.context = resolveRehearsalContext(project, board, board.shotList![0], '16:9', node);
  shot.changes = approved.ownChanges = undefined;
  approved.blocking = applyChanges(withItemIds(stage));
  expect(currentApprovedRehearsal(project, node, 'panel_1')).toBe(approved);
  node.previsBlocking!.axis = undefined;
  expect(currentApprovedRehearsal(project, node, 'panel_1')).toBeUndefined();
});
