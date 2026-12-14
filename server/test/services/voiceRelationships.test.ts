import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIO_SOURCE_NODE_TYPE,
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
  resolveVoiceControllerTranscript,
} from '../../src/domain/voice.js';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { createAssemblyNode } from '../../src/services/assembly.js';
import { applyGraphDeletion, previewGraphDeletion } from '../../src/services/graphDeletion.js';
import { ProjectService } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';
import {
  createOrOpenVoiceController,
  selectVoiceTake,
  updateVoiceController,
} from '../../src/services/voiceRelationships.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-rel-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Voice Graph Test', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

describe('Voice graph relationships and node creation (T02)', () => {
  it('creates/reopens root gen.voice linked to Script, supports relinking and manual mode, and preserves takes on script deletion', async () => {
    const { root, project } = await makeTempProject();
    const scriptId = Object.values(project.nodes).find((n) => n.stage === 'script')!.id;
    project.nodes[scriptId].prompt = 'Hello from the script.';

    // Create linked Voice controller idempotently
    const first = createOrOpenVoiceController(project, { scriptNodeId: scriptId });
    expect(first.created).toBe(true);
    expect(first.node.parentId).toBeNull();
    expect(first.node.type).toBe(VOICE_CONTROLLER_NODE_TYPE);
    expect(first.node.stage).toBe('voice');

    const reopened = createOrOpenVoiceController(project, { scriptNodeId: scriptId });
    expect(reopened.created).toBe(false);
    expect(reopened.node.id).toBe(first.node.id);

    // Explicit second controller on the same script
    const second = createOrOpenVoiceController(project, { scriptNodeId: scriptId, forceNew: true });
    expect(second.created).toBe(true);
    expect(second.node.id).not.toBe(first.node.id);

    // Add an owned take node to first controller
    const takeId = 'node_vt_1';
    await fs.writeFile(path.join(root, 'assets/voice/take1.wav'), 'RIFF....');
    project.nodes[takeId] = {
      id: takeId,
      type: VOICE_TAKE_NODE_TYPE,
      stage: 'voice_take',
      parentId: first.node.id,
      versionLabel: 'Take 1',
      title: 'Take 1',
      modelEngine: 'external',
      prompt: '',
      artifacts: { audioUrl: 'assets/voice/take1.wav' },
      voiceTake: {
        controllerId: first.node.id,
        requestId: 'req_1',
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        effectiveSettings: first.node.voiceController!.settings,
        transcriptSnapshot: 'Hello from the script.',
        inputFingerprint: 'fp_1',
        adapterVersion: 'gemini-tts-v1',
        durationSec: 1.5,
        sampleRate: 24000,
        channels: 1,
        contentHash: 'hash_1',
        createdAt: new Date().toISOString(),
      },
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };

    // Cannot select a take owned by another controller
    expect(() => selectVoiceTake(project, second.node.id, takeId)).toThrow(/different Voice controller/);
    // Cannot select a take with split ownership (parentId !== controllerId) or missing audio
    project.nodes.node_vt_split = {
      ...project.nodes[takeId],
      id: 'node_vt_split',
      parentId: second.node.id,
    };
    expect(() => selectVoiceTake(project, first.node.id, 'node_vt_split')).toThrow(/different Voice controller/);
    expect(() => selectVoiceTake(project, second.node.id, 'node_vt_split')).toThrow(/different Voice controller/);
    delete project.nodes.node_vt_split;

    project.nodes.node_vt_noaudio = {
      ...project.nodes[takeId],
      id: 'node_vt_noaudio',
      artifacts: {},
    };
    expect(() => selectVoiceTake(project, first.node.id, 'node_vt_noaudio')).toThrow(/valid audio file/);
    delete project.nodes.node_vt_noaudio;

    selectVoiceTake(project, first.node.id, takeId);
    expect(first.node.voiceController?.selectedTakeId).toBe(takeId);

    await ProjectService.saveProject(project);
    const reloaded = await ProjectService.loadProject(root);
    expect(reloaded.nodes[first.node.id].voiceController?.selectedTakeId).toBe(takeId);

    // Switch to manual mode and back
    updateVoiceController(reloaded, second.node.id, { source: { mode: 'manual', text: 'Manual line.' } });
    expect(
      Object.values(reloaded.edges ?? {}).some(
        (e) => e.targetNodeId === second.node.id && e.targetPortId === 'in_story',
      ),
    ).toBe(false);

    // Delete linked script (first remove scenes so script can be deleted)
    for (const scene of [...reloaded.scenes]) {
      const sceneNode = Object.values(reloaded.nodes).find((n) => n.sceneId === scene.id && n.stage === 'scene');
      if (sceneNode) {
        applyGraphDeletion(reloaded, previewGraphDeletion(reloaded, [sceneNode.id]));
      }
    }
    applyGraphDeletion(reloaded, previewGraphDeletion(reloaded, [scriptId]));

    // Controller and take survive, source does not silently switch to manual, brokenSource is exposed
    expect(reloaded.nodes[first.node.id]).toBeDefined();
    expect(reloaded.nodes[takeId]).toBeDefined();
    expect(reloaded.nodes[first.node.id].voiceController?.source.mode).toBe('linked-script');
    const resolved = resolveVoiceControllerTranscript(
      reloaded.nodes[first.node.id].voiceController!,
      reloaded.nodes,
    );
    expect(resolved.brokenSource).toBe(true);
    expect(reloaded.nodes[first.node.id].isStale).toBe(true);
    expect(reloaded.nodes[takeId].isStale).toBe(true);
    // Updating title on a broken-source controller remains allowed without losing brokenSource state
    updateVoiceController(reloaded, first.node.id, { title: 'Orphaned Narration' });
    expect(reloaded.nodes[first.node.id].title).toBe('Orphaned Narration');
    expect(reloaded.nodes[first.node.id].voiceController?.source.mode).toBe('linked-script');
    validateProject(reloaded);
  });

  it('keeps imported Sound distinct as source.audio at stage sound and protects timeline-used takes from deletion', async () => {
    const { root, project } = await makeTempProject();
    const cutId = 'node_cut_1';
    project.nodes[cutId] = {
      id: cutId,
      type: 'editor.video',
      stage: 'assembly',
      parentId: null,
      versionLabel: 'v1',
      title: 'Video',
      modelEngine: 'external',
      prompt: '',
      artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    project.timelines[cutId] = emptyTimeline('video', 30, 1280, 720);

    const soundNode = createAssemblyNode(project, cutId, 'node_sound_1', 'sound', 'BG Music');
    expect(soundNode.type).toBe(AUDIO_SOURCE_NODE_TYPE);
    expect(soundNode.stage).toBe('sound');

    // Placed Voice Take is blocked from graph deletion
    const { node: voiceCtrl } = createOrOpenVoiceController(project, { manualText: 'Line' });
    const wavPath = path.join(root, 'assets/voice/used_take.wav');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', wavPath]);
    project.nodes.take_used = {
      id: 'take_used',
      type: VOICE_TAKE_NODE_TYPE,
      stage: 'voice_take',
      parentId: voiceCtrl.id,
      versionLabel: 'Take 1',
      title: 'Placed Take',
      modelEngine: 'external',
      prompt: '',
      artifacts: { audioUrl: 'assets/voice/used_take.wav' },
      voiceTake: {
        controllerId: voiceCtrl.id,
        requestId: 'req_u',
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        effectiveSettings: voiceCtrl.voiceController!.settings,
        transcriptSnapshot: 'Line',
        inputFingerprint: 'fp_u',
        adapterVersion: 'gemini-tts-v1',
        durationSec: 0.2,
        sampleRate: 24000,
        channels: 1,
        contentHash: 'h_u',
        createdAt: new Date().toISOString(),
      },
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    project.timelines[cutId].lanes.push({ id: 'lane_s', name: 'Audio', kind: 'sound', volume: 1, muted: false });
    project.timelines[cutId].layers.push({
      id: 'layer_s',
      nodeId: 'take_used',
      kind: 'sound',
      laneId: 'lane_s',
      startFrame: 0,
      frames: 6,
      sourceStartSec: 0,
      x: 50,
      y: 50,
      scale: 1,
      opacity: 1,
      volume: 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    });

    const impact = previewGraphDeletion(project, [voiceCtrl.id]);
    expect(impact.blocker).toContain('Placed Take');
    expect(() => applyGraphDeletion(project, impact)).toThrow(/placed in a timeline/);
  });
});
