import { cn } from './cn';

export const moodVisuals = [
  { image: 'editorial.jpg', grade: 'saturate-75 brightness-90', pace: 'Intimate', light: 'Soft daylight' },
  { image: 'editorial.jpg', grade: 'sepia-[.45] saturate-125 brightness-105', pace: 'Earned', light: 'Golden warmth' },
  { image: 'cyber-noir.jpg', grade: 'saturate-75 contrast-150 brightness-75', pace: 'Relentless', light: 'Hard shadow' },
  { image: 'cyber-noir.jpg', grade: 'saturate-50 brightness-50 contrast-125', pace: 'Suspenseful', light: 'Deep shadows' },
  { image: 'cyber-noir.jpg', grade: 'hue-rotate-15 saturate-90 brightness-90', pace: 'Meditative', light: 'Atmospheric haze' },
  { image: 'pop-kinetic.svg', grade: 'saturate-150 contrast-125', pace: 'Electric', light: 'Bold energy' },
  { image: 'editorial.jpg', grade: 'saturate-90 contrast-115', pace: 'Sharp', light: 'Crisp irony' },
  { image: 'editorial.jpg', grade: 'saturate-150 brightness-115', pace: 'Light', light: 'Bright open' },
];

/** Illustrative reference matching, not an AI-generated frame. */
export function getMoodVisual(title: string, description = '') {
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
  if (presetIndex >= 0) return moodVisuals[presetIndex];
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
  return moodVisuals[index];
}

export function MoodThumbnail({ title, description, className }: { title: string; description?: string; className?: string }) {
  const visual = getMoodVisual(title, description);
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
