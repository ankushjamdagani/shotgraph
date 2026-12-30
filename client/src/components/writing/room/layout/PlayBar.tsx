import type { ReactNode } from 'react';
import { Maximize, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { IconButton } from '../../../ui/button';

export function PlayBar({ playing, sec, duration, disabled, onPlay, onSeek, onFull, children }: {
  playing: boolean; sec: number; duration: number; disabled?: boolean;
  onPlay: () => void; onSeek: (sec: number) => void; onFull?: () => void; children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <IconButton size="icon-sm" variant="quiet" className="max-sm:size-11" label={playing ? 'Pause' : 'Play shot'} disabled={disabled} onClick={onPlay}>{playing ? <Pause /> : <Play />}</IconButton>
      <IconButton size="icon-sm" variant="quiet" className="max-sm:hidden" label="To the start" disabled={disabled} onClick={() => onSeek(0)}><SkipBack /></IconButton>
      <IconButton size="icon-sm" variant="quiet" className="max-sm:hidden" label="To the end" disabled={disabled} onClick={() => onSeek(duration)}><SkipForward /></IconButton>
      <span className="min-w-20 font-mono tabular-nums text-text-secondary"><span className="text-text-primary">{sec.toFixed(1)}</span> / {duration.toFixed(1)}s</span>
      <input type="range" aria-label="Time" min={0} max={duration} step="0.01" value={Math.min(sec, duration)} disabled={disabled}
        aria-valuetext={`${sec.toFixed(1)} seconds`} onChange={(event) => onSeek(event.target.valueAsNumber)} className="min-w-0 flex-1 accent-text-primary" />
      {onFull && <IconButton size="icon-sm" variant="quiet" label="Full screen" disabled={disabled} onClick={onFull}><Maximize /></IconButton>}
      {children}
    </div>
  );
}
