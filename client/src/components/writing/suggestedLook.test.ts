import { describe, expect, it } from 'vitest';
import { LOOK_PRESETS } from '../../../../server/src/domain/lookPresets';
import { suggestedLook } from './suggestedLook';

describe('suggestedLook', () => {
  it('follows the format, then the genre, then the idea', () => {
    expect(suggestedLook({ mode: 'documentary', genre: 'horror' })).toBe('naturalistic-daylight');
    expect(suggestedLook({ mode: 'narrative_film', genre: 'horror' }, 'a robot in space')).toBe('moody-chiaroscuro');
    expect(suggestedLook({}, 'A detective hunts a murderer.')).toBe('moody-chiaroscuro');
    expect(suggestedLook({}, 'A baker finds a warm loaf.')).toBe('warm-35mm-film');
  });
  it('only names looks that exist', () => {
    const ids = LOOK_PRESETS.map(({ id }) => id);
    for (const mode of ['narrative_film', 'documentary', 'animation', 'music_video', 'commercial', 'motion_graphics', 'personal_tribute', 'experimental'] as const) {
      expect(ids).toContain(suggestedLook({ mode }));
    }
  });
});
