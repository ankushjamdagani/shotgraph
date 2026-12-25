import Fastify from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { registerSoundRoutes } from '../../src/routes/soundRoutes.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { MediaRunner } from '../../src/runners/mediaRunner.js';
import { ProjectService } from '../../src/services/projectService.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

function stereoWav() {
  const rate = 48000;
  const pcm = Buffer.alloc(rate * 4 / 10);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

it('lists Scene sounds from Script cues and by name, with takes and settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scene-sound-'));
  const server = Fastify();
  try {
    const project = await ProjectService.initProject(root, 'Scene Sound', { initGit: false, basePresetId: 'naturalist_doc' });
    const scene = Object.values(project.nodes).find((node) => node.stage === 'scene')!;
    const script = Object.values(project.nodes).find((node) => node.stage === 'script')!;
    scene.artifacts.scriptSceneId = 'room';
    script.artifacts.scenes = bindScreenplayAssets(project, script, [{
      id: 'room', slugline: 'INT. ROOM - DAY', objective: '',
      elements: [
        { id: 'slam', kind: 'cue', cueType: 'sound', description: 'Door slam' },
        { id: 'title', kind: 'cue', cueType: 'title', description: 'Opening title' },
      ],
    }]).scenes;
    syncFixtureScriptScenes(project, script.id);
    await ProjectService.saveProject(project);
    registerSoundRoutes(server, {
      resolveProjectRoot: async () => ({
        projectRoot: root,
        project: await ProjectService.loadProject(root, { trackOpened: false }),
      }),
    });
    const url = `/api/projects/${project.id}/nodes/${scene.id}/sound`;
    // Only a Scene owns sound items.
    const notScene = await server.inject({ method: 'POST', url: `/api/projects/${project.id}/nodes/${script.id}/sound/items`, payload: { title: 'Rain' } });
    expect(notScene.statusCode).toBe(404);
    const add = (payload: { cueId: string } | { title: string }) =>
      server.inject({ method: 'POST', url: `${url}/items`, payload });
    expect((await add({ cueId: 'title' })).statusCode).toBe(422);
    const first = await add({ cueId: 'slam' });
    expect(first.statusCode, first.body).toBe(200);
    const { itemId } = first.json();
    expect((await add({ cueId: 'slam' })).json().itemId).toBe(itemId);
    const second = await add({ title: 'Rain' });
    expect(second.json().project.nodes[scene.id].soundItems).toHaveLength(2);

    const imported = await server.inject({
      method: 'POST', url: `${url}/import?itemId=${itemId}`,
      payload: { revision: second.json().project.revision, base64: stereoWav(), mimeType: 'audio/wav' },
    });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json().take).toMatchObject({ channels: 2, sampleRate: 48000 });
    expect(imported.json().project.nodes[scene.id].soundItems[1].spec.takes).toEqual([]);
    let revision = imported.json().project.revision;
    const importAgain = async (extra: object) => {
      const res = await server.inject({ method: 'POST', url: `${url}/import?itemId=${itemId}`,
        payload: { revision, base64: stereoWav(), mimeType: 'audio/wav', ...extra } });
      expect(res.statusCode, res.body).toBe(200);
      ({ revision } = res.json().project);
      return { take: res.json().take, spec: res.json().project.nodes[scene.id].soundItems[0].spec };
    };
    expect((await importAgain({})).spec.selectedTakeId).toBe(imported.json().take.id);
    const chosen = await importAgain({ select: true });
    expect(chosen.spec.selectedTakeId).toBe(chosen.take.id);
    // Another take chosen while one is made stays in use.
    const other = imported.json().take.id;
    const synthesize = MediaRunner.synthesizeProceduralFoleyStem.bind(MediaRunner);
    const slow = vi.spyOn(MediaRunner, 'synthesizeProceduralFoleyStem').mockImplementation(async (...args) => {
      const picked = await server.inject({ method: 'PATCH', url: `${url}/settings`,
        payload: { revision, edits: [{ itemId, audioSpec: { selectedTakeId: other } }] } });
      expect(picked.statusCode, picked.body).toBe(200);
      return synthesize(...args);
    });
    const made = await server.inject({ method: 'POST', url: `${url}/generate?itemId=${itemId}`,
      payload: { revision, prompt: 'Door slam', durationSec: 1, select: true } });
    slow.mockRestore();
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json().project.nodes[scene.id].soundItems[0].spec.selectedTakeId).toBe(other);
    ({ revision } = made.json().project);
    expect((await server.inject({ method: 'POST', url: `${url}/import`, payload: { revision: revision, base64: stereoWav() } })).statusCode).toBe(400);
    const patch = (revision: number, trimStartSec: number | null) => server.inject({
      method: 'PATCH', url: `${url}/settings`, payload: { revision, edits: [{ itemId, audioSpec: { trimStartSec } }] },
    });
    const trimmed = await patch(revision, 0.01);
    expect(trimmed.statusCode, trimmed.body).toBe(200);
    const cleared = await patch(trimmed.json().project.revision, null);
    expect(cleared.statusCode, cleared.body).toBe(200);
    const saved = await ProjectService.loadProject(root, { trackOpened: false });
    expect(saved.nodes[scene.id].soundItems?.[0].spec.trimStartSec).toBeUndefined();
    expect(saved.nodes[scene.id].soundItems?.[0].spec.takes).toHaveLength(4);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
