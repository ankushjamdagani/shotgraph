import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { computeAssetSnapshots } from '../../src/services/assetStaleness.js';
import { buildProjectAsset, planCast, resolveNodeAssets } from '../../src/domain/assets.js';
import type { ShotPlan } from '../../src/domain/storyboard.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ScreenplayScene } from '../../src/domain/screenplay.js';
import { targetRuntimeSec } from '../../src/domain/creativeBrief.js';
import { ProjectService, type FilmProject, type VersionNode } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';
import { syncScriptScenes } from '../../src/services/scriptSceneSync.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;
let counter = 0;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'phase4c-script-scenes-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  expect(session.statusCode, session.body).toBe(200);
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** The sample project: one Script whose scenes each have a Scene node with previs and a shot. */
async function sampleProject(): Promise<FilmProject> {
  counter += 1;
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects/create',
    headers,
    payload: { name: `Sync ${counter}`, path: path.join(root, `sync-${counter}`), basePresetId: 'naturalist_doc', emptyDAG: false },
  });
  expect(res.statusCode, res.body).toBe(200);
  const body = res.json();
  return ProjectService.loadProject((body.project ?? body).projectRoot);
}

const SCRIPT_ID = 'node_scene_01_v1';

function scriptScenes(project: FilmProject): ScreenplayScene[] {
  return structuredClone(project.nodes[SCRIPT_ID].artifacts.scenes ?? []);
}

function sceneNodesOf(project: FilmProject, scriptId = SCRIPT_ID): VersionNode[] {
  return Object.values(project.nodes).filter((n) => n.stage === 'scene' && n.parentId === scriptId);
}

function nodeFor(project: FilmProject, scriptSceneId: string, scriptId = SCRIPT_ID): VersionNode {
  const node = sceneNodesOf(project, scriptId).find((n) => n.artifacts.scriptSceneId === scriptSceneId);
  expect(node, `Scene node for ${scriptSceneId}`).toBeDefined();
  return node!;
}

function newScene(id: string, slugline: string): ScreenplayScene {
  return {
    id,
    setting: 'INT',
    locationId: 'loc_sample',
    timeOfDay: 'NIGHT',
    slugline,
    objective: '',
    elements: [{ id: `act_${id}`, kind: 'action', description: `Action in ${slugline}` }],
  } as ScreenplayScene;
}

async function patchScript(project: FilmProject, scenes: ScreenplayScene[], removedScenes?: Record<string, 'delete' | 'keep'>) {
  return ProjectService.updateNode(
    project,
    SCRIPT_ID,
    { artifacts: { ...project.nodes[SCRIPT_ID].artifacts, scenes } },
    removedScenes ? { removedScenes } : undefined,
  );
}

describe('Phase 4c: Script scenes own Scene nodes 1:1', () => {
  it('binds every sample Script scene to exactly one Scene node', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    expect(scenes.length).toBeGreaterThan(1);
    for (const scene of scenes) nodeFor(project, scene.id);
    expect(sceneNodesOf(project)).toHaveLength(scenes.length);
    expect(() => validateProject(project)).not.toThrow();
  });

  it('creates a Scene node for a new Script scene with the canonical duration, and adopts it on later syncs', async () => {
    const project = await sampleProject();
    const scenes = [...scriptScenes(project), newScene('sc_new', 'ignored: derived from the location')];
    await patchScript(project, scenes);

    const created = nodeFor(project, 'sc_new');
    expect(created.title).toBe('INT. STUDIO SET - NIGHT');
    expect(created.plannedDurationSec).toBeCloseTo(targetRuntimeSec(project) / scenes.length);
    const production = project.scenes.find((s) => s.id === created.sceneId);
    expect(production).toMatchObject({ scriptId: SCRIPT_ID, order: scenes.length - 1, name: 'INT. STUDIO SET - NIGHT' });
    const script = project.nodes[SCRIPT_ID];
    expect(created.position!.x).toBeGreaterThan(script.position!.x);
    const others = Object.values(project.nodes).filter((n) => n.id !== created.id && n.position);
    expect(others.some((n) => n.position!.x === created.position!.x && n.position!.y === created.position!.y)).toBe(false);

    syncScriptScenes(project, SCRIPT_ID);
    expect(sceneNodesOf(project).filter((n) => n.artifacts.scriptSceneId === 'sc_new')).toHaveLength(1);
    expect(() => validateProject(project)).not.toThrow();
  });

  it('reorders ProductionScenes with the Script without recreating nodes', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const before = new Map(scenes.map((s) => [s.id, nodeFor(project, s.id).id]));
    const reversed = [...scenes].reverse();
    await patchScript(project, reversed);
    reversed.forEach((scene, index) => {
      const node = nodeFor(project, scene.id);
      expect(node.id).toBe(before.get(scene.id));
      expect(project.scenes.find((s) => s.id === node.sceneId)?.order).toBe(index);
    });
  });

  it('renames the Scene node and ProductionScene with the slugline', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    scenes[0] = { ...scenes[0], setting: 'EXT', timeOfDay: 'DAWN' };
    await patchScript(project, scenes);
    const node = nodeFor(project, scenes[0].id);
    expect(node.title).toBe('EXT. STUDIO SET - DAWN');
    expect(project.scenes.find((s) => s.id === node.sceneId)?.name).toBe('EXT. STUDIO SET - DAWN');
  });

  it('renames Scene nodes when their location asset is renamed', async () => {
    const project = await sampleProject();
    project.assets!.loc_sample.name = 'Boiler Room';
    await ProjectService.saveProject(project);
    const reloaded = await ProjectService.loadProject(project.projectRoot);
    for (const scene of scriptScenes(reloaded)) {
      const node = nodeFor(reloaded, scene.id);
      expect(node.title).toMatch(/BOILER ROOM/);
      expect(reloaded.scenes.find((s) => s.id === node.sceneId)?.name).toBe(node.title);
    }
  });

  it('marks only the edited scene and its previs and shots stale', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    scenes[0] = { ...scenes[0], objective: 'Find the key' };
    await patchScript(project, scenes);

    const edited = nodeFor(project, scenes[0].id);
    const reason = `Script changed: ${edited.title}`;
    expect(edited).toMatchObject({ isStale: true, staleReason: reason });
    const downstream = Object.values(project.nodes).filter(
      (n) => (n.stage === 'previs' || n.stage === 'shot') && n.sceneId === edited.sceneId,
    );
    expect(downstream.length).toBeGreaterThan(0);
    for (const n of downstream) expect(n).toMatchObject({ isStale: true, staleReason: reason });

    const untouched = nodeFor(project, scenes[1].id);
    expect(untouched.isStale).toBeFalsy();
    for (const n of Object.values(project.nodes)) {
      if ((n.stage === 'previs' || n.stage === 'shot') && n.sceneId === untouched.sceneId) expect(n.isStale).toBeFalsy();
    }
  });

  it('does not mark anything stale for voice-take-only changes', async () => {
    const project = await sampleProject();
    const location = project.assets!.loc_sample;
    project.assets!.char_mara = {
      ...structuredClone(location), id: 'char_mara', name: 'Mara', category: 'character',
      defaultVariantId: 'var_char_mara', variants: [{ ...structuredClone(location.variants[0]), id: 'var_char_mara' }],
    };
    const scenes = scriptScenes(project);
    scenes[0] = {
      ...scenes[0],
      elements: [
        ...scenes[0].elements,
        { id: 'dl_1', kind: 'dialogue', speaker: 'Mara', speakerId: 'char_mara', line: 'Hello.' } as never,
      ],
    };
    await patchScript(project, scenes);
    const node = nodeFor(project, scenes[0].id);
    node.isStale = false;
    delete node.staleReason;

    const withVoice = scriptScenes(project);
    const line = withVoice[0].elements.find((el) => el.id === 'dl_1') as Record<string, unknown>;
    line.voice = { takes: [], latestJobId: 'job_1' };
    await patchScript(project, withVoice);
    expect(nodeFor(project, scenes[0].id).isStale).toBeFalsy();
  });

  it('deletes an empty Scene node silently when its Script scene is removed', async () => {
    const project = await sampleProject();
    const original = scriptScenes(project);
    await patchScript(project, [...original, newScene('sc_tmp', 'INT. HALL - DAY')]);
    const tmp = nodeFor(project, 'sc_tmp');
    await patchScript(project, original);
    expect(project.nodes[tmp.id]).toBeUndefined();
    expect(project.scenes.some((s) => s.id === tmp.sceneId)).toBe(false);
  });

  it('requires a decision before removing a Scene with work, and saves nothing without one', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const removed = scenes[0];
    const sceneNode = nodeFor(project, removed.id);
    await expect(patchScript(project, scenes.slice(1))).rejects.toMatchObject({
      statusCode: 409,
      needsDecision: [expect.objectContaining({ scriptSceneId: removed.id, sceneNodeId: sceneNode.id, shotCount: 1, hasPrevis: true })],
    });
    const onDisk = await ProjectService.loadProject(project.projectRoot);
    expect(onDisk.nodes[SCRIPT_ID].artifacts.scenes).toHaveLength(scenes.length);
    expect(onDisk.nodes[sceneNode.id]).toBeDefined();
  });

  it('deletes the Scene subtree on "delete"', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const sceneNode = nodeFor(project, scenes[0].id);
    const subtree = Object.values(project.nodes).filter((n) => n.sceneId === sceneNode.sceneId).map((n) => n.id);
    expect(subtree.length).toBeGreaterThan(1);
    await patchScript(project, scenes.slice(1), { [scenes[0].id]: 'delete' });
    for (const id of subtree) expect(project.nodes[id]).toBeUndefined();
    expect(project.scenes.some((s) => s.id === sceneNode.sceneId)).toBe(false);
    expect(() => validateProject(project)).not.toThrow();
  });

  it('keeps the Scene as an orphan off the timeline on "keep"', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const sceneNode = nodeFor(project, scenes[0].id);
    await patchScript(project, scenes.slice(1), { [scenes[0].id]: 'keep' });
    const orphan = project.nodes[sceneNode.id];
    expect(orphan).toMatchObject({ orphaned: true, isStale: true, staleReason: 'Script scene deleted' });
    expect(orphan.artifacts.scriptSceneId).toBeUndefined();
    expect(project.scenes.some((s) => s.id === sceneNode.sceneId)).toBe(false);
    expect(() => validateProject(project)).not.toThrow();
    const reloaded = await ProjectService.loadProject(project.projectRoot);
    expect(reloaded.nodes[sceneNode.id].orphaned).toBe(true);
  });

  it('gives a Script variant its own fresh Scene nodes and leaves the original untouched', async () => {
    const project = await sampleProject();
    const originalNodes = sceneNodesOf(project).map((n) => n.id).sort();
    const variant = await ProjectService.branchVersionNode(project, SCRIPT_ID, '', '');
    const variantScenes = sceneNodesOf(project, variant.id);
    expect(variantScenes).toHaveLength(scriptScenes(project).length);
    for (const node of variantScenes) {
      expect(node.shotList).toEqual([]);
      // Only the Scene's own fresh Previs, with nothing set or rehearsed.
      expect(Object.values(project.nodes).filter((n) => n.parentId === node.id)).toEqual([
        expect.objectContaining({ stage: 'previs', previsShots: {} }),
      ]);
      expect(project.scenes.find((s) => s.id === node.sceneId)?.scriptId).toBe(variant.id);
    }
    expect(sceneNodesOf(project).map((n) => n.id).sort()).toEqual(originalNodes);
    expect(() => validateProject(project)).not.toThrow();
  });

  it('orders the film timeline by the active Script and drops a variant Script\'s scenes', async () => {
    const project = await sampleProject();
    const opened = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/film-timeline`, headers });
    expect(opened.statusCode, opened.body).toBe(200);
    const withVideo = await ProjectService.loadProject(project.projectRoot);
    const sceneOrder = (p: FilmProject) => {
      const doc = p.timelines[p.activeWorkingCutId!];
      const ids = doc.sequence.map((clip) => clip.sceneId).filter((id): id is string => Boolean(id));
      return ids.filter((id, index) => ids.indexOf(id) === index);
    };
    const scenes = scriptScenes(withVideo);
    const expected = (p: FilmProject, list: ScreenplayScene[]) => list.map((s) => nodeFor(p, s.id).sceneId);
    expect(sceneOrder(withVideo)).toEqual(expected(withVideo, scenes));

    const reversed = [...scenes].reverse();
    await patchScript(withVideo, reversed);
    const reordered = await ProjectService.loadProject(project.projectRoot);
    expect(sceneOrder(reordered)).toEqual(expected(reordered, reversed));

    const variant = await ProjectService.branchVersionNode(reordered, SCRIPT_ID, '', '');
    reordered.activeScriptId = variant.id;
    await ProjectService.saveProject(reordered);
    const switched = await ProjectService.loadProject(project.projectRoot);
    const variantSceneIds = new Set(sceneNodesOf(switched, variant.id).map((n) => n.sceneId));
    expect(sceneOrder(switched).length).toBeGreaterThan(0);
    expect(sceneOrder(switched).every((id) => variantSceneIds.has(id))).toBe(true);
  });

  it('asks before removing a Scene that has only staging work', async () => {
    const project = await sampleProject();
    const original = scriptScenes(project);
    await patchScript(project, [...original, newScene('sc_staged', 'x')]);
    nodeFor(project, 'sc_staged').artifacts.environment = { weather: 'Drizzle on wet asphalt', practicals: [] };
    await expect(patchScript(project, original)).rejects.toMatchObject({
      statusCode: 409, needsDecision: [expect.objectContaining({ scriptSceneId: 'sc_staged', shotCount: 0 })],
    });
  });

  it('asks once per script scene and totals the work of every Scene variant', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const sceneNode = nodeFor(project, scenes[0].id);
    const variant = await ProjectService.branchVersionNode(project, sceneNode.id, '', '');
    expect(variant.artifacts.scriptSceneId).toBe(scenes[0].id);
    expect(project.scenes.find((s) => s.id === variant.sceneId)?.order).toBe(project.scenes.find((s) => s.id === sceneNode.sceneId)?.order);
    await expect(patchScript(project, scenes.slice(1))).rejects.toMatchObject({
      needsDecision: [expect.objectContaining({ scriptSceneId: scenes[0].id, variantCount: 2, hasPrevis: true })],
    });
  });

  it('offers only "keep" when a removed Scene has a take with saved media', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const sceneNode = nodeFor(project, scenes[0].id);
    const take = Object.values(project.nodes).find((n) => n.stage === 'footage' && n.sceneId === sceneNode.sceneId)!;
    take.artifacts.mediaUrl = 'raw_footage/take.mp4';
    await expect(patchScript(project, scenes.slice(1), { [scenes[0].id]: 'delete' })).rejects.toMatchObject({
      statusCode: 409, needsDecision: [expect.objectContaining({ scriptSceneId: scenes[0].id, deleteBlocker: expect.stringContaining('saved media') })],
    });
    await patchScript(project, scenes.slice(1), { [scenes[0].id]: 'keep' });
    expect(project.nodes[sceneNode.id].orphaned).toBe(true);
  });

  it('allows removing every scene from a Script', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    await patchScript(project, [], Object.fromEntries(scenes.map((s) => [s.id, 'delete' as const])));
    expect(sceneNodesOf(project)).toHaveLength(0);
    expect((await ProjectService.loadProject(project.projectRoot)).nodes[SCRIPT_ID].artifacts.scenes).toEqual([]);
  });

  it('rejects duplicate screenplay scene ids', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    await expect(patchScript(project, [...scenes, { ...scenes[0] }])).rejects.toMatchObject({ statusCode: 400 });
  });

  it('ignores property order when comparing script scene content', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const reordered = scenes.map((scene) => Object.fromEntries(Object.entries(scene).reverse()) as ScreenplayScene);
    await patchScript(project, reordered);
    expect(sceneNodesOf(project).some((n) => n.isStale)).toBe(false);
  });

  it('removes an orphaned Scene\'s clips from the film timeline', async () => {
    const project = await sampleProject();
    await app.inject({ method: 'POST', url: `/api/projects/${project.id}/film-timeline`, headers });
    const opened = await ProjectService.loadProject(project.projectRoot);
    const scenes = scriptScenes(opened);
    const orphan = nodeFor(opened, scenes[0].id);
    const doc = () => opened.timelines[opened.activeWorkingCutId!];
    expect(doc().sequence.some((clip) => clip.sceneId === orphan.sceneId)).toBe(true);
    // An edited clip of that scene goes too: orphans are not in the film.
    doc().filmEdited = [...(doc().filmEdited ?? []), doc().sequence.find((clip) => clip.sceneId === orphan.sceneId)!.id];
    await patchScript(opened, scenes.slice(1), { [scenes[0].id]: 'keep' });
    const reloaded = await ProjectService.loadProject(project.projectRoot);
    expect(reloaded.timelines[reloaded.activeWorkingCutId!].sequence.some((clip) => clip.sceneId === orphan.sceneId)).toBe(false);
  });

  it('refuses to delete a Scene its Script still owns, but deletes an orphan', async () => {
    const project = await sampleProject();
    const scenes = scriptScenes(project);
    const [first, second] = [nodeFor(project, scenes[0].id), nodeFor(project, scenes[1].id)];
    const blocked = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/graph-deletion`, headers,
      payload: { nodeIds: [first.id], revision: (await ProjectService.loadProject(project.projectRoot)).revision ?? 0, action: 'preview' } });
    expect(blocked.statusCode, blocked.body).toBe(200);
    expect(blocked.json().impact.blocker).toMatch(/belongs to its Script/);
    await patchScript(project, scenes.filter((s) => s.id !== scenes[1].id), { [scenes[1].id]: 'keep' });
    const latest = await ProjectService.loadProject(project.projectRoot);
    const orphanPreview = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/graph-deletion`, headers,
      payload: { nodeIds: [second.id], revision: latest.revision ?? 0, action: 'preview' } });
    expect(orphanPreview.json().impact.blocker).toBeUndefined();
  });

  it('rejects a new Script that brings its own scenes', async () => {
    const project = await sampleProject();
    const res = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/nodes`, headers,
      payload: { stage: 'script', parentId: 'node_story_01', artifacts: { scenes: scriptScenes(project) } } });
    expect(res.statusCode, res.body).toBe(400);
  });

  it('rejects Scene nodes that are unbound or share a script scene', async () => {
    const project = await sampleProject();
    const [first, second] = sceneNodesOf(project);
    const extra = (artifacts: Record<string, unknown>) => {
      const copy = structuredClone(project);
      copy.nodes.extra_scene = { ...structuredClone(second), id: 'extra_scene', sceneId: undefined, artifacts };
      return copy;
    };
    expect(() => validateProject(extra({ scriptSceneId: first.artifacts.scriptSceneId }))).toThrow(/share a scriptSceneId/);
    expect(() => validateProject(extra({}))).toThrow(/must reference a scene in that Script/);
    const uncovered = structuredClone(project);
    uncovered.nodes[first.id].orphaned = true;
    delete uncovered.nodes[first.id].artifacts.scriptSceneId;
    expect(() => validateProject(uncovered)).toThrow(/Every Script scene has a Scene node/);
  });

  it('rejects manual Scene creation and rebinding over HTTP, and returns needsDecision on Script PATCH', async () => {
    const project = await sampleProject();
    const [first, second] = sceneNodesOf(project);

    const create = await app.inject({
      method: 'POST', url: `/api/projects/${project.id}/nodes`, headers,
      payload: { stage: 'scene', parentId: SCRIPT_ID, projectId: project.id },
    });
    expect(create.statusCode, create.body).toBe(400);

    const rebind = await app.inject({
      method: 'PATCH', url: `/api/projects/${project.id}/nodes/${first.id}`, headers,
      payload: { artifacts: { ...first.artifacts, scriptSceneId: second.artifacts.scriptSceneId } },
    });
    expect(rebind.statusCode, rebind.body).toBe(400);

    const scenes = scriptScenes(project);
    const removal = await app.inject({
      method: 'PATCH', url: `/api/projects/${project.id}/nodes/${SCRIPT_ID}`, headers,
      payload: { artifacts: { ...project.nodes[SCRIPT_ID].artifacts, scenes: scenes.slice(1) } },
    });
    expect(removal.statusCode, removal.body).toBe(409);
    expect(removal.json()).toMatchObject({
      error: 'Scene decision required',
      needsDecision: [expect.objectContaining({ scriptSceneId: scenes[0].id, sceneNodeId: first.id })],
    });

    const decided = await app.inject({
      method: 'PATCH', url: `/api/projects/${project.id}/nodes/${SCRIPT_ID}`, headers,
      payload: { artifacts: { ...project.nodes[SCRIPT_ID].artifacts, scenes: scenes.slice(1) }, removedScenes: { [scenes[0].id]: 'keep' } },
    });
    expect(decided.statusCode, decided.body).toBe(200);
    expect(decided.json().project.nodes[first.id].orphaned).toBe(true);
  });
});

it('a scene kept after its Script scene is deleted keeps who and where it had', async () => {
  const project = await sampleProject();
  const removed = scriptScenes(project)[0];
  const mara = buildProjectAsset({ id: 'c_mara', name: 'Mara' }), tom = buildProjectAsset({ id: 'c_tom', name: 'Tom' });
  Object.assign(project.assets ??= {}, { c_mara: mara, c_tom: tom });
  await patchScript(project, scriptScenes(project).map((scene, i) => i ? scene : { ...scene, elements: [
    { id: 'n1', kind: 'action', description: 'Mara waits. Tom leaves.' }] } as ScreenplayScene));
  const node = nodeFor(project, removed.id);
  node.excludedAssetIds = ['c_tom'];
  node.shotList = [...(node.shotList ?? []), { id: 'p1', action: 'Rain.', notes: '', duration: 2, subjectAssetIds: [] } as unknown as ShotPlan];
  expect(resolveNodeAssets(project, node.id).map(entry => entry.asset.id)).toContain('c_mara');

  await patchScript(project, scriptScenes(project).slice(1), { [removed.id]: 'keep' });
  const kept = project.nodes[node.id];
  const cast = resolveNodeAssets(project, kept.id).map(entry => entry.asset.id);
  expect(kept.orphaned).toBe(true);
  expect(cast).toContain('c_mara');
  expect(cast).not.toContain('c_tom');
  expect(planCast(project, kept, kept.shotList!.at(-1)!).map(entry => entry.asset.id)).toEqual([removed.locationId]);
  expect(() => validateProject(project)).not.toThrow();
});

describe('a take goes stale when who is in its scene changes', () => {
  async function withTake() {
    const project = await sampleProject();
    const scene = nodeFor(project, scriptScenes(project)[0].id);
    project.nodes.take_cast = {
      id: 'take_cast', stage: 'footage', parentId: scene.id, sceneId: scene.sceneId, title: 'Take', prompt: '', modelEngine: 'external', versionLabel: 'v1',
      artifacts: {}, metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'ready' }, position: { x: 0, y: 0 },
    } as VersionNode;
    const record = () => {
      Object.assign(project.nodes.take_cast, { isStale: false, staleReason: undefined, inputAssetSnapshots: computeAssetSnapshots(resolveNodeAssets(project, 'take_cast')) });
    };
    (project.assets ??= {}).c_tom = buildProjectAsset({ id: 'c_tom', name: 'Tom' });
    record();
    return { project, scene, record };
  }

  it('through a script line, continuity, and an asset that takes or shares a name', async () => {
    const { project, scene, record } = await withTake();
    await patchScript(project, scriptScenes(project).map((item, i) => i ? item : { ...item,
      elements: [...item.elements, { id: 'n1', kind: 'action', description: 'Tom enters with Zelda.' }] } as ScreenplayScene));
    expect(project.nodes.take_cast.isStale).toBe(true);

    record();
    await ProjectService.updateNode(project, scene.id, { artifacts: { ...project.nodes[scene.id].artifacts, continuity: { enteringState: 'Calm.', exitingState: '' } } });
    expect(project.nodes.take_cast.isStale).toBe(false);

    const create = async (name: string) => {
      const res = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/assets`, headers, payload: { name } });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().project as FilmProject;
    };
    expect((await create('Zelda')).nodes.take_cast.isStale).toBe(true);

    Object.assign(project, await ProjectService.loadProject(project.projectRoot));
    record();
    await ProjectService.saveProject(project);
    // Two people called Tom: the line links to neither.
    expect((await create('Tom')).nodes.take_cast.isStale).toBe(true);
  });
});
