import { Check } from 'lucide-react';
import { FIRST_LOOK } from '../../../../../../server/src/domain/assets';
import type { FramePictures } from '../../../../../../server/src/domain/framePictures';
import type { FrameRefinement } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { limitWords, pickEffects } from './frameNotes';

type Picked = NonNullable<FrameRefinement['references']>[number];

export const pickable = (project: { assets?: FilmProject['assets'] }) => Object.values(project.assets ?? {}).flatMap((asset) => asset.variants.flatMap(({ id, label, media }) =>
  media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(media.mediaUrl) ? [{ assetId: asset.id, variantId: id, name: asset.name, label, url: media.mediaUrl }] : []));

/** Over the picture: up to two pictures of this film that count most, and what each one costs the others. */
export function PickPictures({ project, picked, without, now, onChange, onDone }: {
  project: FilmProject; picked: Picked[];
  /** The list as it would be with nothing picked, and as it is. */
  without?: FramePictures; now?: FramePictures;
  onChange: (picked: Picked[]) => void; onDone: () => void;
}) {
  const same = (a: Picked, b: Picked) => a.assetId === b.assetId && a.variantId === b.variantId;
  return (
    <section aria-label="Which pictures count most?" data-room-overlay className="absolute inset-0 z-30 overflow-y-auto bg-surface p-6 text-sm max-sm:fixed max-sm:z-50 max-sm:px-4 max-sm:pb-[max(16px,env(safe-area-inset-bottom))] max-sm:pt-3 max-sm:[&_button]:min-h-11">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-heading">Which pictures count most?</h3>
        <span role="status" className="text-xs text-text-secondary">{picked.length} of 2 chosen</span>
        <Button data-room-cancel autoFocus size="sm" className="ml-auto" onClick={onDone}>Done</Button>
      </div>
      <p className="mt-2 text-xs text-text-secondary">From this film’s people, places and things. The camera, the people in the shot and the look are sent without choosing.{now ? ` ${limitWords(now.limit)}` : ''}</p>
      <div role="status" className="min-h-10 py-2 text-xs">{without && now && picked.length > 0 && pickEffects(without, now).map((line) => <p key={line}>{line}</p>)}</div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {pickable(project).map((choice) => {
          const chosen = picked.some((pick) => same(pick, choice));
          return <li key={`${choice.assetId}:${choice.variantId}`}>
            <button type="button" aria-pressed={chosen} disabled={!chosen && picked.length >= 2} aria-label={choice.label === FIRST_LOOK ? choice.name : `${choice.name}, ${choice.label}`}
              onClick={() => onChange(chosen ? picked.filter((pick) => !same(pick, choice)) : [...picked, { assetId: choice.assetId, variantId: choice.variantId }])}
              className="group block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-40">
              <span className="relative block h-28 overflow-hidden rounded-lg border-2 border-transparent bg-canvas group-aria-pressed:border-text-primary">
                <img alt="" src={resolveMediaPreviewSrc(project.id, choice.url)} className="size-full object-cover" />
                {chosen && <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-text-primary text-app"><Check aria-hidden className="size-4" /></span>}
              </span>
              <span className="mt-1.5 block truncate font-medium">{choice.name}</span>
              {choice.label !== FIRST_LOOK && <span className="block truncate text-xs text-text-secondary">{choice.label}</span>}
            </button>
          </li>;
        })}
      </ul>
    </section>
  );
}
