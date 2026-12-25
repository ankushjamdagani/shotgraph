import { describe, expect, it } from 'vitest';
import type { FilmProject, ProjectAsset } from '../../types';
import { filmLookPictures, referenceFileName } from './filmLookPictures';

function makeAsset(
  id: string,
  name: string,
  category: ProjectAsset['category'],
  mediaUrl?: string,
): ProjectAsset {
  return {
    id,
    schemaVersion: 1,
    name,
    category,
    coreDescription: '',
    modelEngine: 'antigravity-cli',
    defaultVariantId: 'v1',
    variants: [
      {
        id: 'v1',
        label: 'Default',
        angle: 'portrait',
        generation: { providerId: 'comfyui' },
        ...(mediaUrl
          ? {
              media: {
                mediaUrl,
                source: 'generated',
                contentHash: `hash-${id}`,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            }
          : {}),
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('filmLookPictures', () => {
  it('lists reference images, then places, then characters, without repeats or pictureless assets', () => {
    const project: Pick<FilmProject, 'assets' | 'builtPlaces'> = {
      assets: {
        char1: makeAsset('char1', 'Mara', 'character', 'assets/mara.png'),
        charNoPic: makeAsset('charNoPic', 'Ghost', 'character'),
        prop1: makeAsset('prop1', 'Pocket Watch', 'prop', 'assets/watch.png'),
        place1: makeAsset('place1', 'Signal box', 'environment', 'assets/signal-box.png'),
        placeDup: makeAsset('placeDup', 'Signal box copy', 'environment', 'assets/ref-1.png'),
        placeNoPic: makeAsset('placeNoPic', 'Empty field', 'environment'),
        charDup: makeAsset('charDup', 'Mara clone', 'character', 'assets/mara.png'),
      },
    };

    const result = filmLookPictures(project, {
      images: [
        { id: 'img1', path: 'assets/ref-1.png', source: 'uploaded', name: 'ref-1.png', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'img2', path: 'assets/ref-2.png', source: 'generated', createdAt: '2026-01-01T00:00:00.000Z' },
      ],
    });

    expect(result).toEqual([
      { kind: 'reference', path: 'assets/ref-1.png', label: 'ref-1.png', imageId: 'img1', index: 0, sent: true },
      { kind: 'reference', path: 'assets/ref-2.png', label: 'Reference 2', imageId: 'img2', index: 1, sent: true },
      { kind: 'asset', path: 'assets/signal-box.png', label: 'Signal box', assetId: 'place1', category: 'environment' },
      { kind: 'asset', path: 'assets/mara.png', label: 'Mara', assetId: 'char1', category: 'character' },
    ]);
  });

  it('leaves out a place whose picture was added to the look, and stops at twelve', () => {
    const assets = Object.fromEntries(Array.from({ length: 14 }, (_, i) =>
      [`p${i}`, makeAsset(`p${i}`, `Place ${i}`, 'environment', `assets/p${i}.jpg`)]));
    const images = [{ id: 'copy', path: 'treatment/copy.jpg', source: 'uploaded' as const, name: referenceFileName('Place 0', 'assets/p0.jpg'), createdAt: '2026-01-01T00:00:00.000Z' }];
    const result = filmLookPictures({ assets }, { images });
    expect(result).toHaveLength(12);
    expect(result.slice(0, 2).map((item) => item.label)).toEqual(['Place 0.jpg', 'Place 1']);
  });

  it('marks reference images past MAX_STYLE_REFERENCES as not sent', () => {
    const images = Array.from({ length: 5 }, (_, i) => ({
      id: `img-${i}`,
      path: `assets/ref-${i}.png`,
      source: 'uploaded' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    }));

    const result = filmLookPictures({ assets: {} }, { images });
    expect(result.map((item) => item.kind === 'reference' && item.sent)).toEqual([true, true, true, true, false]);
  });
});
