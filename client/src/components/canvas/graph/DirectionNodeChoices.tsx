import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { LookThumbnail } from '../../ui/look-picker';
import { MoodThumbnail } from '../../ui/mood-visuals';
import { IconButton } from '../../ui/button';

export function DirectionNodeChoices({ kind, options, selected, onChoose }: {
  kind: 'mood' | 'look'; options: { title: string; description: string }[]; selected?: string;
  onChoose?: (title: string) => Promise<void>;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState(() => Math.max(0, options.findIndex(option => option.title === selected)));
  useLayoutEffect(() => {
    const chosen = Math.max(0, options.findIndex(option => option.title === selected));
    setIndex(chosen);
    if (rail.current) rail.current.scrollLeft = chosen * (rail.current.clientWidth + 8);
  }, [selected, options]);
  const current = Math.min(index, Math.max(0, options.length - 1));
  if (!options.length) return null;
  const option = options[current];
  return <div className="nodrag nopan nowheel space-y-2" onClick={event => event.stopPropagation()}>
    <div ref={rail} className="flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-lg" aria-label={`${kind === 'mood' ? 'Mood' : 'Visual look'} options`}
      onScroll={event => { const el = event.currentTarget; setIndex(Math.round(el.scrollLeft / (el.clientWidth + 8))); }}>
      {options.map(item => <button type="button" key={item.title} disabled={busy || !onChoose} aria-pressed={selected === item.title}
        aria-label={`Choose ${item.title}`} title={item.description}
        className="relative w-full shrink-0 snap-center overflow-hidden rounded-lg text-left focus-visible:outline focus-visible:outline-focus"
        onClick={async () => { setBusy(true); try { await onChoose?.(item.title); } catch { /* API reports the error through Sonner. */ } finally { setBusy(false); } }}>
        {kind === 'look' ? <LookThumbnail value={item.title} className="h-28 w-full" /> : <MoodThumbnail title={item.title} description={item.description} className="h-28 w-full" />}
        {selected === item.title && <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-surface text-text-primary"><Check className="size-3.5" /></span>}
      </button>)}
    </div>
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0"><p className="truncate text-xs font-semibold">{option.title}</p><p className="text-xs tabular-nums text-text-muted">{busy ? 'Saving…' : `${current + 1} / ${options.length}`}</p></div>
      <div className="flex gap-1">
        {[-1, 1].map(delta => <IconButton key={delta} size="sm" variant="quiet" label={delta < 0 ? 'Previous option' : 'Next option'} disabled={current + delta < 0 || current + delta >= options.length}
          onClick={event => { const rail = event.currentTarget.closest('.space-y-2')?.firstElementChild; if (rail) rail.scrollTo({ left: (current + delta) * (rail.clientWidth + 8), behavior: 'smooth' }); }}>
          {delta < 0 ? <ChevronLeft className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </IconButton>)}
      </div>
    </div>
    <p className="line-clamp-2 text-xs leading-relaxed text-text-muted">{option.description}</p>
  </div>;
}
