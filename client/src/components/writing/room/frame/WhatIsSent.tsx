import type { FramePictures } from '../../../../../../server/src/domain/framePictures';
import { toast } from '../../../../services/toastService';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { pictureWords } from './frameNotes';

/** Over the picture: every picture and every word a frame is, or was, made from. */
export function WhatIsSent({ projectId, title, pictures, rows, copy, onClose }: {
  projectId: string; title: string; pictures?: FramePictures; rows: Array<{ name: string; text: string; from?: string }>; copy: string; onClose: () => void;
}) {
  return (
    <section aria-label={title} data-room-overlay className="absolute inset-0 z-30 overflow-y-auto bg-surface p-6 text-sm">
      <div className="flex items-center gap-1">
        <h3 className="mr-auto text-heading">{title}</h3>
        <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(copy).then(() => toast.success('Copied.'), () => toast.error('It could not be copied.'))}>Copy all</Button>
        <Button data-room-cancel autoFocus size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      {pictures && <ol aria-label="Pictures" className="mt-4 flex flex-wrap gap-4 text-xs">
        {[...pictures.sent, ...pictures.noRoom].map((picture, index) => {
          const sent = index < pictures.sent.length;
          const { name } = pictureWords(picture);
          return <li key={picture.path} className={`w-36 ${sent ? '' : 'text-text-secondary'}`}>
            <span className="block h-20 overflow-hidden rounded bg-canvas"><img alt="" src={resolveMediaPreviewSrc(projectId, picture.path)} className={`size-full object-contain ${sent ? '' : 'opacity-40'}`} /></span>
            <span className="mt-1.5 block font-medium">{sent ? `${index + 1} ${name}` : `${name}, no room`}</span>
            {picture.detail && <span className="block text-text-secondary">{picture.detail}</span>}
          </li>;
        })}
      </ol>}
      <dl className="mt-5">
        {rows.map(({ name, text, from }) => <div key={name} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] gap-4 border-t border-subtle py-3">
          <dt className="text-text-secondary">{name}</dt><dd className="whitespace-pre-wrap break-words">{text}</dd>{from && <dd className="text-xs text-text-secondary">{from}</dd>}
        </div>)}
      </dl>
    </section>
  );
}
