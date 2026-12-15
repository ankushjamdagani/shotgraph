import { describe, expect, it, vi } from 'vitest';
import { normalizeLightRig, skillSceneStaging } from '../../src/skills/scene/skillSceneStaging.js';
import * as modelRunner from '../../src/runners/modelRunner.js';

describe('normalizeLightRig', () => {
  it('clamps out-of-range values and keeps valid fields', () => {
    const rig = normalizeLightRig({
      sun: { azimuthDeg: 500, elevationDeg: -40 },
      key: { source: '  tall window  ', colorK: 900, hardness: 'hard' },
      keyToFill: 64,
      practicals: ['  oil lamp ', '', 'candle'],
    });
    expect(rig).toEqual({
      sun: { azimuthDeg: 360, elevationDeg: -10 },
      key: { source: 'tall window', colorK: 1500, hardness: 'hard' },
      keyToFill: 32,
      practicals: ['oil lamp', 'candle'],
    });
  });

  it('omits lightRig when the model gives nothing usable', () => {
    expect(normalizeLightRig(null)).toBeUndefined();
    expect(normalizeLightRig({ key: { source: '   ', hardness: 'soft' }, keyToFill: 4 })).toBeUndefined();
  });
});

describe('skillSceneStaging', () => {
  it('normalizes environment.lightRig from fixture model output', async () => {
    const spy = vi.spyOn(modelRunner, 'runModelJson').mockResolvedValueOnce({
      environment: {
        locationLook: 'Dim stone study',
        timeAndWeather: 'Dusk',
        lightingSetup: 'Hard amber window key with warm oil lamp practical',
        lightRig: {
          sun: { azimuthDeg: 45, elevationDeg: 30 },
          key: { source: 'arched window', colorK: 3200, hardness: 'hard' },
          keyToFill: 4,
          practicals: ['oil lamp'],
        },
      },
      blocking: { spatialLayout: 'Desk at center', cameraAxisNote: 'Keep north' },
      continuity: { enteringState: 'Dry coat', exitingState: 'Dry coat' },
      plannedDurationSec: 12,
    });

    try {
      const result = await skillSceneStaging.execute(
        { targetField: 'all' },
        { projectRoot: '/tmp/proj', modelEngine: 'antigravity-cli', modelName: 'test' } as any,
      );
      expect(result.environment?.lightRig).toEqual({
        sun: { azimuthDeg: 45, elevationDeg: 30 },
        key: { source: 'arched window', colorK: 3200, hardness: 'hard' },
        keyToFill: 4,
        practicals: ['oil lamp'],
      });
    } finally {
      spy.mockRestore();
    }
  });
});
