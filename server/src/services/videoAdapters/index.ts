import type { ShotBundle } from '../../domain/shotBundle.js';
import { comfyuiAdapter } from './comfyui.js';
import { higgsfieldAdapter } from './higgsfield.js';
import { klingAdapter } from './kling.js';
import type { AdapterId, AdapterRendering, VideoAdapter } from './types.js';
import { veoAdapter } from './veo.js';

export * from './types.js';
export { comfyuiAdapter, higgsfieldAdapter, klingAdapter, veoAdapter };

export const VIDEO_ADAPTERS: Record<AdapterId, VideoAdapter> = {
  higgsfield: higgsfieldAdapter,
  kling: klingAdapter,
  veo: veoAdapter,
  comfyui: comfyuiAdapter,
};

export function renderAllAdapters(bundle: ShotBundle): Record<AdapterId, AdapterRendering> {
  return Object.fromEntries(Object.values(VIDEO_ADAPTERS).map(adapter => [adapter.id, adapter.render(bundle)])) as Record<AdapterId, AdapterRendering>;
}
