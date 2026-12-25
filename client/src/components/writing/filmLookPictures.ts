import { MAX_STYLE_REFERENCES } from '../../../../server/src/domain/treatment';
import type { FilmProject, VersionNode } from '../../types';
import { assetPicture } from '../cast/castModel';

export type FilmLookPicture =
  | {
      kind: 'reference';
      path: string;
      label: string;
      imageId: string;
      index: number;
      sent: boolean;
    }
  | {
      kind: 'asset';
      path: string;
      label: string;
      assetId: string;
      category: 'environment' | 'character';
    };

/** The file name a picture of the cast or a place gets as a reference, by which its copy is known again. */
export const referenceFileName = (label: string, path: string) => `${label}.${path.split('.').pop() || 'png'}`;

/** As many as the row under the large picture shows. */
const MOST = 12;

/**
 * Pictures the film already has for the Look view, in order: the look's reference images,
 * then places, then characters, without repeating the same file.
 */
export function filmLookPictures(
  project: Pick<FilmProject, 'assets' | 'builtPlaces'>,
  treatmentNode?: Pick<VersionNode, 'images'>,
): FilmLookPicture[] {
  const seen = new Set<string>();
  const pictures: FilmLookPicture[] = [];

  for (const [index, image] of (treatmentNode?.images ?? []).entries()) {
    if (!image.path || seen.has(image.path)) continue;
    seen.add(image.path);
    pictures.push({
      kind: 'reference',
      path: image.path,
      label: image.name || `Reference ${index + 1}`,
      imageId: image.id,
      index,
      sent: index < MAX_STYLE_REFERENCES,
    });
  }

  const names = new Set((treatmentNode?.images ?? []).map((image) => image.name));
  const assets = Object.values(project.assets ?? {});
  for (const category of ['environment', 'character'] as const) {
    for (const asset of assets) {
      if (asset.category !== category) continue;
      const path = assetPicture(project, asset);
      if (!path || seen.has(path) || names.has(referenceFileName(asset.name, path))) continue;
      seen.add(path);
      pictures.push({
        kind: 'asset',
        path,
        label: asset.name,
        assetId: asset.id,
        category,
      });
    }
  }

  return pictures.slice(0, MOST);
}
