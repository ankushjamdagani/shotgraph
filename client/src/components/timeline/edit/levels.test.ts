import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../../types';
import type { PipelineFlowModel, SceneFlowEntry, SceneShotEntry } from '../../writing/pipelineFlowModel';
import type { AssemblyShot } from '../assemblyModel';
import { cameraFacts, levelNotes, openingLevel, shotOfClip } from './levels';

const shot = (extra: Partial<SceneShotEntry> = {}) => ({
  id: 'p1', plan: { id: 'p1', action: '', notes: '', shotType: 'CU', lens: '35mm Prime', movement: 'static' }, shotNode: { id: 'shot' },
  rehearsalState: 'approved', hasFrames: true, beats: [{}, {}], dots: { sketch: true, previs: true, keyframe: true, take: true }, ...extra,
}) as unknown as SceneShotEntry;
const scene = (shots: SceneShotEntry[], otherAngles: SceneShotEntry[] = []) => ({ index: 0, sceneNode: { id: 'scene' }, shots, otherAngles }) as unknown as SceneFlowEntry;
const take = { id: 'take', stage: 'footage', parentId: 'shot', artifacts: { mediaUrl: 'a.mp4' } };
const project = { nodes: { shot: { id: 'shot' }, take } } as unknown as FilmProject;
const clip = (extra: Partial<AssemblyShot> = {}) => ({ id: 'c', takeId: 'take', panelOrigin: { ownerId: 'scene', itemId: 'p1' }, ...extra }) as AssemblyShot;
const notes = (entry: SceneShotEntry, from = project) => Object.fromEntries(
  Object.entries(levelNotes(from, { scene: scene([entry]), shot: entry }, clip())).map(([level, { note, warn }]) => [level, warn ? `${note}!` : note]));

describe('shot levels', () => {
  it('finds the shot by the angle its clip plays', () => {
    const flow = { scenes: [scene([shot()], [shot({ id: 'p2', plan: { id: 'p2' } as never })])] } as unknown as PipelineFlowModel;
    expect(shotOfClip(flow, clip())?.shot.id).toBe('p1');
    expect(shotOfClip(flow, clip({ angle: 'p2' }))?.shot.id).toBe('p2');
    expect(shotOfClip(flow, clip({ panelOrigin: { ownerId: 'elsewhere', itemId: 'p1' } }))).toBeUndefined();
    expect(shotOfClip(flow, clip({ panelOrigin: undefined }))).toBeUndefined();
    expect(shotOfClip(flow, clip({ panelOrigin: undefined, nodeId: 'shot' }))?.shot.id).toBe('p1');
  });

  it('says what each level holds, and what the next one waits for', () => {
    expect(notes(shot())).toEqual({ script: '2 lines', camera: 'CU, 35 mm', frame: 'Approved', take: '1 take' });
    const none = { nodes: { shot: { id: 'shot' } } } as unknown as FilmProject;
    const bare = { sketch: true, previs: false, keyframe: false, take: false };
    expect(notes(shot({ rehearsalState: 'none', hasFrames: false, beats: [], dots: bare }), none))
      .toEqual({ script: 'No lines', camera: 'Not set up!', frame: 'Needs a camera', take: 'Needs a frame' });
    expect(notes(shot({ hasFrames: false, dots: bare }), none)).toMatchObject({ frame: 'Not made yet!', take: 'Needs a frame' });
  });

  it('flags everything below a camera that changed', () => {
    expect(notes(shot({ rehearsalState: 'stale' }))).toEqual({ script: '2 lines', camera: 'Changed since!', frame: 'Old camera!', take: 'Old camera!' });
  });

  it('opens on the furthest level there is something to do in', () => {
    const dots = { sketch: true, previs: true, keyframe: false, take: false };
    expect(openingLevel(shot())).toBe('take');
    expect(openingLevel(shot({ dots, hasFrames: false }))).toBe('frame');
    expect(openingLevel(shot({ dots, hasFrames: false, rehearsalState: 'none' }))).toBe('camera');
  });

  it('names the camera the way people say it', () => {
    expect(cameraFacts({ nodes: {} } as never, { scene: scene([]), shot: shot() })).toEqual({ size: 'CU', lens: '35 mm', move: 'Holds still' });
  });
});
