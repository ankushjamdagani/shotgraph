import type { CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { lookPreset } from '../../../../server/src/domain/lookPresets';
import type { TreatmentFields } from '../../../../server/src/domain/treatment';
import { sampleImagePalette } from '../treatment/imagePalette';
import { genreKey, lookExample } from '../ui/mood-visuals';

const BY_FORMAT: Partial<Record<NonNullable<CreativeBrief['mode']>, string>> = {
  documentary: 'naturalistic-daylight',
  animation: 'stylised-3d-animation',
  music_video: 'atmospheric-neon-haze',
  commercial: 'crisp-studio-digital',
  motion_graphics: 'graphic-illustrated',
};

const BY_GENRE: Record<string, string> = {
  'action-chase': 'gritty-16mm',
  'sci-fi': 'atmospheric-neon-haze',
  horror: 'moody-chiaroscuro',
  'cyber-noir': 'moody-chiaroscuro',
  comedy: 'naturalistic-daylight',
};

/** The look a new treatment starts from: the format decides, then the genre, then what the idea is about. */
export function suggestedLook(brief: CreativeBrief, idea = ''): string {
  const genre = genreKey(brief.genre);
  return (
    (brief.mode && BY_FORMAT[brief.mode]) ??
    BY_GENRE[genre === 'default' ? genreKey(idea) : genre] ??
    'warm-35mm-film'
  );
}

/** What a new treatment starts with: the suggested look and, as when it is picked by hand, its colours. */
export async function suggestedTreatment(brief: CreativeBrief, idea?: string): Promise<Pick<TreatmentFields, 'lookPresetId' | 'palette'>> {
  const lookPresetId = suggestedLook(brief, idea);
  if (lookPreset(lookPresetId)?.fields?.palette) return { lookPresetId };
  // Without its picture the look still works; the colours can be taken later.
  const palette = await sampleImagePalette(lookExample(lookPresetId, brief.genre)).catch(() => []);
  return { lookPresetId, ...(palette.length ? { palette } : {}) };
}
