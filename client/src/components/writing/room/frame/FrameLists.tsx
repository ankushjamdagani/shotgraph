import { Check, Loader2, Plus } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { KeyframeEnd, useShotFrames } from '../../../canvas/hud/shot/useShotFrames';
import { frameWords } from './frameSelection';

const tile = 'relative flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md text-xs text-text-secondary aria-pressed:ring-2 aria-pressed:ring-text-primary hover:text-text-primary';
const blank = tile + ' gap-1 border border-dashed border-control bg-app';

export function FrameLists({ frames, which, selected, media, choose, toggle, oldCamera }: {
  frames: ReturnType<typeof useShotFrames>; which: KeyframeEnd; selected?: string; media: (url: string) => string | undefined;
  choose: (end: KeyframeEnd, id?: string) => void; toggle: () => void; oldCamera: boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const current = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!current) return;
    for (const el of [current.parentElement!, strip.current!]) {
      const a = current.getBoundingClientRect(), b = el.getBoundingClientRect();
      if (a.left < b.left) el.scrollLeft += a.left - b.left - 3;
      else if (a.right > b.right) el.scrollLeft += a.right - b.right + 3;
    }
  }, [which, selected, frames.endWanted]);
  return <div ref={strip} className="flex gap-6 overflow-x-auto p-1 phone:gap-4 phone:[scrollbar-width:none]">
    {(['start', 'end'] as const).map(end => {
      const last = end === 'end';
      const list = last ? frames.endTakes : frames.startTakes;
      const title = last ? 'How it ends' : 'How it starts';
      const approved = frames.keyframes?.approval?.[`${end}FrameId`];
      const disabled = frames.togglingEndIntent || frames.jobs.length > 0;
      return <section key={end} aria-label={title} className="min-w-0 shrink phone:min-w-fit">
        <h3 className="flex h-9 items-center gap-3 whitespace-nowrap text-sm text-text-secondary phone:h-11">{title}
          {last && frames.endWanted && <button className="text-xs hover:underline" disabled={disabled} onClick={toggle}>Leave out</button>}
        </h3>
        {last && !frames.endWanted ? <button className={blank + ' w-36'} disabled={disabled} onClick={toggle}><Plus className="size-4" />Set how it ends</button> :
          <div className="flex items-start gap-2">
            <div className="-m-1 flex min-w-0 gap-2 overflow-x-auto p-1 empty:hidden [scrollbar-width:thin] phone:max-w-[52vw] phone:[scrollbar-width:none]">
              {list.map((item, i) => {
                const old = frames.status?.takes[item.id] === 'stale';
                const camera = oldCamera || frames.status?.rehearsal.kind === 'update_available' ||
                  (old && item.compositionSource?.rehearsalId !== frames.status?.rehearsal.rehearsalId);
                const checked = item.id === approved;
                return <button key={item.id} aria-label={`${last ? 'End' : 'Frame'} ${i+1}`} title={frameWords(item, list)}
                  aria-pressed={which === end && selected === item.id} disabled={frames.selecting} onClick={() => choose(end, item.id)}
                  className={tile + ' [&_img]:opacity-65 aria-pressed:[&_img]:opacity-100 hover:[&_img]:opacity-100'}>
                  <img src={media(item.mediaUrl)} alt="" className="size-full object-cover" />
                  <span className="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-black/80 px-1 text-white">
                    {i+1}{checked && <Check className="size-3" aria-label="Approved" />}
                    {(old || camera) && !(checked && frames.status?.approval.status === 'approved' && !oldCamera) && <span>{camera ? 'Old camera' : 'Old plan'}</span>}
                  </span>
                </button>;
              })}
              {frames.jobs.filter(job => job.which === end).map((job, i) =>
                <div key={job.id ?? i} className={tile + ' bg-card'} role="status" aria-label="Making a frame"><Loader2 className="size-4 animate-spin" /></div>)}
            </div>
            <button className={blank + ' w-20 flex-col'} aria-pressed={which === end && !selected} onClick={() => choose(end)}><Plus className="size-4" />New frame</button>
          </div>}
      </section>;
    })}
  </div>;
}
