import { describe, expect, it } from 'vitest';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import type { PrevisLayout } from '../../src/services/previsLayout.js';

type Camera = NonNullable<PrevisLayout['camera']>;
const taxi = { name: 'Taxi', kind: 'vehicle', shape: 'box', color: '#c9a227', size: [1.8, 1.5, 4.4], position: [0, 0.75, 3], endPosition: [0, 0.75, -4], facingDeg: 180 };
const aim = (stance: string, camera: Partial<Camera>, ...others: object[]) => {
  const layout = {
    objects: [...others, { name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [0, 0.95, 3], facingDeg: 180, stance }],
    camera: { subjects: ['Alice'], angle: 'eye', side: 'front', ...camera },
  } as PrevisLayout;
  return planPrevisCamera(layout, 'static', 4, '35mm', 16 / 9, 'close_up')![0];
};

describe('a camera on somebody who sits', () => {
  it('looks at their head inside a car, not over it', () => {
    const inside: Partial<Camera> = { subjects: ['Taxi', 'Alice'], mount: 'interior' };
    expect(aim('stand', inside, taxi).target[1] - aim('sit', inside, taxi).target[1]).toBeCloseTo(0.51, 2);
    expect(aim('stand', inside, taxi).position[1] - aim('sit', inside, taxi).position[1]).toBeCloseTo(0.51, 2);
  });
  it('looks at their head in a close-up, and from it in their own view', () => {
    expect(aim('stand', { anchor: 'head' }).target[1] - aim('sit', { anchor: 'head' }).target[1]).toBeCloseTo(0.51, 2);
    expect(aim('stand', { mount: 'pov' }).position[1] - aim('sit', { mount: 'pov' }).position[1]).toBeCloseTo(0.51, 2);
  });
});
