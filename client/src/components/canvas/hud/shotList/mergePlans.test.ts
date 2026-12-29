import { describe, expect, it } from 'vitest';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { mergePlans } from './mergePlans';

const plan = (id: string, extra: Partial<ShotPlan> = {}): ShotPlan => ({ id, action: 'Rain.', notes: '', duration: 2, ...extra });
const ids = (plans: ShotPlan[]) => plans.map((item) => item.id).join('');
const [a, b, c] = [plan('a'), plan('b'), plan('c')];

describe('mergePlans', () => {
  it.each([undefined, true, false])('keeps noCamera %s through an edit and merge', (noCamera) => {
    const before = { ...a, noCamera: noCamera === undefined ? true : undefined };
    const { plans } = mergePlans([before], [{ ...before, noCamera, action: 'Snow.' }], [{ ...before, duration: 3 }]);
    expect(plans[0].noCamera).toBe(noCamera);
  });

  it('gives each field to whoever changed it', () => {
    const { plans, conflicts } = mergePlans([a], [{ ...a, action: 'Snow.' }], [{ ...a, subjectAssetIds: ['tom'], duration: 3 }]);
    expect(plans[0]).toMatchObject({ action: 'Snow.', subjectAssetIds: ['tom'], duration: 3 });
    expect(conflicts).toEqual([]);
  });

  it('agrees on the same change and reports different ones', () => {
    const snow = { ...a, action: 'Snow.' };
    expect(mergePlans([a], [snow], [snow]).conflicts).toEqual([]);
    const both = [[a], [snow], [{ ...a, action: 'Fog.', notes: 'Low light' }]] as const;
    expect(mergePlans([...both[0]], [...both[1]], [...both[2]])).toMatchObject({ plans: [{ action: 'Snow.', notes: 'Low light' }], conflicts: [{ planId: 'a', field: 'action' }] });
    expect(mergePlans([...both[0]], [...both[1]], [...both[2]], 'incoming').plans[0].action).toBe('Fog.');
  });

  it('compares subjects as a whole, and everyone is not nobody', () => {
    const list = (subjectAssetIds?: string[]) => [plan('a', { subjectAssetIds })];
    expect(mergePlans(list(['x']), list(['x', 'y']), list(['x', 'z'])).conflicts).toEqual([{ planId: 'a', field: 'subjectAssetIds' }]);
    expect(mergePlans(list(), list(), list([])).plans[0].subjectAssetIds).toEqual([]);
    expect(mergePlans(list([]), list(undefined), list([])).plans[0].subjectAssetIds).toBeUndefined();
  });

  it('drops a plan deleted on one side unless the other worked on it', () => {
    expect(ids(mergePlans([a, b], [a, b], [a]).plans)).toBe('a');
    expect(ids(mergePlans([a, b], [a], [a, b]).plans)).toBe('a');
    const edited = { ...b, action: 'Snow.' };
    expect(mergePlans([a, b], [a, edited], [a])).toMatchObject({ plans: [{ id: 'a' }, { id: 'b' }], conflicts: [{ planId: 'b', field: 'plan' }] });
    const removed = mergePlans([a, b], [a], [a, edited]);
    expect([ids(removed.plans), removed.conflicts.length]).toEqual(['a', 1]);
    expect(ids(mergePlans([a, b], [a], [a, edited], 'incoming').plans)).toBe('ab');
  });

  it('keeps new plans from both sides in their place', () => {
    expect(ids(mergePlans([a, b], [a, plan('x'), b], [a, b, plan('y')]).plans)).toBe('axby');
    expect(ids(mergePlans([a, b], [a, b], [plan('y'), a, b]).plans)).toBe('yab');
  });

  it('takes an order one side changed, and reports two', () => {
    expect(ids(mergePlans([a, b, c], [a, b, c], [c, a, b]).plans)).toBe('cab');
    expect(ids(mergePlans([a, b, c], [b, a, c], [a, b, c]).plans)).toBe('bac');
    const both = mergePlans([a, b, c], [b, a, c], [c, a, b]);
    expect([ids(both.plans), both.conflicts]).toEqual(['bac', [{ planId: '', field: 'order' }]]);
  });

  it('always takes pictures from the server', () => {
    const frame = { id: 'f', mediaUrl: 'f.png', source: 'generated', createdAt: '' } as ShotPlan['frame'];
    const { plans, conflicts } = mergePlans([a], [{ ...a, action: 'Snow.' }], [{ ...a, frame }]);
    expect(plans[0]).toMatchObject({ frame, action: 'Snow.' });
    expect(conflicts).toEqual([]);
  });

  it('keeps "no camera", and takes its removal from the server', () => {
    const still = { ...a, noCamera: true as const };
    expect(mergePlans([a], [still], [a]).plans[0].noCamera).toBe(true);
    expect(mergePlans([still], [{ ...still, action: 'Snow.' }], [a]).plans[0]).not.toHaveProperty('noCamera');
  });
});
