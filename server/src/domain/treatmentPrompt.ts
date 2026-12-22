import { lookPreset, withLookPreset } from './lookPresets.js';
import { monochromeInProse } from './monochrome.js';
import { BLACK_AND_WHITE, type TreatmentFields } from './treatment.js';

export interface TreatmentPhrase { field: keyof TreatmentFields; text: string }

const GRAIN_WORDS = { none: 'clean image without film grain', subtle: 'subtle film grain', moderate: 'moderate film grain', heavy: 'heavy film grain' };
const HAZE_WORDS = { none: 'clear air without haze', subtle: 'slight atmospheric haze', light_beams: 'light beams through haze', heavy: 'dense haze' };

/** A chosen palette decides; otherwise the director's words can ask for black and white. */
export function isBlackAndWhite(fields: TreatmentFields): boolean {
  const { palette, feel, lookWords } = withLookPreset(fields);
  return palette ? palette === BLACK_AND_WHITE : monochromeInProse([feel, lookWords].filter(Boolean).join('\n')) ?? false;
}

/** The only place a Treatment becomes prompt words. Fields without a value produce nothing. */
export function treatmentPhrases(input: TreatmentFields): TreatmentPhrase[] {
  const fields = withLookPreset(input);
  const preset = lookPreset(fields.lookPresetId);
  const phrases: TreatmentPhrase[] = [];
  const add = (field: keyof TreatmentFields, text: string | undefined) => { if (text) phrases.push({ field, text }); };
  const labelled = (label: string, value: string | undefined) => (value?.trim() ? `${label}: ${value.trim()}` : undefined);

  add('feel', labelled('Feel', fields.feel));
  add('lookPresetId', preset && `Look: ${preset.name}, ${preset.words}`);
  add('lookWords', labelled(preset ? 'Look details' : 'Look', fields.lookWords));
  add('grain', fields.grain && GRAIN_WORDS[fields.grain]);
  add('haze', fields.haze && HAZE_WORDS[fields.haze]);
  add('lighting', labelled('Lighting', fields.lighting));
  add('palette', fields.palette && (fields.palette === BLACK_AND_WHITE ? 'black-and-white image' : `Colour palette: ${fields.palette.join(', ')}`));
  add('pace', labelled('Pace', fields.pace));
  add('avoid', fields.avoid?.length ? `Avoid: ${fields.avoid.join(', ')}` : undefined);
  return phrases;
}

export function describeTreatment(fields: TreatmentFields): string {
  return treatmentPhrases(fields).map(({ text }) => text).join(' · ').slice(0, 4000);
}
