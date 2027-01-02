import { expect, it } from 'vitest';
import { orderNews } from './newsOrder';

it('places alerts before non-alerts while preserving relative order', () => {
  const ordered = orderNews([
    { id: 'line', title: 'Line needs more time' },
    { id: 'fail', title: 'Sketch failed', alert: true },
    { id: 'cam', title: 'Camera shows old plan' },
    { id: 'build', title: 'Build failed', alert: true },
  ]);
  expect(ordered.map((x) => x.id)).toEqual(['fail', 'build', 'line', 'cam']);
});
