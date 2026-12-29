import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { parseRehearsalMove, type RehearsalMove } from '../../src/domain/rehearsalIntent.js';
import { normalizeCameraMovementKey } from '../../src/domain/creativePlan.js';
import { previsLayoutSchema } from '../../src/services/previsLayout.js';

const layout = previsLayoutSchema.parse({
  objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
  camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
});
const ends = (move: RehearsalMove) => {
  const frames = planPrevisCamera(layout, move, 4, '35mm', 16 / 9)!;
  const gaze = (f: (typeof frames)[number]) => new Vector3(...f.target).sub(new Vector3(...f.position)).normalize();
  return { first: frames[0]!, last: frames.at(-1)!, a: gaze(frames[0]!), b: gaze(frames.at(-1)!) };
};

describe('moves with a direction', () => {
  it('rises and sinks', () => {
    const up = ends('crane_up'), down = ends('crane_down');
    expect(up.last.position[1]).toBeGreaterThan(up.first.position[1] + 0.3);
    expect(down.last.position[1]).toBeLessThan(down.first.position[1] - 0.3);
  });
  it('turns on the spot', () => {
    for (const [move, sign] of [['pan_left', 1], ['pan_right', -1]] as const) {
      const { first, last, a, b } = ends(move);
      expect(new Vector3(...first.position).distanceTo(new Vector3(...last.position))).toBeLessThan(0.01);
      expect(Math.sign(a.cross(b).y)).toBe(sign);
    }
  });
  it('looks up and down on the spot', () => {
    for (const [move, sign] of [['tilt_up', 1], ['tilt_down', -1]] as const) {
      const { first, last, a, b } = ends(move);
      expect(new Vector3(...first.position).distanceTo(new Vector3(...last.position))).toBeLessThan(0.01);
      expect(Math.sign(b.y - a.y)).toBe(sign);
    }
  });
  it('tilts from overhead without turning the picture over', () => {
    const above = { ...layout, camera: { ...layout.camera!, angle: 'overhead' as const } };
    for (const [move, sign] of [['tilt_up', 1], ['tilt_down', -1]] as const) {
      const frames = planPrevisCamera(above, move, 4, '35mm', 16 / 9)!;
      const ahead = frames.map(f => Math.sign(f.target[2] - f.position[2]));
      expect(new Set(ahead).size).toBe(1);
      const drop = (f: (typeof frames)[number]) => new Vector3(...f.target).sub(new Vector3(...f.position)).normalize().y;
      expect(Math.sign(drop(frames.at(-1)!) - drop(frames[0]!))).toBe(sign);
    }
  });
  it.each([
    ['Pan left to follow the car', 'pan_left'], ['Tilt up to follow the bird', 'tilt_up'], ['Follow the car', 'tracking'],
  ])('reads "%s" as %s', (text, move) => expect(parseRehearsalMove(text)).toBe(move));
  it.each([
    ['Pan left', 'pan_left'], ['slow pan', 'pan_right'], ['Tilt down', 'tilt_down'], ['tilt', 'tilt_up'],
    ['Crane down', 'crane_down'], ['descending crane', 'crane_down'], ['boom up', 'crane_up'], ['crane', 'crane_up'],
    ['Turn left', 'pan_left'], ['Turn right', 'pan_right'], ['Look up', 'tilt_up'], ['Look down', 'tilt_down'],
    ['Rise', 'crane_up'], ['Sink', 'crane_down'],
  ])('reads "%s" as %s, and says the same to the model', (text, move) => {
    expect(parseRehearsalMove(text)).toBe(move);
    expect(normalizeCameraMovementKey(text)).toBe(move);
  });
  it.each([
    ['Still', 'static'], ['Push in', 'push_in'], ['Pull back', 'pull_out'],
    ['Go around', 'orbit'], ['Follow', 'tracking'], ['Handheld', 'handheld'],
  ])('reads the %s button', (text, move) => {
    expect(parseRehearsalMove(text)).toBe(move);
  });
});
