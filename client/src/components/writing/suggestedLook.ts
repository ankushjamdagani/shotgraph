import type { CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { renderStyleOf, sellsSomething } from '../../../../server/src/domain/filmForm';
import { lookPreset } from '../../../../server/src/domain/lookPresets';
import type { RenderStyle } from '../../../../server/src/domain/renderStyle';
import type { TreatmentFields } from '../../../../server/src/domain/treatment';
import { sampleImagePalette } from '../treatment/imagePalette';
import { genreKey, lookExample } from '../ui/mood-visuals';

const BY_RENDER: Partial<Record<RenderStyle, string>> = {
  stylized_3d: 'stylised-3d-animation',
  '2d_illustrated': '2d-illustrated',
  stop_motion: 'stop-motion',
  mixed: 'graphic-illustrated',
};

/** The first match wins. */
const BY_STYLE: [RegExp, string][] = [
  [/comic|water\s?colou?r|motion\s+graphics/i, 'graphic-illustrated'],
  [/archive/i, 'gritty-16mm'],
  [/phone/i, 'naturalistic-daylight'],
];
const BY_KIND: [RegExp, string][] = [
  [/documentary|interview|vlog/i, 'naturalistic-daylight'],
  [/music|lyric|visuali[sz]er/i, 'atmospheric-neon-haze'],
];
const named = (rules: [RegExp, string][], words = '') => rules.find(([pattern]) => pattern.test(words))?.[1];

const BY_GENRE: Record<string, string> = {
  'action-chase': 'gritty-16mm',
  'sci-fi': 'atmospheric-neon-haze',
  horror: 'moody-chiaroscuro',
  'cyber-noir': 'moody-chiaroscuro',
  comedy: 'naturalistic-daylight',
};

/** The look a new treatment starts from: the style decides, then the kind of film, then the genre, then what the idea is about. */
export function suggestedLook(brief: CreativeBrief, idea = ''): string {
  const genre = genreKey(brief.genre);
  return (
    named(BY_STYLE, brief.style) ??
    BY_RENDER[renderStyleOf(brief.style) ?? 'photographic'] ??
    named(BY_KIND, brief.kind) ??
    (sellsSomething(brief) ? 'crisp-studio-digital' : undefined) ??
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
