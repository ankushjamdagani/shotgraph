import { emptyTimeline } from '../../../../server/src/domain/timeline';
import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../types';
import { buildPipelineFlowModel } from './pipelineFlowModel';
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
        'plan-1': {
          camera: { lensFocalLength: '35mm Prime', cameraMovement: 'push_in' },
          approvedRehearsal: {
            id: 'reh-1',
            frames: { startUrl: 'previs/start.png' },
          },
        },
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
    expect(entry.shots[0].schematicUrl).toMatch(/^data:image\/svg/);
    expect(shotStatus(entry.shots[0])).toMatchObject({ label: 'Set up camera', step: 'plan' });
  });
});
