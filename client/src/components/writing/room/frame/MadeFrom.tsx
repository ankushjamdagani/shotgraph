import type { FramePictures } from '../../../../../../server/src/domain/framePictures';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { limitWords, pictureWords, ROUGH_SET } from './frameNotes';

/** One tile for each picture that is sent, and the names of those that had no room. */
export function MadeFrom({ projectId, pictures, failed, notes = [], picked, onPick, onDetail, bare }: {
  projectId: string; pictures?: FramePictures; failed?: boolean; notes?: string[];
  picked?: number;
  /** Missing where a picked picture could never be sent. */
  onPick?: () => void;
  /** Leads to where a rough set is detailed. */
  onDetail?: () => void;
  /** Without its heading, under another one. */
  bare?: boolean;
}) {
  return (
    <section aria-label="Made from" className="space-y-2">
      {!bare && <h3 className="font-semibold">Made from</h3>}
      {pictures && pictures.sent.length > 0 && <ul className="grid grid-cols-4 gap-2 text-xs">
        {pictures.sent.map((picture) => {
          const { name, why } = pictureWords(picture);
          return <li key={picture.path} className="min-w-0">
            <span className="block h-11 overflow-hidden rounded bg-canvas"><img alt="" src={resolveMediaPreviewSrc(projectId, picture.path)} className="size-full object-cover" /></span>
            <span title={name} className="mt-1 block truncate font-medium">{name}</span>
            <span title={why} className="block truncate text-text-secondary">{why}</span>
          </li>;
        })}
      </ul>}
      {pictures && pictures.noRoom.length > 0 && <p className="text-xs text-text-secondary">Not sent: {pictures.noRoom.map((picture) => pictureWords(picture).name).join(', ')}. {limitWords(pictures.limit)}</p>}
      {failed && <p className="text-xs text-text-secondary">The list could not be loaded. The frame can still be made.</p>}
      {notes.map((note) => <p key={note} role="note" className="text-xs text-text-secondary">{note}{onDetail && note === ROUGH_SET && <> <button type="button" className="underline underline-offset-2 hover:text-text-primary" onClick={onDetail}>Detail the set</button></>}</p>)}
      {onPick && <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
        <Button size="sm" variant="secondary" onClick={onPick}>{picked ? 'Change the pictures' : 'Add a picture'}</Button>
        {picked ? `${picked} of 2 picked` : 'Up to 2, they count most.'}
      </div>}
    </section>
  );
}
