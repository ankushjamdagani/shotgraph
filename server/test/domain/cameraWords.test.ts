import { describe, expect, it } from 'vitest';
import { cameraHeightWords, cameraMoveWords } from '../../src/domain/previs/cameraWords.js';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { previsLayoutSchema } from '../../src/services/previsLayout.js';

const layout = previsLayoutSchema.parse({
  objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
  camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
});

describe('camera words', () => {
  it.each([['low', 'Low Angle'], ['eye', 'Eye Level'], ['high', 'High Angle'], ['overhead', 'Overhead']] as const)(
    'measures %s from the rendered gaze', (angle, words) => {
      const frames = planPrevisCamera({ ...layout, camera: { ...layout.camera!, angle } }, 'static', 4, '35mm', 16 / 9)!;
      expect(cameraHeightWords(frames)).toBe(words);
    });

  const frame = (timeSec: number, z: number, x = 0) => ({
    timeSec, position: [x, 0, z] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 40,
  });
  it('turns left then pushes in', () => {
    expect(cameraMoveWords([{ ...frame(0, 4), target: [2, 0, 0] }, frame(1, 4), frame(2, 3)]))
      .toBe('Turns left, then pushes in');
    expect(cameraMoveWords([frame(0, 4), frame(1, 4)])).toBe('Holds still');
  });
  it('keeps simultaneous dolly and zoom together and recognises an arc around the lead', () => {
    expect(cameraMoveWords([frame(0, 3), { ...frame(2, 5), fov: 24 }])).toMatch(/pulls back while zooming in/i);
    expect(cameraMoveWords([frame(0, 4), frame(3, 0, 4)], { start: [0, 0, 0], end: [0, 0, 0] })).toMatch(/orbits/i);
  });
  it('keeps an orbit that ends where it started', () => {
    const circle = [frame(0, 4), frame(2, 0, 4), frame(4, -4), frame(6, 0, -4), frame(8, 4)];
    expect(cameraMoveWords(circle, { start: [0, 0, 0], end: [0, 0, 0] })).toBe('Orbits the subject');
  });
  it('recognises compound moves across many small steps', () => {
    const lead = { start: layout.objects[0].position, end: layout.objects[0].position };
    const describeMove = (move: 'orbit' | 'dolly_zoom' | 'static', shake?: number) =>
      cameraMoveWords(planPrevisCamera({ ...layout, camera: { ...layout.camera!, shake } }, move, 4, '35mm', 16 / 9)!, lead);
    expect(describeMove('orbit')).toMatch(/^Orbits the subject/);
    expect(describeMove('dolly_zoom')).toMatch(/^Pulls back while zooming in/);
    expect(describeMove('static', 0.3)).toBe('Holds still');
  });
  it('ignores handheld jitter without losing slow travel', () => {
    const frames = Array.from({ length: 101 }, (_, i) => frame(i / 25, 5 - i / 100, i % 2 * 0.02));
    expect(cameraMoveWords(frames)).toBe('Pushes in slowly');
    const words = cameraMoveWords([5, 3, 5, 3, 5].map((z, i) => frame(i, z)));
    expect(words.split('then')).toHaveLength(3);
    expect(words).not.toMatch(/\d/);
  });
});
