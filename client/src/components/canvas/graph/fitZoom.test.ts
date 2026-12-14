import { describe, expect, it } from 'vitest';
import { canvasFitMinZoom, defaultCanvasMinZoom } from './fitZoom';

describe('canvasFitMinZoom', () => {
  it('falls back to the default when bounds or viewport are unmeasured', () => {
    expect(canvasFitMinZoom({ x: 0, y: 0, width: 0, height: 0 }, 800, 600, 0.1)).toBe(defaultCanvasMinZoom);
    expect(canvasFitMinZoom({ x: 0, y: 0, width: 100, height: 100 }, 0, 600, 0.1)).toBe(defaultCanvasMinZoom);
  });
  it('drops below the default floor so a large graph fits', () => {
    const zoom = canvasFitMinZoom({ x: 0, y: 0, width: 20000, height: 10000 }, 1000, 600, 0.1);
    expect(zoom).toBeLessThan(defaultCanvasMinZoom);
    expect(zoom).toBeGreaterThan(0);
  });
  it('never exceeds what fits, for small graphs it equals the default floor or more', () => {
    expect(canvasFitMinZoom({ x: 0, y: 0, width: 100, height: 100 }, 1000, 600, 0.1)).toBeGreaterThanOrEqual(defaultCanvasMinZoom);
  });
});
