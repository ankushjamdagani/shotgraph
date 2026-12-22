import { expect, it } from 'vitest';
import type { TreatmentImage } from '../../../../server/src/domain/treatment';
import { guideName, guideOrder } from './guideOrder';

const image = (id: string, guideAt?: string): TreatmentImage => ({
  id,
  path: `media/${id}.png`,
  source: 'uploaded',
  createdAt: '2026-12-22T00:00:00.000Z',
  ...(guideAt ? { guideAt } : {}),
});

it('names guides by when they were chosen, not by their place on the wall', () => {
  const images = [
    image('a', '2026-12-22T11:00:00.000Z'),
    image('b'),
    image('c', '2026-12-22T10:00:00.000Z'),
  ];
  expect(guideOrder(images).map((item) => item.id)).toEqual(['c', 'a']);
  expect([guideName(images, 'c'), guideName(images, 'a'), guideName(images, 'b')]).toEqual([
    'Main guide',
    'Second guide',
    undefined,
  ]);
});
