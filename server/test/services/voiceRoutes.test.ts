import Fastify from 'fastify';
import { isCurrentLineTake } from '../../src/domain/voiceContracts.js';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
} from '../../src/domain/voice.js';
import { registerVoiceRoutes } from '../../src/routes/voiceRoutes.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService } from '../../src/services/projectService.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import {
  VoiceProviderRegistry,
  createDeterministicTestVoiceProvider,
} from '../../src/services/voiceProviders.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createTestApp() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-routes-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'API Integration Test', { initGit: false, basePresetId: 'naturalist_doc' });
  const scriptId = Object.values(project.nodes).find((n) => n.stage === 'script')!.id;
  project.nodes[scriptId].prompt = 'Welcome to the future. Keep watching.';
  await ProjectService.saveProject(project);

  const registry = new VoiceProviderRegistry([
    createDeterministicTestVoiceProvider({ id: 'gemini' }),
  ]);
  const voiceService = new VoiceGenerationService(registry);

  const server = Fastify();
  registerVoiceRoutes(server, {
    voiceService,
    resolveProjectRoot: async (projectId) => {
      if (projectId !== project.id) return { projectRoot: '', project: null };
      return { projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) };
    },
  });

  return { server, root, projectId: project.id, scriptId };
}

describe('Canonical Voice API routes (T06)', () => {
  it('syncs the exact screenplay scene and rejects a missing binding without replacing dialogue', async () => {
    const { server, root, projectId, scriptId } = await createTestApp();
    try {
      const project = await ProjectService.loadProject(root);
      const scene = Object.values(project.nodes).find((node) => node.stage === 'scene')!;
      scene.artifacts.scriptSceneId = 'second';
      project.nodes[scriptId].artifacts.scenes = bindScreenplayAssets(project, project.nodes[scriptId], [
        {
          id: 'first', slugline: 'INT. HALL - DAY', objective: '',
          elements: [{ id: 'line', kind: 'dialogue', speaker: 'Wrong speaker', line: 'Wrong scene', channel: 'on_screen' }],
        },
        {
          id: 'second', slugline: 'INT. ROOM - DAY', objective: '',
          elements: [
            { id: 'line', kind: 'dialogue', speaker: 'Mara', line: 'Wait here.', delivery: 'Quietly', channel: 'on_screen' },
            { id: 'pause', kind: 'silence', beatNote: 'They listen.' },
            { id: 'action', kind: 'action', description: 'Mara listens.' },
          ],
        },
      ]).scenes;
      await ProjectService.saveProject(project);

      const opened = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/scene`,
        payload: { sceneNodeId: scene.id },
      });
      expect(opened.statusCode, opened.body).toBe(200);
      const voice = opened.json().node;
      expect(voice.voiceController.lines).toMatchObject([
        { kind: 'dialogue', elementId: 'line', characterName: 'Mara', text: 'Wait here.', parenthetical: 'Quietly' },
        { kind: 'silence', elementId: 'pause', pauseSec: 1.5 },
      ]);

      const rehearse = () => server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice/rehearsal`,
        payload: { scriptId, sceneId: 'second', elementId: 'action' },
      });
      const audition = await rehearse();
      expect(audition.statusCode, audition.body).toBe(200);
      expect(audition.json().audioUrl).toMatch(/^assets\/voice\/rehearsal\//);
      expect((await rehearse()).json()).toEqual(audition.json());
      expect((await ProjectService.loadProject(root)).nodes[voice.id].voiceController?.lines?.[0].takes).toEqual([]);

      const lineId = voice.voiceController.lines[0].id;
      const generate = () => server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voice.id}/lines/${lineId}/generate`,
      });
      const first = await generate();
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json().take.settingsSnapshot.directionText).toBe('Quietly');
      const second = await generate();
      expect(second.statusCode, second.body).toBe(200);
      expect(second.json().node.voiceController.lines[0].selectedTakeId).toBe(first.json().take.id);
      const edited = await ProjectService.loadProject(root);
      const element = edited.nodes[scriptId].artifacts.scenes?.[1].elements[0];
      if (element?.kind !== 'dialogue') throw new Error('Dialogue fixture missing.');
      element.line = 'Wait outside.';
      await ProjectService.saveProject(edited);
      const updated = edited.nodes[voice.id].voiceController!.lines![0];
      expect(updated).toMatchObject({ id: lineId, text: 'Wait outside.' });
      expect(updated.takes).toHaveLength(2);
      expect(isCurrentLineTake(updated, first.json().take.settingsSnapshot)).toBe(false);

      const latest = await ProjectService.loadProject(root);
      latest.nodes[scene.id].artifacts.scriptSceneId = 'deleted';
      await ProjectService.saveProject(latest);
      const sync = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voice.id}/sync-lines`,
      });
      expect(sync.statusCode).toBe(422);
      const after = await ProjectService.loadProject(root);
      expect(after.nodes[voice.id].voiceController?.lines).toEqual(edited.nodes[voice.id].voiceController?.lines);
    } finally {
      await server.close();
    }
  });

  it('supports provider catalog, create/reopen, patch, async generation, selection, and rejects legacy/invalid requests', async () => {
    const { server, projectId, scriptId } = await createTestApp();
    try {
      // Legacy endpoints must not exist
      expect((await server.inject({ method: 'GET', url: '/api/voice/presets' })).statusCode).toBe(404);
      expect(
        (await server.inject({ method: 'POST', url: `/api/projects/${projectId}/nodes/${scriptId}/synthesize-voice` }))
          .statusCode,
      ).toBe(404);

      // Provider catalog & voices
      const providersRes = await server.inject({ method: 'GET', url: '/api/voice/providers' });
      expect(providersRes.statusCode).toBe(200);
      const providersJson = providersRes.json();
      expect(providersJson.providers[0].id).toBe('gemini');
      expect(providersJson.providers[0].availability.status).toBe('ready');

      const voicesRes = await server.inject({
        method: 'GET',
        url: '/api/voice/providers/gemini/voices?modelId=test-tts-v1',
      });
      expect(voicesRes.statusCode).toBe(200);
      expect(voicesRes.json().voices.some((v: any) => v.id === 'Kore')).toBe(true);

      const badVoices = await server.inject({
        method: 'GET',
        url: '/api/voice/providers/unknown/voices',
      });
      expect(badVoices.statusCode).toBe(400);

      // Create/open Voice node idempotently from Script
      const create1 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes`,
        payload: { revision: 1, scriptNodeId: scriptId },
      });
      expect(create1.statusCode).toBe(200);
      const created1 = create1.json();
      expect(created1.created).toBe(true);
      expect(created1.node.type).toBe(VOICE_CONTROLLER_NODE_TYPE);
      const voiceId = created1.node.id;

      const reopen = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes`,
        payload: { revision: created1.project.revision, scriptNodeId: scriptId },
      });
      expect(reopen.statusCode).toBe(200);
      expect(reopen.json().created).toBe(false);
      expect(reopen.json().node.id).toBe(voiceId);

      // Stale revision rejected with 409
      const stalePatch = await server.inject({
        method: 'PATCH',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}`,
        payload: { revision: 0, title: 'Stale' },
      });
      expect(stalePatch.statusCode).toBe(409);

      // Update settings
      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}`,
        payload: {
          revision: created1.project.revision,
          settings: {
            providerId: 'gemini',
            modelId: 'test-tts-v1',
            voiceId: 'Zephyr',
            language: 'en-US',
            deliveryPreset: 'warm',
            directionText: 'Measured.',
          },
        },
      });
      expect(patchRes.statusCode).toBe(200);
      const patched = patchRes.json();
      expect(patched.node.voiceController.settings.voiceId).toBe('Zephyr');

      // Unsupported model rejected
      const badSettings = await server.inject({
        method: 'PATCH',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}`,
        payload: {
          revision: patched.project.revision,
          settings: {
            providerId: 'gemini',
            modelId: 'nonexistent-model',
            voiceId: 'Zephyr',
            language: 'en-US',
            deliveryPreset: 'warm',
            directionText: '',
          },
        },
      });
      expect(badSettings.statusCode).toBe(400);

      // Start full generation job & poll
      const gen1 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: { revision: patched.project.revision, requestId: 'req-api-1', mode: 'full' },
      });
      expect(gen1.statusCode).toBe(200);
      const jobId1 = gen1.json().job.id;

      // Duplicate requestId returns same job
      const genDup = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: { revision: patched.project.revision, requestId: 'req-api-1', mode: 'full' },
      });
      expect(genDup.json().job.id).toBe(jobId1);

      let poll1: any;
      for (let i = 0; i < 40; i++) {
        const res = await server.inject({
          method: 'GET',
          url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations/${jobId1}`,
        });
        poll1 = res.json();
        if (poll1.job.status === 'complete' || poll1.job.status === 'failed') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(poll1.job.status).toBe('complete');
      const take1Id = poll1.job.takeNodeId;
      expect(poll1.project.nodes[take1Id].type).toBe(VOICE_TAKE_NODE_TYPE);
      expect(poll1.project.nodes[voiceId].voiceController.selectedTakeId).toBe(take1Id);

      // Script node itself must NOT have been mutated with audioUrl
      expect(poll1.project.nodes[scriptId].artifacts.audioUrl).toBeUndefined();

      // Generate second fresh take and explicitly select it
      const gen2 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: {
          revision: poll1.revision,
          requestId: 'req-api-2',
          mode: 'full',
          fresh: true,
        },
      });
      const jobId2 = gen2.json().job.id;
      let poll2: any;
      for (let i = 0; i < 40; i++) {
        const res = await server.inject({
          method: 'GET',
          url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations/${jobId2}`,
        });
        poll2 = res.json();
        if (poll2.job.status === 'complete' || poll2.job.status === 'failed') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(poll2.job.status).toBe('complete');
      const take2Id = poll2.job.takeNodeId;
      expect(take2Id).not.toBe(take1Id);
      expect(poll2.project.nodes[voiceId].voiceController.selectedTakeId).toBe(take1Id);

      const selectRes = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/select-take`,
        payload: { revision: poll2.revision, takeNodeId: take2Id },
      });
      expect(selectRes.statusCode).toBe(200);
      expect(selectRes.json().node.voiceController.selectedTakeId).toBe(take2Id);

      // Cross-controller ownership check
      const otherCreate = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes`,
        payload: { revision: selectRes.json().project.revision, manualText: 'Other controller' },
      });
      const otherVoiceId = otherCreate.json().node.id;
      const forbiddenSelect = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${otherVoiceId}/select-take`,
        payload: { revision: otherCreate.json().project.revision, takeNodeId: take2Id },
      });
      expect(forbiddenSelect.statusCode).toBe(403);
    } finally {
      await server.close();
    }
  });
});
