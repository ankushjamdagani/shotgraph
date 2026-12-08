import { describe, expect, it } from 'vitest';
import { genreKey, getMoodVisual, lookImage, moodVisuals } from './mood-visuals';

describe('genreKey', () => {
  it('maps genre and idea keywords to their reference set', () => {
    expect(genreKey('Fast & Furious style street racing')).toBe('action-chase');
    expect(genreKey('Two street racers and their cars tear through the city')).toBe('action-chase');
    expect(genreKey('Aliens land in a quiet town')).toBe('sci-fi');
    expect(genreKey('Haunted house slasher')).toBe('horror');
    expect(genreKey('Medieval dragon kingdom')).toBe('fantasy');
    expect(genreKey('Deadpan rom-com satire')).toBe('comedy');
    expect(genreKey('Detectives hunt a murder suspect')).toBe('cyber-noir');
    expect(genreKey('Intimate family documentary')).toBe('intimate-drama');
  });

  it('uses word boundaries and falls back to the neutral set', () => {
    expect(genreKey('Scarlet drama')).toBe('intimate-drama');
    expect(genreKey('abstract visual poem')).toBe('default');
    expect(genreKey(undefined)).toBe('default');
  });
});

describe('getMoodVisual', () => {
  it('gives every preset mood a different still from the genre set', () => {
    const titles = ['Intimate & Bittersweet', 'Hopeful & Resilient', 'Brooding & Urgent', 'Tense & Suspenseful',
      'Melancholic & Haunting', 'Kinetic & Exhilarating', 'Wry & Satirical', 'Playful & Lighthearted'];
    const images = titles.map(title => getMoodVisual(title, '', 'High-speed car heist').image);
    expect(new Set(images).size).toBe(8);
    expect(images.every(image => image.startsWith('looks/action-chase/'))).toBe(true);
  });

  it('matches free-text moods by keyword and uses the neutral set without a genre', () => {
    expect(getMoodVisual('Pure Nitrous Overdrive', 'adrenaline and electric speed')).toMatchObject({
      image: lookImage(moodVisuals[5].look),
      pace: 'Electric',
    });
    expect(getMoodVisual('Intimate & Bittersweet').image).toBe('looks/default/warm-35mm-film.jpg');
  });
});
