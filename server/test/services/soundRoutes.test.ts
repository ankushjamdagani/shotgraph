import Fastify from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { registerSoundRoutes } from '../../src/routes/soundRoutes.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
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

it('creates and reopens one Sound node connected to the exact Scene', async () => {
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
    const request = {
      method: 'POST' as const,
      url: `/api/projects/${project.id}/sound-nodes`,
      payload: { sceneNodeId: scene.id, revision: project.revision ?? 0 },
    };
    const created = await server.inject(request);
    expect(created.statusCode, created.body).toBe(200);
    const sound = created.json().node;
    expect(sound.audioSpec.sceneNodeId).toBe(scene.id);
    expect(Object.values(created.json().project.edges)).toContainEqual(expect.objectContaining({
      sourceNodeId: scene.id,
      targetNodeId: sound.id,
      type: 'audio_sync',
    }));

    const reopened = await server.inject(request);
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(reopened.json().node.id).toBe(sound.id);
    expect(reopened.json().project.revision).toBe(created.json().project.revision);

    const url = `${request.url}/${sound.id}`;
    const add = (payload: { cueId: string } | { title: string }) =>
      server.inject({ method: 'POST', url: `${url}/items`, payload });
    expect((await add({ cueId: 'title' })).statusCode).toBe(422);
    const first = await add({ cueId: 'slam' });
    expect(first.statusCode, first.body).toBe(200);
    const { itemId } = first.json();
    expect((await add({ cueId: 'slam' })).json().itemId).toBe(itemId);
    const second = await add({ title: 'Rain' });
    expect(second.json().project.nodes[sound.id].soundItems).toHaveLength(2);

    const imported = await server.inject({
      method: 'POST', url: `${url}/import?itemId=${itemId}`,
      payload: { revision: second.json().project.revision, base64: stereoWav(), mimeType: 'audio/wav' },
    });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json().take).toMatchObject({ channels: 2, sampleRate: 48000 });
    expect(imported.json().project.nodes[sound.id].soundItems[1].spec.takes).toEqual([]);
    const patch = (revision: number, trimStartSec: number | null) => server.inject({
      method: 'PATCH', url: `${url}?itemId=${itemId}`, payload: { revision, audioSpec: { trimStartSec } },
    });
    const trimmed = await patch(imported.json().project.revision, 0.01);
    expect(trimmed.statusCode, trimmed.body).toBe(200);
    const cleared = await patch(trimmed.json().project.revision, null);
    expect(cleared.statusCode, cleared.body).toBe(200);
    const saved = await ProjectService.loadProject(root, { trackOpened: false });
    expect(saved.nodes[sound.id].soundItems?.[0].spec.trimStartSec).toBeUndefined();
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
