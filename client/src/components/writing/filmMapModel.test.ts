import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry } from './pipelineFlowModel';
import { layMap, sceneColor } from './filmMapModel';

describe('the map of the film', () => {
  it.each([1, 5, 24, 60, 300])('fits %i scenes on the page, each at a place of its own', (count) => {
    const scenes = layMap(Array.from({ length: count }, (_, i) => 5 + (i % 7) * 4), 1316, 3);
    const last = scenes[count - 1];
    expect(last.x + last.w).toBeCloseTo(1316);
    scenes.forEach((scene, i) => {
      expect(scene.w).toBeGreaterThan(2);
      if (i) expect(scene.x).toBeGreaterThan(scenes[i - 1].x + scenes[i - 1].w);
    });
  });
  it('numbers every scene of a short film, some of a long one, and always the current one', () => {
    expect(layMap([10, 20, 30], 900, 1).every((scene) => scene.numbered)).toBe(true);
    const long = layMap(Array.from({ length: 60 }, () => 10), 1316, 26);
    expect(long.flatMap((scene, i) => (scene.numbered ? [i + 1] : []))).toEqual([1, 5, 10, 15, 20, 25, 27, 30, 35, 40, 45, 50, 55, 60]);
  });
  it('gives a place one colour in every scene', () => {
    const scene = (setting: string, slugline: string, locationId?: string) => ({ scriptScene: { setting, slugline, locationId } }) as unknown as SceneFlowEntry;
    expect(sceneColor(scene('INT', 'INT. CABIN - NIGHT'))).toBe('#2b4a66');
    expect(sceneColor(scene('EXT', 'EXT. PIER - DAY'))).toBe(sceneColor(scene('EXT', 'EXT. PIER - NIGHT')));
  });
});
