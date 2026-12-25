import Fastify from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { registerVoiceRoutes } from '../../src/routes/voiceRoutes.js';
import { ProjectService } from '../../src/services/projectService.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import {
  VoiceProviderRegistry,
  createDeterministicTestVoiceProvider,
} from '../../src/services/voiceProviders.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function setupServer() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-routes-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Voice Routes', {
    initGit: false,
    basePresetId: 'naturalist_doc',
  });
  const script = Object.values(project.nodes).find((n) => n.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    {
      id: 'sc_1',
      slugline: 'INT. LAB - DAY',
      objective: '',
      elements: [
        { id: 'act_1', kind: 'action', description: 'A door opens.' },
        { id: 'dlg_1', kind: 'dialogue', speaker: 'Mara', line: 'Anyone there?', channel: 'on_screen' },
      ],
    },
  ]).scenes;
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);

  const registry = new VoiceProviderRegistry([
    createDeterministicTestVoiceProvider({ id: 'gemini' }),
  ]);
  const voiceService = new VoiceGenerationService(registry);
  const app = Fastify();
  registerVoiceRoutes(app, {
    voiceService,
    resolveProjectRoot: async (id) =>
      id === project.id
        ? { projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) }
        : { projectRoot: '', project: null },
  });
  await app.ready();

  return { app, root, projectId: project.id, scriptId: script.id, voiceService };
}

describe('line voice routes', () => {
  it('generates, prefers, updates deliveryNote, deletes take with file cleanup, and enforces revision 409', async () => {
    const { app, root, projectId, scriptId, voiceService } = await setupServer();
    try {
      const rev = async () =>
        (await ProjectService.loadProject(root, { trackOpened: false })).revision ?? 0;

      // 409 on stale revision
      const conflict = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
        payload: { revision: 999 },
      });
      expect(conflict.statusCode).toBe(409);

      // Generate take 1
      const gen1 = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
        payload: { revision: await rev(), fresh: true },
      });
      expect(gen1.statusCode, gen1.body).toBe(200);
      await voiceService.waitForAllWorkers();

      // Generate take 2
      const gen2 = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
        payload: { revision: await rev(), fresh: true },
      });
      expect(gen2.statusCode, gen2.body).toBe(200);
      await voiceService.waitForAllWorkers();

      const afterGen = await ProjectService.loadProject(root, { trackOpened: false });
      const voice = (afterGen.nodes[scriptId].artifacts.scenes![0].elements[1] as any).voice;
      expect(voice.takes).toHaveLength(2);
      expect(voice.preferredTakeId).toBe(voice.takes[0].id);

      // PATCH preferredTakeId + deliveryNote
      const patched = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
        payload: {
          revision: await rev(),
          preferredTakeId: voice.takes[1].id,
          deliveryNote: 'Whispered',
        },
      });
      expect(patched.statusCode, patched.body).toBe(200);
      const patchedBeat = patched.json().node.artifacts.scenes[0].elements[1];
      expect(patchedBeat.voice.preferredTakeId).toBe(voice.takes[1].id);
      expect(patchedBeat.voice.deliveryNote).toBe('Whispered');

      // DELETE take 1 -> cleans up file
      const take1 = voice.takes[0];
      const del = await app.inject({
        method: 'DELETE',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice/takes/${take1.id}`,
        payload: { revision: await rev() },
      });
      expect(del.statusCode, del.body).toBe(200);
      expect(del.json().node.artifacts.scenes[0].elements[1].voice.takes).toHaveLength(1);
      await expect(fs.access(path.join(root, take1.audioUrl))).rejects.toThrow();

      // Rehearsal route still works
      const reh = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice/rehearsal`,
        payload: { scriptId, sceneId: 'sc_1', elementId: 'act_1' },
      });
      expect(reh.statusCode, reh.body).toBe(200);
      expect(reh.json().audioUrl).toMatch(/^assets\/voice\/rehearsal\/.+\.wav$/);
    } finally {
      await app.close();
    }
  });
  it('puts a new take in use only when asked', async () => {
    const { app, root, projectId, scriptId, voiceService } = await setupServer();
    try {
      const voice = async () => ((await ProjectService.loadProject(root, { trackOpened: false }))
        .nodes[scriptId].artifacts.scenes![0].elements[1] as any).voice;
      const make = async (extra: object) => {
        const { revision = 0 } = await ProjectService.loadProject(root, { trackOpened: false });
        const res = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
          payload: { revision, fresh: true, ...extra } });
        expect(res.statusCode, res.body).toBe(200);
        await voiceService.waitForAllWorkers();
      };
      await make({});
      await make({});
      expect((await voice()).preferredTakeId).toBe((await voice()).takes[0].id);
      await make({ prefer: true });
      expect((await voice()).preferredTakeId).toBe((await voice()).takes[2].id);
    } finally {
      await app.close();
    }
  });
});
