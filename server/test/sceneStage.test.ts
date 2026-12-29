import { cameraOf, oneCamera } from './helpers/cameras.js';
import { shotChanges, applyChanges, withItemIds } from '../src/domain/shotSet.js';
import { expect, it, vi } from 'vitest';
import { cutIssues, screenFactsForPanel } from '../src/domain/cutContinuity.js';
import { currentApprovedRehearsal } from '../src/domain/shotRehearsal.js';
import { generatePrevisLayout, seedGeneratedShot, stageSeeds } from '../src/services/previsBatch.js';
import { normalizeGeneratedPrevis, previsLayoutSchema, sceneStageSchema, type PrevisLayout, type PrevisObject } from '../src/services/previsLayout.js';
import { runModelJson } from '../src/runners/modelRunner.js';
import { shotProject } from './helpers/shotProject.js';

vi.mock('../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));
vi.mock('../src/observability/draftLineage.js', () => ({
  generateDraftWithLineage: async (_cache: unknown, options: { generate: () => Promise<unknown> }) => ({ value: await options.generate() }),
}));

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
  for (const x of [0.49, 0.5]) expect(sceneStageSchema.safeParse({ ...stage, objects: [a, { ...b, position: [x, 9, 0] }] }).success).toBe(x === 0.5);
});

it('starts at entry once, carries the latest end through motion, and overrides only shot subjects', () => {
  expect(stageSeeds(stage, undefined, [])[0].position).toEqual([-1, 1, 0]);
  const previous: PrevisObject[] = [{ ...a, endPosition: [4, 1, 0] }];
  expect(stageSeeds(stage, undefined, previous)[0].position).toEqual([4, 1, 0]);
  previous[0].motion = [{ at: 0, position: a.position }, { at: 1, position: [6, 1, 0] }];
  const seeds = stageSeeds(stage, { objects: [{ ...b, position: [8, 1, 0] }] }, previous);
  const layout = normalizeGeneratedPrevis(seedGeneratedShot({ objects: [{ ...previous[0], lookAt: undefined }, b] }, seeds, previous));
  expect(layout.objects[0]).toMatchObject({ lookAt: 'Jo', position: [6, 1, 0] });
  expect(layout.objects[0].motion![0].position).toEqual([6, 1, 0]);
  expect(layout.objects[1].position).toEqual([8, 1, 0]);
});

it('suggests a draft from scene and script context without writing the node', async () => {
  const project = shotProject();
  project.nodes.scene_1 = { ...project.nodes.board_1, stage: 'scene', id: 'scene_1', modelEngine: 'codex-cli',
    prompt: 'At the lamp', parentId: 'script', artifacts: { scriptSceneId: 's' } };
  project.nodes.script = { ...project.nodes.board_1, artifacts: { scenes: [{ id: 's', elements: [{ kind: 'action', description: 'Enter quietly' }] }] } } as never;
  vi.mocked(runModelJson).mockResolvedValueOnce(stage);
  project.nodes.previs_1.parentId = 'scene_1';
  project.nodes.previs_1.modelEngine = 'codex-cli';
  const before = structuredClone(project);
  const draft = await generatePrevisLayout({ project, projectRoot: project.projectRoot, nodeId: 'previs_1', generationCache: {} as never });
  expect(draft.layout.axis).toEqual(stage.axis);
  expect(vi.mocked(runModelJson).mock.calls[0][0]).toContain('Enter quietly');
  expect(vi.mocked(runModelJson).mock.calls[0][0]).toContain('At the lamp');
  expect(project).toEqual(before);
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

it('includes stage links in the shot prompt, retains an offscreen target and ignores future panels', async () => {
  const project = shotProject();
  const node = project.nodes.previs_1;
  node.modelEngine = 'codex-cli';
  cameraOf(node.previsShots!.panel_1).changes = undefined;
  node.previsBlocking = stage;
  const board = project.nodes.board_1;
  board.shotList!.push({ id: 'next', action: '', notes: '' });
  node.previsShots!.next = oneCamera({ changes: shotChanges(stage, { objects: [{ ...a, position: [99, 1, 0] }] }) });
  vi.mocked(runModelJson).mockResolvedValueOnce({ objects: [{ ...a, lookAt: undefined, marks: undefined }], camera });
  const draft = await generatePrevisLayout({ project, projectRoot: project.projectRoot, nodeId: node.id, planId: 'panel_1', generationCache: {} as never });
  const prompt = vi.mocked(runModelJson).mock.calls.at(-1)![0];
  const input = JSON.parse(prompt.split('\n').at(-1)!);
  expect(input.scene.axis).toEqual(stage.axis);
  expect(input.sceneMarks[0]).toMatchObject({ marks: a.marks, lookAt: 'Jo', position: [-1, 1, 0] });
  expect(draft.layout.objects[0]).toMatchObject({ lookAt: 'Jo', position: [-1, 1, 0], facingDeg: 90 });
  expect(draft.layout.objects[1].name).toBe('Jo');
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
