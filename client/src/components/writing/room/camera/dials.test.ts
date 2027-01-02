import { describe, expect, it } from 'vitest';
import { PREVIS_SIDE_ANGLES } from '../../../../../../server/src/domain/previs/camera';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import {
  BACKGROUNDS,
  formatLensMm,
  goAround,
  MOVE_GROUPS,
  MOVES,
  SHAKES,
  SIDES,
  sideOf,
  sideStops,
  sizesFor,
  toSide,
  viewpoints,
  type Framing,
} from './dials';

const person = (name: string, x = 0) => ({ name, kind: 'actor', shape: 'box', color: '#336699', position: [x, 0.9, 0], size: [0.5, 1.8, 0.4] });
const prop = (name: string, x = 1) => ({ name, kind: 'prop', shape: 'box', color: '#aa8844', position: [x, 0.5, 0], size: [0.2, 0.2, 0.2] });
const two = { objects: [person('Mara'), person('Tomas', 2)] } as unknown as PrevisLayout;
const one = { objects: [person('Mara')] } as unknown as PrevisLayout;
const oneWithThing = { objects: [person('Mara'), prop('Cup', 1), prop('Chair', 5)] } as unknown as PrevisLayout;
const framing: Framing = { subjects: ['Mara', 'Tomas'], angle: 'eye', side: 'left' };
const after = (layout: PrevisLayout, from: Framing, stop: string) => ({ ...from, ...toSide(layout, from, stop) });

describe('Eight sides', () => {
  it('lists all eight sides with expected names and left matching PREVIS_SIDE_ANGLES', () => {
    expect(SIDES.map(([, label]) => label)).toEqual([
      'In front', 'Front left', 'Left', 'Back left', 'Behind', 'Back right', 'Right', 'Front right',
    ]);
    expect(PREVIS_SIDE_ANGLES.left).toBe(-Math.PI / 2);
    expect(PREVIS_SIDE_ANGLES.front_three_quarter_left).toBe(-Math.PI / 4);
    expect(PREVIS_SIDE_ANGLES.rear_three_quarter_left).toBe(-Math.PI * 0.75);
  });
});

describe('Sizes', () => {
  it('offers macro_detail ("Detail") only for a thing', () => {
    expect(sizesFor(false)).toHaveLength(6);
    expect(sizesFor(false).some(([id]) => id === 'macro_detail')).toBe(false);
    expect(sizesFor(true)).toHaveLength(7);
    expect(sizesFor(true)[0]).toEqual(['macro_detail', 'Detail']);
  });
});

describe('Viewpoints', () => {
  it('offers free, over shoulder, and eyes for other people, or sole person looking at nearest thing', () => {
    expect(viewpoints(two, framing).map((v) => v.label)).toEqual([
      'Free camera',
      'Over Tomas’ shoulder',
      'Through Tomas’ eyes',
    ]);
    const single = viewpoints(oneWithThing, { subjects: ['Mara'], angle: 'eye', side: 'front' });
    expect(single.map((v) => v.label)).toEqual([
      'Free camera',
      'Over Mara’s shoulder',
      'Through Mara’s eyes',
    ]);
    expect(single[1].subjects).toEqual(['Cup', 'Mara']);
    expect(single[2].subjects).toEqual(['Mara', 'Cup']);
  });
});

describe('Moves, backgrounds, shakes, lens', () => {
  it('groups moves without handheld', () => {
    expect(MOVE_GROUPS.map((g) => g.label)).toEqual(['Camera moves', 'Camera turns', 'Lens', 'Still']);
    expect(MOVES.some(([id]) => (id as string) === 'handheld')).toBe(false);
  });

  it('provides backgrounds, shakes, and lens formatting from 8 to 300', () => {
    expect(BACKGROUNDS.map(([, name]) => name)).toEqual(['Soft', 'A little soft', 'Sharp']);
    expect(SHAKES).toEqual([[0, 'None'], [0.3, 'A little'], [0.7, 'A lot']]);
    expect(formatLensMm(42)).toBe('42mm');
    expect(formatLensMm(4)).toBe('8mm');
    expect(formatLensMm(450)).toBe('300mm');
  });
});

describe('Which side', () => {
  it('offers the other person’s shoulder and eyes only when there is one', () => {
    expect(sideStops(two, framing).slice(-2).map(([, name]) => name)).toEqual(['Over Tomas’ shoulder', 'Tomas’ eyes']);
    expect(sideStops(one, { ...framing, subjects: ['Mara'] })).toHaveLength(8);
  });

  it('films the same person through every stop and back', () => {
    const eyes = after(two, framing, 'pov');
    expect(eyes).toMatchObject({ subjects: ['Tomas', 'Mara'], mount: 'pov' });
    expect(sideOf(eyes)).toBe('pov');
    const shoulder = after(two, eyes, 'shoulder');
    expect(shoulder).toMatchObject({ subjects: ['Mara', 'Tomas'], shoulder: true });
    expect(shoulder.mount).toBeUndefined();
    const behind = after(two, shoulder, 'rear');
    expect(behind).toMatchObject({ subjects: ['Mara', 'Tomas'], side: 'rear' });
    expect([behind.mount, behind.shoulder]).toEqual([undefined, undefined]);
  });

  it('lets go of the plan’s screen direction, which would decide the side', () => {
    expect(after(two, { ...framing, travel: 'L->R' }, 'front').travel).toBeUndefined();
  });

  it('goes around somebody else, keeps the kind of view, and removes everyone', () => {
    expect(goAround(two, { ...framing, everyone: true }, 'Tomas')).toMatchObject({
      subjects: ['Tomas', 'Mara'],
      side: 'left',
      everyone: undefined,
    });
    expect(goAround(two, after(two, framing, 'shoulder'), 'Tomas')).toMatchObject({ subjects: ['Tomas', 'Mara'], shoulder: true });
  });
});
