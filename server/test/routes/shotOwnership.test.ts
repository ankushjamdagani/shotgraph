import { cameraOf } from '../helpers/cameras.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { activeShot } from '../../src/domain/activeChoices.js';
import { shotBundleGaps } from '../../src/domain/shotBundleReadiness.js';
import { applyGraphDeletion, previewGraphDeletion } from '../../src/services/graphDeletion.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';
import { shotGenerationBrief } from '../../src/services/shotGenerationBrief.js';
import { shotRehearsalState } from '../../src/services/shotRehearsalState.js';

function checkOwnership(saved: FilmProject, id: string) {
  validateProject(saved);
  const dangling = structuredClone(saved);
  dangling.nodes[id].parentId = 'node_scene_1';
  expect(() => validateProject(dangling)).toThrow(/belong to a Previs/);
  const duplicate = structuredClone(saved);
  duplicate.nodes.second = { ...duplicate.nodes.node_shot_01, id: 'second' };
  expect(() => validateProject(duplicate)).toThrow(/only one Shot/);
  const tree = structuredClone(saved);
  // A Scene its Script still owns cannot be deleted from the graph; orphan it first (its script scene removed).
  expect(previewGraphDeletion(tree, ['node_scene_1']).blocker).toMatch(/belongs to its Script/);
  const scene = tree.nodes.node_scene_1, script = tree.nodes[scene.parentId!];
  script.artifacts.scenes = script.artifacts.scenes!.filter(item => item.id !== scene.artifacts.scriptSceneId);
  delete scene.artifacts.scriptSceneId; scene.orphaned = true;
  applyGraphDeletion(tree, previewGraphDeletion(tree, ['node_scene_1']));
  expect(tree.nodes[id]).toBeUndefined();
  expect(tree.nodes.node_previs_1).toBeUndefined();
  validateProject(tree);
  expect(previewGraphDeletion(saved, ['node_scene_1']).nodes.map(node => node.id)).toContain(id);
  const removed = structuredClone(saved);
  applyGraphDeletion(removed, previewGraphDeletion(removed, [id]));
  expect(activeShot(removed, 'node_scene_1', 'turn')).toBeUndefined();
}

it('creates a Shot without a rehearsal in the active Previs, updates it from its own approval, and gives a variant its own', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shot-owner-'));
  vi.stubEnv('VERCEL', '1');
  const app = (await import('../../src/index.js')).default;
  try {
    const host = { host: 'localhost:3030' };
    const session = await app.inject({ url: '/api/session', headers: host });
    const headers = { ...host, 'x-studio-token': session.json().token };
    const project = await ProjectService.initProject(root, 'Ownership', { initGit: false, basePresetId: 'naturalist_doc' });
    const board = project.nodes.node_scene_1;
    const plan = { id: 'turn', label: 'Reverse', action: 'She turns.', duration: 3, lens: '50mm', notes: '' };
    board.shotList!.push(plan);
    await ProjectService.saveProject(project);
    const url = '/api/projects/' + project.id + '/nodes';
    const post = (payload: object, suffix = '') => app.inject({ method: 'POST', url: url + suffix, headers, payload });
    const create = { stage: 'shot', parentId: board.id };
    for (const input of [create, { ...create, planId: 'unknown' }]) {
      const invalid = await post(input);
      expect(invalid.statusCode).toBe(422);
      expect(invalid.json().error).toBe('Choose the shot plan this Shot realises.');
    }
    const direct = { ...create, planId: plan.id, id: 'direct' };
    const result = await post(direct);
    expect(result.statusCode, result.body).toBe(200);
    const id = result.json().node.id;
    expect((await post(direct)).json().node.id).toBe(id);
    const saved = await ProjectService.loadProject(root);
    const shot = saved.nodes[id];
    expect(shot).toMatchObject({ parentId: 'node_previs_1', title: plan.label, prompt: plan.action, plannedDurationSec: 3,
      artifacts: { metadata: { planId: plan.id } }, shotContextOverrides: { lensFocalLength: plan.lens } });
    expect(activeShot(saved, board.id, plan.id)?.id).toBe(id);
    expect(shot.sourceRehearsal).toBeUndefined();
    expect(shotRehearsalState(saved, shot)).toEqual({ kind: 'unrehearsed' });
    expect(shotGenerationBrief(saved, id)).toMatchObject({ plan: { id: plan.id }, story: { id: 'node_story_01' }, scene: { id: board.id }, rehearsal: undefined });
    expect(shotBundleGaps(saved, shot).map(gap => gap.code)).toContain('no_keyframe');
    const edge = Object.values(saved.edges!).find(item => item.targetNodeId === id)!;
    expect(edge).toMatchObject({ type: 'primary', sourceNodeId: 'node_previs_1', sourcePortId: 'out_story', targetPortId: 'in_story' });
    checkOwnership(saved, id);
    await expect(ProjectService.deleteVersionNode(saved, board.parentId!)).rejects.toMatchObject({ statusCode: 409 });
    expect((await post({}, '/' + board.id + '/storyboard-panels/turn/frames')).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: url + '/' + board.id, headers, payload: { storyboardPanels: [] } })).statusCode).toBe(400);
    expect((await post({ stage: 'storyboard', parentId: board.id })).statusCode).toBe(400);
    expect(() => validateProject({ ...saved, nodes: { ...saved.nodes, bad: { ...board, stage: 'storyboard' as never } } })).toThrow();
    expect((await app.inject({ method: 'PATCH', url: url + '/' + board.id, headers, payload: { shotList: [] } })).statusCode).toBe(409);
    const branch = await ProjectService.branchVersionNode(saved, board.id, 'B', '');
    expect(activeShot(saved, branch.id, plan.id)).toBeUndefined();
    const copy = await post({ ...direct, parentId: branch.id, id: 'copy' });
    expect(copy.statusCode, copy.body).toBe(200);
    const withoutCopy = await ProjectService.deleteVersionNode(await ProjectService.loadProject(root), 'copy');
    expect(activeShot(withoutCopy, branch.id, plan.id)).toBeUndefined();
    const pull = '/' + id + '/pull-rehearsal';
    // Another shot's approval in the same Previs cannot be pulled into this Shot.
    const other = saved.nodes.node_previs_1;
    const otherRehearsal = cameraOf(Object.values(other.previsShots!)[0]).approvedRehearsal!;
    expect((await post({ rehearsalId: otherRehearsal.id }, pull)).statusCode).toBe(409);
    // One Previs per Scene: asking for one returns the Scene's Previs with the plan added.
    const previsId = (await post({ parentId: board.id, planId: plan.id, stage: 'previs' })).json().node.id;
    expect(previsId).toBe(other.id);
    expect((await post({ stage: 'shot', parentId: previsId, planId: plan.id })).json().node.id).toBe(id);
    const approval = await post({}, '/' + previsId + '/shots/' + plan.id + '/approve');
    expect(approval.statusCode, approval.body).toBe(200);
    expect(approval.json().shotId).toBe(id);
    const ready: FilmProject = approval.json().project;
    const rehearsalId = cameraOf(ready.nodes[previsId].previsShots![plan.id]).approvedRehearsal!.id;
    expect(shotRehearsalState(ready, ready.nodes[id])).toEqual({ kind: 'update_available', rehearsalId });
    const adopted = await post({ rehearsalId }, pull);
    expect(adopted.statusCode, adopted.body).toBe(200);
    // A variant starts without Shots, and approving the same plan in it leaves this Shot alone.
    const variant = await ProjectService.branchVersionNode(await ProjectService.loadProject(root), previsId, 'B', '');
    const inVariant = (await post({}, '/' + variant.id + '/shots/' + plan.id + '/approve')).json();
    expect(inVariant.shotId).not.toBe(id);
    expect(inVariant.project.nodes[inVariant.shotId]).toMatchObject({ parentId: variant.id });
    expect(activeShot(inVariant.project, board.id, plan.id)?.id).toBe(id);
    const withoutVariant = structuredClone(inVariant.project) as FilmProject;
    applyGraphDeletion(withoutVariant, previewGraphDeletion(withoutVariant, [variant.id]));
    expect(withoutVariant.nodes[inVariant.shotId]).toBeUndefined();
    expect(activeShot(withoutVariant, board.id, plan.id)?.id).toBe(id);
    const updated = await ProjectService.loadProject(root);
    expect(updated.nodes[id]).toMatchObject({ parentId: previsId, sourceRehearsal: { id: rehearsalId } });
    expect(updated.edges![edge.id]).toMatchObject({ sourceNodeId: previsId, sourcePortId: 'out_story', targetNodeId: id });
    expect(shotRehearsalState(updated, updated.nodes[id])).toEqual({ kind: 'adopted', rehearsalId });
    cameraOf(updated.nodes[previsId].previsShots![plan.id]).plannedDurationSec = 6;
    expect(shotRehearsalState(updated, updated.nodes[id])).toEqual({ kind: 'outdated' });
  } finally {
    await app.close();
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  }
}, 30000);
