import { describe, expect, it } from 'vitest';
import { addAngle, makeDefault, type ShotPlan } from '../../../../server/src/domain/storyboard';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { changeShotLines, addShotAfter, coveredLines, deleteShot, duplicateShot, filmStops, roomTab, shotAngles, tabState } from './shotRoomModel';

const shot: ShotPlan = { id: 'a', action: 'Door opens', notes: '', shotType: 'MS' };
const stack = addAngle([shot, { ...shot, id: 'b' }], shot, 'reaction', 'c');
const ids = (plans: ShotPlan[]) => plans.map((plan) => plan.id);

describe('shot room', () => {
  it('reads Plan from the draft and the rest from the shot', () => {
    const entry = { rehearsalState: 'stale', bestLayer: 'take', dots: { take: true, keyframe: true }, status: { state: 'draft' }, shotNode: { sourceRehearsal: {} } } as unknown as SceneShotEntry;
    expect(tabState('plan', undefined, shot)).toBe('done');
    expect(tabState('plan', entry, { ...shot, action: ' ' })).toBe('empty');
    expect(tabState('plan', entry, { ...shot, shotType: undefined })).toBe('empty');
    expect(tabState('camera', entry, shot)).toBe('review');
    expect(tabState('take', entry, shot)).toBe('done');
    expect(tabState('take', { ...entry, status: { state: 'failed' } } as SceneShotEntry, shot)).toBe('review');
    expect(tabState('camera', { ...entry, rehearsalState: 'approved' }, shot)).toBe('done');
  });

  it('opens on the take once a frame is approved, unless one was chosen', () => {
    const entry = (dots: object) => ({ dots }) as unknown as SceneShotEntry;
    expect(roomTab('shots', undefined, entry({}))).toBe('frame');
    expect(roomTab('shots', undefined, entry({ keyframe: true }))).toBe('take');
    expect(roomTab('shots', 'frame', entry({ take: true }))).toBe('frame');
    expect(roomTab('previs', undefined, entry({}))).toBe('camera');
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
      stack.map((plan) => ({ ...plan, frameError: 'error', frameTakes: [] })),
      'c',
      'd',
    );
    expect(ids(copy)).toEqual(['a', 'c', 'd', 'b']);
    expect(copy[2]).toEqual({ ...shot, id: 'd', shotType: stack[1].shotType, label: expect.any(String) });
  });

  it('protects the last shot and promotes a surviving angle', () => {
    expect(deleteShot([shot], 'a')).toBeUndefined();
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

it.each(['a', 'c'])('changes the lines of all angles from %s, even after promotion', (id) => {
  const changed = changeShotLines(stack, id, ['one', 'two']);
  const promoted = makeDefault(changed, 'c');
  expect(shotAngles(promoted, 'c').map(plan => [plan.id, plan.beatIds])).toEqual([
    ['c', ['one', 'two']], ['a', ['one', 'two']],
  ]);
  expect(changed[2]).toBe(stack[2]);
});
