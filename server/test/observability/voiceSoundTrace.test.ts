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
import { createOrOpenVoiceController } from '../../src/services/voiceRelationships.js';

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
  script.prompt = 'Spoken narration line.';
  scene.artifacts.scriptSceneId = 'sc1';
  script.artifacts.scenes = bindScreenplayAssets(project, script, [{
    id: 'sc1',
    slugline: 'INT. LAB - NIGHT',
    objective: '',
    elements: [
      { id: 'dlg1', kind: 'dialogue', speaker: 'Mara', line: 'Check the sensors.', delivery: 'Whispered', channel: 'on_screen' },
    ],
  }]).scenes;
  const { node: voiceCtrl } = createOrOpenVoiceController(project, {
    scriptNodeId: script.id,
    settings: {
      providerId: 'gemini',
      modelId: 'test-tts-v1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'calm',
      directionText: 'Steady breath.',
    },
  });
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

  return { server, root, projectId: project.id, voiceId: voiceCtrl.id, sceneId: scene.id, voiceService };
}

describe('voice and sound coverage and output stamps', () => {
  it('traces full-take voice synthesis, stamps voiceTake & metadata, and keeps producer trace on cache hits', async () => {
    const { server, root, projectId, voiceId, voiceService } = await createApp();
    try {
      const p1 = await ProjectService.loadProject(root, { trackOpened: false });
      const res1 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: { revision: p1.revision ?? 0, requestId: 'req-v1', mode: 'full' },
      });
      expect(res1.statusCode, res1.body).toBe(200);
      const trace1 = res1.headers['x-trace-id'] as string;
      const job1 = await voiceService.waitForJob(p1, voiceId, res1.json().job.id);
      expect(job1.status).toBe('complete');
      await tracing.flush();

      const loadedTrace1 = await loadTrace(root, trace1);
      expect(loadedTrace1).toBeDefined();
      const spans1 = flatten(loadedTrace1!.tree);
      const voiceCall = spans1.find(s => s.name === 'voice.call');
      expect(voiceCall).toBeDefined();
      expect(voiceCall!.attributes[ATTR.provider]).toBe('gemini');
      expect(voiceCall!.attributes[ATTR.voiceId]).toBe('Kore');
      expect(voiceCall!.attributes[ATTR.voiceText]).toBe('Scene 1. INT. LAB - NIGHT.\nMara (Whispered): "Check the sensors."');
      expect(String(voiceCall!.attributes[ATTR.voiceDirection])).toContain('Steady breath.');
      expect(String(voiceCall!.attributes['studio.voice.path'])).toMatch(/^assets\/voice\/cache\/.+\.wav$/);
      expect(Number(voiceCall!.attributes['studio.voice.duration_sec'])).toBeGreaterThan(0);

      const reloaded1 = await ProjectService.loadProject(root, { trackOpened: false });
      const take1 = reloaded1.nodes[job1.takeNodeId!]!;
      expect(take1.voiceTake?.traceId).toBe(trace1);
      expect(take1.artifacts.metadata?.lastTraceId).toBe(trace1);

      // Second request with same inputs hits cache and preserves original producer traceId
      const res2 = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: { revision: reloaded1.revision ?? 0, requestId: 'req-v2', mode: 'full' },
      });
      expect(res2.statusCode, res2.body).toBe(200);
      const trace2 = res2.headers['x-trace-id'] as string;
      expect(trace2).not.toBe(trace1);
      const job2 = await voiceService.waitForJob(reloaded1, voiceId, res2.json().job.id);
      expect(job2.status).toBe('complete');
      expect(job2.cached).toBe(true);
      await tracing.flush();

      const loadedTrace2 = await loadTrace(root, trace2);
      const spans2 = flatten(loadedTrace2!.tree);
      expect(spans2.find(s => s.name === 'voice.call')).toBeUndefined();
      const cacheHit = spans2.flatMap(s => s.events).find(e => e.name === 'cache.hit');
      expect(cacheHit?.attributes.sourceTraceId).toBe(trace1);

      const reloaded2 = await ProjectService.loadProject(root, { trackOpened: false });
      const take2 = reloaded2.nodes[job2.takeNodeId!]!;
      expect(take2.voiceTake?.traceId).toBe(trace1);
      expect(take2.artifacts.metadata?.lastTraceId).toBe(trace1);
    } finally {
      await server.close();
    }
  });

  it('records voice provider errors on voice.call and voice.job spans', async () => {
    const { server, root, projectId, voiceId, voiceService } = await createApp({ failVoice: true });
    try {
      const p = await ProjectService.loadProject(root, { trackOpened: false });
      const res = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${voiceId}/generations`,
        payload: { revision: p.revision ?? 0, requestId: 'req-fail', mode: 'full' },
      });
      expect(res.statusCode).toBe(200);
      const traceId = res.headers['x-trace-id'] as string;
      const job = await voiceService.waitForJob(p, voiceId, res.json().job.id);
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

  it('traces inline line takes and stamps traceId on line takes and generated sound takes', async () => {
    const { server, root, projectId, sceneId } = await createApp();
    try {
      const openVoice = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/scene`,
        payload: { sceneNodeId: sceneId },
      });
      expect(openVoice.statusCode, openVoice.body).toBe(200);
      const sceneVoice = openVoice.json().node;
      const lineId = sceneVoice.voiceController.lines[0].id;

      const lineRes = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/voice-nodes/${sceneVoice.id}/lines/${lineId}/generate`,
      });
      expect(lineRes.statusCode, lineRes.body).toBe(200);
      const lineTraceId = lineRes.headers['x-trace-id'] as string;
      expect(lineRes.json().take.traceId).toBe(lineTraceId);
      await tracing.flush();

      const lineTrace = await loadTrace(root, lineTraceId);
      const voiceCall = flatten(lineTrace!.tree).find(s => s.name === 'voice.call');
      expect(voiceCall).toBeDefined();
      expect(voiceCall!.attributes[ATTR.voiceText]).toBe('Check the sensors.');

      const afterVoice = await ProjectService.loadProject(root, { trackOpened: false });
      expect(afterVoice.nodes[sceneVoice.id].voiceController?.lines?.[0].takes[0].traceId).toBe(lineTraceId);

      // Sound generate route stamps traceId on generated foley takes
      const createSound = await server.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/sound-nodes`,
        payload: { revision: afterVoice.revision ?? 0, role: 'sfx', prompt: 'Heavy metal door slam' },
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
    script.prompt = 'Overlap dialogue line.';
    const { node: voiceCtrl } = createOrOpenVoiceController(project, {
      scriptNodeId: script.id,
      settings: {
        providerId: 'gemini',
        modelId: 'test-tts-v1',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'neutral',
        directionText: '',
      },
    });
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

    // Pause job 1 after its WAV is normalized/hashed, letting job 2 complete synthesis & publish cache first.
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
        url: `/api/projects/${project.id}/voice-nodes/${voiceCtrl.id}/generations`,
        payload: { revision: p0.revision ?? 0, requestId: 'req-overlap-1', mode: 'full', fresh: false },
      });
      expect(res1.statusCode).toBe(200);
      const trace1 = res1.headers['x-trace-id'] as string;
      await firstPausedReady;

      // Start fresh job 2 while job 1 is paused mid-pipeline
      const res2 = await server.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/voice-nodes/${voiceCtrl.id}/generations`,
        payload: { revision: p0.revision ?? 0, requestId: 'req-overlap-2', mode: 'full', fresh: true },
      });
      expect(res2.statusCode).toBe(200);
      const trace2 = res2.headers['x-trace-id'] as string;
      expect(trace2).not.toBe(trace1);

      const job2 = await voiceService.waitForJob(p0, voiceCtrl.id, res2.json().job.id);
      expect(job2.status).toBe('complete');

      releaseFirst();
      const job1 = await voiceService.waitForJob(p0, voiceCtrl.id, res1.json().job.id);
      expect(job1.status).toBe('complete');

      const finalProject = await ProjectService.loadProject(root, { trackOpened: false });
      const take1 = finalProject.nodes[job1.takeNodeId!]!;
      const take2 = finalProject.nodes[job2.takeNodeId!]!;
      expect(take1.voiceTake?.traceId).toBe(trace1);
      expect(take2.voiceTake?.traceId).toBe(trace2);
      expect(take1.voiceTake?.contentHash).not.toBe(take2.voiceTake?.contentHash);

      const bytes1 = await fs.readFile(path.join(root, take1.artifacts.audioUrl!));
      const bytes2 = await fs.readFile(path.join(root, take2.artifacts.audioUrl!));
      expect(createHash('sha256').update(bytes1).digest('hex')).toBe(take1.voiceTake?.contentHash);
      expect(createHash('sha256').update(bytes2).digest('hex')).toBe(take2.voiceTake?.contentHash);
      expect(bytes1.equals(bytes2)).toBe(false);
    } finally {
      waveformSpy.mockRestore();
      await server.close();
    }
  });
});
