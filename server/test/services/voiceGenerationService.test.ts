import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { MAX_DIALOGUE_VOICE_TAKES } from '../../src/domain/voice.js';
import { readLedger } from '../../src/services/generationLedger.js';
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

async function setupScriptProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-svc-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Voice Svc', {
    initGit: false,
    basePresetId: 'naturalist_doc',
  });
  const script = Object.values(project.nodes).find((n) => n.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    {
      id: 'sc_1',
      slugline: 'INT. ROOM - DAY',
      objective: '',
      elements: [
        { id: 'act_1', kind: 'action', description: 'Mara enters.' },
        { id: 'dlg_1', kind: 'dialogue', speaker: 'Mara', line: 'First line.', channel: 'on_screen' },
        { id: 'dlg_2', kind: 'dialogue', speaker: 'Mara', line: 'Second line.', channel: 'on_screen' },
      ],
    },
  ]).scenes;
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);
  return { root, project: await ProjectService.loadProject(root, { trackOpened: false }), scriptId: script.id };
}

describe('VoiceGenerationService line takes and Read job', () => {
  it('generates line takes, sets first as preferred, and evicts oldest non-preferred past max 12', async () => {
    const { root, scriptId } = await setupScriptProject();
    let calls = 0;
    const provider = createDeterministicTestVoiceProvider({
      id: 'gemini',
      handler: async () => {
        calls += 1;
        const pcm = Buffer.alloc(24000 * 0.2 * 2, calls % 127);
        return {
          audioBytes: pcm,
          mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
          sampleRate: 24000,
          channels: 1,
          adapterVersion: '1',
        };
      },
    });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));

    for (let i = 0; i < MAX_DIALOGUE_VOICE_TAKES + 2; i += 1) {
      const freshProj = await ProjectService.loadProject(root, { trackOpened: false });
      await service.startLineVoiceGeneration(freshProj, scriptId, 'dlg_1', {
        revision: freshProj.revision ?? 0,
        fresh: true,
        providerId: 'gemini',
        modelId: 'test-tts-v1',
      });
      await service.waitForAllWorkers();
    }

    const finalProj = await ProjectService.loadProject(root, { trackOpened: false });
    const beat = finalProj.nodes[scriptId].artifacts.scenes![0].elements[1] as any;
    expect(beat.voice.takes).toHaveLength(MAX_DIALOGUE_VOICE_TAKES);
    expect(beat.voice.takes.some((t: any) => t.id === beat.voice.preferredTakeId)).toBe(true);
    expect(beat.voice.takes[0].id).toBe(beat.voice.preferredTakeId);
    expect(calls).toBe(MAX_DIALOGUE_VOICE_TAKES + 2);

    // Verify eviction tombstoned the evicted entries in the ledger
    const ledger = await readLedger(root);
    const activeVoiceRows = ledger.filter((e) => e.kind === 'voiceTake' && !('tombstoned' in e && e.tombstoned));
    expect(activeVoiceRows.length).toBeLessThanOrEqual(MAX_DIALOGUE_VOICE_TAKES);
  });

  it('runReadJob generates only missing/stale dialogue lines in script order and returns playlist', async () => {
    const { root, project, scriptId } = await setupScriptProject();
    let calls = 0;
    const provider = createDeterministicTestVoiceProvider({
      id: 'gemini',
      handler: async () => {
        calls += 1;
        return {
          audioBytes: Buffer.alloc(24000 * 0.2 * 2, 1),
          mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
          sampleRate: 24000,
          channels: 1,
          adapterVersion: '1',
        };
      },
    });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));

    await service.startLineVoiceGeneration(project, scriptId, 'dlg_1', {
      revision: project.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    await service.waitForAllWorkers();
    expect(calls).toBe(1);

    const p2 = await ProjectService.loadProject(root, { trackOpened: false });
    const readRes = await service.runReadJob(p2, scriptId, {
      revision: p2.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    expect(calls).toBe(2);
    expect(readRes.job.status).toBe('complete');
    expect(readRes.playlist.map((item) => item.elementId)).toEqual(['act_1', 'dlg_1', 'dlg_2']);
    expect(readRes.playlist[0]).toMatchObject({ kind: 'action', pauseSec: 0.6 });
    expect(readRes.playlist[1]).toMatchObject({ kind: 'dialogue', elementId: 'dlg_1' });
    expect(readRes.playlist[2]).toMatchObject({ kind: 'dialogue', elementId: 'dlg_2' });
  });

  it('aborts attachment with conflict when line changes mid-synthesis and regenerates missing files in Read', async () => {
    const { root, project, scriptId } = await setupScriptProject();
    let releaseSynth!: () => void;
    const synthGate = new Promise<void>((resolve) => {
      releaseSynth = resolve;
    });
    let synthStarted!: () => void;
    const synthStartedReady = new Promise<void>((resolve) => {
      synthStarted = resolve;
    });

    const provider = createDeterministicTestVoiceProvider({
      id: 'gemini',
      handler: async () => {
        synthStarted();
        await synthGate;
        return {
          audioBytes: Buffer.alloc(24000 * 0.2 * 2, 1),
          mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
          sampleRate: 24000,
          channels: 1,
          adapterVersion: '1',
        };
      },
    });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));

    const started = await service.startLineVoiceGeneration(project, scriptId, 'dlg_1', {
      revision: project.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    await synthStartedReady;

    await ProjectService.mutateProject(root, (fresh) => {
      const beat = fresh.nodes[scriptId].artifacts.scenes![0].elements[1] as any;
      beat.line = 'Changed mid-synthesis.';
    });
    releaseSynth();
    await service.waitForAllWorkers();

    const job = await service.getJob(project, scriptId, started.job.id);
    expect(job.status).toBe('conflict');
    const afterConflict = await ProjectService.loadProject(root, { trackOpened: false });
    expect((afterConflict.nodes[scriptId].artifacts.scenes![0].elements[1] as any).voice).toBeUndefined();

    const fastService = new VoiceGenerationService(
      new VoiceProviderRegistry([createDeterministicTestVoiceProvider({ id: 'gemini' })]),
    );
    const r1 = await fastService.runReadJob(afterConflict, scriptId, {
      revision: afterConflict.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    const take1Rel = r1.playlist.find(
      (i): i is Extract<(typeof r1.playlist)[number], { kind: 'dialogue' }> =>
        i.elementId === 'dlg_1' && i.kind === 'dialogue',
    )!.audioUrl!;
    await fs.rm(path.join(root, take1Rel));

    const r2 = await fastService.runReadJob(r1.project, scriptId, {
      revision: r1.project.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    const take2Rel = r2.playlist.find(
      (i): i is Extract<(typeof r2.playlist)[number], { kind: 'dialogue' }> =>
        i.elementId === 'dlg_1' && i.kind === 'dialogue',
    )!.audioUrl!;
    expect(take2Rel).not.toBe(take1Rel);
    await expect(fs.access(path.join(root, take2Rel))).resolves.toBeUndefined();
  });
});
