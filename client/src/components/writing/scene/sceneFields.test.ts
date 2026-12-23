import { describe, expect, it } from 'vitest';
import type { SoundItem } from '../../../../../server/src/domain/audio';
import type { SceneShotEntry } from '../pipelineFlowModel';
import { approvedShotCount, soundSummary } from './sceneFields';

function shot(rehearsalState: SceneShotEntry['rehearsalState']): SceneShotEntry {
  return {
    id: `shot-${rehearsalState}`,
    label: 'Shot',
    status: { state: 'empty', label: '' },
    durationSec: 3,
    rehearsalState,
    hasFrames: false,
    bestLayer: 'slate',
    layers: { shot: undefined, previs: undefined, take: undefined },
    beats: [],
    dots: { sketch: false, previs: false, keyframe: false, take: false },
  };
}

function sound(id: string, title: string): SoundItem {
  return {
    id,
    title,
    spec: {
      role: 'sfx',
      prompt: '',
      loop: false,
      gainDb: 0,
      fadeInSec: 0,
      fadeOutSec: 0,
      takes: [],
    },
  };
}

describe('approvedShotCount', () => {
  it('counts only shots with approved rehearsalState', () => {
    expect(approvedShotCount({ shots: [] })).toBe(0);
    expect(
      approvedShotCount({
        shots: [shot('approved'), shot('stale'), shot('draft'), shot('none'), shot('approved')],
      }),
    ).toBe(2);
  });
});

describe('soundSummary', () => {
  it('formats empty, single, and multiple sound items', () => {
    expect(soundSummary(undefined)).toBe('No sounds yet');
    expect(soundSummary([])).toBe('No sounds yet');
    expect(soundSummary([sound('1', 'Rain on glass')])).toBe('Rain on glass');
    expect(soundSummary([sound('1', 'Rain'), sound('2', 'Traffic')])).toBe('2 sounds: Rain, Traffic');
    expect(
      soundSummary([
        sound('1', 'Rain'),
        sound('2', 'Traffic'),
        sound('3', 'Footsteps'),
        sound('4', 'Score'),
      ]),
    ).toBe('4 sounds: Rain, Traffic, Footsteps…');
  });
});
