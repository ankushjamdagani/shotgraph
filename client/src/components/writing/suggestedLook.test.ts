import { describe, expect, it } from 'vitest';
import { KIND_GROUPS, STYLE_GROUPS } from '../../../../server/src/domain/filmForm';
import { LOOK_PRESETS } from '../../../../server/src/domain/lookPresets';
import { suggestedLook } from './suggestedLook';

describe('suggestedLook', () => {
  it('follows the style, then the kind, then the genre, then the idea', () => {
    expect(suggestedLook({ kind: 'Documentary', genre: 'horror' })).toBe('naturalistic-daylight');
    expect(suggestedLook({ kind: 'Short film', style: 'Live action', genre: 'horror' }, 'a robot in space')).toBe('moody-chiaroscuro');
    expect(suggestedLook({ kind: 'Music video', style: 'Anime' })).toBe('2d-illustrated');
    expect(suggestedLook({ kind: 'Ad' })).toBe('crisp-studio-digital');
    expect(suggestedLook({}, 'A detective hunts a murderer.')).toBe('moody-chiaroscuro');
    expect(suggestedLook({}, 'A baker finds a warm loaf.')).toBe('warm-35mm-film');
  });
  it('only names looks that exist', () => {
    const ids = LOOK_PRESETS.map(({ id }) => id);
    for (const kind of KIND_GROUPS.flatMap(({ choices }) => choices)) expect(ids).toContain(suggestedLook({ kind }));
    for (const style of STYLE_GROUPS.flatMap(({ choices }) => choices)) expect(ids).toContain(suggestedLook({ style }));
  });
});
