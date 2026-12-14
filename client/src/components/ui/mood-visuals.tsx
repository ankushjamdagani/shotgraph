import { cn } from './cn';

/**
 * Reference stills in `public/look-previews/looks/<genre>/<look>.jpg`: the same scene for each genre rendered in each
 * visual look, so cards compare looks rather than subjects. `default` is used when no genre matches.
 */
export const LOOK_SLUGS: Record<string, string> = {
  'Naturalistic Daylight': 'naturalistic-daylight',
  'Warm 35mm Film': 'warm-35mm-film',
  'Gritty 16mm': 'gritty-16mm',
  'Moody Chiaroscuro': 'moody-chiaroscuro',
  'Atmospheric Neon & Haze': 'atmospheric-neon-haze',
  'Crisp Studio Digital': 'crisp-studio-digital',
  'Graphic / Illustrated': 'graphic-illustrated',
  'Stylised 3D Animation': 'stylised-3d-animation',
  '2D Illustrated': '2d-illustrated',
  'Stop-Motion': 'stop-motion',
  'Monochrome Silver': 'monochrome-silver',
};

// The first eight entries match the mood presets in order.
export const moodVisuals = [
  { look: 'warm-35mm-film', pace: 'Intimate', light: 'Soft daylight' },
  { look: 'naturalistic-daylight', pace: 'Earned', light: 'Golden warmth' },
  { look: 'moody-chiaroscuro', pace: 'Relentless', light: 'Hard shadow' },
  { look: 'gritty-16mm', pace: 'Suspenseful', light: 'Deep shadows' },
  { look: 'monochrome-silver', pace: 'Meditative', light: 'Atmospheric haze' },
  { look: 'atmospheric-neon-haze', pace: 'Electric', light: 'Bold energy' },
  { look: 'crisp-studio-digital', pace: 'Sharp', light: 'Crisp irony' },
  { look: 'graphic-illustrated', pace: 'Light', light: 'Bright open' },
  { look: 'stylised-3d-animation', pace: 'Lively', light: 'Soft sculpted light' },
  { look: '2d-illustrated', pace: 'Expressive', light: 'Painted light' },
  { look: 'stop-motion', pace: 'Deliberate', light: 'Miniature practicals' },
];

const GENRES: Array<[RegExp, string]> = [
  [/\b(?:action|chases?|heists?|races?|racing|racers?|cars?|fast|furious|stunts?|getaway)\b/i, 'action-chase'],
  [/\b(?:sci-fi|scifi|science fiction|space|spaceships?|cyber\w*|future|futuristic|robots?|aliens?)\b/i, 'sci-fi'],
  [/\b(?:horror|ghosts?|haunted|slasher|creatures?|demons?)\b/i, 'horror'],
  [/\b(?:fantasy|myths?|mythic|dragons?|magic|kingdoms?|medieval)\b/i, 'fantasy'],
  [/\b(?:comedy|comic|funny|sitcom|satire|rom-com)\b/i, 'comedy'],
  [/\b(?:thriller|mystery|noir|crime|detectives?|murder)\b/i, 'cyber-noir'],
  [/\b(?:drama|romance|family|intimate|documentary)\b/i, 'intimate-drama'],
];

/** The reference set for a genre (or idea text); first match wins. */
export function genreKey(text?: string): string {
  if (text?.trim().toLowerCase() === 'cyber-noir') return 'cyber-noir';
  for (const [pattern, key] of GENRES) {
    if (text && pattern.test(text)) return key;
  }
  return 'default';
}

/** Path under `/look-previews/` of a look's still for a genre. */
export function lookImage(lookSlug: string, genre?: string) {
  return `looks/${genreKey(genre)}/${lookSlug}.jpg`;
}

/** Illustrative reference matching, not an AI-generated frame. */
export function getMoodVisual(title: string, description = '', genre?: string) {
  const presetIndex = [
    'intimate & bittersweet',
    'hopeful & resilient',
    'brooding & urgent',
    'tense & suspenseful',
    'melancholic & haunting',
    'kinetic & exhilarating',
    'wry & satirical',
    'playful & lighthearted',
  ].indexOf(title.toLowerCase());
  let base = moodVisuals[presetIndex];
  if (!base) {
    const text = (title + ' ' + description).toLowerCase();
    const index = /playful|lightheart|charm|whims/.test(text)
      ? 7
      : /wry|satir|iron|deadpan|dry/.test(text)
        ? 6
        : /kinetic|exhilarat|fast|adrenaline|electric/.test(text)
          ? 5
          : /melanchol|haunt|dream|lonely|ethereal/.test(text)
            ? 4
            : /tense|suspense|paranoid|mystery/.test(text)
              ? 3
              : /brood|urgent|grim|collision|dark/.test(text)
                ? 2
                : /hope|resilien|warm|uplift|catharsis/.test(text)
                  ? 1
                  : 0;
    base = moodVisuals[index];
  }
  return { image: lookImage(base.look, genre), grade: undefined as string | undefined, pace: base.pace, light: base.light };
}

export function MoodThumbnail({
  title,
  description,
  genre,
  className,
}: {
  title: string;
  description?: string;
  genre?: string;
  className?: string;
}) {
  const visual = getMoodVisual(title, description, genre);
  return (
    <div className={cn('overflow-hidden rounded-md', className)}>
      <img
        src={`/look-previews/${visual.image}`}
        alt={`${title} mood reference`}
        className={cn('size-full object-cover', visual.grade)}
        loading="lazy"
      />
    </div>
  );
}
