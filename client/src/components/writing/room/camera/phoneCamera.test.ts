import { describe, expect, it } from 'vitest';
import { follow, gazeSince, thumb, type PhoneReading } from './phoneCamera';

const deg = (angle: number) => (angle * Math.PI) / 180;
const gazeFrom = (reading: PhoneReading, first: PhoneReading) => { const gaze = gazeSince(); gaze(first); return gaze(reading); };
const upright = { alpha: 0, beta: 90, gamma: 0 };

describe('the phone as a camera', () => {
  it('turns left and up as an upright phone does', () => {
    expect(gazeFrom({ ...upright, alpha: 30 }, upright).yaw).toBeCloseTo(deg(30));
    expect(gazeFrom({ ...upright, alpha: 30 }, upright).pitch).toBeCloseTo(0);
    expect(gazeFrom({ ...upright, beta: 110 }, upright).pitch).toBeCloseTo(deg(20));
    expect(gazeFrom({ ...upright, beta: 70 }, upright).pitch).toBeCloseTo(deg(-20));
  });

  it('turns the same way when it is held sideways', () => {
    // On its side the phone stands on its long edge: beta near 0 and gamma near 90 either way round.
    for (const gamma of [-90, 90]) {
      const first = { alpha: 40, beta: 0, gamma };
      expect(gazeFrom({ ...first, alpha: 65 }, first).yaw).toBeCloseTo(deg(25));
      expect(gazeFrom({ ...first, alpha: 65 }, first).pitch).toBeCloseTo(0);
    }
    expect(gazeFrom({ alpha: 0, beta: 0, gamma: -80 }, { alpha: 0, beta: 0, gamma: -90 }).pitch).toBeCloseTo(deg(-10));
  });

  it('does not move when it is turned from upright to sideways', () => {
    // All of them look north: upright, on its left edge and on its right one.
    for (const sideways of [{ alpha: 90, beta: 0, gamma: -90 }, { alpha: 270, beta: 0, gamma: 90 }]) {
      const turned = gazeFrom(sideways, upright);
      expect(turned.yaw).toBeCloseTo(0);
      expect(turned.pitch).toBeCloseTo(0);
    }
  });

  it('goes the short way over north and over the back', () => {
    expect(gazeFrom({ ...upright, alpha: 5 }, { ...upright, alpha: 355 }).yaw).toBeCloseTo(deg(10));
    expect(gazeFrom({ ...upright, alpha: 355 }, { ...upright, alpha: 5 }).yaw).toBeCloseTo(deg(-10));
    const half = follow({ yaw: deg(175), pitch: 0 }, { yaw: deg(-175), pitch: deg(4) }, 0.5);
    expect(half.yaw).toBeCloseTo(deg(180));
    expect(half.pitch).toBeCloseTo(deg(2));
  });

  it('stays still on a table', () => {
    const gaze = gazeSince();
    for (const [alpha, beta, gamma] of [[0, 0.3, 0.2], [0, -0.3, 0.1], [180, -0.2, -0.4], [90, 0.1, 0.3]]) {
      const { yaw, pitch } = gaze({ alpha, beta, gamma });
      expect(yaw).toBe(0);
      expect(Math.abs(pitch)).toBeLessThan(deg(1));
    }
    // Picked up, it counts from where it looks then.
    expect(gaze({ ...upright, alpha: 200 }).yaw).toBe(0);
    expect(gaze({ ...upright, alpha: 220 }).yaw).toBeCloseTo(deg(20));
  });

  it('walks with a thumb, at one speed at most', () => {
    expect(thumb(2, 2, 50)).toEqual({ across: 0, forward: 0 });
    expect(thumb(0, -25, 50)).toEqual({ across: 0, forward: 0.5 });
    const { across, forward } = thumb(300, -400, 50);
    expect(across).toBeCloseTo(0.6);
    expect(forward).toBeCloseTo(0.8);
  });
});
