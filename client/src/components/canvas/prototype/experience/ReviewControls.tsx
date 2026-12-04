import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Pause, Play, RotateCcw, SkipBack, X } from 'lucide-react';
import { Button, IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { panels, sampleAsset, sec } from './sceneFixture';

export const rowButton = 'w-full rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-focus';

export function Frame({ index, className, safe = false, caption }: {
  index: number; className?: string; safe?: boolean; caption?: string;
}) {
  const panel = panels[index];
  return <div className={cn('relative aspect-video overflow-hidden bg-black', className)}>
    <img draggable={false} src={panel.image} alt={panel.title} className="size-full object-contain" />
    {safe && <div aria-hidden className="pointer-events-none absolute inset-[9%] border border-white/75" />}
    {caption && <span className="absolute bottom-2 left-2 rounded bg-black/85 px-2 py-1 text-xs text-white">{caption}</span>}
  </div>;
}

export function Filmstrip({ selected, select, order = [0, 1, 2, 3], compact = false }: {
  selected: number; select: (index: number) => void; order?: number[]; compact?: boolean;
}) {
  return <div className="grid grid-cols-4 gap-1.5">
    {order.map((index) => <button key={index} type="button" aria-pressed={selected === index}
      aria-label={`Select ${panels[index].title}`} title={panels[index].title}
      className={cn('min-w-0 rounded-md p-0.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-focus',
        index === selected ? 'bg-focus' : 'bg-border-subtle hover:bg-hover')}
      onClick={() => select(index)}>
      <Frame index={index} className="rounded-sm" />
      {!compact && <span className="block truncate bg-card px-1.5 py-1 text-[11px]">{panels[index].title}</span>}
    </button>)}
  </div>;
}

export function NodeStage({ label, title, icon, open, setOpen, card, hud }: {
  label: string; title: string; icon: ReactNode; open: boolean; setOpen: (open: boolean) => void;
  card: ReactNode; hud: ReactNode;
}) {
  return <div className="grid items-start gap-3 md:grid-cols-[minmax(255px,300px)_minmax(0,1fr)]">
    <aside className="min-w-0 rounded-xl border border-subtle bg-card p-3 sm:p-4" aria-label={`${label} canvas card`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-text-muted">{icon}{label}</div>
        <IconButton label={`Open ${label} HUD`} size="icon-sm" onClick={() => setOpen(true)}><ArrowUpRight /></IconButton>
      </div>
      <h2 className="mb-3 truncate text-base font-semibold">{title}</h2>
      {card}
    </aside>
    {open ? <section aria-label={`${label} HUD`} className="min-w-0 overflow-hidden rounded-xl border border-subtle bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-subtle px-4 py-2">
        <span className="text-xs font-semibold">{label}</span>
        <IconButton label={`Close ${label} HUD`} size="icon-sm" onClick={() => setOpen(false)}><X /></IconButton>
      </div>
      <div className="p-3 sm:p-4">{hud}</div>
    </section> : <div className="grid min-h-56 place-content-center rounded-xl border border-dashed border-subtle p-6 text-center">
      <Button variant="secondary" onClick={() => setOpen(true)}>Open {label}</Button>
    </div>}
  </div>;
}

export function Transport({ time, total, playing, seek, toggle, label = 'Playback position', extra, tight = false }: {
  time: number; total: number; playing: boolean; seek: (t: number) => void;
  toggle: () => void; label?: string; extra?: ReactNode; tight?: boolean;
}) {
  return <div className="space-y-2">
    <input type="range" step="0.01" min={0} max={total || 0.01} value={Math.min(time, total)} onChange={(e) => seek(Number(e.currentTarget.value))}
      className="block w-full accent-current" aria-label={label} />
    <div className={cn('flex flex-wrap items-center justify-between gap-2', tight && 'gap-1')}>
      <div className="flex items-center gap-1">
        <IconButton size="icon-sm" label={playing ? 'Pause playback' : 'Play'} onClick={toggle}>{playing ? <Pause /> : <Play />}</IconButton>
        {!tight && <IconButton size="icon-sm" label="Return to start" onClick={() => seek(0)}><SkipBack /></IconButton>}
        <span className="pl-1 font-mono text-xs tabular-nums text-text-muted">{sec(time)} / {sec(total)}</span>
      </div>
      {extra}
    </div>
  </div>;
}

export function useTransport(total: number, initialPosition = 0) {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(initialPosition);
  const cursor = useRef(time);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let handle = 0;
    const tick = (now: number) => {
      cursor.current = Math.min(total, cursor.current + (now - last) / 1000);
      last = now;
      setTime(cursor.current);
      if (cursor.current >= total) setPlaying(false);
      else handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing, total]);
  const seek = (next: number) => {
    cursor.current = Math.max(0, Math.min(total, next));
    setTime(cursor.current);
  };
  return {
    playing, time: Math.min(total, time), seek,
    stop: () => setPlaying(false),
    toggle: () => {
      if (!playing && cursor.current >= total) seek(0);
      setPlaying(!playing);
    },
  };
}

type Sample = { file: string; gain?: number; loop?: boolean; start?: number; end?: number; onStart?: () => void };

export function useSamples() {
  const audio = useRef<HTMLAudioElement[]>([]);
  const current = useRef<AbortController | undefined>(undefined);
  const [active, setActive] = useState('');
  const [error, setError] = useState('');
  const stop = () => current.current?.abort();
  useEffect(() => () => current.current?.abort(), []);
  const play = async (id: string, samples: Sample[], parallel = false) => {
    stop();
    const run = new AbortController();
    current.current = run;
    run.signal.addEventListener('abort', () => {
      audio.current.forEach((clip) => clip.pause());
      audio.current = [];
      setActive('');
    }, { once: true });
    setActive(id);
    setError('');
    const playFile = (sample: Sample) => new Promise<void>((resolve, reject) => {
      if (run.signal.aborted) return resolve();
      sample.onStart?.();
      const clip = new Audio(sampleAsset(sample.file));
      clip.dataset.sampleFile = sample.file;
      audio.current.push(clip);
      clip.volume = Math.min(1, Math.max(0, sample.gain ?? 0.85));
      clip.loop = sample.loop ?? false;
      clip.currentTime = sample.start ?? 0;
      const finish = () => {
        run.signal.removeEventListener('abort', finish);
        clip.pause();
        resolve();
      };
      clip.onended = finish;
      clip.onerror = () => reject(new Error('Sample audio is unavailable.'));
      clip.ontimeupdate = () => { if (sample.end !== undefined && clip.currentTime >= sample.end) finish(); };
      run.signal.addEventListener('abort', finish, { once: true });
      void clip.play().catch(reject);
    });
    try {
      if (parallel) await Promise.all(samples.map(playFile));
      else for (const sample of samples) await playFile(sample);
    } catch (problem) {
      if (!run.signal.aborted) setError(problem instanceof Error ? problem.message : 'Playback failed.');
    } finally {
      if (current.current === run && !run.signal.aborted) run.abort();
    }
  };
  const setLevels = (levels: Record<string, number>) => {
    audio.current.forEach((clip) => {
      const gain = levels[clip.dataset.sampleFile ?? ''];
      if (gain !== undefined) clip.volume = Math.min(1, Math.max(0, gain));
    });
  };
  return { active, error, play, stop, setLevels };
}

export function Reset({ onClick }: { onClick: () => void }) {
  return <Button size="sm" variant="quiet" onClick={onClick}><RotateCcw /> Reset sample</Button>;
}
