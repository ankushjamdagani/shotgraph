import { Box, ImagePlus, MapPin } from 'lucide-react';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { AssetFace } from './AssetFace';
import { assetPicture, castFor } from './castModel';
import { useCastLinks } from './castLinks';
import { useAssetHover } from './hoverCards';
import { useAssetMaking } from './useAssetGeneration';

/**
 * Where a scene happens: a picture under the faces, or a small one beside the text of a short card. `fitSceneCard`
 * decides which, or that there is no room; the place is then one of the faces again.
 */
export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: string }) {
  const links = useCastLinks();
  const making = useAssetMaking(links?.project.id, placeId);
  const sceneIndex = links?.flow.scenes.find((scene) => scene.scriptScene.id === sceneId)?.index;
  const hover = useAssetHover(placeId, sceneIndex);
  if (!links) return null;
  const { project, flow } = links;
  const asset = placeId ? project.assets?.[placeId] : undefined;
  const variant = sceneIndex === undefined ? undefined
    : castFor(project, flow, { kind: 'scene', sceneIndex }).find((entry) => entry.asset.id === placeId)?.variant;
  const built = asset?.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  const pictured = Boolean(asset && assetPicture(project, asset, variant));

  const button =
    'grid size-full place-items-center text-xs text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus';
  const empty = (icon: React.ReactNode, text: string) => (
    <span className="flex flex-col items-center gap-1.5">{icon}<span className="group-data-[picture=beside]/card:sr-only">{text}</span></span>
  );
  return (
    <div
      data-scene-place
      className={cn(
        'z-[1] hidden aspect-video shrink-0 overflow-hidden rounded-md bg-card font-sans',
        'group-data-[picture=wide]/card:relative group-data-[picture=wide]/card:mx-4 group-data-[picture=wide]/card:mt-2 group-data-[picture=wide]/card:block',
        'group-data-[picture=beside]/card:absolute group-data-[picture=beside]/card:right-3 group-data-[picture=beside]/card:top-[var(--picture-top)] group-data-[picture=beside]/card:block group-data-[picture=beside]/card:w-[var(--picture-w)]',
        !pictured && 'border border-dashed border-control',
      )}
    >
      {!asset ? (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Choose a place" title="Choose a place" className={button}>
            {empty(<MapPin className="size-4" aria-hidden="true" />, 'Choose a place')}
          </DropdownMenuTrigger>
          <PlaceChoices sceneId={sceneId} />
        </DropdownMenu>
      ) : pictured ? (
        <>
          <button
            type="button"
            {...hover}
            aria-label={built ? `Look around ${asset.name}` : asset.name}
            onClick={() => (built ? links.openPlace(built.id) : links.openCard(asset.id, sceneIndex))}
            className={cn(button, 'block')}
          >
            <AssetFace project={project} asset={asset} variant={variant} className="size-full rounded-none border-0" />
            {built && <Box className="absolute right-1.5 top-1.5 size-4 rounded bg-black/70 p-0.5 text-white group-data-[picture=beside]/card:hidden" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => links.openCard(asset.id, sceneIndex)}
            className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-2 py-1 text-left text-xs font-medium text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white group-data-[picture=beside]/card:hidden"
          >
            {asset.name}
          </button>
        </>
      ) : (
        // Opens the card, where the picture is asked for: nothing paid starts here.
        <button
          type="button"
          {...hover}
          aria-label={making ? `Making a picture of ${asset.name}` : `Make a picture of ${asset.name}`}
          onClick={() => links.openCard(asset.id, sceneIndex)}
          className={button}
        >
          {empty(<ImagePlus className={cn('size-4', making && 'animate-pulse motion-reduce:animate-none')} aria-hidden="true" />, making ? 'Making a picture…' : 'Make a picture')}
          <span className="absolute inset-x-2 bottom-1 truncate text-left font-medium group-data-[picture=beside]/card:hidden">{asset.name}</span>
        </button>
      )}
    </div>
  );
}

/** Every place of the film, to set a scene in one of them. */
export function PlaceChoices({ sceneId, current, onChosen }: { sceneId: string; current?: string; onChosen?: () => void }) {
  const links = useCastLinks();
  if (!links) return null;
  const places = Object.values(links.project.assets ?? {})
    .filter((asset) => asset.category === 'environment' && asset.id !== current)
    .sort((a, b) => a.name.localeCompare(b.name));
  const choose = (assetId: string | null) => {
    onChosen?.();
    links.setPlace(sceneId, assetId);
  };
  return (
    <DropdownMenuContent align="start" className="max-h-[60vh] max-w-72 overflow-y-auto">
      {places.map((asset) => (
        <DropdownMenuItem key={asset.id} onSelect={() => choose(asset.id)}>
          <AssetFace project={links.project} asset={asset} className="aspect-video w-10 text-xs" />
          <span className="truncate">{asset.name}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={() => choose(null)}>Write a new place in the heading</DropdownMenuItem>
    </DropdownMenuContent>
  );
}
