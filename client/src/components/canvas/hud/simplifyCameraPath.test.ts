import { describe, expect, it } from 'vitest';
import type { CameraPath, CameraPathKey } from '../../../../../server/src/domain/previs/camera';
import { simplifyCameraPath } from './simplifyCameraPath';

const makeKey = (
  at: number,
  overrides: Partial<Omit<CameraPathKey, 'at'>> = {},
): CameraPathKey => ({
  at,
  position: [at * 4, 1.6, 5],
  target: [at * 4, 1.5, 0],
  fov: 35,
  roll: 0,
  ...overrides,
});

describe('simplifyCameraPath', () => {
  it('preserves first and last key, original times, and easing', () => {
    const smoothstep = (u: number) => u * u * (3 - 2 * u);
    const atValues = [0.1, 0.3, 0.6, 0.9];
    const path: CameraPath = {
      easing: 'smooth',
      keys: atValues.map((at) => {
        const u = (at - 0.1) / 0.8;
        const s = smoothstep(u);
        return makeKey(at, {
          position: [s * 4, 1.6, 5],
          target: [s * 4, 1.5, 0],
        });
      }),
    };

    const simplified = simplifyCameraPath(path, 5);

    expect(simplified.easing).toBe('smooth');
    expect(simplified.keys).toHaveLength(2);
    expect(simplified.keys[0]).toEqual(path.keys[0]);
    expect(simplified.keys[1]).toEqual(path.keys[3]);
    expect(simplified.keys[0].at).toBe(0.1);
    expect(simplified.keys[1].at).toBe(0.9);
  });

  it('handles paths with two or fewer keys without dropping endpoints', () => {
    const single: CameraPath = { easing: 'linear', keys: [makeKey(0)] };
    const pair: CameraPath = { easing: 'linear', keys: [makeKey(0), makeKey(1)] };

    expect(simplifyCameraPath(single, 5).keys).toEqual(single.keys);
    expect(simplifyCameraPath(pair, 5).keys).toEqual(pair.keys);
  });

  it('does not mutate the input path or its keys', () => {
    const path: CameraPath = {
      easing: 'linear',
      keys: [makeKey(0), makeKey(0.5), makeKey(1)],
    };
    const snapshot = structuredClone(path);

    const simplified = simplifyCameraPath(path, 5);

    expect(path).toEqual(snapshot);
    expect(simplified).not.toBe(path);
    expect(simplified.keys).not.toBe(path.keys);
  });

  it('drops redundant linear samples while keeping corners above position tolerance in cm', () => {
    // Tolerance 5 cm = 0.05 m.
    const path: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { position: [0, 0, 0] }),
        makeKey(0.25, { position: [1, 0.08, 0] }), // 2 cm off (0 -> 0.5) leg -> dropped
        makeKey(0.5, { position: [2, 0.2, 0] }),   // 20 cm off (0 -> 1) line -> kept (corner)
        makeKey(0.75, { position: [3, 0.1, 0] }),  // collinear on (0.5 -> 1) leg -> dropped
        makeKey(1, { position: [4, 0, 0] }),
      ],
    };

    const simplified = simplifyCameraPath(path, 5);

    expect(simplified.keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
  });

  it('checks Euclidean position error at original sample timestamps', () => {
    // Spatially collinear along X, but at=0.5 is at x=2.08 instead of x=2.00 (8 cm > 5 cm).
    const path: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { position: [0, 0, 0] }),
        makeKey(0.5, { position: [2.08, 0, 0] }),
        makeKey(1, { position: [4, 0, 0] }),
      ],
    };

    const simplified = simplifyCameraPath(path, 5);

    expect(simplified.keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
  });

  it('checks Euclidean target error in cm at original samples', () => {
    const withinTolerance: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { target: [0, 0, 0] }),
        makeKey(0.5, { target: [2, 0.03, 0.02] }), // sqrt(3^2 + 2^2) ≈ 3.6 cm < 5 cm
        makeKey(1, { target: [4, 0, 0] }),
      ],
    };
    const exceedsTolerance: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { target: [0, 0, 0] }),
        makeKey(0.5, { target: [2, 0.05, 0.05] }), // sqrt(5^2 + 5^2) ≈ 7.07 cm > 5 cm
        makeKey(1, { target: [4, 0, 0] }),
      ],
    };

    expect(simplifyCameraPath(withinTolerance, 5).keys.map((k) => k.at)).toEqual([0, 1]);
    expect(simplifyCameraPath(exceedsTolerance, 5).keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
  });

  it('checks roll and FOV in tenths of degree per tolerance unit', () => {
    // Tolerance 5 => 0.5 deg threshold for roll and FOV.
    const rollWithin: CameraPath = {
      easing: 'linear',
      keys: [makeKey(0, { roll: 0 }), makeKey(0.5, { roll: 0.3 }), makeKey(1, { roll: 0 })],
    };
    const rollExceeds: CameraPath = {
      easing: 'linear',
      keys: [makeKey(0, { roll: 0 }), makeKey(0.5, { roll: 0.7 }), makeKey(1, { roll: 0 })],
    };
    const fovWithin: CameraPath = {
      easing: 'linear',
      keys: [makeKey(0, { fov: 35 }), makeKey(0.5, { fov: 35.3 }), makeKey(1, { fov: 35 })],
    };
    const fovExceeds: CameraPath = {
      easing: 'linear',
      keys: [makeKey(0, { fov: 35 }), makeKey(0.5, { fov: 35.7 }), makeKey(1, { fov: 35 })],
    };

    expect(simplifyCameraPath(rollWithin, 5).keys.map((k) => k.at)).toEqual([0, 1]);
    expect(simplifyCameraPath(rollExceeds, 5).keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
    expect(simplifyCameraPath(fovWithin, 5).keys.map((k) => k.at)).toEqual([0, 1]);
    expect(simplifyCameraPath(fovExceeds, 5).keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
  });

  it('preserves keys where the near plane changes even when pose is linear', () => {
    const constantNear: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { near: 0.1 }),
        makeKey(0.5, { near: 0.1 }),
        makeKey(1, { near: 0.1 }),
      ],
    };
    const changedNear: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { near: 0.1 }),
        makeKey(0.5, { near: 0.02 }),
        makeKey(1, { near: 0.1 }),
      ],
    };
    const enteredNear: CameraPath = {
      easing: 'linear',
      keys: [
        makeKey(0, { near: undefined }),
        makeKey(0.5, { near: 0.05 }),
        makeKey(1, { near: undefined }),
      ],
    };

    expect(simplifyCameraPath(constantNear, 5).keys.map((k) => k.at)).toEqual([0, 1]);
    expect(simplifyCameraPath(changedNear, 5).keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
    expect(simplifyCameraPath(enteredNear, 5).keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
  });
});
