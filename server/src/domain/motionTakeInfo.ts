import { motionCompositionSchema } from './motionComposition.js';

export function motionTakeInfo(metadata?: Record<string, any>) {
  const parsed = motionCompositionSchema.safeParse(metadata?.motion);
  const config = parsed.success ? parsed.data : undefined;
  const hasSource = typeof metadata?.motionSourceRoot === 'string' && metadata.motionSourceRoot.startsWith('compositions/motion/');
  return {
    durationSec: config?.durationSec,
    runtimeLabel: config ? `Configured: ${config.runtime === 'web' ? 'Web' : 'Remotion'}` : 'Runtime unknown',
    settingsLabel: config ? `Configured: ${config.durationSec}s · ${config.fps} FPS` : 'Settings unknown',
    dimensionsLabel: config ? `${config.width} × ${config.height}` : 'Dimensions unknown',
    sourceLabel: hasSource ? 'Source linked' : 'No source imported',
  };
}
