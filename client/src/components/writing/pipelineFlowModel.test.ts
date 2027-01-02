import { planFacts } from '../../../../server/src/domain/shotCameras';
import { oneCamera } from '../../../../server/test/helpers/cameras';
import { seedPrevisShot } from '../../../../server/src/domain/rehearsalIntent';
import { emptyTimeline } from '../../../../server/src/domain/timeline';
import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../types';
import { buildPipelineFlowModel, frameChoices } from './pipelineFlowModel';
import { shotStatus } from './shotStatus';

function makeNode(
  partial: Partial<VersionNode> & Pick<VersionNode, 'id' | 'stage' | 'title'>,
): VersionNode {
  return {
    parentId: null,
    versionLabel: 'v1.0',
    type: 'story.concept',
    position: { x: 0, y: 0 },
    prompt: '',
    artifacts: {},
    ...partial,
  } as VersionNode;
}

describe('buildPipelineFlowModel', () => {
  it('connects script scenes to scene plans, previs, shots, and combined cut order', () => {
    const scriptNode = makeNode({
      id: 'script-1',
      stage: 'script',
      title: 'Script 1',
      artifacts: {
        scenes: [
          {
            id: 'ss-1',
            setting: 'EXT',
            locationId: '',
            timeOfDay: 'NIGHT',
            slugline: 'EXT. ROOFTOP - NIGHT',
            objective: 'Recover the watch',
            elements: [],
          },
          {
            id: 'ss-2',
            setting: 'INT',
            locationId: '',
            timeOfDay: 'DAWN',
            slugline: 'INT. WORKSHOP - DAWN',
            objective: 'Inspect the gears',
            elements: [],
          },
        ],
      },
    });

    const scene1 = makeNode({
      id: 'scene-1',
      stage: 'scene',
      parentId: 'script-1',
      sceneId: 'ps-1',
      title: 'EXT. ROOFTOP - NIGHT',
      artifacts: { scriptSceneId: 'ss-1' },
      shotList: [
        {
          id: 'plan-1',
          label: 'Wide reveal',
          shotType: 'WS',
          action: 'She steps onto the roof.',
          notes: '',
          duration: 4.5,
          frame: { id: 'f1', mediaUrl: 'sketches/f1.png' } as any,
        },
        {
          id: 'plan-2',
          label: 'Close-up hand',
          shotType: 'CU',
          action: 'Fingers grab the brass watch.',
          notes: '',
          duration: 3.0,
        },
      ],
    });

    const scene2 = makeNode({
      id: 'scene-2',
      stage: 'scene',
      parentId: 'script-1',
      sceneId: 'ps-2',
      title: 'INT. WORKSHOP - DAWN',
      plannedDurationSec: 8,
      artifacts: { scriptSceneId: 'ss-2' },
    });

    const previs1 = makeNode({
      id: 'previs-1',
      stage: 'previs',
      parentId: 'scene-1',
      sceneId: 'ps-1',
      title: 'Rooftop Previs',
      previsShots: {
        'plan-1': oneCamera({
          camera: { lensFocalLength: '35mm Prime', cameraMovement: 'push_in' },
          approvedRehearsal: {
            id: 'reh-1',
            frames: { startUrl: 'previs/start.png' },
          },
        } as never),
      } as any,
    });

    const shot1 = makeNode({
      id: 'shot-1',
      stage: 'shot',
      parentId: 'previs-1',
      sceneId: 'ps-1',
      title: 'Shot 1',
      artifacts: { metadata: { planId: 'plan-1' } },
      plannedDurationSec: 4.5,
      keyframes: {
        takes: [{ id: 'kf-1', kind: 'keyframe', which: 'start', mediaUrl: 'keyframes/kf1.png' }],
        approval: { startFrameId: 'kf-1' },
      } as any,
    });

    const take1 = makeNode({
      id: 'take-1',
      stage: 'footage',
      parentId: 'shot-1',
      sceneId: 'ps-1',
      title: 'Take 1',
      artifacts: { mediaUrl: 'takes/t1.mp4' },
    });

    const project = {
      id: 'proj-1',
      name: 'Watchmaker',
      projectRoot: '/tmp/watchmaker',
      targetDurationSec: 20,
      aspectRatio: '16:9',
      fps: 24,
      activeScriptId: 'script-1',
      scenes: [
        { id: 'ps-1', name: 'EXT. ROOFTOP - NIGHT', targetDurationSec: 7.5 },
        { id: 'ps-2', name: 'INT. WORKSHOP - DAWN', targetDurationSec: 8 },
      ],
      activeWorkingCutId: 'cut',
      timelines: { cut: { ...emptyTimeline(), takes: { 'shot-1': 'take-1' } } },
      styleMarkdown: '',
      styleTokens: {},
      nodes: {
        'script-1': scriptNode,
        'scene-1': scene1,
        'scene-2': scene2,
        'previs-1': previs1,
        'shot-1': shot1,
        'take-1': take1,
      },
    } as unknown as FilmProject;

    const model = buildPipelineFlowModel(project, scriptNode);

    expect(model.scenes).toHaveLength(2);
    expect(model.scenes[0].previsNode?.id).toBe('previs-1');
    expect(model.scenes[0].shots).toHaveLength(2);
    expect(model.scenes[0].shots[0].bestLayer).toBe('take');
    expect(model.scenes[0].shots[0].dots).toEqual({
      sketch: true,
      previs: true,
      keyframe: true,
      take: true,
    });
    expect(model.scenes[0].shots[1].bestLayer).toBe('slate');
    expect(model.scenes[0].createdShotCount).toBe(1);
    expect(model.scenes[0].readyTakeCount).toBe(1);

    // Combined cut includes 2 shots from scene 1 + 1 placeholder for unplanned scene 2
    expect(model.combinedCut).toHaveLength(3);
    expect(model.combinedCut.map((c) => c.label)).toEqual([
      'Wide reveal',
      'Close-up hand',
      'INT. WORKSHOP - DAWN',
    ]);
    expect(model.totalCutDurationSec).toBeCloseTo(15.5);
  });

  it('places each line under the shot that covers it and names the next step', () => {
    const line = { id: 'b1', kind: 'dialogue', speakerId: 'a', speaker: 'MARA', line: 'Run.', channel: 'on_screen' };
    const cue = { id: 'b2', kind: 'cue', cueType: 'sound', description: 'Thunder' };
    const script = makeNode({
      id: 'script-1',
      stage: 'script',
      title: 'Script',
      artifacts: { scenes: [{ id: 'ss-1', slugline: 'EXT. ROOF', elements: [line, cue] }] } as any,
    });
    const scene = makeNode({
      id: 'scene-1',
      stage: 'scene',
      parentId: 'script-1',
      title: 'Roof',
      artifacts: { scriptSceneId: 'ss-1' },
      shotList: [{ id: 'p1', label: 'Wide', action: 'She runs.', notes: '', duration: 3, beatIds: ['b1'] }] as any,
    });
    const project = { id: 'p', nodes: { 'script-1': script, 'scene-1': scene } } as unknown as FilmProject;
    const [entry] = buildPipelineFlowModel(project, script).scenes;
    expect(entry.shots[0].beats.map((beat) => beat.id)).toEqual(['b1']);
    expect(entry.uncoveredBeats.map((beat) => beat.id)).toEqual(['b2']);
    expect(entry.shots[0].diagramUrl).toMatch(/^data:image\/svg/);
    expect(shotStatus(entry.shots[0])).toMatchObject({ label: 'Set up camera', step: 'plan' });
  });
});

describe('a camera that was not set up', () => {
  const plan = { id: 'plan-1', label: 'Wide', shotType: 'WS', action: 'She waits.', notes: '', duration: 4, locationId: 'yard' };
  const film = (previsShots: Record<string, unknown> | undefined, previsBlocking?: unknown) => {
    const script = makeNode({ id: 'script-1', stage: 'script', title: 'Script', artifacts: { scenes: [{ id: 'ss-1', setting: 'EXT', locationId: '', timeOfDay: 'DAY', slugline: 'EXT. YARD - DAY', objective: '', elements: [] }] } });
    const scene = makeNode({ id: 'scene-1', stage: 'scene', parentId: 'script-1', title: 'Yard', artifacts: { scriptSceneId: 'ss-1' }, shotList: [plan] as never });
    const previs = previsShots && makeNode({ id: 'previs-1', stage: 'previs', parentId: 'scene-1', title: 'Previs', previsShots, previsBlocking } as never);
    const project = {
      id: 'p', name: 'Film', aspectRatio: '16:9', fps: 24, scenes: [], styleTokens: {}, timeline: emptyTimeline(),
      assets: { yard: { id: 'yard', name: 'Yard', category: 'environment', builtPlaceId: 'set-1', variants: [] } },
      builtPlaces: { 'set-1': { id: 'set-1', name: 'Old yard', versionId: 'v1', versions: [] } },
      nodes: { 'script-1': script, 'scene-1': scene, ...(previs ? { 'previs-1': previs } : {}) },
    } as unknown as FilmProject;
    return { project, script };
  };
  const job = (item: Record<string, unknown>) => [{
    id: 'j', jobId: 'j', registry: 'previs-batch', nodeId: 'scene-1', status: 'complete', startedAt: 1, canCancel: false,
    items: [{ nodeId: 'scene-1', planId: 'plan-1', ...item }],
  }] as never;
  const first = ({ project, script }: ReturnType<typeof film>, jobs?: never) => buildPipelineFlowModel(project, script, jobs).scenes[0].shots[0];
  const seed = seedPrevisShot(plan as never, undefined, '16:9');
  const seeded = () => ({ 'plan-1': oneCamera({ ...seed, madeFor: planFacts(plan as never) }) });

  it('says why its set could not take it', () => {
    const shot = first(film(undefined), job({ status: 'skipped', reason: 'set.no_plan' }));
    expect(shot.cameraJob).toMatchObject({ state: 'failed', error: expect.stringContaining('The 3D set of Old yard has no plan') });
    expect(shotStatus(shot).label).toBe('No camera');
  });

  it('says nothing about a shot that was skipped because it is done', () => {
    expect(first(film(undefined), job({ status: 'skipped', reason: 'already.has_changes' })).cameraJob).toBeUndefined();
  });

  it('leaves out a batch that worked on another Previs', () => {
    const jobs = job({ status: 'skipped', reason: 'set.no_plan', previsId: 'previs-2' });
    expect(first(film(seeded()), jobs).cameraJob).toBeUndefined();
  });

  it('is still to be set up after it was only opened', () => {
    const shot = first(film(seeded()), job({ status: 'skipped', reason: 'set.no_plan', previsId: 'previs-1' }));
    expect(shot).toMatchObject({ emptyCamera: true, cameraJob: { state: 'failed' } });
    expect(shotStatus(shot).label).toBe('No camera');
  });

  it('is there to check once it was moved or placed', () => {
    expect(shotStatus(first(film({ 'plan-1': oneCamera({ ...seed, camera: { ...seed.camera, focalLengthMm: 85 } as never }) }))).label).toBe('Place it in the set');
    expect(shotStatus(first(film({ 'plan-1': oneCamera({ ...seed, stagedIn: { placeId: 'set-1', versionId: 'v1' } }) }))).label).toBe('Check camera');
  });
});

it('numbers the chosen start independently of approval and falls back to the newest start', () => {
  const shot = makeNode({
    id: 's', stage: 'shot', title: 'Door',
    keyframes: {
      takes: [
        { id: 'a', kind: 'keyframe' },
        { id: 'end', kind: 'keyframe', which: 'end' },
        { id: 'b', kind: 'keyframe', which: 'start' },
        { id: 'c', kind: 'keyframe', which: 'start' },
      ],
      selection: { startFrameId: 'b' },
      approval: { startFrameId: 'a' },
    } as VersionNode['keyframes'],
  });
  const { frames, working } = frameChoices(shot);
  expect(frames.map(frame => frame.id)).toEqual(['a', 'b', 'c']);
  expect(working).toBe(frames[1]);
  shot.keyframes!.selection.startFrameId = 'gone';
  expect(frameChoices(shot).working?.id).toBe('c');
});
