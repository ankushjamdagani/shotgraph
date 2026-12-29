import { oneCamera } from '../helpers/cameras.js';
import { registerTimelineAngleRoutes } from '../../src/routes/timelineAngleRoutes.js';
import { addAngle } from '../../src/domain/storyboard.js';
import { boardCuts } from '../../src/domain/cutContinuity.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import { VoiceProviderRegistry, createDeterministicTestVoiceProvider } from '../../src/services/voiceProviders.js';
import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { dialogueFit, fitDuration } from '../../src/domain/dialogueFit.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { panelPreview, timingPlan } from '../../src/domain/panelTiming.js';
import { voiceSettingsSchema } from '../../src/domain/voiceContracts.js';
import { openFilmTimeline, populateFilmTimeline, switchAngle } from '../../src/services/filmTimeline.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { registerTimelineTimingRoutes } from '../../src/routes/timelineTimingRoutes.js';
import { SystemVoiceProvider, parseSystemVoices } from '../../src/services/systemVoiceProvider.js';

function fixture() {
  const elements = [
    { id: 'a', kind: 'dialogue', speaker: 'A', line: 'One' },
    { id: 'cue', kind: 'cue', cueType: 'music', description: 'Bell' },
    { id: 'b', kind: 'dialogue', speaker: 'B', line: 'Two' },
  ];
  const project = {
    id: 'p', revision: 3, activeScriptId: 'script', fps: 20, aspectRatio: '16:9', targetDurationSec: 4,
    timelines: {}, scenes: [], assets: {}, nodes: {
      script: { id: 'script', stage: 'script', artifacts: { scenes: [{ id: 's', slugline: 'INT. HOME', elements }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 's' }, shotList: [
        { id: 'first', action: '', duration: 2 }, { id: 'second', action: '', duration: 0.7, beatIds: ['a', 'cue', 'b'] },
      ] },
      sound: { id: 'sound', stage: 'sound', artifacts: {}, soundItems: [{ id: 'item', title: 'Bell',
        cue: { scriptNodeId: 'script', scriptSceneId: 's', elementId: 'cue' }, spec: { takes: [] } }] },
    },
  } as unknown as FilmProject;
  openFilmTimeline(project);
  populateFilmTimeline(project);
  const doc = project.timelines[project.activeWorkingCutId!];
  return { project, doc, elements, panel: project.nodes.scene.shotList![1] };
}

describe('sound-first animatic', () => {
  it('uses only intervening pauses, one-frame tolerance and a readiness warning', () => {
    const { project, panel } = fixture();
    expect(dialogueFit(project, 'scene')).toEqual([{ planId: 'second', needSec: expect.closeTo(1.55), haveSec: 0.7, source: 'estimate' }]);
    expect(evaluateProjectReadiness(project).items.find(item => item.id === 'dialogue-fit-scene-second')?.severity).toBe('warning');
    panel.duration = 1.5;
    expect(dialogueFit(project, 'scene')).toEqual([]);
    expect(fitDuration(1.551, 20)).toBe(1.6);
  });

  it('anchors dialogue and music, upgrades the placeholder and respects manual placement', () => {
    const { project, doc } = fixture();
    expect(doc.layers.map(layer => layer.startFrame)).toEqual([40, 59, 59]);
    const music = doc.layers[1];
    expect(music).toMatchObject({ laneId: 'editorial-sound', frames: 30 });
    Object.assign(project.nodes.sound.soundItems![0].spec, { selectedTakeId: 't', takes: [{ id: 't', audioUrl: 'bell.wav', durationSec: 1 }] });
    populateFilmTimeline(project);
    expect(project.nodes[music.nodeId].artifacts.audioUrl).toBe('bell.wav');
    expect(music.frames).toBe(20);
    doc.sequence[0].frames = 60;
    doc.filmEdited = [doc.sequence[0].id];
    populateFilmTimeline(project);
    expect(music.startFrame).toBe(79);
    project.nodes.manual = { ...project.nodes[music.nodeId], id: 'manual', filmTimelineSource: undefined,
      editorialAudio: { ownerId: 'sound', itemId: 'item', takeId: 't', kind: 'sound' } };
    doc.layers.push({ ...music, id: 'manual', nodeId: 'manual' });
    populateFilmTimeline(project);
    expect(doc.layers.filter(layer => layer.laneId === 'editorial-sound').map(layer => layer.id)).toEqual(['manual']);
  });

  it('falls back to a stable dialogue cursor and ignores unrelated cue kinds', () => {
    const { project, doc, elements, panel } = fixture();
    panel.beatIds = [];
    elements[1].cueType = 'title';
    populateFilmTimeline(project);
    expect(doc.layers.map(layer => layer.startFrame)).toEqual([0, 19]);
    populateFilmTimeline(project);
    expect(doc.layers.map(layer => layer.startFrame)).toEqual([0, 19]);
  });

  it('protects moved cues, removes orphan placeholders and respects deletions', () => {
    const { project, doc, elements } = fixture();
    const layer = doc.layers[1];
    layer.laneId = 'editorial-dialogue';
    const [cue] = elements.splice(1, 1);
    populateFilmTimeline(project);
    expect(doc.layers).toContain(layer);
    layer.laneId = 'editorial-sound';
    populateFilmTimeline(project);
    expect(doc.layers).not.toContain(layer);
    elements.push(cue);
    populateFilmTimeline(project);
    expect(doc.layers.pop()?.id).toBe(layer.id);
    doc.filmEdited = [layer.id];
    populateFilmTimeline(project);
    expect(doc.layers).toHaveLength(2);
  });

  it('uses preview-only artwork and groups split placements even for a partial selection', () => {
    const { project, doc, panel } = fixture();
    const clip = doc.sequence[1];
    expect(panelPreview(project, clip.sourceId!)?.url).toMatch(/^data:image/);
    const scene = Object.values(project.nodes).find(node => node.shotList?.includes(panel))!;
    Object.assign(project.nodes, { previs: { id: 'previs', stage: 'previs', parentId: scene.id, artifacts: {}, previsShots: { [panel.id]: oneCamera({ approvedRehearsal: { frames: { startUrl: 'start.png' } } as never }) } } });
    expect(panelPreview(project, clip.sourceId!)).toEqual({ file: 'start.png' });
    clip.sourceId = 'replacement';
    clip.frames = 40;
    expect(timingPlan(project, doc).changed[0]).toMatchObject({ planId: 'second', toSec: 2, needsReapproval: true });
    doc.sequence.push({ ...clip, id: 'split' });
    expect(timingPlan(project, doc, [clip.id])).toEqual({ changed: [], ambiguous: [{ planId: 'second', placementIds: [clip.id, 'split'] }] });
  });

  it('rejects stale revisions and writes only selected durations', async () => {
    const { project, doc, panel } = fixture();
    const app = Fastify();
    registerTimelineTimingRoutes(app, async () => ({ project }));
    const save = vi.spyOn(ProjectService, 'saveProject').mockResolvedValue();
    try {
      doc.sequence.forEach(clip => { clip.frames = 27; });
      const post = (baseRevision: number) => app.inject({ method: 'POST', url: `/api/projects/p/timelines/${project.activeWorkingCutId}/timing-writeback`,
        payload: { placementIds: [doc.sequence[1].id], baseRevision } });
      expect((await post(2)).statusCode).toBe(409);
      expect((await post(3)).json()).toEqual({ changed: [{ planId: 'second', fromSec: 0.7, toSec: 1.35, needsReapproval: false }], ambiguous: [] });
      expect(panel.duration).toBe(1.35);
      expect(project.nodes.scene.shotList![0].duration).toBe(2);
      expect(save).toHaveBeenCalledTimes(1);
    } finally { save.mockRestore(); await app.close(); }
  });

  it('parses multiword system voice names', () => {
    expect(parseSystemVoices('Aman (India)  en_IN  # hello')[0].id).toBe('Aman (India)');
  });

  it('uses scratch when the default is unavailable', async () => {
    const fallback = createDeterministicTestVoiceProvider({ id: 'cloud' });
    const system = createDeterministicTestVoiceProvider({ id: 'system' });
    fallback.availability = async () => ({ status: 'missing_credentials' });
    system.listVoices = async () => [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }];
    const service = new VoiceGenerationService(new VoiceProviderRegistry([fallback, system]));
    const defaults = voiceSettingsSchema.parse({ providerId: 'cloud', modelId: 'cloud', voiceId: 'default' });
    const chosen = await service.sceneDefaults(defaults);
    expect(chosen.providerId).toBe(process.platform === 'darwin' ? 'system' : 'cloud');
  });

  it('produces PCM WAV with an installed system voice when available', async () => {
    const provider = new SystemVoiceProvider();
    const status = await provider.availability();
    if (process.platform !== 'darwin') return expect(status.status).toBe('unsupported_platform');
    if (status.status !== 'ready') return expect(status.status).toBe('unavailable');
    const voices = await provider.listVoices();
    const result = await provider.synthesize({ transcript: '-hello $(echo test)', voiceId: voices[0].id,
      language: 'en-US', modelId: 'say', timeoutMs: 10000, mode: 'full', compiledDirection: '' }, new AbortController().signal);
    expect(result.audioBytes.subarray(0, 4).toString()).toBe('RIFF');
    expect(result.audioBytes.readUInt32LE(24)).toBe(24000);
  }, 20000);
});

describe('placement coverage', () => {
  function grouped() {
    const data = fixture();
    const { project, panel, doc } = data;
    const board = project.nodes.scene;
    const [first] = board.shotList!;
    const panels = addAngle([first, panel], panel, 'reaction', 'other');
    board.shotList = panels;
    populateFilmTimeline(project);
    return { ...data, board, panels, clip: doc.sequence[1], timelineId: project.activeWorkingCutId! };
  }

  it('preserves identity, dialogue anchors, independent duplicates and edited trims across angle changes', () => {
    const { project, doc, clip, panels, board, timelineId } = grouped();
    expect(doc.sequence).toHaveLength(2);
    expect(boardCuts(project, board).map(cut => cut.toPlanId)).toEqual(['second']);
    expect(dialogueFit(project, 'scene').map(issue => issue.planId)).toEqual(['second']);
    const before = clip.sourceId;
    doc.sequence.push({ ...clip, id: 'copy' });
    doc.filmEdited = [clip.id, 'removed'];
    doc.filmSources!.push('removed');
    Object.assign(clip, { frames: 9, sourceStartSec: 0.25, volume: 0.4, shotId: 'old' });
    switchAngle(project, timelineId, clip.id, 'other');
    populateFilmTimeline(project);
    expect(clip).toMatchObject({ angle: 'other', frames: 9, sourceStartSec: 0.25, volume: 0.4, panelOrigin: { itemId: 'other' } });
    expect(clip.shotId).toBeUndefined();
    expect(clip.sourceId).not.toBe(before);
    expect(doc.sequence[2].sourceId).toBe(before);
    expect(doc.filmEdited).toEqual([clip.id, 'removed']);
    expect(doc.filmSources).toContain('removed');
    expect(doc.layers[0].startFrame).toBe(40);
    panels[2].reference = 'assets/new.png';
    populateFilmTimeline(project);
    expect(project.nodes[doc.filmAlternatives![clip.id]].filmTimelineSource?.itemId).toBe('other');
    switchAngle(project, timelineId, clip.id, 'other');
    expect(doc.filmAlternatives![clip.id]).toBeTruthy();
    switchAngle(project, timelineId, clip.id, 'second');
    expect(doc.filmAlternatives![clip.id]).toBeUndefined();
  });

  it('names the panel origin of a placement that has none, so its angles can be picked', () => {
    const { project, doc, clip } = grouped();
    const origin = clip.panelOrigin;
    delete clip.panelOrigin;
    doc.filmEdited = [clip.id];
    populateFilmTimeline(project);
    expect(clip.panelOrigin).toEqual(origin);
  });

  it('follows a new default, falls back after removal and keeps a deleted placement deleted', () => {
    const { project, doc, clip, panels, board, timelineId } = grouped();
    delete panels[1].coverageDefault;
    panels[2].coverageDefault = true;
    populateFilmTimeline(project);
    expect(clip.panelOrigin?.itemId).toBe('other');
    switchAngle(project, timelineId, clip.id, 'second');
    board.shotList = panels.filter(panel => panel.id !== 'second');
    populateFilmTimeline(project);
    expect(clip.angle).toBeUndefined();
    expect(clip.panelOrigin?.itemId).toBe('other');
    doc.sequence.pop();
    doc.filmEdited = [clip.id];
    populateFilmTimeline(project);
    expect(doc.sequence).toHaveLength(1);
  });

  it('checks revision under lock, group membership and the full preferred take trim', async () => {
    const { project, clip, panels, board, timelineId } = grouped();
    Object.assign(project.nodes, {
      previs: { id: 'previs', stage: 'previs', parentId: board.id, sceneId: 's', artifacts: {} },
      shot: { id: 'shot', stage: 'shot', parentId: 'previs', sceneId: 's', artifacts: { metadata: { planId: panels[2].id } } },
      take: { id: 'take', stage: 'footage', parentId: 'shot', artifacts: { mediaUrl: 'take.mp4', metadata: { durationSec: 1 } } },
    });
    project.timelines[timelineId].takes = { shot: 'take' };
    clip.sourceStartSec = 0.5;
    const app = Fastify();
    registerTimelineAngleRoutes(app, async () => ({ project }));
    const mutate = vi.spyOn(ProjectService, 'mutateProject').mockImplementation(async (_, fn) => {
      await fn(project);
      return project;
    });
    const post = (planId: string, baseRevision = 3) => app.inject({ method: 'POST',
      url: `/api/projects/p/timelines/${timelineId}/placements/${clip.id}/angle`, payload: { planId, baseRevision } });
    try {
      expect((await post('')).statusCode).toBe(400);
      expect((await post('other', 2)).statusCode).toBe(409);
      expect((await post('first')).statusCode).toBe(422);
      expect((await post('other')).statusCode).toBe(422);
      expect(clip.angle).toBeUndefined();
      project.nodes.take.artifacts.metadata!.durationSec = 2;
      expect((await post('other')).statusCode).toBe(200);
      expect(clip).toMatchObject({ sourceId: 'take', shotId: 'shot', angle: 'other' });
    } finally {
      mutate.mockRestore();
      await app.close();
    }
  });
});
