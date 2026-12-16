import Fastify from 'fastify';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initTracing } from '../../src/observability/otel.js';
import { registerTracing } from '../../src/observability/fastifyTracing.js';
import { loadTrace, type SpanNode } from '../../src/observability/traceStore.js';
import { ATTR } from '../../src/observability/trace.js';
import { registerVoiceRoutes } from '../../src/routes/voiceRoutes.js';
import { registerSoundRoutes } from '../../src/routes/soundRoutes.js';
import * as mediaService from '../../src/services/mediaService.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService } from '../../src/services/projectService.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import { VoiceProviderRegistry, createDeterministicTestVoiceProvider } from '../../src/services/voiceProviders.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

const flatten = (nodes: SpanNode[]): SpanNode[] => nodes.flatMap(n => [n, ...flatten(n.children)]);

let tracing: ReturnType<typeof initTracing>;
const tempDirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});
afterAll(async () => {
  await tracing.shutdown();
});

async function createApp(opts: { failVoice?: boolean } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vs-trace-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Voice & Sound Trace', { initGit: false, basePresetId: 'naturalist_doc' });
  const script = Object.values(project.nodes).find(n => n.stage === 'script')!;
  const scene = Object.values(project.nodes).find(n => n.stage === 'scene')!;
  scene.artifacts.scriptSceneId = 'sc1';
  script.artifacts.scenes = bindScreenplayAssets(project, script, [{
    id: 'sc1',
    slugline: 'INT. LAB - NIGHT',
    objective: '',
    elements: [
      { id: 'dlg1', kind: 'dialogue', speaker: 'Mara', line: 'Check the sensors.', delivery: 'Whispered', channel: 'on_screen' },
    ],
  }]).scenes;
  syncFixtureScriptScenes(project, script.id);
  const charId = (script.artifacts.scenes![0].elements[0] as any).speakerId;
  project.assets![charId].voiceProfile = {
    settings: {
      providerId: 'gemini',
      modelId: 'test-tts-v1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'calm',
      directionText: 'Steady breath.',
    },
    updatedAt: new Date().toISOString(),
  };
  await ProjectService.saveProject(project);

  const provider = createDeterministicTestVoiceProvider({
    id: 'gemini',
    ...(opts.failVoice ? { handler: async () => { throw new Error('TTS upstream failed'); } } : {}),
  });
  const voiceService = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
  const server = Fastify();
  const resolveProjectRoot = async (projectId?: string) => {
    if (!projectId || projectId !== project.id) return { projectRoot: '', project: null };
    return { projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) };
  };
  registerTracing(server, {
    resolveProjectRoot: async (projectId) => (projectId === project.id ? root : undefined),
  });
  registerVoiceRoutes(server, { voiceService, resolveProjectRoot });
  registerSoundRoutes(server, { resolveProjectRoot });
  await server.ready();

  return { server, root, projectId: project.id, scriptId: script.id, sceneId: scene.id, voiceService };
}

describe('voice and sound coverage and output stamps', () => {
  it('traces line voice synthesis, stamps voiceTake & metadata, and keeps producer trace on cache hits', async () => {
    const { server, root, projectId, scriptId, voiceService } = await createApp();
    try {
      const p1 = await ProjectService.loadProject(root, { trackOpened: false });
      const res1 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg1/voice`,
        payload: { revision: p1.revision ?? 0, requestId: 'req-v1' },
      });
      expect(res1.statusCode, res1.body).toBe(200);
      const trace1 = res1.headers['x-trace-id'] as string;
      await voiceService.waitForAllWorkers();
      const job1 = await voiceService.getJob(p1, scriptId, res1.json().job.id);
      expect(job1.status).toBe('complete');
      await tracing.flush();

      const loadedTrace1 = await loadTrace(root, trace1);
      expect(loadedTrace1).toBeDefined();
      const spans1 = flatten(loadedTrace1!.tree);
      const voiceCall = spans1.find(s => s.name === 'voice.call');
      expect(voiceCall).toBeDefined();
      expect(voiceCall!.attributes[ATTR.provider]).toBe('gemini');
      expect(voiceCall!.attributes[ATTR.voiceId]).toBe('Kore');
      expect(voiceCall!.attributes[ATTR.voiceText]).toBe('Check the sensors.');
      expect(String(voiceCall!.attributes[ATTR.voiceDirection])).toContain('Steady breath.');
      expect(Number(voiceCall!.attributes['studio.voice.duration_sec'])).toBeGreaterThan(0);

      const reloaded1 = await ProjectService.loadProject(root, { trackOpened: false });
      const beat1 = reloaded1.nodes[scriptId].artifacts.scenes![0].elements[0] as any;
      expect(beat1.voice.takes[0].traceId).toBe(trace1);

      // Second request with same inputs hits cache and preserves original producer traceId
      const res2 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg1/voice`,
        payload: { revision: reloaded1.revision ?? 0, requestId: 'req-v2' },
      });
      expect(res2.statusCode, res2.body).toBe(200);
      const trace2 = res2.headers['x-trace-id'] as string;
      expect(trace2).not.toBe(trace1);
      await voiceService.waitForAllWorkers();
      const job2 = await voiceService.getJob(reloaded1, scriptId, res2.json().job.id);
      expect(job2.status).toBe('complete');
      expect(job2.cached).toBe(true);
      await tracing.flush();

      const loadedTrace2 = await loadTrace(root, trace2);
      const spans2 = flatten(loadedTrace2!.tree);
      expect(spans2.find(s => s.name === 'voice.call')).toBeUndefined();

      const reloaded2 = await ProjectService.loadProject(root, { trackOpened: false });
      const beat2 = reloaded2.nodes[scriptId].artifacts.scenes![0].elements[0] as any;
      expect(beat2.voice.takes[1].traceId).toBe(trace1);
    } finally {
      await server.close();
    }
  });

  it('records voice provider errors on voice.call and voice.job spans', async () => {
    const { server, root, projectId, scriptId, voiceService } = await createApp({ failVoice: true });
    try {
      const p = await ProjectService.loadProject(root, { trackOpened: false });
      const res = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg1/voice`,
        payload: { revision: p.revision ?? 0, requestId: 'req-fail' },
      });
      expect(res.statusCode).toBe(200);
      const traceId = res.headers['x-trace-id'] as string;
      await voiceService.waitForAllWorkers();
      const job = await voiceService.getJob(p, scriptId, res.json().job.id);
      expect(job.status).toBe('failed');
      await tracing.flush();

      const spans = flatten((await loadTrace(root, traceId))!.tree);
      const voiceCall = spans.find(s => s.name === 'voice.call')!;
      expect(voiceCall.status).toBe('error');
      expect((voiceCall.attributes[ATTR.errorDetail] as any)?.message).toContain('TTS upstream failed');
      expect(spans.find(s => s.name === 'voice.job')!.status).toBe('error');
    } finally {
      await server.close();
    }
  });

  it('traces sound generate route on sound takes', async () => {
    const { server, root, projectId } = await createApp();
    try {
      const p = await ProjectService.loadProject(root, { trackOpened: false });
      const createSound = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/sound-nodes`,
        payload: { revision: p.revision ?? 0, role: 'sfx', prompt: 'Heavy metal door slam' },
      });
      expect(createSound.statusCode, createSound.body).toBe(200);
      const soundNode = createSound.json().node;

      const genSound = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/sound-nodes/${soundNode.id}/generate`,
        payload: { revision: createSound.json().project.revision, prompt: 'Heavy metal door slam', durationSec: 1 },
      });
      expect(genSound.statusCode, genSound.body).toBe(200);
      const soundTraceId = genSound.headers['x-trace-id'] as string;
      expect(genSound.json().take.traceId).toBe(soundTraceId);

      const afterSound = await ProjectService.loadProject(root, { trackOpened: false });
      expect(afterSound.nodes[soundNode.id].audioSpec?.takes[0].traceId).toBe(soundTraceId);
    } finally {
      await server.close();
    }
  });

  it('keeps concurrent fresh voice jobs on immutable cache paths so bytes, hash, and trace match', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vs-overlap-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Voice Overlap', { initGit: false, basePresetId: 'naturalist_doc' });
    const script = Object.values(project.nodes).find(n => n.stage === 'script')!;
    script.artifacts.scenes = bindScreenplayAssets(project, script, [{
      id: 'sc1',
      slugline: 'INT. LAB - NIGHT',
      objective: '',
      elements: [
        { id: 'dlg1', kind: 'dialogue', speaker: 'Mara', line: 'Overlap dialogue line.', channel: 'on_screen' },
      ],
    }]).scenes;
    syncFixtureScriptScenes(project, script.id);
    await ProjectService.saveProject(project);

    let call = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    let firstPaused!: () => void;
    const firstPausedReady = new Promise<void>(resolve => { firstPaused = resolve; });

    const provider = createDeterministicTestVoiceProvider({
      id: 'gemini',
      handler: async () => {
        call += 1;
        const n = call;
        const pcm = Buffer.alloc(24000 * 0.2 * 2);
        pcm.writeInt16LE(n === 1 ? 1234 : 9876, 100);
        return {
          audioBytes: pcm,
          mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
          sampleRate: 24000,
          channels: 1,
          adapterVersion: 'test-voice-v1',
        };
      },
    });
    const voiceService = new VoiceGenerationService(new VoiceProviderRegistry([provider]));

    const origWaveform = mediaService.computeAudioWaveform;
    let pausedFirst = false;
    const waveformSpy = vi.spyOn(mediaService, 'computeAudioWaveform').mockImplementation(async (absPath) => {
      if (!pausedFirst) {
        pausedFirst = true;
        firstPaused();
        await firstGate;
      }
      return origWaveform(absPath);
    });

    const server = Fastify();
    registerTracing(server, { resolveProjectRoot: async (id) => (id === project.id ? root : undefined) });
    registerVoiceRoutes(server, {
      voiceService,
      resolveProjectRoot: async () => ({ projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) }),
    });
    await server.ready();

    try {
      const p0 = await ProjectService.loadProject(root, { trackOpened: false });
      const res1 = await server.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/scripts/${script.id}/lines/dlg1/voice`,
        payload: { revision: p0.revision ?? 0, requestId: 'req-overlap-1', fresh: false, providerId: 'gemini', modelId: 'test-tts-v1' },
      });
      expect(res1.statusCode).toBe(200);
      const trace1 = res1.headers['x-trace-id'] as string;
      await firstPausedReady;

      const res2 = await server.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/scripts/${script.id}/lines/dlg1/voice`,
        payload: { revision: p0.revision ?? 0, requestId: 'req-overlap-2', fresh: true, providerId: 'gemini', modelId: 'test-tts-v1' },
      });
      expect(res2.statusCode).toBe(200);
      const trace2 = res2.headers['x-trace-id'] as string;
      expect(trace2).not.toBe(trace1);

      releaseFirst();
      await voiceService.waitForAllWorkers();

      const finalProject = await ProjectService.loadProject(root, { trackOpened: false });
      const takes = (finalProject.nodes[script.id].artifacts.scenes![0].elements[0] as any).voice.takes;
      expect(takes).toHaveLength(2);
      expect(takes[0].contentHash).not.toBe(takes[1].contentHash);

      const bytes1 = await fs.readFile(path.join(root, takes[0].audioUrl));
      const bytes2 = await fs.readFile(path.join(root, takes[1].audioUrl));
      expect(createHash('sha256').update(bytes1).digest('hex')).toBe(takes[0].contentHash);
      expect(createHash('sha256').update(bytes2).digest('hex')).toBe(takes[1].contentHash);
      expect(bytes1.equals(bytes2)).toBe(false);
    } finally {
      waveformSpy.mockRestore();
      await server.close();
    }
  });
});
