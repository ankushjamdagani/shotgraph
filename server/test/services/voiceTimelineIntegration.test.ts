import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { openFilmTimeline, populateFilmTimeline } from '../../src/services/filmTimeline.js';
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

describe('timeline dialogue clips from script dialogue lines', () => {
  it('places preferred takes from active Script dialogue lines onto the film timeline', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-timeline-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Timeline Dialogue', {
      initGit: false,
      basePresetId: 'naturalist_doc',
    });
    const script = Object.values(project.nodes).find((n) => n.stage === 'script')!;
    const scene = Object.values(project.nodes).find((n) => n.stage === 'scene')!;
    scene.artifacts.scriptSceneId = 'sc_1';
    if (scene.shotList?.[0]) {
      scene.shotList[0].beatIds = ['dlg_1'];
    } else {
      scene.shotList = [{ id: 'p_1', action: 'Mara speaks.', notes: '', shotSize: 'MCU', duration: 3, beatIds: ['dlg_1'] }];
    }
    script.artifacts.scenes = bindScreenplayAssets(project, script, [
      {
        id: 'sc_1',
        slugline: 'INT. ROOM - DAY',
        objective: '',
        elements: [
          { id: 'dlg_1', kind: 'dialogue', speaker: 'Mara', line: 'Check the timeline.', channel: 'on_screen' },
        ],
      },
    ]).scenes;
    syncFixtureScriptScenes(project, script.id);
    await ProjectService.saveProject(project);

    const service = new VoiceGenerationService(
      new VoiceProviderRegistry([createDeterministicTestVoiceProvider({ id: 'gemini' })]),
    );
    const p1 = await ProjectService.loadProject(root, { trackOpened: false });
    await service.startLineVoiceGeneration(p1, script.id, 'dlg_1', {
      revision: p1.revision ?? 0,
      providerId: 'gemini',
      modelId: 'test-tts-v1',
    });
    await service.waitForAllWorkers();

    const p2 = await ProjectService.loadProject(root, { trackOpened: false });
    openFilmTimeline(p2);
    const cut = p2.timelines[p2.activeWorkingCutId!];
    cut.lanes.push({ id: 'editorial-dialogue', name: 'Dialogue', kind: 'sound', volume: 1, muted: false });
    populateFilmTimeline(p2);
    const dialogueLayer = cut.layers.find((l) => l.laneId === 'editorial-dialogue');
    expect(dialogueLayer).toBeDefined();
    const audioNode = p2.nodes[dialogueLayer!.nodeId];
    expect(audioNode?.filmTimelineSource).toMatchObject({
      ownerId: script.id,
      itemId: 'dlg_1',
      kind: 'dialogue',
    });

    // Switching activeScriptId reconciles automatic dialogue placements to the new Active Script
    const script2 = {
      ...structuredClone(p2.nodes[script.id]),
      id: 'node_script_b',
      title: 'Script B',
      versionOfId: script.id,
    };
    p2.nodes[script2.id] = script2;
    const charId = (p2.nodes[script.id].artifacts.scenes![0].elements[0] as any).speakerId;
    const locId = p2.nodes[script.id].artifacts.scenes![0].locationId;
    script2.artifacts.scenes = [
      {
        id: 'sc_b',
        setting: 'INT',
        locationId: locId,
        timeOfDay: 'NIGHT',
        slugline: 'INT. ROOM - NIGHT',
        objective: '',
        elements: [
          { id: 'dlg_b', kind: 'dialogue', speakerId: charId, speaker: 'Mara', line: 'Branch B line.', channel: 'on_screen' },
        ],
      },
    ];
    syncFixtureScriptScenes(project, script2.id);
    p2.activeScriptId = script2.id;
    populateFilmTimeline(p2);
    expect(cut.filmScriptId).toBe(script2.id);
    const bLayer = cut.layers.find((l) => l.laneId === 'editorial-dialogue');
    expect(bLayer).toBeDefined();
    expect(p2.nodes[bLayer!.nodeId]?.filmTimelineSource).toMatchObject({
      ownerId: script2.id,
      itemId: 'dlg_b',
      kind: 'dialogue',
    });
    expect(audioNode?.artifacts.audioUrl).toMatch(/^assets\/voice\/takes\/vt_/);
  });
});
