import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  VOICE_TAKE_NODE_TYPE,
  listControllerTakes,
} from '../../src/domain/voice.js';
import { readLedger } from '../../src/services/generationLedger.js';
import { ProjectService } from '../../src/services/projectService.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import {
  VoiceProviderRegistry,
  createDeterministicTestVoiceProvider,
} from '../../src/services/voiceProviders.js';
import { createOrOpenVoiceController, updateVoiceController } from '../../src/services/voiceRelationships.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function setupProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-gen-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Voice Gen Test', { initGit: false, basePresetId: 'naturalist_doc' });
  const scriptId = Object.values(project.nodes).find((n) => n.stage === 'script')!.id;
  project.nodes[scriptId].prompt = 'First complete sentence. Second sentence follows.';
  const { node: voiceNode } = createOrOpenVoiceController(project, {
    scriptNodeId: scriptId,
    settings: {
      providerId: 'test-voice',
      modelId: 'test-tts-v1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral',
      directionText: '',
    },
  });
  await ProjectService.saveProject(project);
  return { root, project: await ProjectService.loadProject(root), scriptId, voiceId: voiceNode.id };
}

describe('VoiceGenerationService cache, jobs, concurrency, and preview lifecycle (T05 & T08)', () => {
  it('deduplicates requestId, reuses validated media cache, generates fresh takes, and heals missing cache files', async () => {
    let calls = 0;
    const provider = createDeterministicTestVoiceProvider({
      handler: async () => {
        calls++;
        const pcm = Buffer.alloc(24000 * 0.25 * 2);
        pcm.writeInt16LE(1000 * calls, 100);
        return { audioBytes: pcm, mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1', sampleRate: 24000, channels: 1, adapterVersion: 'test-voice-v1' };
      },
    });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
    const { root, project, voiceId } = await setupProject();

    // 1. First full generation
    const start1 = await service.startGeneration(project, voiceId, {
      revision: project.revision ?? 0,
      requestId: 'req-1',
      mode: 'full',
      fresh: false,
    });
    const job1 = await service.waitForJob(project, voiceId, start1.job.id);
    expect(job1.status).toBe('complete');
    expect(job1.cached).toBe(false);
    expect(calls).toBe(1);

    // 2. Repeated requestId returns exact same job without calling provider
    const dup = await service.startGeneration(project, voiceId, {
      revision: project.revision ?? 0,
      requestId: 'req-1',
      mode: 'full',
      fresh: false,
    });
    expect(dup.job.id).toBe(job1.id);
    expect(calls).toBe(1);

    // 3. New requestId reuses validated cache for a second take node (does not auto-select over first take)
    const reloaded = await ProjectService.loadProject(root);
    const start2 = await service.startGeneration(reloaded, voiceId, {
      revision: reloaded.revision ?? 0,
      requestId: 'req-2',
      mode: 'full',
      fresh: false,
    });
    const job2 = await service.waitForJob(reloaded, voiceId, start2.job.id);
    expect(job2.status).toBe('complete');
    expect(job2.cached).toBe(true);
    expect(job2.takeNodeId).not.toBe(job1.takeNodeId);
    expect(calls).toBe(1);

    const after2 = await ProjectService.loadProject(root);
    expect(after2.nodes[voiceId].voiceController?.selectedTakeId).toBe(job1.takeNodeId);
    expect(listControllerTakes(after2.nodes, voiceId)).toHaveLength(2);

    // 4. fresh=true bypasses cache and yields a distinct take
    const start3 = await service.startGeneration(after2, voiceId, {
      revision: after2.revision ?? 0,
      requestId: 'req-3',
      mode: 'full',
      fresh: true,
    });
    const job3 = await service.waitForJob(after2, voiceId, start3.job.id);
    expect(job3.status).toBe('complete');
    expect(job3.cached).toBe(false);
    expect(calls).toBe(2);

    // Every take file and every fresh cache WAV is a ledger row owned by the controller.
    const ledger = await readLedger(root);
    const takeRows = ledger.filter((entry) => entry.kind === 'voiceTake');
    expect(takeRows.map((entry) => entry.ref?.takeId).sort()).toEqual(listControllerTakes((await ProjectService.loadProject(root)).nodes, voiceId).map((take) => take.id).sort());
    expect(takeRows.every((entry) => entry.nodeId === voiceId)).toBe(true);
    expect(ledger.filter((entry) => entry.kind === 'voiceCache')).toHaveLength(2);

    // 5. Deleting cached WAV file forces regeneration on next non-fresh request
    const cacheFiles = await fs.readdir(path.join(root, 'assets/voice/cache'));
    for (const file of cacheFiles) {
      await fs.rm(path.join(root, 'assets/voice/cache', file));
    }
    const after3 = await ProjectService.loadProject(root);
    const start4 = await service.startGeneration(after3, voiceId, {
      revision: after3.revision ?? 0,
      requestId: 'req-4',
      mode: 'full',
      fresh: false,
    });
    const job4 = await service.waitForJob(after3, voiceId, start4.job.id);
    expect(job4.status).toBe('complete');
    expect(job4.cached).toBe(false);
    expect(calls).toBe(3);
  });

  it('preserves unrelated concurrent edits and reports conflict when source/settings change mid-generation', async () => {
    const provider = createDeterministicTestVoiceProvider({ synthesizeDelayMs: 60 });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
    const { root, project, voiceId, scriptId } = await setupProject();

    // Unrelated edit during generation succeeds and is preserved
    const start1 = await service.startGeneration(project, voiceId, {
      revision: project.revision ?? 0,
      requestId: 'req-concurrent-ok',
      mode: 'full',
    });
    await ProjectService.mutateProject(root, (fresh) => {
      fresh.name = 'Renamed Concurrently';
    });
    const job1 = await service.waitForJob(project, voiceId, start1.job.id);
    expect(job1.status).toBe('complete');
    const after1 = await ProjectService.loadProject(root);
    expect(after1.name).toBe('Renamed Concurrently');
    expect(after1.nodes[job1.takeNodeId!].type).toBe(VOICE_TAKE_NODE_TYPE);

    // Conflicting edit to Voice settings during generation triggers conflict without losing edits
    const start2 = await service.startGeneration(after1, voiceId, {
      revision: after1.revision ?? 0,
      requestId: 'req-conflict',
      mode: 'full',
      fresh: true,
    });
    await ProjectService.mutateProject(root, (fresh) => {
      updateVoiceController(fresh, voiceId, {
        settings: { ...fresh.nodes[voiceId].voiceController!.settings, voiceId: 'Zephyr' },
      });
      fresh.nodes[scriptId].prompt = 'Changed mid flight.';
    });
    const job2 = await service.waitForJob(after1, voiceId, start2.job.id);
    expect(job2.status).toBe('conflict');
    expect(job2.error?.code).toBe('ATTACHMENT_CONFLICT');
    const after2 = await ProjectService.loadProject(root);
    expect(after2.nodes[voiceId].voiceController?.selectedTakeId).toBe(job1.takeNodeId);
    expect(after2.nodes[voiceId].voiceController?.settings.voiceId).toBe('Zephyr');
  });

  it('marks unfinished jobs interrupted after restart and keeps preview isolated from takes', async () => {
    const provider = createDeterministicTestVoiceProvider();
    const service1 = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
    const { root, project, voiceId } = await setupProject();

    // Preview mode: bounded first sentence, never creates a source.voice take
    const prevStart = await service1.startGeneration(project, voiceId, {
      revision: project.revision ?? 0,
      requestId: 'req-preview',
      mode: 'preview',
    });
    const prevJob = await service1.waitForJob(project, voiceId, prevStart.job.id);
    expect(prevJob.status).toBe('complete');
    expect(prevJob.transcriptExcerpt).toBe('First complete sentence.');
    expect(prevJob.previewUrl).toMatch(/^\.studio\/voice-preview\/[a-f0-9]+\.wav$/);
    expect(prevJob.takeNodeId).toBeUndefined();
    const reloadedAfterPrev = await ProjectService.loadProject(root);
    expect(listControllerTakes(reloadedAfterPrev.nodes, voiceId)).toEqual([]);

    // Simulated unfinished running job persisted before restart
    const orphanId = 'vjob_orphan_1';
    const jobsDir = path.join(root, '.studio/voice-jobs');
    await fs.mkdir(jobsDir, { recursive: true });
    await fs.writeFile(
      path.join(jobsDir, `${orphanId}.json`),
      JSON.stringify({
        id: orphanId,
        projectId: project.id,
        voiceNodeId: voiceId,
        requestId: 'req-orphan',
        mode: 'full',
        fresh: false,
        status: 'running',
        inputFingerprint: 'abc',
        transcriptExcerpt: 'Test',
        providerId: 'test-voice',
        modelId: 'test-tts-v1',
        voiceId: 'Kore',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    );

    const serviceAfterRestart = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
    const reconciled = await serviceAfterRestart.getJob(reloadedAfterPrev, voiceId, orphanId);
    expect(reconciled.status).toBe('interrupted');
    expect(reconciled.error?.code).toBe('INTERRUPTED');
  });

  it('atomically deduplicates Promise.all same-requestId (including fresh=true), replays safely after revision change, and rejects conflicting payload reuse', async () => {
    let calls = 0;
    const provider = createDeterministicTestVoiceProvider({
      synthesizeDelayMs: 50,
      handler: async () => {
        calls += 1;
        const pcm = Buffer.alloc(24000 * 0.25 * 2);
        pcm.writeInt16LE(1500, 100);
        return {
          audioBytes: pcm,
          mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
          sampleRate: 24000,
          channels: 1,
          adapterVersion: 'test-voice-v1',
        };
      },
    });
    const service = new VoiceGenerationService(new VoiceProviderRegistry([provider]));
    const { root, project, voiceId } = await setupProject();
    const initialRev = project.revision ?? 0;

    // Concurrent Promise.all with identical requestId + fresh=true must produce ONE job, ONE provider call, ONE take,
    // and no getJob between calls can falsely mark queued/running as interrupted.
    const [r1, r2, r3] = await Promise.all([
      service.startGeneration(project, voiceId, {
        revision: initialRev,
        requestId: 'req-concurrent-fresh',
        mode: 'full',
        fresh: true,
      }),
      service.startGeneration(project, voiceId, {
        revision: initialRev,
        requestId: 'req-concurrent-fresh',
        mode: 'full',
        fresh: true,
      }),
      service.startGeneration(project, voiceId, {
        revision: initialRev,
        requestId: 'req-concurrent-fresh',
        mode: 'full',
        fresh: true,
      }),
    ]);

    expect(r1.job.id).toBe(r2.job.id);
    expect(r2.job.id).toBe(r3.job.id);

    const immediatePoll = await service.getJob(project, voiceId, r1.job.id);
    expect(['queued', 'running', 'complete']).toContain(immediatePoll.status);

    const finished = await service.waitForJob(project, voiceId, r1.job.id);
    expect(finished.status).toBe('complete');
    expect(calls).toBe(1);

    const afterTake = await ProjectService.loadProject(root);
    expect(listControllerTakes(afterTake.nodes, voiceId)).toHaveLength(1);

    // Unrelated revision bump + stale request revision STILL replays the original job safely
    const mutated = await ProjectService.mutateProject(root, (fresh) => {
      fresh.name = 'Unrelated Revision Bump';
    });
    expect(mutated.revision).toBeGreaterThan(initialRev);
    const replayAfterRevision = await service.startGeneration(mutated, voiceId, {
      revision: initialRev,
      requestId: 'req-concurrent-fresh',
      mode: 'full',
      fresh: true,
    });
    expect(replayAfterRevision.job.id).toBe(r1.job.id);
    expect(calls).toBe(1);

    // Conflicting mode or fresh flag reuses of the same requestId must fail with 409
    await expect(
      service.startGeneration(mutated, voiceId, {
        revision: mutated.revision ?? 0,
        requestId: 'req-concurrent-fresh',
        mode: 'preview',
        fresh: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    await expect(
      service.startGeneration(mutated, voiceId, {
        revision: mutated.revision ?? 0,
        requestId: 'req-concurrent-fresh',
        mode: 'full',
        fresh: false,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Conflicting settings/transcript payload on same requestId must fail with 409
    const withUpdatedVoice = await ProjectService.mutateProject(root, (fresh) => {
      updateVoiceController(fresh, voiceId, {
        settings: { ...fresh.nodes[voiceId].voiceController!.settings, voiceId: 'Zephyr' },
      });
    });
    await expect(
      service.startGeneration(withUpdatedVoice, voiceId, {
        revision: withUpdatedVoice.revision ?? 0,
        requestId: 'req-concurrent-fresh',
        mode: 'full',
        fresh: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
