import { describe, expect, it } from 'vitest';
import { completePrevisCamera, normalizeGeneratedPrevis, previsLayoutSchema } from '../../src/services/previsLayout.js';

const car = {
  name: 'Red coupe', kind: 'actor', shape: 'box', color: '#ab2222',
  position: [0, 0.15, 0], size: [0.4, 0.3, 0.95],
};

describe('generated Previs layout', () => {
  it('repairs thin geometry and maintains the established vehicle identity and dimensions', () => {
    const first = normalizeGeneratedPrevis({ objects: [car] });
    expect(first.objects[0]).toMatchObject({ kind: 'vehicle', size: [1.8, 1.45, 4.4], subjectId: 'red coupe' });
    const next = normalizeGeneratedPrevis({ objects: [
      { ...car, name: 'Red Coupe', size: [2, 1.4, 5] },
      { ...car, name: 'Lane stripe', kind: 'prop', size: [0.3, 0.005, 4] },
    ] }, first.objects);
    expect(next.objects[0].size).toEqual(first.objects[0].size);
    expect(next.objects[1].size[1]).toBe(0.01);
  });

  it('honors overhead and tail-light instructions and rejects unordered timing', () => {
    const layout = normalizeGeneratedPrevis({ objects: [car, { ...car, name: 'Graphite sedan' }] });
    expect(completePrevisCamera(layout, 'Direct overhead', 'static').camera).toMatchObject({
      angle: 'overhead', subjects: ['Red coupe', 'Graphite sedan'], follow: false,
    });
    expect(completePrevisCamera({
      ...layout, camera: { subjects: ['Graphite sedan'], angle: 'low', side: 'rear', anchor: 'tail_light' },
    }, 'Rear detail', 'push_in', 'The coupe decelerates.').camera).toMatchObject({
      subjects: ['Red coupe'], side: 'rear', anchor: 'tail_light', follow: true,
    });
    expect(previsLayoutSchema.safeParse({ objects: [{
      ...car, motion: [{ at: 0.5, position: [0, 0, 0] }, { at: 0.25, position: [1, 0, 0] }],
    }] }).success).toBe(false);
  });
});
