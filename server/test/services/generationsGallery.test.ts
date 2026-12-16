import { createShot } from '../../src/services/shotCreation.js';
import Fastify from 'fastify';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/fileSafety.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/fileSafety.js')>('../../src/services/fileSafety.js');
  return {
    ...actual,
    moveFilesToTrash: vi.fn(async (files: string[]) => Promise.all(files.map(async (file) => {
      await fs.rm(file, { recursive: true });
      return { file };
    }))),
  };
});

import { recordRating } from '../../src/observability/ratings.js';
import { moveFilesToTrash } from '../../src/services/fileSafety.js';
import { registerGenerationRoutes } from '../../src/routes/generationRoutes.js';
import { registerSoundRoutes } from '../../src/routes/soundRoutes.js';
import { registerVoiceRoutes } from '../../src/routes/voiceRoutes.js';
import { readLedger, recordGeneration } from '../../src/services/generationLedger.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService } from '../../src/services/projectService.js';
import { persistStoryboardFrame, updateShotPlanFrame } from '../../src/services/storyboardFrames.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import { VoiceProviderRegistry, createDeterministicTestVoiceProvider } from '../../src/services/voiceProviders.js';
import { persistAssetImage } from '../../src/services/imageMediaPipeline.js';
import type { StoryboardFrame } from '../../src/domain/storyboard.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const TRACE = (n: number) => n.toString(16).padStart(32, '0');
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });

async function createApp() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gallery-'));
  roots.push(root);
  const project = await ProjectService.initProject(root, 'Gallery', { initGit: false, basePresetId: 'naturalist_doc' });
  const scene = Object.values(project.nodes).find(node => node.stage === 'scene')!;
  const script = Object.values(project.nodes).find(node => node.stage === 'script')!;
  scene.artifacts.scriptSceneId = 'room';
  script.artifacts.scenes = bindScreenplayAssets(project, script, [{
    id: 'room', slugline: 'INT. ROOM - DAY', objective: '',
    elements: [{ id: 'line', kind: 'dialogue', speaker: 'Mara', line: 'Wait here.', channel: 'on_screen' }],
  }]).scenes;
  syncFixtureScriptScenes(project, script.id);
  scene.shotList!.unshift({ id: 'p1', action: 'Mara enters.', shotSize: 'MCU', lens: '50mm', movement: 'Static', notes: '' });
  await ProjectService.saveProject(project);

  const server = Fastify();
  const resolveProjectRoot = async () => ({ projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) });
  const voiceService = new VoiceGenerationService(new VoiceProviderRegistry([createDeterministicTestVoiceProvider({ id: 'gemini' })]));
  registerVoiceRoutes(server, { voiceService, resolveProjectRoot });
  registerSoundRoutes(server, { resolveProjectRoot });
  registerGenerationRoutes(server, { resolveProjectRoot });
  const base = `/api/projects/${project.id}`;
  const list = async () => {
    const response = await server.inject({ method: 'GET', url: `${base}/generations` });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().generations as Array<Record<string, any>>;
  };
  const revision = async () => (await ProjectService.loadProject(root, { trackOpened: false })).revision ?? 0;
  return { server, root, base, scene, script, voiceService, list, revision };
}

async function generateFrame(root: string, index: number) {
  const project = await ProjectService.loadProject(root, { trackOpened: false });
  const frame = await persistStoryboardFrame({
    projectRoot: root, nodeId: 'node_scene_1', planId: 'p1', source: 'generated', providerId: 'test-images',
    bytes: Buffer.concat([PNG_1X1, Buffer.from([index])]), traceId: TRACE(index + 1),
    existingFrames: project.nodes.node_scene_1!.shotList![0]!.frameTakes,
  });
  await updateShotPlanFrame(root, 'node_scene_1', 'p1', { frame });
  return frame;
}

describe('generations gallery', () => {
  it('keeps every storyboard frame, switches to an older one and trashes unused frames', async () => {
    const { server, root, base, list, revision } = await createApp();
    const frames: StoryboardFrame[] = [];
    for (let index = 0; index < 14; index += 1) frames.push(await generateFrame(root, index));
    const panel = () => ProjectService.loadProject(root, { trackOpened: false }).then(project => project.nodes.node_scene_1!.shotList![0]!);
    expect((await panel()).frameTakes).toHaveLength(14);
    expect((await readLedger(root)).filter(entry => entry.kind === 'frame')).toHaveLength(14);

    const rows = (await list()).filter(row => row.kind === 'frame');
    expect(rows).toHaveLength(14);
    const oldest = rows.find(row => row.path === frames[0]!.mediaUrl)!;
    const newest = rows.find(row => row.path === frames[13]!.mediaUrl)!;
    expect(newest).toMatchObject({ current: true, canUse: false, owner: { nodeId: 'node_scene_1', stage: 'scene' }, traceId: TRACE(14) });
    expect(newest.inUse).toEqual([expect.objectContaining({ nodeId: 'node_scene_1', soft: false })]);
    expect(oldest).toMatchObject({ current: false, canUse: true, inUse: [], rating: { output: { kind: 'frame', id: frames[0]!.id, traceId: TRACE(1) } } });

    await recordRating(await ProjectService.loadProject(root), { output: { kind: 'frame', id: frames[0]!.id, traceId: TRACE(1) }, value: 'up' });
    expect((await list()).find(row => row.id === oldest.id)!.rating.value).toBe('up');

    const stale = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: oldest.id, revision: (await revision()) - 1 } });
    expect(stale.statusCode).toBe(409);
    const used = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: oldest.id, revision: await revision() } });
    expect(used.statusCode, used.body).toBe(200);
    expect((await panel()).frame?.mediaUrl).toBe(frames[0]!.mediaUrl);

    const blocked = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [oldest.id, newest.id] } });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().blocked).toEqual([expect.objectContaining({ id: oldest.id, path: frames[0]!.mediaUrl })]);
    await expect(fs.access(path.join(root, frames[13]!.mediaUrl))).resolves.toBeUndefined();

    const deleted = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [newest.id] } });
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(deleted.json()).toMatchObject({ deleted: [newest.id], failed: [] });
    await expect(fs.access(path.join(root, frames[13]!.mediaUrl))).rejects.toThrow();
    expect((await panel()).frameTakes).toHaveLength(13);
    expect((await list()).some(row => row.id === newest.id)).toBe(false);
  });

  it('keeps each frame lineage ref through "Use this", including restore from the ledger and frames sharing one file', async () => {
    const { server, root, base, list, revision } = await createApp();
    const lineage = (n: number) => ({ snapshot: n.toString(16).padStart(64, '0'), capturedAt: `2026-12-0${n}T00:00:00.000Z` });
    const persist = async (promptHash: string, ref: ReturnType<typeof lineage>) => {
      const project = await ProjectService.loadProject(root, { trackOpened: false });
      const frame = await persistStoryboardFrame({
        projectRoot: root, nodeId: 'node_scene_1', planId: 'p1', source: 'generated', providerId: 'test-images', bytes: PNG_1X1,
        promptHash, traceId: TRACE(1), lineage: ref, existingFrames: project.nodes.node_scene_1!.shotList![0]!.frameTakes,
      });
      await updateShotPlanFrame(root, 'node_scene_1', 'p1', { frame });
      return frame;
    };
    const first = await persist('hash-a', lineage(1));
    const second = await persist('hash-b', lineage(2));
    expect(second.mediaUrl).toBe(first.mediaUrl);
    expect([first.lineage, second.lineage]).toEqual([lineage(1), lineage(2)]);
    const panel = async () => (await ProjectService.loadProject(root, { trackOpened: false })).nodes.node_scene_1!.shotList![0]!;
    const row = (await list()).find(item => item.kind === 'frame')!;

    // The ledger row points at the first frame: "Use this" picks that frame, not another take sharing its file.
    const used = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: row.id, revision: await revision() } });
    expect(used.statusCode, used.body).toBe(200);
    expect((await panel()).frame).toMatchObject({ id: first.id, lineage: lineage(1) });

    // With the takes gone, the frame is restored from the ledger and keeps its ref (strict schema accepts it).
    const project = await ProjectService.loadProject(root, { trackOpened: false });
    const target = project.nodes.node_scene_1!.shotList![0]!;
    target.frameTakes = [];
    delete target.frame;
    await ProjectService.saveProject(project);
    const restored = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: row.id, revision: await revision() } });
    expect(restored.statusCode, restored.body).toBe(200);
    expect((await panel()).frame).toMatchObject({ id: first.id, lineage: lineage(1) });
  });

  it('lists voice takes under the script, repoints the preferred take and only deletes takes nothing references', async () => {
    const { server, root, base, script, voiceService, list, revision } = await createApp();
    const before = (await server.inject({ method: 'GET', url: `${base}/storage` })).json().storage;
    const generate = async () => {
      const res = await server.inject({
        method: 'POST',
        url: `${base}/scripts/${script.id}/lines/line/voice`,
        payload: { revision: await revision(), fresh: true },
      });
      expect(res.statusCode, res.body).toBe(200);
      await voiceService.waitForAllWorkers();
      const loaded = await ProjectService.loadProject(root, { trackOpened: false });
      const beat = loaded.nodes[script.id].artifacts.scenes![0].elements[0] as any;
      return beat.voice.takes.at(-1);
    };
    const first = await generate();
    const second = await generate();

    const after = (await server.inject({ method: 'GET', url: `${base}/storage` })).json().storage;
    expect(after.generated.byKind.voiceTake).toBeGreaterThan(before.generated.byKind.voiceTake ?? 0);
    expect(after.total).toBeGreaterThan(before.total);

    let rows = (await list()).filter(row => row.kind === 'voiceTake');
    expect(rows.map(row => row.ref.takeId).sort()).toEqual([first.id, second.id].sort());
    const firstRow = rows.find(row => row.ref.takeId === first.id)!;
    const secondRow = rows.find(row => row.ref.takeId === second.id)!;
    expect(firstRow).toMatchObject({ current: true, owner: { nodeId: script.id }, ref: { scriptId: script.id, elementId: 'line' } });
    expect(secondRow).toMatchObject({ current: false, canUse: true });

    const used = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: secondRow.id, revision: await revision() } });
    expect(used.statusCode, used.body).toBe(200);
    expect(used.json().project.nodes[script.id].artifacts.scenes[0].elements[0].voice.preferredTakeId).toBe(second.id);

    // The take record still references the file, so the gallery refuses to delete it.
    const refused = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [firstRow.id] } });
    expect(refused.statusCode).toBe(409);
    const removed = await server.inject({
      method: 'DELETE',
      url: `${base}/scripts/${script.id}/lines/line/voice/takes/${first.id}`,
      payload: { revision: await revision() },
    });
    expect(removed.statusCode, removed.body).toBe(200);
    rows = await list();
    expect(rows.some(row => row.id === firstRow.id)).toBe(false);
    await expect(fs.access(path.join(root, first.audioUrl))).rejects.toThrow();
  });

  it('records sound takes and asset images, restores an older render with its signatures and lists unrecorded files', async () => {
    const { server, root, base, scene, list, revision } = await createApp();
    const created = await server.inject({ method: 'POST', url: `${base}/sound-nodes`, payload: { sceneNodeId: scene.id, revision: await revision() } });
    expect(created.statusCode, created.body).toBe(200);
    const sound = created.json().node;
    const item = await server.inject({ method: 'POST', url: `${base}/sound-nodes/${sound.id}/items`, payload: { title: 'Door' } });
    expect(item.statusCode, item.body).toBe(200);
    const foley = await server.inject({ method: 'POST', url: `${base}/sound-nodes/${sound.id}/generate?itemId=${item.json().itemId}`, payload: { prompt: 'Door slam', durationSec: 1, revision: await revision() } });
    expect(foley.statusCode, foley.body).toBe(200);
    expect((await readLedger(root)).find(entry => entry.kind === 'soundTake')).toMatchObject({ nodeId: sound.id, provider: 'earshot-foley', ref: { takeId: foley.json().take.id } });
    await persistAssetImage({ projectRoot: root, assetId: 'asset_1', variantId: 'var_1', bytes: PNG_1X1, source: 'generated', providerId: 'test-images' });
    expect((await readLedger(root)).find(entry => entry.kind === 'image')).toMatchObject({ ref: { assetId: 'asset_1', variantId: 'var_1' }, provider: 'test-images' });

    // Two renders of one node: the ledger keeps the older one's signature so "Use this" restores it exactly.
    const project = await ProjectService.loadProject(root);
    const node = project.nodes.node_scene_1!;
    await fs.mkdir(path.join(root, 'assets/motion'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/motion/old.mp4'), 'old');
    await fs.writeFile(path.join(root, 'assets/motion/new.mp4'), 'new');
    const older = await recordGeneration(root, { path: 'assets/motion/old.mp4', kind: 'motionRender', nodeId: node.id, restore: { renderSourceSignature: 'sig-old', durationSec: 2, video: { width: 10, height: 10 } } });
    await recordGeneration(root, { path: 'assets/motion/new.mp4', kind: 'motionRender', nodeId: node.id, restore: { renderSourceSignature: 'sig-new' } });
    node.artifacts = { ...node.artifacts, mediaUrl: 'assets/motion/new.mp4', metadata: { renderSourceSignature: 'sig-new' } };
    await ProjectService.saveProject(project);
    const used = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: older.id, revision: await revision() } });
    expect(used.statusCode, used.body).toBe(200);
    expect(used.json().project.nodes.node_scene_1.artifacts).toMatchObject({
      mediaUrl: 'assets/motion/old.mp4',
      metadata: { renderSourceSignature: 'sig-old', durationSec: 2, video: { width: 10, height: 10, mediaUrl: 'assets/motion/old.mp4' } },
    });

    await fs.mkdir(path.join(root, 'assets/exports'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/exports/legacy.mp4'), 'legacy');
    const unrecorded = (await list()).find(row => row.path === 'assets/exports/legacy.mp4')!;
    expect(unrecorded).toMatchObject({ id: 'unrecorded:assets/exports/legacy.mp4', kind: 'export', recorded: false, canUse: false, inUse: [] });
    const outside = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: ['unrecorded:.studio/project.json'] } });
    expect(outside.statusCode).toBe(400);
    const deleted = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [unrecorded.id] } });
    expect(deleted.statusCode, deleted.body).toBe(200);
    await expect(fs.access(path.join(root, 'assets/exports/legacy.mp4'))).rejects.toThrow();
  });

  it('reports files the Trash kept and leaves their ledger rows in place', async () => {
    const { server, root, base, list } = await createApp();
    await fs.mkdir(path.join(root, 'assets/exports'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/exports/a.mp4'), 'a');
    await fs.writeFile(path.join(root, 'assets/exports/b.mp4'), 'b');
    const a = await recordGeneration(root, { path: 'assets/exports/a.mp4', kind: 'export' });
    const b = await recordGeneration(root, { path: 'assets/exports/b.mp4', kind: 'export' });
    vi.mocked(moveFilesToTrash).mockImplementationOnce(async (files) => files.map((file) =>
      file.endsWith('b.mp4') ? { file, error: new Error('Finder refused') } : { file }));
    const partial = await server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [a.id, b.id] } });
    expect(partial.statusCode, partial.body).toBe(200);
    expect(partial.json()).toMatchObject({ deleted: [a.id], failed: [{ id: b.id, error: 'Finder refused' }] });
    expect((await readLedger(root)).map(entry => entry.id)).toEqual([b.id]);
    expect((await list()).some(row => row.id === b.id)).toBe(true);
  });
});

it('restores a Shot end take from the ledger as the working end only', async () => {
  const { server, root, base, list, revision } = await createApp();
  const project = await ProjectService.loadProject(root);
  const board = project.nodes.node_scene_1;
  const shot = createShot(project, board, board.shotList![0]);
  await ProjectService.saveProject(project);
  const frame = await persistStoryboardFrame({ projectRoot: root, nodeId: shot.id, planId: 'p1',
    source: 'imported', kind: 'keyframe', which: 'end', bytes: PNG_1X1 });
  const row = (await list()).find(item => item.path === frame.mediaUrl)!;
  expect(row).toMatchObject({ current: false, canUse: true, owner: { nodeId: shot.id } });
  const used = await server.inject({ method: 'POST', url: `${base}/generations/use`, payload: { id: row.id, revision: await revision() } });
  expect(used.statusCode, used.body).toBe(200);
  expect((await ProjectService.loadProject(root)).nodes[shot.id].keyframes).toEqual({ takes: [frame], selection: { endFrameId: frame.id } });
  expect((await list()).find(item => item.id === row.id)?.current).toBe(true);
  const remove = () => server.inject({ method: 'DELETE', url: `${base}/generations`, payload: { ids: [row.id] } });
  expect((await remove()).statusCode).toBe(409);
  await ProjectService.mutateProject(root, fresh => { fresh.nodes[shot.id].keyframes!.selection = {}; });
  expect((await remove()).statusCode).toBe(200);
  expect((await ProjectService.loadProject(root)).nodes[shot.id].keyframes!.takes).toEqual([]);
  await server.close();
});
