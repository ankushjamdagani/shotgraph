import { describe, expect, it } from 'vitest';
import { lookVisual, visualLooks } from './look-picker';

describe('lookVisual', () => {
  it('gives every look its own still from the genre set', () => {
    const images = visualLooks.map(look => lookVisual(look.value, 'High-octane street racing heist').image);
    expect(new Set(images).size).toBe(visualLooks.length);
    expect(images.every(image => image.startsWith('/look-previews/looks/action-chase/'))).toBe(true);
  });

  it('uses the neutral set when no genre matches', () => {
    expect(lookVisual('Monochrome Silver').image).toBe('/look-previews/looks/default/monochrome-silver.jpg');
  });
});

describe('look stills on disk', () => {
  it('has a still for every look in every genre set', async () => {
    const { existsSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const { LOOK_SLUGS } = await import('./mood-visuals');
    const root = fileURLToPath(new URL('../../../public/look-previews/looks/', import.meta.url));
    const genres = ['default', 'action-chase', 'sci-fi', 'intimate-drama', 'comedy', 'horror', 'fantasy', 'cyber-noir'];
    const missing = genres.flatMap(genre => Object.values(LOOK_SLUGS).map(slug => `${genre}/${slug}.jpg`))
      .filter(file => !existsSync(root + file));
    expect(missing).toEqual([]);
  });
});
