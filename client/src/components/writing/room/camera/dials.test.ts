import { describe, expect, it } from 'vitest';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import { goAround, sideOf, sideStops, toSide, withValue, type Framing } from './dials';

const person = (name: string, x = 0) => ({ name, kind: 'actor', shape: 'box', color: '#336699', position: [x, 0.9, 0], size: [0.5, 1.8, 0.4] });
const two = { objects: [person('Mara'), person('Tomas', 2)] } as unknown as PrevisLayout;
const one = { objects: [person('Mara')] } as unknown as PrevisLayout;
const framing: Framing = { subjects: ['Mara', 'Tomas'], angle: 'eye', side: 'left' };
const after = (layout: PrevisLayout, from: Framing, stop: string) => ({ ...from, ...toSide(layout, from, stop) });

describe('Which side', () => {
  it('offers the other person’s shoulder and eyes only when there is one', () => {
    expect(sideStops(two, framing).slice(-2).map(([, name]) => name)).toEqual(['Over Tomas’ shoulder', 'Tomas’ eyes']);
    expect(sideStops(one, { ...framing, subjects: ['Mara'] })).toHaveLength(6);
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

  it('goes around somebody else and keeps the kind of view', () => {
    expect(goAround(two, framing, 'Tomas')).toMatchObject({ subjects: ['Tomas', 'Mara'], side: 'left' });
    expect(goAround(two, after(two, framing, 'shoulder'), 'Tomas')).toMatchObject({ subjects: ['Tomas', 'Mara'], shoulder: true });
  });
});

it('shows a value no stop has under its own name', () => {
  expect(withValue([['a', 'A']], 'insert_shot').at(-1)).toEqual(['insert_shot', 'insert shot']);
  expect(withValue([['a', 'A']], 'a')).toHaveLength(1);
});
