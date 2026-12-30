import type { FramePictures } from '../../../../../../server/src/domain/framePictures';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { limitWords, pictureWords } from './frameNotes';

/** One tile for each picture that is sent, and the names of those that had no room. */
export function MadeFrom({ projectId, pictures, failed, notes, picked, onSeeAll, onPick }: {
  projectId: string; pictures?: FramePictures; failed?: boolean; notes: string[];
  picked: number;
  onSeeAll: () => void;
  /** Missing where a picked picture could never be sent. */
  onPick?: () => void;
}) {
  return (
    <section aria-label="Made from" className="space-y-2">
      <div className="flex min-h-7 items-center justify-between"><h3 className="font-semibold">Made from</h3><Button size="sm" variant="ghost" disabled={!pictures} onClick={onSeeAll}>See all</Button></div>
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
      {notes.map((note) => <p key={note} role="note" className="text-xs text-text-secondary">{note}</p>)}
      {onPick && <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
        <Button size="sm" variant="secondary" onClick={onPick}>{picked ? 'Change the pictures' : 'Add a picture'}</Button>
        {picked ? `${picked} of 2 picked` : 'Up to 2, they count most.'}
      </div>}
    </section>
  );
}
