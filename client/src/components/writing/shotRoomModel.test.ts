import { describe, expect, it } from 'vitest';
import { addAngle, makeDefault, type ShotPlan } from '../../../../server/src/domain/storyboard';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { addShotAfter, coveredLines, deleteShot, duplicateShot, filmStops, mostlyElsewhere, shotAngles, stepDot } from './shotRoomModel';

const shot: ShotPlan = { id: 'a', action: 'Door opens', notes: '', shotType: 'MS' };
const stack = addAngle([shot, { ...shot, id: 'b' }], shot, 'reaction', 'c');
const ids = (plans: ShotPlan[]) => plans.map((plan) => plan.id);

describe('shot room', () => {
  it('uses the draft for Plan and prioritizes review over an existing take', () => {
    const entry = { rehearsalState: 'stale', dots: { take: true }, status: { state: 'failed' }, shotNode: { sourceRehearsal: {} } } as unknown as SceneShotEntry;
    expect(stepDot('plan', undefined, shot)).toBe('done');
    expect(stepDot('plan', entry, { ...shot, action: ' ' })).toBe('empty');
    expect(stepDot('plan', entry, { ...shot, shotType: undefined })).toBe('empty');
    expect(stepDot('previs', entry, shot)).toBe('review');
    expect(stepDot('shots', entry, shot)).toBe('review');
    entry.status.state = 'stale';
    expect(stepDot('shots', entry, shot)).toBe('review');
    entry.status.state = 'draft';
    entry.rehearsalState = 'approved';
    expect(stepDot('shots', entry, shot)).toBe('done');
    expect(stepDot('previs', entry, shot)).toBe('done');
  });

  it('skips empty scenes and alternates', () => {
    const scenes = [[shot], [], [stack[2]]].map((cutPlans, index) => ({ index, cutPlans })) as SceneFlowEntry[];
    expect(filmStops(scenes)).toEqual([
      { sceneIndex: 0, planId: 'a' },
      { sceneIndex: 2, planId: 'b' },
    ]);
  });

  it('keeps the lead first and inserts after the stack', () => {
    expect(ids(shotAngles(makeDefault(stack, 'c'), 'a'))).toEqual(['c', 'a']);
    expect(ids(addShotAfter(stack, 'a', 'd'))).toEqual(['a', 'c', 'd', 'b']);
    const copy = duplicateShot(
      stack.map((plan) => ({ ...plan, linkedShotId: 'node', frameError: 'error', frameTakes: [] })),
      'c',
      'd',
    );
    expect(ids(copy)).toEqual(['a', 'c', 'd', 'b']);
    expect(copy[2]).toEqual({ ...shot, id: 'd', shotType: stack[1].shotType, label: expect.any(String) });
  });

  it('protects linked and last shots and promotes a surviving angle', () => {
    expect(deleteShot([shot], 'a')).toBeUndefined();
    expect(deleteShot([{ ...shot, linkedShotId: 'node' }, stack[2]], 'a')).toBeUndefined();
    const result = deleteShot(stack, 'a');
    expect(result?.next).toBe('c');
    expect(result?.plans[0].coverageGroupId).toBeUndefined();
  });

  it('reads covered beats in script order', () => {
    expect(
      coveredLines(
        [
          { id: '1', kind: 'action', description: 'Opens' },
          { id: '2', kind: 'silence', beatNote: 'Pause' },
          { id: '3', kind: 'dialogue', speaker: 'Jo', speakerId: 'j', channel: 'on_screen', line: 'Hi' },
        ],
        ['3', '1'],
      ),
    ).toEqual([
      { id: '1', text: 'Opens' },
      { id: '3', speaker: 'Jo', text: 'Hi' },
    ]);
  });
});

describe('mostlyElsewhere', () => {
  const at = (...places: (string | undefined)[]) =>
    mostlyElsewhere(places.map((locationId, i) => ({ id: `p${i}`, action: '', notes: '', locationId })));
  it('names the place only past half of the cut', () => {
    expect(at('car', undefined)).toBeUndefined();
    expect(at('car', 'roof', undefined)).toBeUndefined();
    expect(at(undefined, 'car', 'car')).toEqual({ locationId: 'car', count: 2, total: 3, reorders: undefined });
  });
  it('says how a split would reorder shots that cut back and forth', () => {
    expect(at('car', undefined, 'car')?.reorders).toBe('before');
    expect(at(undefined, 'car', 'car', 'car', undefined)?.reorders).toBe('after');
    expect(at('car', 'car', undefined)?.reorders).toBeUndefined();
  });
});
