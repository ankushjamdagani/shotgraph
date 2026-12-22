import { expect, it } from 'vitest';
import { paletteFromPixels } from './imagePalette';

const pixels = (...runs: Array<[number, number[]]>) =>
  runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat());

it('takes up to three clearly different colours, strongest first', () => {
  const found = paletteFromPixels(
    pixels(
      [60, [192, 50, 43]],
      [30, [196, 54, 45]],
      [40, [32, 80, 160]],
      [30, [240, 220, 180]],
      [5, [30, 160, 60]],
    ),
  );
  expect(found).toHaveLength(3);
  expect(found[0]).toMatch(/^#c[0-9a-f]3[0-9a-f]2[0-9a-f]$/);
});

it('returns one colour for a flat image and none for an empty one', () => {
  expect(paletteFromPixels(pixels([50, [120, 120, 120]]))).toEqual(['#787878']);
  expect(paletteFromPixels([])).toEqual([]);
});
