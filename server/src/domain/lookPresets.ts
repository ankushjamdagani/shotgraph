import { BLACK_AND_WHITE, type TreatmentFields } from './treatment.js';

export interface LookPreset {
  id: string;
  name: string;
  words: string;
  fields?: Pick<TreatmentFields, 'grain' | 'haze' | 'lighting' | 'palette'>;
}

export const LOOK_PRESETS: readonly LookPreset[] = [
  { id: 'naturalistic-daylight', name: 'Naturalistic Daylight', words: 'true-to-life colour and natural skin tones', fields: { lighting: 'available light' } },
  { id: 'warm-35mm-film', name: 'Warm 35mm Film', words: 'warm tones and soft highlight roll-off', fields: { grain: 'subtle' } },
  { id: 'gritty-16mm', name: 'Gritty 16mm', words: 'muted earthy colour and raw texture', fields: { grain: 'heavy' } },
  { id: 'moody-chiaroscuro', name: 'Moody Chiaroscuro', words: 'deep shadows and cool hard contrast', fields: { lighting: 'motivated key light' } },
  { id: 'atmospheric-neon-haze', name: 'Atmospheric Neon & Haze', words: 'saturated practicals and moody colour washes', fields: { haze: 'light_beams' } },
  { id: 'crisp-studio-digital', name: 'Crisp Studio Digital', words: 'clean, sharp, neutral controlled colour', fields: { grain: 'none' } },
  { id: 'graphic-illustrated', name: 'Graphic / Illustrated', words: 'painterly, comic halftone or stylized animation look' },
  { id: 'stylised-3d-animation', name: 'Stylised 3D Animation', words: 'clean CG animated proportions and stylized materials', fields: { lighting: 'sculpted studio light' } },
  { id: '2d-illustrated', name: '2D Illustrated', words: 'hand-drawn cel shading, expressive linework and bold graphic colour' },
  { id: 'stop-motion', name: 'Stop-Motion', words: 'tactile miniature craft, claymation texture and handmade frame-by-frame charm' },
  { id: 'monochrome-silver', name: 'Monochrome Silver', words: 'classic high-contrast silver halide photography', fields: { palette: BLACK_AND_WHITE } },
];

export const lookPreset = (id: string | undefined) => LOOK_PRESETS.find((preset) => preset.id === id);

/** What the preset brings, under whatever the director set. */
export function withLookPreset(fields: TreatmentFields): TreatmentFields {
  const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== ''));
  return { ...lookPreset(fields.lookPresetId)?.fields, ...set };
}
