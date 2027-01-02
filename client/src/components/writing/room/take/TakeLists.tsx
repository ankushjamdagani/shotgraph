import { Check, Film, Loader2, Plus } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { takeFlag } from '../../../../../../server/src/domain/takeFreshness';
import type { VersionNode } from '../../../../types';
import { Still } from '../layout/WhatIsSent';
import type { ShotVideoJob } from './takeJobs';

const tile = 'relative flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md text-xs text-text-secondary aria-pressed:ring-2 aria-pressed:ring-text-primary hover:text-text-primary';
const blank = tile + ' gap-1 border border-dashed border-control bg-app';

export function TakeLists({
  shot,
  takes,
  selected,
  inFilmId,
  waiting,
  archivedCount,
  showArchived,
  nameOf,
  srcOf,
  choose,
  onShowArchived,
}: {
  shot: VersionNode;
  takes: VersionNode[];
  selected?: string;
  inFilmId?: string;
  waiting: readonly ShotVideoJob[];
  archivedCount: number;
  showArchived: boolean;
  nameOf: (take: VersionNode) => string;
  srcOf: (take: VersionNode) => string | undefined;
  choose: (id?: string) => void;
  onShowArchived: () => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const current = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!current) return;
    for (const el of [current.parentElement!, strip.current!]) {
      const a = current.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      if (a.left < b.left) el.scrollLeft += a.left - b.left - 3;
      else if (a.right > b.right) el.scrollLeft += a.right - b.right + 3;
    }
  }, [selected, takes.length, waiting.length]);

  return (
    <section aria-label="Takes" className="min-w-0">
      <h3 className="flex h-9 items-center gap-3 whitespace-nowrap text-sm text-text-secondary phone:h-11">
        Takes
        {archivedCount > 0 && (
          <button type="button" className="text-xs hover:underline" onClick={onShowArchived}>
            {showArchived ? 'Hide archived' : `${archivedCount} archived`}
          </button>
        )}
      </h3>
      <div className="flex items-start gap-2">
        <div ref={strip} className="-m-1 flex min-w-0 gap-2 overflow-x-auto p-1 empty:hidden [scrollbar-width:thin] phone:max-w-[66vw] phone:[scrollbar-width:none]">
          {takes.map((item, i) => {
            const src = srcOf(item);
            const checked = item.id === inFilmId;
            const flag = takeFlag(shot, item);
            const oldLabel = flag === 'camera_changed' ? 'Old camera' : flag === 'frame_changed' ? 'Old frame' : undefined;
            const label = nameOf(item);
            const shortNumber = label.replace(/^Take /, '') || String(i + 1);
            return (
              <button
                key={item.id}
                type="button"
                aria-label={label}
                title={item.prompt}
                aria-pressed={selected === item.id}
                onClick={() => choose(item.id)}
                className={tile + ' bg-card [&_img]:opacity-65 [&_video]:opacity-65 aria-pressed:[&_img]:opacity-100 aria-pressed:[&_video]:opacity-100 hover:[&_img]:opacity-100 hover:[&_video]:opacity-100'}
              >
                {src ? <Still src={src} className="size-full object-cover" /> : <Film aria-hidden className="size-5 opacity-60" />}
                <span className="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-black/80 px-1 text-white">
                  {shortNumber}
                  {checked && <Check className="size-3" aria-label="In the film" />}
                  {item.videoTakeArchived ? <span>Archived</span> : oldLabel && <span>{oldLabel}</span>}
                </span>
              </button>
            );
          })}
          {waiting.map((job, i) => (
            <div key={job.id ?? i} className={tile + ' bg-card'} role="status" aria-label="Making a take">
              <Loader2 className="size-4 animate-spin" />
            </div>
          ))}
        </div>
        <button type="button" className={blank + ' w-20 flex-col'} aria-pressed={!selected} onClick={() => choose(undefined)}>
          <Plus className="size-4" />New take
        </button>
      </div>
    </section>
  );
}
