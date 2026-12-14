import { getViewportForBounds, type Rect } from '@xyflow/react';

export const defaultCanvasMinZoom = 0.35;

export function canvasFitMinZoom(bounds: Rect, width: number, height: number, padding: number) {
  if (!(bounds.width > 0 && bounds.height > 0 && width > 0 && height > 0)) {
    return defaultCanvasMinZoom;
  }
  return getViewportForBounds(bounds, width, height, 0, defaultCanvasMinZoom, padding).zoom;
}
