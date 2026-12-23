import { explicitRenderStyle, type RenderStyle } from './renderStyle.js';

export interface ChoiceGroup {
  label: string;
  choices: readonly string[];
}

/** What is being made. Suggestions only: any other words are fine too. */
export const KIND_GROUPS: readonly ChoiceGroup[] = [
  { label: 'Story', choices: ['Short film', 'Feature film', 'Series episode', 'Trailer'] },
  { label: 'Music', choices: ['Music video', 'Lyric video', 'Visualiser'] },
  { label: 'Social', choices: ['Reel', 'Skit', 'Vlog', 'Video essay'] },
  { label: 'Brand', choices: ['Ad', 'Product film', 'Explainer'] },
  { label: 'Real life', choices: ['Documentary', 'Interview', 'Tribute'] },
  { label: 'Open', choices: ['Experimental film', 'Loop'] },
];

/** How it is made. Suggestions only, as above. */
export const STYLE_GROUPS: readonly ChoiceGroup[] = [
  { label: 'Filmed', choices: ['Live action', 'Archive footage', 'Phone footage'] },
  { label: 'Drawn', choices: ['Anime', '2D cartoon', 'Comic book', 'Watercolour', 'Pixel art'] },
  { label: 'Built', choices: ['3D animation', 'Stop motion', 'Claymation', 'Paper cut-out'] },
  { label: 'Designed', choices: ['Motion graphics', 'Collage', 'Mixed media'] },
];

export const MOOD_GROUPS: readonly ChoiceGroup[] = [
  { label: 'Light', choices: ['Playful', 'Warm', 'Hopeful', 'Romantic', 'Absurd'] },
  { label: 'Dark', choices: ['Tense', 'Eerie', 'Melancholic', 'Bleak'] },
  { label: 'Quiet', choices: ['Dreamlike', 'Nostalgic', 'Intimate', 'Deadpan'] },
  { label: 'Loud', choices: ['Energetic', 'Epic', 'Urgent'] },
];

/** The two words that say what film it is. */
export interface FilmForm {
  kind?: string;
  style?: string;
}

/** How a film of this style is drawn, or undefined when the style says nothing about it. */
export function renderStyleOf(style: string | undefined): RenderStyle | undefined {
  const text = style?.trim();
  if (!text) return undefined;
  if (/\b(?:collage)\b/i.test(text)) return 'mixed';
  if (/\b(?:paper[-\s]?cut|cut[-\s]?out|puppet)/i.test(text)) return 'stop_motion';
  if (/\b(?:comic|manga|water\s?colou?r|pixel|motion\s+graphics|rotoscop\w*|sketch|painted|painterly)\b/i.test(text)) return '2d_illustrated';
  if (/\b(?:footage|filmed)\b/i.test(text)) return 'photographic';
  return explicitRenderStyle(text) ?? (/\banimat(?:ed|ion)\b/i.test(text) ? 'stylized_3d' : undefined);
}

export function isAnimated(form: FilmForm | undefined): boolean {
  const style = renderStyleOf(form?.style);
  return style !== undefined && style !== 'photographic';
}

export const sellsSomething = (form: FilmForm | undefined) =>
  /\b(?:ad|advert\w*|commercial|product\s+film|explainer|promo)\b/i.test(form?.kind ?? '');

/** Films whose words belong in the picture. */
export const showsText = (form: FilmForm | undefined) =>
  sellsSomething(form) || /\blyric/i.test(form?.kind ?? '') || /\bmotion\s+graphics\b/i.test(form?.style ?? '');

export const isExperimental = (form: FilmForm | undefined) => /\bexperimental\b/i.test(form?.kind ?? '');

/** "anime music video", or "film" when nothing is set. */
export const formWords = (form: FilmForm | undefined) =>
  [form?.style?.trim(), form?.kind?.trim() || 'film'].filter(Boolean).join(' ').toLowerCase();
