import type { AssetVariant, FilmProject, ProjectAsset } from '../../types';
import { mediaUrl } from '../timeline/productionAssembly';
import { cn } from '../ui/cn';
import { assetPicture } from './castModel';

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0] ?? '').join('').toUpperCase();

/** An asset's picture, or its initials until it has one. The name is for whoever places it to write or label. */
export function AssetFace({
  project,
  asset,
  variant,
  className,
}: {
  project: Pick<FilmProject, 'id' | 'builtPlaces'>;
  asset: ProjectAsset;
  variant?: AssetVariant;
  className?: string;
}) {
  const picture = assetPicture(project, asset, variant);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-md border border-subtle bg-card font-semibold text-text-secondary',
        className,
      )}
    >
      {picture ? (
        <img
          src={mediaUrl(project.id, picture)}
          alt=""
          loading="lazy"
          draggable={false}
          // Portraits keep the head; places and props keep the middle.
          className={cn('size-full object-cover', asset.category === 'character' && 'object-top')}
        />
      ) : (
        initials(asset.name)
      )}
    </span>
  );
}
