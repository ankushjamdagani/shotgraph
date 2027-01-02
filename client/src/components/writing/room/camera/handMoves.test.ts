import { describe, expect, it } from 'vitest';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import { closer, goAround, lookAround, movePath, slide, toShifts, withOne } from './handMoves';
import type { CameraPose } from './measured';

const centre: [number, number, number] = [0, 1, 0];
const basePose: CameraPose = {
  position: [0, 1, 4],
  target: [0, 1, 0],
  fov: 35,
};

describe('handMoves', () => {
  it('goAround orbits around centre keeping distance', () => {
    const next = goAround(basePose, centre, Math.PI / 2, 0);
    expect(next.position[0]).toBeCloseTo(4, 4);
    expect(next.position[2]).toBeCloseTo(0, 4);
    expect(next.position[1]).toBeCloseTo(1, 4);
  });

  it('lookAround turns target around camera position', () => {
    const next = lookAround(basePose, 90, 0);
    expect(next.position).toEqual(basePose.position);
    // Turning +90 deg from looking along -Z (turn 180 -> 270 = -90) points along -X
    expect(next.target[0]).toBeCloseTo(-4, 4);
    expect(next.target[2]).toBeCloseTo(4, 4);
  });

  it('slide translates position and target together', () => {
    const next = slide(basePose, 1.5, 0.5);
    expect(next.position).toEqual([1.5, 1.5, 4]);
    expect(next.target).toEqual([1.5, 1.5, 0]);
  });

  it('closer scales distance from centre', () => {
    const next = closer(basePose, centre, 0.5);
    expect(next.position).toEqual([0, 1, 2]);
    expect(next.target).toEqual(centre);
  });

  it('withOne changes one of distance, side, or height while keeping the others', () => {
    const distOnly = withOne(basePose, centre, { distance: 2 });
    expect(distOnly.position).toEqual([0, 1, 2]);

    const sideOnly = withOne(basePose, centre, { side: 'right' });
    expect(sideOnly.position[0]).toBeCloseTo(4, 4);
    expect(sideOnly.position[2]).toBeCloseTo(0, 4);
    expect(sideOnly.position[1]).toBeCloseTo(1, 4);

    const heightOnly = withOne(basePose, centre, { height: 'high' });
    const dist = Math.hypot(heightOnly.position[0], heightOnly.position[1] - 1, heightOnly.position[2]);
    expect(dist).toBeCloseTo(4, 4);
    expect(heightOnly.position[1]).toBeGreaterThan(2.5);
  });

  it('toShifts computes offsets to reach wanted pose', () => {
    const shifts = toShifts(
      { position: [1, 2, 5], target: [0, 1, 0] },
      { position: [0, 0, 0], target: [0, 0, 0] },
      (p, t) => ({ position: [p[0], 1 + p[1], 4 + p[2]], target: [t[0], 1 + t[1], t[2]] }),
    );
    expect(shifts.position).toEqual([1, 1, 1]);
    expect(shifts.target).toEqual([0, 0, 0]);
  });

  it('movePath applies delta to one key or all keys', () => {
    const path: CameraPath = {
      easing: 'smooth',
      keys: [
        { at: 0, position: [0, 1, 4], target: [0, 1, 0], fov: 35 },
        { at: 1, position: [2, 1, 4], target: [0, 1, 0], fov: 35 },
      ],
    };
    const shifted = slide(basePose, 1, 0);
    const one = movePath(path, 0, basePose, shifted);
    expect(one.keys[0].position).toEqual([1, 1, 4]);
    expect(one.keys[1].position).toEqual([2, 1, 4]);

    const all = movePath(path, 'all', basePose, shifted);
    expect(all.keys[0].position).toEqual([1, 1, 4]);
    expect(all.keys[1].position).toEqual([3, 1, 4]);
  });
});
