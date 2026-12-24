import { describe, expect, it } from 'vitest';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import {
  applyScoutPoseToPath,
  atHeight,
  canvasFov,
  frameRect,
  lookBy,
  stepBy,
  type ScoutPose,
} from './scoutCamera';

const basePose: ScoutPose = {
  position: [0, 1.7, 5],
  target: [0, 1.7, 0],
  fov: 40,
};

describe('scoutCamera', () => {
  describe('lookBy', () => {
    it('turns the view about its own position and keeps distance to target', () => {
      const turned = lookBy(basePose, 100, -50);
      expect(turned.position).toEqual(basePose.position);
      const origDist = new Vector3(...basePose.target).distanceTo(new Vector3(...basePose.position));
      const nextDist = new Vector3(...turned.target).distanceTo(new Vector3(...turned.position));
      expect(nextDist).toBeCloseTo(origDist, 5);
      // Dragging right (dx > 0) turns the view right (+x when looking toward -z)
      expect(turned.target[0]).toBeGreaterThan(basePose.target[0]);
      // Dragging up (dy < 0) tilts the view up (+y)
      expect(turned.target[1]).toBeGreaterThan(basePose.target[1]);
    });

    it('clamps pitch to ±85 degrees', () => {
      const up = lookBy(basePose, 0, -10000);
      const upAim = new Vector3(...up.target).sub(new Vector3(...up.position)).normalize();
      expect(MathUtils.radToDeg(Math.asin(upAim.y))).toBeCloseTo(85, 3);

      const down = lookBy(basePose, 0, 10000);
      const downAim = new Vector3(...down.target).sub(new Vector3(...down.position)).normalize();
      expect(MathUtils.radToDeg(Math.asin(downAim.y))).toBeCloseTo(-85, 3);
    });
  });

  describe('stepBy', () => {
    it('walks horizontally at 1.6 m/s even when looking steeply down, and ignores E/Q', () => {
      const lookingDown = lookBy(basePose, 0, 300);
      const stepped = stepBy(lookingDown, new Set(['w', 'e']), 0.1, 'walk');
      expect(stepped.position[1]).toBe(lookingDown.position[1]);
      expect(stepped.target[1]).toBe(lookingDown.target[1]);
      const dist = Math.hypot(
        stepped.position[0] - lookingDown.position[0],
        stepped.position[2] - lookingDown.position[2],
      );
      expect(dist).toBeCloseTo(1.6 * 0.1, 5);
    });

    it('clamps dtSec to 0.1', () => {
      const stepped = stepBy(basePose, new Set(['w']), 1.0, 'walk');
      expect(stepped.position[2]).toBeCloseTo(basePose.position[2] - 1.6 * 0.1, 5);
    });

    it('does not move faster on diagonals', () => {
      const diag = stepBy(basePose, new Set(['w', 'd']), 0.1, 'walk');
      const dist = Math.hypot(
        diag.position[0] - basePose.position[0],
        diag.position[2] - basePose.position[2],
      );
      expect(dist).toBeCloseTo(1.6 * 0.1, 5);
    });

    it('multiplies speed by 3 with Shift', () => {
      const fastWalk = stepBy(basePose, new Set(['w', 'Shift']), 0.1, 'walk');
      expect(fastWalk.position[2]).toBeCloseTo(basePose.position[2] - 1.6 * 3 * 0.1, 5);

      const fastFly = stepBy(basePose, new Set(['w', 'Shift']), 0.1, 'fly');
      expect(fastFly.position[2]).toBeCloseTo(basePose.position[2] - 4 * 3 * 0.1, 5);
    });

    it('flies along view direction and moves straight up/down with E/Q', () => {
      const pitched = lookBy(basePose, 0, -100);
      const forwardFly = stepBy(pitched, new Set(['w']), 0.1, 'fly');
      expect(forwardFly.position[1]).toBeGreaterThan(pitched.position[1]);

      const upFly = stepBy(basePose, new Set(['e']), 0.1, 'fly');
      expect(upFly.position[1]).toBeCloseTo(basePose.position[1] + 4 * 0.1, 5);
      expect(upFly.target[1]).toBeCloseTo(basePose.target[1] + 4 * 0.1, 5);

      const downFly = stepBy(basePose, new Set(['q']), 0.1, 'fly');
      expect(downFly.position[1]).toBeCloseTo(basePose.position[1] - 4 * 0.1, 5);
    });

    it('keeps positions within ±600 m', () => {
      const edge: ScoutPose = { position: [0, 1.7, -599.9], target: [0, 1.7, -605], fov: 40 };
      const stepped = stepBy(edge, new Set(['w', 'Shift']), 0.1, 'fly');
      expect(stepped.position[2]).toBe(-600);
      expect(stepped.target[2]).toBeCloseTo(-605.1, 5);
    });
  });

  describe('atHeight', () => {
    it('places camera heightM above groundY and shifts target by the same amount', () => {
      const raised = atHeight(basePose, 2, 1.6);
      expect(raised.position[1]).toBeCloseTo(3.6, 5);
      expect(raised.target[1]).toBeCloseTo(3.6, 5);
    });
  });

  describe('canvasFov and frameRect', () => {
    it.each([
      { name: '16:9 in wide canvas', frameAspect: 16 / 9, canvasW: 1600, canvasH: 600 },
      { name: '16:9 in tall canvas', frameAspect: 16 / 9, canvasW: 500, canvasH: 800 },
      { name: '9:16 in wide canvas', frameAspect: 9 / 16, canvasW: 1200, canvasH: 800 },
      { name: '9:16 in tall canvas', frameAspect: 9 / 16, canvasW: 400, canvasH: 1000 },
      { name: '2.39:1 in wide canvas', frameAspect: 2.39, canvasW: 1600, canvasH: 600 },
      { name: '2.39:1 in tall canvas', frameAspect: 2.39, canvasW: 500, canvasH: 800 },
    ])('projects frame edges onto frameRect edges for $name', ({ frameAspect, canvasW, canvasH }) => {
      const frameFov = 38;
      const margin = 0.9;
      const canvasAspect = canvasW / canvasH;
      const fov = canvasFov(frameFov, frameAspect, canvasAspect, margin);
      const rect = frameRect(frameAspect, canvasW, canvasH, margin);

      const cam = new PerspectiveCamera(fov, canvasAspect, 0.1, 100);
      cam.position.set(0, 0, 0);
      cam.lookAt(0, 0, -1);
      cam.updateMatrixWorld();

      const halfH = Math.tan(MathUtils.degToRad(frameFov) / 2);
      const halfW = halfH * frameAspect;

      const topRight = new Vector3(halfW, halfH, -1).project(cam);
      const pxRight = (topRight.x * 0.5 + 0.5) * canvasW;
      const pyTop = (-topRight.y * 0.5 + 0.5) * canvasH;

      expect(pxRight).toBeCloseTo(rect.left + rect.width, 5);
      expect(pyTop).toBeCloseTo(rect.top, 5);

      const bottomLeft = new Vector3(-halfW, -halfH, -1).project(cam);
      const pxLeft = (bottomLeft.x * 0.5 + 0.5) * canvasW;
      const pyBottom = (-bottomLeft.y * 0.5 + 0.5) * canvasH;

      expect(pxLeft).toBeCloseTo(rect.left, 5);
      expect(pyBottom).toBeCloseTo(rect.top + rect.height, 5);
    });
  });

  describe('applyScoutPoseToPath', () => {
    it('replaces the path with a single key at t=0', () => {
      const next = applyScoutPoseToPath({
        pose: basePose,
        how: 'replace',
        playheadSec: 1.5,
        durationSec: 4,
        path: { easing: 'smooth', keys: [{ at: 0, position: [1, 1, 1], target: [0, 0, 0], fov: 30 }] },
      });
      expect(next).toEqual({
        easing: 'linear',
        keys: [{ at: 0, position: basePose.position, target: basePose.target, fov: basePose.fov }],
      });
    });

    it('adds a key at the playhead and preserves other keys', () => {
      const next = applyScoutPoseToPath({
        pose: basePose,
        how: 'key',
        playheadSec: 2,
        durationSec: 4,
        path: {
          easing: 'linear',
          keys: [
            { at: 0, position: [1, 2, 3], target: [0, 0, 0], fov: 35 },
            { at: 1, position: [4, 5, 6], target: [0, 0, 0], fov: 35 },
          ],
        },
      });
      expect(next.keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
      expect(next.keys[1]).toEqual({
        at: 0.5,
        position: basePose.position,
        target: basePose.target,
        fov: basePose.fov,
      });
    });

    it('replaces an existing key within 0.001 s of the playhead', () => {
      const next = applyScoutPoseToPath({
        pose: basePose,
        how: 'key',
        playheadSec: 2,
        durationSec: 4,
        path: {
          easing: 'linear',
          keys: [
            { at: 0, position: [1, 2, 3], target: [0, 0, 0], fov: 35 },
            { at: 0.5001, position: [9, 9, 9], target: [0, 0, 0], fov: 50 },
          ],
        },
      });
      expect(next.keys).toHaveLength(2);
      expect(next.keys[1].position).toEqual(basePose.position);
      expect(next.keys[1].at).toBe(0.5);
    });

    it('seeds from trajectory keyframes when no path exists yet', () => {
      const next = applyScoutPoseToPath({
        pose: basePose,
        how: 'key',
        playheadSec: 1.5,
        durationSec: 3,
        trajectoryKeyframes: [
          { timeSec: 0, position: [0, 1, 8], target: [0, 1, 0], fov: 35 },
          { timeSec: 3, position: [2, 1, 8], target: [0, 1, 0], fov: 35 },
        ],
      });
      expect(next.keys.map((k) => k.at)).toEqual([0, 0.5, 1]);
      expect(next.keys[0].position).toEqual([0, 1, 8]);
      expect(next.keys[1].position).toEqual(basePose.position);
      expect(next.keys[2].position).toEqual([2, 1, 8]);
    });
  });
});
