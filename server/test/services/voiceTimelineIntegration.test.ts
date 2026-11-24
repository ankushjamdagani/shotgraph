import { execFileSync } from 'node:child_process';
import Fastify from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  VOICE_TAKE_NODE_TYPE,
  resolveSelectedVoiceTake,
} from '../../src/domain/voice.js';
import { emptyTimeline, framesToSeconds, layerFrames } from '../../src/domain/timeline.js';
import { containedPath } from '../../src/services/fileSafety.js';
import { probeMedia } from '../../src/services/mediaService.js';
import { ProjectService } from '../../src/services/projectService.js';
import { exportTimelineSources } from '../../src/services/timelineRuntime.js';
import { createOrOpenVoiceController, selectVoiceTake } from '../../src/services/voiceRelationships.js';
import { z } from 'zod';
import { nanoid } from 'nanoid';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function makeWav(filePath: string, freq: number, duration: number) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${freq}:sample_rate=24000:duration=${duration}`,
    '-ac',
    '1',
    '-c:a',
    'pcm_s16le',
    filePath,
  ]);
}

describe('Immutable voice take placement, replacement, duplication, and portable export (T09)', () => {
  it('resolves gen.voice to immutable take, preserves placed take when selection changes, validates replacement length, and copies takes in duplicate/export', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-t09-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Timeline Voice Test', { initGit: false });

    const cutId = 'cut_1';
    project.nodes[cutId] = {
      id: cutId,
      type: 'editor.video',
      stage: 'assembly',
      parentId: null,
      versionLabel: 'v1',
      title: 'Video Cut',
      modelEngine: 'external',
      prompt: '',
      artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    project.timelines[cutId] = emptyTimeline('video', 30, 1280, 720);
    project.activeWorkingCutId = cutId;

    const { node: voiceCtrl } = createOrOpenVoiceController(project, { manualText: 'Two takes.' });
    const wav1Rel = 'assets/voice/takes/take_long.wav';
    const wav2Rel = 'assets/voice/takes/take_short.wav';
    await fs.mkdir(path.join(root, 'assets/voice/takes'), { recursive: true });
    makeWav(path.join(root, wav1Rel), 330, 1.0);
    makeWav(path.join(root, wav2Rel), 520, 0.3);

    const makeTakeNode = (id: string, rel: string, durationSec: number) => ({
      id,
      type: VOICE_TAKE_NODE_TYPE,
      stage: 'voice_take' as const,
      parentId: voiceCtrl.id,
      versionLabel: id,
      title: id,
      modelEngine: 'external' as const,
      prompt: '',
      artifacts: { audioUrl: rel, metadata: { durationSec } },
      voiceTake: {
        controllerId: voiceCtrl.id,
        requestId: id,
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        effectiveSettings: voiceCtrl.voiceController!.settings,
        transcriptSnapshot: 'Two takes.',
        inputFingerprint: `fp_${id}`,
        adapterVersion: 'gemini-tts-v1',
        durationSec,
        sampleRate: 24000,
        channels: 1,
        contentHash: `hash_${id}`,
        createdAt: new Date().toISOString(),
      },
      metadata: { createdAt: new Date().toISOString(), status: 'ready' as const },
    });

    project.nodes.take_long = makeTakeNode('take_long', wav1Rel, 1.0);
    project.nodes.take_short = makeTakeNode('take_short', wav2Rel, 0.3);
    selectVoiceTake(project, voiceCtrl.id, 'take_long');
    await ProjectService.saveProject(project);

    // Place controller -> resolves to take_long
    const resolved = resolveSelectedVoiceTake(project.nodes, voiceCtrl.id)!;
    expect(resolved.id).toBe('take_long');

    const laneId = 'lane_voice';
    project.timelines[cutId].lanes.push({ id: laneId, name: 'Audio', kind: 'sound', volume: 1, muted: false });
    project.timelines[cutId].layers.push(
      layerFrames(project.timelines[cutId], {
        id: 'layer_voice_1',
        nodeId: resolved.id,
        kind: 'sound',
        laneId,
        offsetSec: 0,
        durationSec: 0.8,
        sourceStartSec: 0.1,
        volume: 0.75,
        fadeInSec: 0.1,
        fadeOutSec: 0.1,
      }),
    );
    await ProjectService.saveProject(project);

    // Switching controller's selectedTakeId leaves placed timeline take untouched
    selectVoiceTake(project, voiceCtrl.id, 'take_short');
    await ProjectService.saveProject(project);
    const afterSwitch = await ProjectService.loadProject(root, { trackOpened: false });
    expect(afterSwitch.nodes[voiceCtrl.id].voiceController?.selectedTakeId).toBe('take_short');
    expect(afterSwitch.timelines[cutId].layers[0].nodeId).toBe('take_long');

    // Explicit replacement with too-short take (0.3s vs needed 0.9s) must reject without altering layer
    const app = Fastify();
    app.post('/replace-audio', async (req, reply) => {
      const input = z.object({ revision: z.number().int(), layerId: z.string(), replacementNodeId: z.string() }).parse(req.body);
      const current = await ProjectService.loadProject(root, { trackOpened: false });
      if (input.revision !== current.revision) return reply.code(409).send({ error: 'conflict' });
      const doc = current.timelines[cutId];
      const layer = doc.layers.find((l) => l.id === input.layerId)!;
      const rep = current.nodes[input.replacementNodeId];
      const probed = await probeMedia(containedPath(current.projectRoot, rep.artifacts.audioUrl!));
      const needed = layer.sourceStartSec + framesToSeconds(layer.frames, doc.fps);
      if (needed > probed.duration + 1 / doc.fps + 0.00001) {
        return reply.code(422).send({ error: 'Replacement audio is shorter than placed trim.' });
      }
      layer.nodeId = rep.id;
      await ProjectService.saveProject(current);
      return { project: current };
    });

    const tooShortRes = await app.inject({
      method: 'POST',
      url: '/replace-audio',
      payload: { revision: afterSwitch.revision, layerId: 'layer_voice_1', replacementNodeId: 'take_short' },
    });
    expect(tooShortRes.statusCode).toBe(422);
    expect((await ProjectService.loadProject(root, { trackOpened: false })).timelines[cutId].layers[0].nodeId).toBe('take_long');
    await app.close();

    // Project duplication preserves take WAV files independently
    const copy = await ProjectService.duplicateProject(root, { name: 'Copy With Voice' });
    tempDirs.push(copy.projectRoot);
    const copiedAudio = await fs.readFile(path.join(copy.projectRoot, wav1Rel));
    expect(copiedAudio.length).toBeGreaterThan(100);

    // Portable source export includes the placed take WAV
    const exportedDir = await exportTimelineSources(afterSwitch, cutId);
    const manifest = JSON.parse(await fs.readFile(path.join(exportedDir, 'timeline.json'), 'utf8'));
    expect(manifest.sources).toHaveLength(1);
    const exportedWav = path.join(exportedDir, manifest.sources[0].artifacts.audio);
    expect((await fs.readFile(exportedWav)).length).toBe(copiedAudio.length);
  });
});
