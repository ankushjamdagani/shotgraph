import { describe, expect, it } from 'vitest';
import {
  addCamera, approvedCamera, cameraInUse, camerasBeingMade, camerasHere, countingCamera, fillCamera, planChanges, planFacts, removeCamera,
} from '../../src/domain/shotCameras.js';
import type { ShotPlan } from '../../src/domain/storyboard.js';
import type { PrevisShot, RehearsalSnapshot } from '../../src/services/projectService.js';

const plan = (over: Partial<ShotPlan> = {}) => ({ id: 'p', action: 'She waits', notes: '', duration: 4, ...over }) as ShotPlan;
const facts = planFacts(plan());
const snapshot = { id: 'r' } as RehearsalSnapshot;
const shotWith = (...places: string[]) => {
  const shot: PrevisShot = { cameras: [], lastNumber: 0 };
  for (const locationId of places) addCamera(shot, { locationId, madeFor: facts });
  return shot;
};
const approve = (shot: PrevisShot, at: number) => {
  shot.cameras[at].approvedRehearsal = snapshot;
  shot.approved = shot.cameras[at].id;
};

describe('the cameras of a shot', () => {
  it('numbers cameras and never reuses a number', () => {
    const shot = shotWith('a', 'a');
    shot.cameras.splice(1, 1);
    expect(addCamera(shot, { locationId: 'a', madeFor: facts }).number).toBe(3);
  });

  it('counts the approved camera while another is in use', () => {
    const shot = shotWith('a', 'a');
    approve(shot, 0);
    expect(cameraInUse(shot, 'a')!.number).toBe(2);
    expect(countingCamera(shot, 'a')!.number).toBe(1);
  });

  it('does not take an old snapshot for an approval', () => {
    const shot = shotWith('a', 'a');
    shot.cameras[0].approvedRehearsal = snapshot;
    expect(approvedCamera(shot, 'a')).toBeUndefined();
    expect(countingCamera(shot, 'a')!.number).toBe(2);
  });

  it('ignores a camera of another place, and finds it again on return', () => {
    const shot = shotWith('a');
    approve(shot, 0);
    expect(countingCamera(shot, 'b')).toBeUndefined();
    expect(countingCamera(shot, '')).toBeUndefined();
    expect(approvedCamera(shot, 'a')!.number).toBe(1);
  });

  it('uses a camera that was made for no place anywhere', () => {
    expect(countingCamera(shotWith(''), 'a')!.number).toBe(1);
  });

  it('falls back to the newest camera at the place', () => {
    expect(cameraInUse(shotWith('a', 'a', 'b'), 'a')!.number).toBe(2);
  });

  it('keeps a camera that is being made out of everything until it is filled', () => {
    const shot = shotWith('a');
    const first = shot.inUse;
    const made = addCamera(shot, { locationId: 'a', madeFor: facts, making: 'job' });
    expect(shot.inUse).toBe(first);
    expect(camerasHere(shot, 'a')).toHaveLength(1);
    expect(camerasBeingMade(shot, 'a')).toEqual([made]);
    fillCamera(shot, made.id, { plannedDurationSec: 6 }, first);
    expect(cameraInUse(shot, 'a')).toMatchObject({ number: 2, plannedDurationSec: 6 });
    expect(camerasBeingMade(shot, 'a')).toEqual([]);
  });

  it('leaves the pick made while a camera was being made', () => {
    const shot = shotWith('a', 'a');
    const atClick = shot.inUse;
    const made = addCamera(shot, { locationId: 'a', madeFor: facts, making: 'job' });
    shot.inUse = shot.cameras[0].id;
    fillCamera(shot, made.id, {}, atClick);
    expect(cameraInUse(shot, 'a')!.number).toBe(1);
  });

  it('puts the approved camera in use after the one in use is deleted, else the newest here', () => {
    const shot = shotWith('a', 'a', 'b', 'a');
    removeCamera(shot, shot.cameras[3].id, 'a');
    expect(cameraInUse(shot, 'a')!.number).toBe(2);
    approve(shot, 0);
    removeCamera(shot, shot.cameras[1].id, 'a');
    expect(shot.inUse).toBe(shot.cameras[0].id);
  });
});

describe('what changed in the plan', () => {
  it.each([
    [['action', 'duration'], { action: 'She runs', duration: 5 }],
    [['shotType'], { shotType: 'CU' }],
    [['lens'], { lens: '85mm' }],
    [['movement'], { movement: 'push in' }],
    [['locationId'], { locationId: 'yard' }],
    [['subjectAssetIds'], { subjectAssetIds: ['alice'] }],
    [[], { reference: 'other.png', shotType: undefined, lens: '' }],
  ] as const)('names %j', (names, over) => {
    expect(planChanges({ madeFor: facts }, plan(over as Partial<ShotPlan>))).toEqual(names);
  });
});
