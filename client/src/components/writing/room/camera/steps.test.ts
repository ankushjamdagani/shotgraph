import { describe, expect, it } from 'vitest';
import { samplePrevisObject, samplePrevisStance } from '../../../../../../server/src/domain/previs/motion';
import { previsLayoutSchema, resolveLookAt, type PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { addStep, look, looksAt, MAX_STEPS, movePerson, moveStep, stand, stepNear, stepsOf, stepWords, timeStep, walk, withSteps } from './steps';

const person = (name: string, position: [number, number, number], extra: Partial<PrevisObject> = {}): PrevisObject =>
  ({ name, kind: 'actor', shape: 'box', color: '#aa5500', position, size: [0.5, 1.8, 0.4], ...extra });
const tomas = person('Tomas', [0, 0.9, -4]);
const saved = (...objects: PrevisObject[]) => previsLayoutSchema.parse({ objects }).objects[0];

describe('steps of a person', () => {
  it('goes from standing to three steps, each with its own words', () => {
    let mara = person('Mara', [0, 0.9, 0], { facingDeg: 180 });
    expect(stepWords(mara, [mara, tomas])).toEqual(['Stands']);
    mara = saved(withSteps(mara, walk(mara, 0)), tomas);
    expect(stepWords(mara, [mara, tomas])).toEqual(['Stands', 'Steps closer']);
    expect(mara.motion![1].position[2]).toBeCloseTo(-1.5);
    mara = withSteps(mara, addStep(stepsOf(mara)));
    expect(mara.motion!.map(({ at }) => at)).toEqual([0, 0.5, 1]);
    expect(stepWords(mara, [mara, tomas])[2]).toBe('Stays');
    mara = saved(look(mara, 2, 'Lena'), tomas, person('Lena', [5, 0.9, -1.5]));
    expect(stepWords(mara, [mara, tomas])[2]).toBe('Looks at Lena');
    expect(looksAt(mara, 1)).toBeUndefined();
    expect(samplePrevisObject(mara, 0.5).yaw).toBeCloseTo(Math.PI);
    expect(samplePrevisObject(mara, 1).yaw).toBeCloseTo(Math.PI / 2);
  });

  it('keeps a walk without steps as it was drawn', () => {
    const before = person('Mara', [0, 0.9, 0], { endPosition: [2, 0.9, 1] });
    const after = withSteps(before, stepsOf(before));
    for (const at of [0, 0.3, 0.7, 1]) {
      const a = samplePrevisObject(before, at), b = samplePrevisObject(after, at);
      expect(b.position.distanceTo(a.position)).toBeLessThan(1e-9);
      expect(b.yaw).toBeCloseTo(a.yaw);
    }
  });

  it('sits down at one step and leaves the next as it was', () => {
    const mara = withSteps(tomas, addStep(addStep(stepsOf(tomas))));
    const sits = withSteps(mara, stand(mara, 1, 'sit'));
    expect(stepWords(sits, [sits])).toEqual(['Stands', 'Sits down', 'Stands up']);
    expect(samplePrevisStance(sits, 0.5).sit).toBe(1);
    expect(samplePrevisStance(sits, 1).stand).toBe(1);
  });

  it('stops a walk when somebody chooses what they did before', () => {
    const mara = withSteps(tomas, walk(tomas, 0));
    expect(stepWords(withSteps(mara, stand(mara, 1, 'stand')), [])).toEqual(['Stands', 'Stays']);
  });

  it('takes later steps on the same spot along', () => {
    const steps = moveStep(addStep(walk(tomas, 0)), 1, 1, 0);
    expect(steps.map(({ position }) => position[0])).toEqual([0, 1, 1]);
    expect(moveStep(steps, 0, 0.5, 0).map(({ position }) => position[0])).toEqual([0.5, 1, 1]);
  });

  it('faces the way they walk, but not while they look at somebody', () => {
    const mara = person('Mara', [0, 0.9, 0], { facingDeg: 0 });
    const goes = movePerson(withSteps(mara, addStep(stepsOf(mara))), 1, 2, 0);
    expect(goes.motion![1].facingDeg).toBeCloseTo(90);
    const looks = look(goes, 1, 'Tomas');
    expect(movePerson(looks, 1, 0, 3).motion![1].facingDeg).toBeUndefined();
    expect(looksAt(look(looks, 1, undefined), 1)).toBeUndefined();
  });

  it('keeps the order in time and the most a shot can hold', () => {
    let steps = stepsOf(tomas);
    for (let i = 0; i < 20; i += 1) steps = addStep(steps);
    expect(steps).toHaveLength(MAX_STEPS);
    expect(() => previsLayoutSchema.parse({ objects: [withSteps(tomas, steps)] })).not.toThrow();
    const three = addStep(walk(tomas, 0));
    expect(timeStep(three, 1, 5)[1].at).toBeLessThan(1);
    expect(timeStep(three, 1, -5)[1].at).toBeGreaterThan(0);
    expect(stepNear(three, 0.6)).toBe(1);
  });

  it('follows whoever is looked at, wherever they have gone by then', () => {
    const mara = person('Mara', [0, 0.9, 0], { motion: [{ at: 0, position: [0, 0.9, 0] }, { at: 0.5, position: [0, 0.9, 0], lookAt: 'Tomas' }, { at: 1, position: [0, 0.9, 0] }] });
    const walks = { ...tomas, position: [2, 0.9, 0] as [number, number, number], endPosition: [-2, 0.9, 4] as [number, number, number] };
    expect(resolveLookAt({ objects: [mara, walks] }).objects[0].motion![1].facingDeg).toBeCloseTo(0);
    expect(() => previsLayoutSchema.parse({ objects: [{ ...mara, motion: [{ at: 0, position: [0, 0, 0] }, { at: 1, position: [0, 0, 0], lookAt: 'Nobody' }] }] })).toThrow();
  });
});
