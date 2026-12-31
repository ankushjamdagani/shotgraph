import type { ReactNode } from 'react';
import { Maximize, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { IconButton } from '../../../ui/button';

export function PlayBar({ playing, sec, duration, disabled, onPlay, onSeek, onFull, points, children }: {
  playing: boolean; sec: number; duration: number; disabled?: boolean;
  onPlay: () => void; onSeek: (sec: number) => void; onFull?: () => void; /** Moments marked on the time, as parts of the whole. */ points?: readonly number[]; children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <IconButton size="icon-sm" variant="quiet" className="phone:size-11" label={playing ? 'Pause' : 'Play shot'} disabled={disabled} onClick={onPlay}>{playing ? <Pause /> : <Play />}</IconButton>
      <IconButton size="icon-sm" variant="quiet" className="phone:hidden" label="To the start" disabled={disabled} onClick={() => onSeek(0)}><SkipBack /></IconButton>
      <IconButton size="icon-sm" variant="quiet" className="phone:hidden" label="To the end" disabled={disabled} onClick={() => onSeek(duration)}><SkipForward /></IconButton>
      <span className="min-w-20 font-mono tabular-nums text-text-secondary"><span className="text-text-primary">{sec.toFixed(1)}</span> / {duration.toFixed(1)}s</span>
      <span className="relative flex min-w-0 flex-1 items-center">
        {points?.map((at) => <span key={at} aria-hidden className="pointer-events-none absolute -top-1.5 size-1.5 -translate-x-1/2 rotate-45 bg-text-primary" style={{ left: `calc(8px + ${at} * (100% - 16px))` }} />)}
        <input type="range" aria-label="Time" min={0} max={duration} step="0.01" value={Math.min(sec, duration)} disabled={disabled}
        aria-valuetext={`${sec.toFixed(1)} seconds`} onChange={(event) => onSeek(event.target.valueAsNumber)} className="w-full accent-text-primary" />
      </span>
      {onFull && <IconButton size="icon-sm" variant="quiet" label="Full screen" disabled={disabled} onClick={onFull}><Maximize /></IconButton>}
      {children}
    </div>
  );
}
