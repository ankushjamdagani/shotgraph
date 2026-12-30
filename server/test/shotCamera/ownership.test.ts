import { describe, expect, it } from 'vitest';
import type { PlacePlan, PlacePlanObject } from '../../src/domain/placePlan.js';
import { applyChanges, shotChanges } from '../../src/domain/shotSet.js';
import { samplePrevisObject } from '../../src/domain/previs/motion.js';
import { planPrevisCamera, resolvePrevisCameraSubjects } from '../../src/domain/previs/camera.js';
import {
  completePrevisCamera, constrainPrevisToSpec, previsLayoutSchema, validatePrevisAgainstSpec, type PrevisLayout, type PrevisObject,
} from '../../src/services/previsLayout.js';
import type { ShotSpec } from '../../src/domain/shotSpec.js';
import { setTargets, shotThings } from '../../src/services/shotCamera/ownership.js';

const box = (id: string, what: string, center: PlacePlanObject['center'], size: PlacePlanObject['size'] = [1, 1, 1], turn = 0): PlacePlanObject =>
  ({ id, what, center, size, turn, solid: true, part: 'main' });
const set = (...objects: PlacePlanObject[]): PlacePlan => ({
  name: 'Lane', period: 'now', summary: '', area: { min: [-10, -10], max: [10, 10] }, objects, small: [], light: '', performers: [], shots: [],
});
const thing = (name: string, kind: PrevisObject['kind'], position: PrevisObject['position'], extra: Partial<PrevisObject> = {}): PrevisObject =>
  ({ name, kind, shape: 'box', color: '#888888', position, size: [0.5, 0.9, 0.5], ...extra });
const mara = thing('Mara', 'actor', [0, 0.85, 0], { size: [0.5, 1.7, 0.36] });
const lane = set(
  box('main-street', 'cobbled street', [0, 0, 0], [6, 0.1, 20]), box('house.left', 'old brick house', [-6, 3, 0], [5, 6, 8]),
  box('chair-1', 'wooden chair by the door', [2, 0.45, 2], [0.5, 0.9, 0.5]), box('table', 'long table', [4, 0.4, 0], [2, 0.8, 1]),
);
const names = (result: { layout: PrevisLayout }) => result.layout.objects.map(({ name }) => name);
const answer = (objects: PrevisObject[], needsFromSet: string[] = [], camera?: PrevisLayout['camera']) =>
  ({ layout: { objects, ...(camera ? { camera } : {}) }, needsFromSet });

describe('whose a thing is', () => {
  it('drops the street, the road and the house, which the set has', () => {
    const result = shotThings(answer([
      mara, thing('Street', 'road', [0, 0, 0]), thing('The road', 'road', [0, 0, 0]), thing('Red house', 'building', [-6, 3, 0]),
    ]), lane);
    expect(names(result)).toEqual(['Mara']);
    expect(result.missing).toEqual([]);
  });

  it('names a pier the set does not have, drawn or only asked for', () => {
    expect(shotThings(answer([mara, thing('Pier', 'bridge', [0, 0, 5])]), lane).missing).toEqual([{ name: 'Pier', kind: 'bridge' }]);
    expect(shotThings(answer([mara], ['a wooden pier', 'Pier', 'the street']), lane).missing).toEqual([{ name: 'a wooden pier' }]);
  });

  it('keeps the walls of a train carriage and drops a wall that belongs to nothing', () => {
    const result = shotThings(answer([
      thing('Carriage', 'vehicle', [0, 1.5, 0], { size: [3, 3, 18] }),
      thing('Carriage wall', 'wall', [1.5, 1.5, 0], { size: [0.1, 3, 18], attachedTo: 'Carriage' }),
      thing('Carriage floor', 'prop', [0, 0, 0], { size: [3.2, 0.1, 18], attachedTo: 'Carriage' }),
      thing('Back wall', 'wall', [0, 1.5, 4]), thing('Loose door', 'door', [0, 1, 4], { attachedTo: 'Nobody' }),
    ]), lane);
    expect(names(result)).toEqual(['Carriage', 'Carriage wall', 'Carriage floor']);
    expect(result.missing.map(({ name }) => name)).toEqual(['Back wall', 'Loose door']);
  });

  it("drops a chair beside the set's chair, and keeps one that stands apart, is used or is another thing", () => {
    const chair = (z: number, extra?: Partial<PrevisObject>) => thing('Blue chairs', 'chair', [2, 0.45, z], extra);
    expect(names(shotThings(answer([chair(2.5)]), lane))).toEqual([]);
    expect(names(shotThings(answer([chair(6)]), lane))).toEqual(['Blue chairs']);
    expect(names(shotThings(answer([chair(2.5, { endPosition: [4, 0.45, 2] })]), lane))).toEqual(['Blue chairs']);
    expect(names(shotThings(answer([thing('Table lamp', 'prop', [4, 1, 0])]), lane))).toEqual(['Table lamp']);
    expect(names(shotThings(answer([mara, thing('Chair', undefined, [2, 0.45, 2], { attachedTo: 'Mara' })]), lane))).toEqual(['Mara', 'Chair']);
  });

  it('tells two floors apart', () => {
    expect(names(shotThings(answer([thing('Chair', 'chair', [2, 3.45, 2])]), lane))).toEqual(['Chair']);
  });

  it('takes the seats along when the car drives, also around a corner', () => {
    const car = thing('Car', 'vehicle', [0, 0.7, 0], { size: [1.8, 1.4, 4], motion: [
      { at: 0, position: [0, 0.7, 0], facingDeg: 0 }, { at: 0.5, position: [0, 0.7, 8], facingDeg: 0, easing: 'ease_in' }, { at: 1, position: [6, 0.7, 8], facingDeg: 90 },
    ] });
    const { layout } = shotThings(answer([car, thing('Seat', 'chair', [0.4, 0.6, 1], { attachedTo: 'Car' }), mara]), lane);
    const seat = layout.objects.find(({ name }) => name === 'Seat')!;
    const middle = samplePrevisObject(seat, 0.25), body = samplePrevisObject(car, 0.25);
    expect(middle.position.clone().sub(body.position).toArray().map((value) => Number(value.toFixed(3)))).toEqual([0.4, -0.1, 1]);
    const end = samplePrevisObject(seat, 1);
    expect(end.position.toArray().map((value) => Number(value.toFixed(3)))).toEqual([7, 0.6, 7.6]);
    expect(end.yaw * 180 / Math.PI).toBeCloseTo(90);
    expect(layout.objects.find(({ name }) => name === 'Mara')!.motion).toBeUndefined();
    const { endPosition } = shotThings(answer([
      thing('Cart', 'vehicle', [0, 0.5, 0], { endPosition: [0, 0.5, 5] }), thing('Crate', 'prop', [0, 1.2, -0.5], { attachedTo: 'Cart' }),
    ]), lane).layout.objects[1];
    expect(endPosition).toEqual([0, 1.2, 4.5]);
  });

  it('treats a huge prop, or one somebody stands on, as part of the set', () => {
    const result = shotThings(answer([
      thing('Mara', 'actor', [0, 1.85, 0], { size: [0.5, 1.7, 0.36] }),
      thing('Platform', 'prop', [0, 0.5, 0], { size: [2, 1, 2] }), thing('Billboard', undefined, [5, 3, 5], { size: [6, 4, 0.2] }),
    ]), lane);
    expect(names(result)).toEqual(['Mara']);
    expect(result.missing.map(({ name }) => name)).toEqual(['Platform', 'Billboard']);
  });

  it('leaves no link to a thing it dropped', () => {
    const layout = previsLayoutSchema.parse({ objects: [{ ...mara, lookAt: 'Street' }, thing('Street', 'road', [0, 0, 5])], axis: { a: 'Mara', b: 'Street' } });
    const result = shotThings({ layout, needsFromSet: [] }, lane);
    expect(result.layout.objects[0]).toMatchObject({ facingDeg: 0 });
    expect(result.layout.objects[0].lookAt).toBeUndefined();
    expect(previsLayoutSchema.safeParse(result.layout).success).toBe(true);
  });
});

describe('filming a thing of the set', () => {
  const room = set(
    box('front-door', 'heavy door to the yard', [4.9, 1, 0], [0.1, 2, 0.9]), box('back-door', 'door to the cellar', [-4.9, 1, 0], [0.1, 2, 0.9]),
    box('street', 'empty street', [0, 0, 0], [6, 0.1, 20]),
  );
  const camera = (subjects: string[]): PrevisLayout['camera'] => ({ subjects, angle: 'eye', side: 'front' });
  const spec = (shotSize: ShotSpec['shotSize']) => ({ shotSize, action: 'Mara waits. The front door opens.', notes: '' }) as ShotSpec;
  const solve = (layout: PrevisLayout, size: ShotSpec['shotSize']) => constrainPrevisToSpec(completePrevisCamera(layout, '', 'static'), spec(size));

  it("turns a target's broad side to the middle of the set", () => {
    expect(setTargets(room)[0]).toEqual({ name: 'front door', position: [4.9, 1, 0], size: [0.9, 2, 0.1], facingDeg: 270 });
    expect(setTargets(room)[1].facingDeg).toBe(90);
  });

  it('films a door with a person beside it, and still does after saving', () => {
    const beside = { ...mara, position: [4, 0.85, 0.8] as PrevisObject['position'] };
    const { layout, missing } = shotThings(answer([beside, thing('Door', 'door', [4.5, 1, 0])], [], camera(['Door'])), room);
    expect(missing).toEqual([]);
    const solved = solve(layout, 'CU');
    expect(solved.camera?.subjects).toEqual(['front door']);
    expect(solved.objects.map(({ name }) => name)).toEqual(['Mara']);
    expect(validatePrevisAgainstSpec(solved, spec('CU')).filter(({ severity }) => severity === 'block')).toEqual([]);
    const [frame] = planPrevisCamera(solved, 'static', 4, '50mm', 16 / 9, 'close_up')!;
    expect(frame.position[0]).toBeLessThan(4.9);

    const parsed = previsLayoutSchema.parse(solved);
    const stage = { objects: [{ ...mara, id: 'mara' }] };
    const saved = applyChanges(stage, shotChanges(stage, parsed));
    expect(resolvePrevisCameraSubjects(saved).map(({ name }) => name)).toEqual(['front door']);
    expect(constrainPrevisToSpec(saved!, spec('CU')).camera?.subjects).toEqual(['front door']);
  });

  it('films an empty street', () => {
    const { layout } = shotThings(answer([], [], camera(['street'])), room);
    const solved = solve(layout, 'WS');
    expect(solved.camera?.subjects).toEqual(['street']);
    expect(validatePrevisAgainstSpec(solved, spec('WS')).filter(({ severity }) => severity === 'block')).toEqual([]);
    expect(planPrevisCamera(solved, 'static', 4, '35mm', 16 / 9, 'wide_establishing')?.length).toBeGreaterThan(0);
    expect(applyChanges(undefined, shotChanges(undefined, solved))?.camera?.targets).toHaveLength(1);
  });
});
