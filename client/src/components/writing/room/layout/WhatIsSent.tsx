import { toast } from '../../../../services/toastService';
import { Button } from '../../../ui/button';

export interface SentPicture { key: string; src?: string; name: string; detail?: string; sent: boolean }

/** A picture, or a clip standing still. */
export const Still = ({ src, className }: { src?: string; className?: string }) => !src ? null
  : /\.(mp4|webm|mov)$/i.test(src) ? <video src={src} muted playsInline preload="metadata" className={className} /> : <img alt="" src={src} className={className} />;

/** Over the picture: every picture and every word a frame or a take is, or was, made from. */
export function WhatIsSent({ title, pictures, rows, copy, onClose }: {
  title: string; pictures?: SentPicture[]; rows: Array<{ name: string; text: string; from?: string }>; copy: string; onClose: () => void;
}) {
  return (
    <section aria-label={title} data-room-overlay className="absolute inset-0 z-30 overflow-y-auto bg-surface p-6 text-sm phone:fixed phone:z-50 phone:px-4 phone:pb-[max(16px,env(safe-area-inset-bottom))] phone:pt-3 phone:[&_button]:min-h-11">
      <div className="flex items-center gap-1">
        <h3 className="mr-auto text-heading">{title}</h3>
        <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(copy).then(() => toast.success('Copied.'), () => toast.error('It could not be copied.'))}>Copy all</Button>
        <Button data-room-cancel autoFocus size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      {pictures && <ol aria-label="Pictures" className="mt-4 flex flex-wrap gap-4 text-xs phone:grid phone:grid-cols-2 phone:gap-3">
        {pictures.map(({ key, src, name, detail, sent }) => <li key={key} className={`w-36 phone:w-full ${sent ? '' : 'text-text-secondary'}`}>
          <span className="block h-20 overflow-hidden rounded bg-canvas"><Still src={src} className={`size-full object-contain ${sent ? '' : 'opacity-40'}`} /></span>
          <span className="mt-1.5 block font-medium">{name}</span>
          {detail && <span className="block text-text-secondary">{detail}</span>}
        </li>)}
      </ol>}
      <dl className="mt-5">
        {rows.map(({ name, text, from }) => <div key={name} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] gap-4 border-t phone:grid-cols-[minmax(0,1fr)_auto] phone:gap-x-3 phone:gap-y-0.5 phone:[&>dd:first-of-type]:row-start-2 phone:[&>dd:last-child:not(:first-of-type)]:row-start-2 phone:[&>dt]:col-span-2 border-subtle py-3">
          <dt className="text-text-secondary">{name}</dt><dd className="whitespace-pre-wrap break-words">{text}</dd>{from && <dd className="text-xs text-text-secondary">{from}</dd>}
        </div>)}
      </dl>
      {/* The rows say it in plain words. Whoever wants to check finds the very words here. */}
      <details className="mt-2 border-t border-subtle pt-3 text-xs text-text-secondary"><summary className="cursor-pointer">The exact words sent</summary><p className="mt-2 whitespace-pre-wrap break-words">{copy}</p></details>
    </section>
  );
}
