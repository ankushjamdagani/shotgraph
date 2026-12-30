import { describe, expect, it } from 'vitest';
import { needsNoCamera } from '../../../../../../server/src/domain/shotSpec';
import { seedPrevisShot } from '../../../../../../server/src/domain/rehearsalIntent';
import { planFacts } from '../../../../../../server/src/domain/shotCameras';
import type { ProjectJob } from '../../../activity/projectJobs';
import type { FilmProject, VersionNode } from '../../../../types';
import type { SceneShotEntry } from '../../pipelineFlowModel';
import { cameraStepState } from './cameraState';

const plan = { id: 'plan-1', label: 'Wide', shotType: 'WS', action: 'She waits.', notes: '', duration: 4, locationId: 'yard' };

function state({ kind = 'plan', set = true, camera, approved = false, jobs, shot = {}, planned = {} }: {
  kind?: 'plan' | 'detail';
  set?: boolean; camera?: object; approved?: boolean; jobs?: Array<Partial<ProjectJob>>; shot?: Partial<SceneShotEntry>; planned?: object;
} = {}) {
  const now = { ...plan, ...planned };
  const scene = { id: 'scene-1', stage: 'scene', parentId: null, shotList: [now], artifacts: {} } as unknown as VersionNode;
  const cameras = camera ? [{ ...seedPrevisShot(plan as never, undefined, '16:9'), id: 'c1', number: 1, locationId: 'yard', madeFor: planFacts(plan as never), ...camera }] : [];
  const previs = { id: 'previs-1', stage: 'previs', parentId: 'scene-1', artifacts: {},
    previsShots: { 'plan-1': { cameras, lastNumber: 1, inUse: 'c1', ...(approved ? { approved: 'c1' } : {}) } } } as unknown as VersionNode;
  const project = {
    id: 'p', nodes: { 'scene-1': scene, 'previs-1': previs },
    assets: { yard: { id: 'yard', name: 'Yard', category: 'environment', variants: [], ...(set ? { builtPlaceId: 'set-1' } : {}) } },
    builtPlaces: { 'set-1': { id: 'set-1', name: 'Yard', versionId: 'v2', versions: [{ id: 'v2', kind }] } },
  } as unknown as FilmProject;
  return cameraStepState({
    project, scene, previs, jobs: jobs as ProjectJob[],
    shot: { plan: now, rehearsalState: camera ? (approved ? 'approved' : 'draft') : 'none', ...shot } as unknown as SceneShotEntry,
  });
}
const placeJob = (fields: Partial<ProjectJob>) => ({ id: 'j', registry: 'place' as const, assetIds: ['yard'], startedAt: 1, title: 'Yard: Trying it with the shots', ...fields });
const inSet = { stagedIn: { placeId: 'set-1', versionId: 'v2' } };

describe('what the Camera step shows', () => {
  it('no camera for a shot that needs none, even if it once had one', () => {
    expect(state({ planned: { noCamera: true }, camera: inSet })).toEqual({ kind: 'no-camera-needed' });
  });

  it('a camera somebody worked on, although the plan by itself needs none', () => {
    const insert = { shotType: 'Insert', movement: 'static', action: 'A key on the table.' };
    expect(needsNoCamera({ ...plan, ...insert } as never)).toBe(true);
    expect(state({ planned: insert })).toEqual({ kind: 'no-camera-needed' });
    // It was approved for the plan before, so it is shown with that said.
    expect(state({ planned: insert, camera: inSet, approved: true }).kind).toBe('plan-changed');
  });

  it('the missing set, by the name of its place', () => {
    expect(state({ set: false })).toEqual({ kind: 'no-set', place: { locationId: 'yard', name: 'Yard' } });
  });

  it('the set on its way, or why it was not made; the newest job decides', () => {
    expect(state({ set: false, jobs: [placeJob({ status: 'waiting' })] })).toMatchObject({ kind: 'making-set', jobId: 'j', words: 'Trying it with the shots', follows: false });
    expect(state({ set: false, jobs: [placeJob({ status: 'failed', error: 'No answer.' })] })).toMatchObject({ kind: 'set-failed', error: 'No answer.' });
    expect(state({ set: false, jobs: [placeJob({ status: 'failed' }), placeJob({ id: 'j2', status: 'waiting', startedAt: 2 })] })).toMatchObject({ kind: 'making-set', jobId: 'j2' });
    expect(state({ set: false, jobs: [placeJob({ status: 'failed', assetIds: ['road'] })] }).kind).toBe('no-set');
  });

  it('a shot that waits for its set, which cancels only its own camera', () => {
    const shot = { cameraJob: { state: 'working', jobId: 'b1', waitsForSet: true } } as const;
    expect(state({ set: false, shot, jobs: [placeJob({ status: 'waiting', title: 'Yard: Planning' })] }))
      .toEqual({ kind: 'making-set', place: { locationId: 'yard', name: 'Yard' }, jobId: 'b1', words: 'Planning', follows: true });
    expect(state({ set: false, shot })).toMatchObject({ kind: 'making-set', jobId: 'b1', words: undefined });
  });

  it('a set that no camera can be placed in has to be made again', () => {
    expect(state({ kind: 'detail' })).toEqual({ kind: 'no-set', place: { locationId: 'yard', name: 'Yard' }, again: true });
  });

  it('a camera being set up only while its job says so', () => {
    expect(state({ shot: { cameraJob: { state: 'working', jobId: 'b1' } } })).toEqual({ kind: 'setting-up', jobId: 'b1' });
    expect(state({ camera: { making: 'gone' }, shot: { rehearsalState: 'none' } }).kind).toBe('not-set-up');
  });

  it('why the camera was not set up', () => {
    expect(state({ shot: { cameraJob: { state: 'failed', error: 'No answer.' } } })).toEqual({ kind: 'failed', error: 'No answer.' });
  });

  it('that nobody asked for a camera yet, also when it was only opened', () => {
    expect(state().kind).toBe('not-set-up');
    expect(state({ camera: {}, shot: { emptyCamera: true } }).kind).toBe('not-set-up');
  });

  it('the camera, approved or not, and what changed under it', () => {
    expect(state({ camera: inSet }).kind).toBe('ready');
    expect(state({ camera: inSet, approved: true }).kind).toBe('done');
    expect(state({ camera: inSet, approved: true, planned: { action: 'She runs.' } }).kind).toBe('plan-changed');
    expect(state({ camera: { stagedIn: { placeId: 'set-1', versionId: 'v1' } } }).kind).toBe('set-changed');
  });

  it('nothing about a changed set once the camera was kept in it, or while its approval still counts', () => {
    const old = { stagedIn: { placeId: 'set-1', versionId: 'v1' } };
    expect(state({ camera: old, approved: true }).kind).toBe('done');
    expect(state({ camera: old, approved: true, shot: { rehearsalState: 'stale' } }).kind).toBe('set-changed');
    expect(state({ camera: { ...old, approvedRehearsal: { keptIn: 'v2' } }, shot: { rehearsalState: 'stale' }, approved: true }).kind).not.toBe('set-changed');
  });

  it('a camera without a set as ready', () => {
    expect(state({ set: false, camera: {} }).kind).toBe('ready');
  });
});
