import { expect, it } from 'vitest';
import { aimed, angles, shiftsTo } from './exact';

it('says where a camera looks, and turns it there again', () => {
  expect(angles([0, 1, 5], [0, 1, 0]).turn).toBeCloseTo(180);
  expect(angles([0, 1, 0], [3, 4, 0])).toEqual({ turn: expect.closeTo(90), tilt: expect.closeTo(45) });
  const from = [1, 2, 3] as const, to = [4, 0, -2] as const;
  aimed(from, to, angles(from, to)).forEach((value, i) => expect(value).toBeCloseTo(to[i]));
  expect(aimed([0, 0, 0], [0, 0, 2], { turn: 90, tilt: 0 })[0]).toBeCloseTo(2);
});

it('shifts a camera that also moves aside by itself to the place that was asked for', () => {
  const pose = (position: readonly number[], target: readonly number[]) => ({
    position: [position[0], 1.5 + position[1] + (position[1] < -3 ? -0.88 : 0), 4 + position[2]] as const, target: [target[0], 1 + target[1], target[2]] as const,
  });
  const shifts = shiftsTo({ position: [0, -5, 4], target: [0, 1, 0] }, { position: [0, 0, 0], target: [0, 0, 0] }, pose);
  expect(pose(shifts.position, shifts.target).position[1]).toBeCloseTo(-5, 2);
});
