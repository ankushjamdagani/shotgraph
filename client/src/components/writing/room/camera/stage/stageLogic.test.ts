import { describe, expect, it } from 'vitest';
import type { PlacePlanObject } from '../../../../../../../server/src/domain/placePlan';
import {
  buildSnapKey,
  computePictureViewport,
  fadedSetObjectIds,
  objectIdFromChain,
  shadowNeedsUpdate,
  SnapCache,
  targetPixelRatio,
  whatToDraw,
} from './stageLogic';

describe('whatToDraw', () => {
  it('draws only main when the viewer moves and the set is in main (not swapped)', () => {
    expect(whatToDraw({ reason: 'viewer', swapped: false, hasSmall: true })).toEqual({
      drawSmall: false,
      drawMain: true,
    });
  });

  it('draws both small and main when the viewer moves and the set is in small (swapped)', () => {
    expect(whatToDraw({ reason: 'viewer', swapped: true, hasSmall: true })).toEqual({
      drawSmall: true,
      drawMain: true,
    });
  });

  it('skips both when the viewer moves, the set is in small (swapped), and there is no small canvas', () => {
    expect(whatToDraw({ reason: 'viewer', swapped: true, hasSmall: false })).toEqual({
      drawSmall: false,
      drawMain: false,
    });
  });

  it('draws both for scene, camera, time, resize, and init when small is present', () => {
    for (const reason of ['init', 'camera', 'scene', 'time', 'resize'] as const) {
      expect(whatToDraw({ reason, swapped: false, hasSmall: true })).toEqual({
        drawSmall: true,
        drawMain: true,
      });
      expect(whatToDraw({ reason, swapped: true, hasSmall: false })).toEqual({
        drawSmall: false,
        drawMain: true,
      });
    }
  });
});

describe('shadowNeedsUpdate', () => {
  it('updates shadows only for init, scene, and time', () => {
    expect(shadowNeedsUpdate('init')).toBe(true);
    expect(shadowNeedsUpdate('scene')).toBe(true);
    expect(shadowNeedsUpdate('time')).toBe(true);
    expect(shadowNeedsUpdate('viewer')).toBe(false);
    expect(shadowNeedsUpdate('camera')).toBe(false);
    expect(shadowNeedsUpdate('resize')).toBe(false);
  });
});

describe('targetPixelRatio', () => {
  it('uses 1 while interactive', () => {
    expect(targetPixelRatio({ interactive: true, isPhone: false, devicePixelRatio: 2 })).toBe(1);
    expect(targetPixelRatio({ interactive: true, isPhone: true, devicePixelRatio: 3 })).toBe(1);
  });

  it('uses 1.5 on a phone and min(dpr, 2) on desktop when settled', () => {
    expect(targetPixelRatio({ interactive: false, isPhone: true, devicePixelRatio: 3 })).toBe(1.5);
    expect(targetPixelRatio({ interactive: false, isPhone: false, devicePixelRatio: 3 })).toBe(2);
    expect(targetPixelRatio({ interactive: false, isPhone: false, devicePixelRatio: 1.25 })).toBe(1.25);
  });
});

describe('computePictureViewport', () => {
  it('letterboxes or pillarboxes inside the box while preserving aspect', () => {
    expect(computePictureViewport(1000, 1000, 16 / 9)).toEqual({
      x: 0,
      y: 218,
      width: 1000,
      height: 563,
    });
    expect(computePictureViewport(1600, 450, 16 / 9)).toEqual({
      x: 400,
      y: 0,
      width: 800,
      height: 450,
    });
  });
});

describe('objectIdFromChain', () => {
  it('walks up the parent chain to find the nearest non-empty userData.id', () => {
    const root = { userData: { id: 'wall.right' }, parent: null };
    const group = { userData: {}, parent: root };
    const mesh = { userData: { id: '  ' }, parent: group };
    expect(objectIdFromChain(mesh)).toBe('wall.right');
  });

  it('returns undefined when no ancestor has an id', () => {
    const root = { userData: {}, parent: null };
    const mesh = { userData: {}, parent: root };
    expect(objectIdFromChain(mesh)).toBeUndefined();
  });
});

describe('fadedSetObjectIds', () => {
  const objects: PlacePlanObject[] = [
    { id: 'wall.front', what: 'Front wall', center: [0, 1.5, 2], size: [4, 3, 0.2], turn: 0, solid: true, part: 'walls' },
    { id: 'wall.back', what: 'Back wall', center: [0, 1.5, -2], size: [4, 3, 0.2], turn: 0, solid: true, part: 'walls' },
    { id: 'table.low', what: 'Low table', center: [0, 0.4, 1], size: [1.2, 0.8, 0.8], turn: 0, solid: true, part: 'furniture' },
    { id: 'roof.main', what: 'Roof', center: [0, 3.1, 0], size: [4, 0.2, 4], turn: 0, solid: true, part: 'roof' },
  ];

  it('fades tall walls and roofs between the viewer and targets, but not short tables or walls behind', () => {
    const fadedFromFront = fadedSetObjectIds(objects, [0, 2, 5], [[0, 1, 0]]);
    expect(fadedFromFront.has('wall.front')).toBe(true);
    expect(fadedFromFront.has('wall.back')).toBe(false);
    expect(fadedFromFront.has('table.low')).toBe(false);

    const fadedFromAbove = fadedSetObjectIds(objects, [0, 6, 0.5], [[0, 1, 0]]);
    expect(fadedFromAbove.has('roof.main')).toBe(true);
  });

  it('also checks the line to a selected object', () => {
    const faded = fadedSetObjectIds(objects, [0, 1.5, -5], [[0, 1, -1], [0, 1, 3]]);
    expect(faded.has('wall.back')).toBe(true);
    expect(faded.has('wall.front')).toBe(true);
  });
});

describe('SnapCache', () => {
  it('evicts the least recently used entry after 60 items', () => {
    const cache = new SnapCache(60);
    for (let i = 0; i < 60; i += 1) {
      cache.set(`k${i}`, `data:${i}`);
    }
    expect(cache.size).toBe(60);
    // Touch k0 so k1 becomes oldest.
    expect(cache.get('k0')).toBe('data:0');
    cache.set('k60', 'data:60');
    expect(cache.size).toBe(60);
    expect(cache.has('k0')).toBe(true);
    expect(cache.has('k1')).toBe(false);
    expect(cache.has('k60')).toBe(true);
  });

  it('builds distinct keys when any dependency changes', () => {
    const base = { shotKey: 's1', variantKey: 'v1', timeSec: 1.5, width: 320, height: 180, sceneKey: 'sc1' };
    expect(buildSnapKey(base)).not.toBe(buildSnapKey({ ...base, timeSec: 1.6 }));
    expect(buildSnapKey(base)).not.toBe(buildSnapKey({ ...base, variantKey: 'v2' }));
    expect(buildSnapKey(base)).not.toBe(buildSnapKey({ ...base, sceneKey: 'sc2' }));
  });
});
