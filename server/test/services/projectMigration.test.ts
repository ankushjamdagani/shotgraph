import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIO_SOURCE_NODE_TYPE,
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
} from '../../src/domain/voice.js';
import { emptyTimeline, layerFrames } from '../../src/domain/timeline.js';
import { recordProjectHistory } from '../../src/services/projectHistory.js';
import { restoreProjectHistory } from '../../src/services/projectHistoryActions.js';
import {
  CURRENT_PROJECT_SCHEMA_VERSION,
  ProjectMigrationError,
  migrateProjectToCanonical,
} from '../../src/services/projectMigration.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function makeWav(
  filePath: string,
  freq = 440,
  duration = 0.5,
  sampleRate = 44100,
  channels = 1,
) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${freq}:sample_rate=${sampleRate}:duration=${duration}`,
    '-ac',
    String(channels),
    filePath,
  ]);
}

function buildLegacyV4Project(root: string): any {
  const cut = emptyTimeline('video', 30, 1280, 720);
  cut.lanes.push({ id: 'lane_a', name: 'Audio', kind: 'sound', volume: 0.8, muted: false });
  cut.layers.push(
    layerFrames(cut, {
      id: 'layer_script',
      nodeId: 'script_1',
      kind: 'sound',
      laneId: 'lane_a',
      offsetSec: 0.1,
      durationSec: 0.3,
      sourceStartSec: 0.05,
      volume: 0.9,
      fadeInSec: 0.05,
      fadeOutSec: 0.05,
    }),
    layerFrames(cut, {
      id: 'layer_sound',
      nodeId: 'sound_typed',
      kind: 'sound',
      laneId: 'lane_a',
      offsetSec: 0.4,
      durationSec: 0.3,
      volume: 0.6,
    }),
  );

  return {
    id: 'proj_v4',
    name: 'Legacy Film',
    projectRoot: root,
    targetDurationSec: 10,
    aspectRatio: '16:9',
    fps: 30,
    revision: 3,
    schemaVersion: 4,
    scenes: [],
    styleMarkdown: '# Style',
    styleTokens: {},
    timelines: { cut_1: cut },
    edges: {
      e_legacy_audio: {
        id: 'e_legacy_audio',
        sourceNodeId: 'script_1',
        sourcePortId: 'out_audio',
        targetNodeId: 'cut_1',
        targetPortId: 'in_audio',
        type: 'primary',
      },
    },
    nodes: {
      script_1: {
        id: 'script_1',
        stage: 'script',
        parentId: null,
        title: 'Opening Script',
        versionLabel: 'Variant A',
        modelEngine: 'external',
        prompt: 'Spoken opening line.',
        position: { x: 100, y: 100 },
        outputPorts: {
          out_story: { id: 'out_story', name: 'Beats', type: 'story', schemaUri: 'urn:vs:screenplay:v1', direction: 'output', allowMultiple: true },
          out_audio: { id: 'out_audio', name: 'Spoken Stem', type: 'audio', schemaUri: 'urn:vs:audio-stem:v1', direction: 'output', allowMultiple: true },
        },
        artifacts: {
          audioUrl: 'assets/voice/script_1_voice.wav',
          metadata: {
            voicePreset: 'narrator_daniel',
            transcript: 'Spoken opening line.',
            durationSec: 0.5,
          },
        },
        metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
      },
      script_2: {
        id: 'script_2',
        stage: 'script',
        parentId: null,
        title: 'Variant Script Sharing Audio',
        versionLabel: 'Variant B',
        modelEngine: 'external',
        prompt: 'Spoken opening line.',
        position: { x: 100, y: 400 },
        artifacts: {
          audioUrl: 'assets/voice/script_1_voice.wav',
          metadata: { voicePreset: 'narrator_daniel', durationSec: 0.5 },
        },
        metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
      },
      sound_typed: {
        id: 'sound_typed',
        type: 'assembly.sound',
        stage: 'voice',
        parentId: null,
        title: 'Room Tone',
        versionLabel: 'v1',
        modelEngine: 'external',
        prompt: '',
        position: { x: 500, y: 100 },
        artifacts: {
          audioUrl: 'assets/voice/room_tone.wav',
          metadata: { durationSec: 0.5, sourceFile: 'raw_footage/room.wav' },
        },
        metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
      },
      sound_untyped: {
        id: 'sound_untyped',
        stage: 'voice',
        parentId: null,
        title: 'Untyped Ambience',
        versionLabel: 'v1',
        modelEngine: 'external',
        prompt: '',
        position: { x: 500, y: 300 },
        artifacts: {
          audioUrl: 'assets/voice/ambience.wav',
          metadata: { durationSec: 0.5 },
        },
        metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
      },
      cut_1: {
        id: 'cut_1',
        type: 'editor.video',
        stage: 'assembly',
        parentId: null,
        title: 'Video',
        versionLabel: 'v1',
        modelEngine: 'external',
        prompt: '',
        position: { x: 900, y: 100 },
        artifacts: {},
        metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
      },
    },
  };
}

describe('Versioned v4 -> v5 migration (T10)', () => {
  it('migrates Script audio, shared paths, assembly.sound, untyped sound, timeline layers, and is idempotent', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-v5-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.mkdir(path.join(root, 'assets/voice'), { recursive: true });

    const scriptWav = path.join(root, 'assets/voice/script_1_voice.wav');
    const roomWav = path.join(root, 'assets/voice/room_tone.wav');
    const ambWav = path.join(root, 'assets/voice/ambience.wav');
    makeWav(scriptWav, 330, 0.5);
    makeWav(roomWav, 220, 0.5);
    makeWav(ambWav, 180, 0.5);
    const originalScriptBytes = await fs.readFile(scriptWav);

    const legacy = buildLegacyV4Project(root);
    const legacyText = JSON.stringify(legacy, null, 2);
    await fs.writeFile(path.join(root, '.studio/project.json'), legacyText);

    const migrated = await ProjectService.loadProject(root, { trackOpened: false });
    expect(migrated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);

    // Archival original snapshot preserved
    const archiveFiles = await fs.readdir(path.join(root, '.studio/migrations'));
    expect(archiveFiles.some((f) => f.startsWith('v4-to-v5-'))).toBe(true);
    expect(await fs.readFile(path.join(root, '.studio/project.json.v4.bak'), 'utf8')).toBe(legacyText);

    // Script audio fields & out_audio removed; two controllers disambiguated without merging
    expect(migrated.nodes.script_1.artifacts.audioUrl).toBeUndefined();
    expect(migrated.nodes.script_1.outputPorts?.out_audio).toBeUndefined();

    const ctrl1 = migrated.nodes.node_voice_mig_script_1;
    const take1 = migrated.nodes.node_voicetake_mig_script_1;
    const ctrl2 = migrated.nodes.node_voice_mig_script_2;
    const take2 = migrated.nodes.node_voicetake_mig_script_2;
    expect(ctrl1.type).toBe(VOICE_CONTROLLER_NODE_TYPE);
    expect(ctrl1.parentId).toBeNull();
    expect(ctrl1.voiceController?.selectedTakeId).toBe(take1.id);
    expect(take1.type).toBe(VOICE_TAKE_NODE_TYPE);
    expect(take1.voiceTake?.providerId).toBe('unknown');
    expect(take1.voiceTake?.voiceId).toBe('unknown');
    expect(take1.voiceTake?.migratedFrom?.presetHint).toBe('narrator_daniel');
    expect(ctrl2.id).not.toBe(ctrl1.id);
    expect(take2.id).not.toBe(take1.id);

    // Audio bytes untouched
    expect(await fs.readFile(scriptWav)).toEqual(originalScriptBytes);

    // Generic sound migrated to source.audio at stage sound
    expect(migrated.nodes.sound_typed).toMatchObject({ type: AUDIO_SOURCE_NODE_TYPE, stage: 'sound' });
    expect(migrated.nodes.sound_untyped).toMatchObject({ type: AUDIO_SOURCE_NODE_TYPE, stage: 'sound' });

    // Timeline placement rewritten to take1 while preserving trim, gain, fades
    const migratedLayer = migrated.timelines.cut_1.layers.find((l) => l.id === 'layer_script')!;
    expect(migratedLayer.nodeId).toBe(take1.id);
    expect(migratedLayer.sourceStartSec).toBeCloseTo(0.05, 3);
    expect(migratedLayer.volume).toBeCloseTo(0.9, 3);
    expect(migratedLayer.fadeInFrames).toBeGreaterThan(0);

    // Repeat load/migration is a no-op (idempotent)
    const reloaded = await ProjectService.loadProject(root, { trackOpened: false });
    expect(reloaded).toEqual(migrated);
    expect((await fs.readdir(path.join(root, '.studio/migrations'))).length).toBe(archiveFiles.length);
  });

  it('serializes concurrent v4 loads atomically without duplicate migration archives', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-conc-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.mkdir(path.join(root, 'assets/voice'), { recursive: true });
    makeWav(path.join(root, 'assets/voice/script_1_voice.wav'));
    makeWav(path.join(root, 'assets/voice/room_tone.wav'));
    makeWav(path.join(root, 'assets/voice/ambience.wav'));

    const legacy = buildLegacyV4Project(root);
    await fs.writeFile(path.join(root, '.studio/project.json'), JSON.stringify(legacy, null, 2));

    const [p1, p2, p3] = await Promise.all([
      ProjectService.loadProject(root, { trackOpened: false }),
      ProjectService.loadProject(root, { trackOpened: false }),
      ProjectService.loadProject(root, { trackOpened: false }),
    ]);

    expect(p1.schemaVersion).toBe(5);
    expect(p2.schemaVersion).toBe(5);
    expect(p3.schemaVersion).toBe(5);
    expect(Object.keys(p1.nodes)).toEqual(Object.keys(p2.nodes));
    const archives = (await fs.readdir(path.join(root, '.studio/migrations'))).filter((f) =>
      f.startsWith('v4-to-v5-') && f.endsWith('.json'),
    );
    expect(archives).toHaveLength(1);
  });

  it('restores and duplicates historical v4 snapshots using verified source audio metadata without guesses', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-history-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.mkdir(path.join(root, 'assets/voice'), { recursive: true });
    const scriptWav = path.join(root, 'assets/voice/script_1_voice.wav');
    // Distinct 48 kHz stereo audio (never matching guessed 24 kHz / mono defaults)
    makeWav(scriptWav, 330, 0.75, 48000, 2);
    makeWav(path.join(root, 'assets/voice/room_tone.wav'));
    makeWav(path.join(root, 'assets/voice/ambience.wav'));
    const actualBytes = await fs.readFile(scriptWav);
    const actualHash = createHash('sha256').update(actualBytes).digest('hex');

    const legacyV4 = buildLegacyV4Project(root) as FilmProject;
    // Strip legacy metadata durationSec to verify real disk probe sets exact values
    delete legacyV4.nodes.script_1.artifacts.metadata?.durationSec;
    await fs.writeFile(path.join(root, '.studio/project.json'), JSON.stringify(legacyV4, null, 2));

    // Record an authentic v4 snapshot in .studio/history before upgrading project
    const historyEntry = await recordProjectHistory(legacyV4, 'Legacy v4 edit', 'manual');
    const current = await ProjectService.loadProject(root, { trackOpened: false });
    expect(current.schemaVersion).toBe(5);

    const restored = await restoreProjectHistory(root, historyEntry.id, current.revision ?? 0);
    expect(restored.schemaVersion).toBe(5);
    const restoredTake = restored.nodes.node_voicetake_mig_script_1;
    expect(restoredTake.type).toBe(VOICE_TAKE_NODE_TYPE);
    expect(restoredTake.voiceTake?.sampleRate).toBe(48000);
    expect(restoredTake.voiceTake?.channels).toBe(2);
    expect(restoredTake.voiceTake?.contentHash).toBe(actualHash);
    expect(restoredTake.voiceTake?.durationSec).toBeCloseTo(0.75, 2);

    const copy = await ProjectService.duplicateProject(root, {
      historyId: historyEntry.id,
      revision: restored.revision ?? 0,
    });
    tempDirs.push(copy.projectRoot);
    expect(copy.schemaVersion).toBe(5);
    const copiedTake = copy.nodes.node_voicetake_mig_script_1;
    expect(copiedTake.voiceTake?.sampleRate).toBe(48000);
    expect(copiedTake.voiceTake?.channels).toBe(2);
    expect(copiedTake.voiceTake?.contentHash).toBe(actualHash);
    expect(copiedTake.voiceTake?.durationSec).toBeCloseTo(0.75, 2);

    // If the source audio becomes corrupt/missing on disk, historical restore and copy fail with ProjectMigrationError preserving files
    const liveBeforeFail = await fs.readFile(path.join(root, '.studio/project.json'), 'utf8');
    await fs.writeFile(scriptWav, Buffer.alloc(64, 0));
    await expect(
      restoreProjectHistory(root, historyEntry.id, restored.revision ?? 0),
    ).rejects.toMatchObject({ name: 'ProjectMigrationError', statusCode: 422 });
    await expect(
      ProjectService.duplicateProject(root, {
        historyId: historyEntry.id,
        revision: restored.revision ?? 0,
      }),
    ).rejects.toMatchObject({ name: 'ProjectMigrationError', statusCode: 422 });
    expect(await fs.readFile(path.join(root, '.studio/project.json'), 'utf8')).toBe(liveBeforeFail);
  });

  it('skips probing for pure v4 projects without audio and rejects invalid inspected metadata cleanly', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-fail-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.mkdir(path.join(root, 'assets/voice'), { recursive: true });

    // Pure non-audio v4 project needs no disk media probe
    const pureV4 = {
      id: 'proj_pure_v4',
      name: 'No Audio V4',
      projectRoot: '/nonexistent-should-not-probe',
      targetDurationSec: 10,
      aspectRatio: '16:9',
      fps: 24,
      revision: 0,
      schemaVersion: 4,
      scenes: [],
      edges: {},
      timelines: {},
      nodes: {
        script_only: {
          id: 'script_only',
          stage: 'script',
          parentId: null,
          title: 'Silent Script',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: 'Dialogue without generated audio yet.',
          position: { x: 0, y: 0 },
          artifacts: {},
          metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'idle' },
        },
      },
    };
    const pureResult = await migrateProjectToCanonical(pureV4, {
      inspectAudio: async () => {
        throw new Error('Should not probe projects without audio');
      },
    });
    expect(pureResult.migrated).toBe(true);
    expect(pureResult.project.schemaVersion).toBe(5);

    // Media-bearing v4 project rejects missing/invalid inspector fields rather than falling back to defaults
    const mediaV4 = buildLegacyV4Project(root);
    await expect(
      migrateProjectToCanonical(mediaV4, {
        projectRoot: root,
        inspectAudio: async () => ({
          durationSec: 1.0,
          sampleRate: 0,
          channels: 0,
          contentHash: 'deadbeef',
        }),
      }),
    ).rejects.toBeInstanceOf(ProjectMigrationError);

    // 1. Missing media file
    const missingMedia = buildLegacyV4Project(root);
    const missingText = JSON.stringify(missingMedia, null, 2);
    await fs.writeFile(path.join(root, '.studio/project.json'), missingText);
    await expect(ProjectService.loadProject(root, { trackOpened: false })).rejects.toMatchObject({
      statusCode: 422,
    });
    expect(await fs.readFile(path.join(root, '.studio/project.json'), 'utf8')).toBe(missingText);

    // 2. Ambiguous untyped voice node (has prompt/voicePreset without controller)
    makeWav(path.join(root, 'assets/voice/script_1_voice.wav'));
    makeWav(path.join(root, 'assets/voice/room_tone.wav'));
    makeWav(path.join(root, 'assets/voice/ambience.wav'));
    const ambiguous = buildLegacyV4Project(root);
    ambiguous.nodes.ambig = {
      id: 'ambig',
      stage: 'voice',
      parentId: null,
      title: 'Ambiguous Voice',
      versionLabel: 'v1',
      modelEngine: 'external',
      prompt: 'Ambiguous spoken words',
      position: { x: 0, y: 0 },
      artifacts: { audioUrl: 'assets/voice/room_tone.wav', metadata: { voicePreset: 'narrator_daniel' } },
      metadata: { createdAt: '2026-11-20T00:00:00.000Z', status: 'ready' },
    };
    const ambigText = JSON.stringify(ambiguous, null, 2);
    await fs.writeFile(path.join(root, '.studio/project.json'), ambigText);
    await expect(ProjectService.loadProject(root, { trackOpened: false })).rejects.toMatchObject({
      statusCode: 422,
    });
    expect(await fs.readFile(path.join(root, '.studio/project.json'), 'utf8')).toBe(ambigText);

    // 3. Interrupted migration recovery: stray temp/archive files don't block completing v4 -> v5
    await fs.mkdir(path.join(root, '.studio/migrations'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio/migrations/partial.tmp'), 'incomplete');
    const cleanV4 = buildLegacyV4Project(root);
    await fs.writeFile(path.join(root, '.studio/project.json'), JSON.stringify(cleanV4, null, 2));
    const recovered = await ProjectService.loadProject(root, { trackOpened: false });
    expect(recovered.schemaVersion).toBe(5);

    // 4. Unsupported schema version 3
    await expect(migrateProjectToCanonical({ ...cleanV4, schemaVersion: 3 })).rejects.toMatchObject({
      statusCode: 422,
    });
  });
});
