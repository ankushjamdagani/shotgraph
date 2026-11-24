import { describe, expect, it } from 'vitest';
import { motionTakeInfo } from '../../src/domain/motionTakeInfo.js';
import { defaultMotionComposition } from '../../src/domain/motionComposition.js';

describe('Motion Take configured information', () => {
  it('does not invent a runtime or frame rate for missing settings', () => {
    expect(motionTakeInfo()).toMatchObject({ runtimeLabel: 'Runtime unknown', settingsLabel: 'Settings unknown', sourceLabel: 'No source imported', durationSec: undefined });
  });
  it('distinguishes configured Web defaults from imported source', () => {
    expect(motionTakeInfo({ motion: defaultMotionComposition(5, 30, '9:16') })).toMatchObject({
      runtimeLabel: 'Configured: Web', settingsLabel: 'Configured: 5s · 30 FPS', dimensionsLabel: '720 × 1280', sourceLabel: 'No source imported',
    });
  });
  it.each(['web', 'remotion'])('uses the %s composition rather than older rendered settings', runtime => {
    expect(motionTakeInfo({ motion: { ...defaultMotionComposition(8, 24), runtime, width: 320, height: 240 }, motionSourceRoot: 'compositions/motion/source', durationSec: 1, renderSource: { fps: 60 }, video: { fps: 10 } })).toMatchObject({
      runtimeLabel: `Configured: ${runtime === 'web' ? 'Web' : 'Remotion'}`, settingsLabel: 'Configured: 8s · 24 FPS', dimensionsLabel: '320 × 240', durationSec: 8, sourceLabel: 'Source linked',
    });
  });
});
