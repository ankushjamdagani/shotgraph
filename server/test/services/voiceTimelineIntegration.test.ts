import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { createCutVersion, deleteCutVersion, openFilmTimeline, populateFilmTimeline, scriptCutIds } from '../../src/services/filmTimeline.js';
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
      scene.shotList = [{ id: 'p_1', action: 'Mara speaks.', notes: '', shotType: 'MCU', duration: 3, beatIds: ['dlg_1'] }];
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
    // Each Script keeps its own cut versions: switching opens Script B's cut and leaves Script A's alone.
    const cutA = p2.activeWorkingCutId!;
    p2.activeScriptId = script2.id;
    populateFilmTimeline(p2);
    expect(p2.activeWorkingCutId).not.toBe(cutA);
    const cutB = p2.timelines[p2.activeWorkingCutId!];
    expect(cutB.filmScriptId).toBe(script2.id);
    expect(cut.filmScriptId).toBe(script.id);
    expect(cut.layers.some((l) => p2.nodes[l.nodeId]?.filmTimelineSource?.itemId === 'dlg_1')).toBe(true);
    const bLayer = cutB.layers.find((l) => l.laneId === 'editorial-dialogue');
    expect(bLayer).toBeDefined();
    expect(p2.nodes[bLayer!.nodeId]?.filmTimelineSource).toMatchObject({
      ownerId: script2.id,
      itemId: 'dlg_b',
      kind: 'dialogue',
    });
    expect(audioNode?.artifacts.audioUrl).toMatch(/^assets\/voice\/takes\/vt_/);
    p2.activeScriptId = script.id;
    populateFilmTimeline(p2);
    expect(p2.activeWorkingCutId).toBe(cutA);
  });

  it('duplicates another cut of the same script with its edits and choices', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cut-source-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Cut source', { initGit: false, basePresetId: 'naturalist_doc' });
    openFilmTimeline(project);
    populateFilmTimeline(project);
    const source = project.activeWorkingCutId!;
    const open = createCutVersion(project, 'Open', 'copy');
    project.timelines[source].sequence[0].frames += 7;
    project.sceneEdits = { [source]: { scene: {
      fps: project.fps, clips: [], layers: [], lanes: [], leads: {}, sources: [], edited: [], plans: ['one'],
    } } };
    project.variantChoices = { [source]: { scene: 'alternate' }, [open]: { scene: 'original' } };
    project.timelines.other = { ...project.timelines[source], filmScriptId: 'other-script' };
    expect(() => createCutVersion(project, 'Missing', 'copy', 'missing')).toThrow(expect.objectContaining({ statusCode: 404 }));
    expect(() => createCutVersion(project, 'Wrong script', 'copy', 'other')).toThrow(expect.objectContaining({ statusCode: 409 }));
    expect(project.activeWorkingCutId).toBe(open);

    const copy = createCutVersion(project, 'Festival', 'copy', source);
    expect(project.activeWorkingCutId).toBe(copy);
    expect(project.timelines[copy]).toEqual(project.timelines[source]);
    expect(project.sceneEdits[copy]).toEqual(project.sceneEdits[source]);
    expect(project.sceneEdits[copy].scene).not.toBe(project.sceneEdits[source].scene);
    expect(project.variantChoices[copy]).toEqual(project.variantChoices[source]);
    expect(project.variantChoices[copy]).not.toBe(project.variantChoices[source]);
  });

  it('cut versions copy or reassemble the open cut, stay with their Script and keep at least one', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cut-versions-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Cut versions', { initGit: false, basePresetId: 'naturalist_doc' });
    openFilmTimeline(project);
    populateFilmTimeline(project);
    const first = project.activeWorkingCutId!;
    const firstDoc = project.timelines[first];
    firstDoc.sequence[0].frames += 7;
    const copy = createCutVersion(project, 'Festival', 'copy');
    expect(project.activeWorkingCutId).toBe(copy);
    expect(project.nodes[copy]).toMatchObject({ title: 'Festival', stage: 'assembly' });
    expect(project.timelines[copy].sequence.map((c) => c.frames)).toEqual(firstDoc.sequence.map((c) => c.frames));
    expect(project.timelines[copy].filmScriptId).toBe(firstDoc.filmScriptId);
    const fresh = createCutVersion(project, 'Fresh', 'assembly');
    populateFilmTimeline(project);
    expect(project.timelines[fresh].sequence.length).toBe(firstDoc.sequence.length);
    expect(project.timelines[fresh].sequence[0].frames).toBe(firstDoc.sequence[0].frames - 7);
    expect(scriptCutIds(project, firstDoc.filmScriptId!)).toEqual([first, copy, fresh]);
    deleteCutVersion(project, fresh);
    expect(project.activeWorkingCutId).not.toBe(fresh);
    expect(project.nodes[fresh]).toBeUndefined();
    deleteCutVersion(project, copy);
    expect(project.activeWorkingCutId).toBe(first);
    expect(() => deleteCutVersion(project, first)).toThrow('at least one cut version');
  });
});
