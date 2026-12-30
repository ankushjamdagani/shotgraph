import { useEffect, useState, type ReactNode } from 'react';
import { Maximize, Pause, Play, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react';
import { IconButton } from '../../ui/button';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The controls of the video above it, in the room's own bar. `video` is the element, or nothing until it is on the page. */
export function RoomPlayer({ video, heard = video, fps, name, marks = [], children }: {
  video: HTMLVideoElement | null;
  /** The one whose sound the button turns on and off, when another plays beside it. */
  heard?: HTMLVideoElement | null;
  fps: number; name: string;
  /** Moments worth going to. */
  marks?: ReadonlyArray<{ id: string; label: string; sec: number }>;
  children?: ReactNode;
}) {
  const [now, setNow] = useState({ playing: false, at: 0, length: 0 });
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    if (!video) return;
    const read = () => setNow({ playing: !video.paused, at: video.currentTime, length: Number.isFinite(video.duration) ? video.duration : 0 });
    // In full screen this bar is out of sight, so the browser's own controls take over.
    const onFullScreen = () => { video.controls = document.fullscreenElement === video; };
    const events = ['play', 'pause', 'timeupdate', 'seeked', 'loadedmetadata', 'durationchange', 'ended'];
    read();
    for (const event of events) video.addEventListener(event, read);
    document.addEventListener('fullscreenchange', onFullScreen);
    return () => {
      for (const event of events) video.removeEventListener(event, read);
      document.removeEventListener('fullscreenchange', onFullScreen);
    };
  }, [video]);
  useEffect(() => {
    if (!heard) return;
    const read = () => setMuted(heard.muted);
    read();
    heard.addEventListener('volumechange', read);
    return () => heard.removeEventListener('volumechange', read);
  }, [heard]);
  const step = (frames: number) => {
    if (!video) return;
    video.pause();
    video.currentTime = Math.max(0, video.currentTime + frames / fps);
  };
  return (
    <div role="group" aria-label={`Player of ${name}`} className="flex h-11 items-center gap-1 text-xs">
      <IconButton size="icon-sm" variant="quiet" label={now.playing ? 'Pause' : 'Play'} onClick={() => { if (video?.paused) void video.play().catch(() => {}); else video?.pause(); }}>
        {now.playing ? <Pause /> : <Play />}
      </IconButton>
      <IconButton size="icon-sm" variant="quiet" className="max-sm:hidden" label="One frame back" onClick={() => step(-1)}><StepBack /></IconButton>
      <IconButton size="icon-sm" variant="quiet" className="max-sm:hidden" label="One frame on" onClick={() => step(1)}><StepForward /></IconButton>
      <span className="shrink-0 px-1 tabular-nums text-text-secondary">{clock(now.at)} / {clock(now.length)}</span>
      <div className="relative mx-1 flex min-w-0 flex-1 items-center">
      {now.length > 0 && marks.map(({ id, label, sec }) => (
        <button key={id} type="button" title={label} aria-label={`Go to ${label}, ${sec.toFixed(1)} seconds`} onClick={() => { if (video) video.currentTime = sec; }}
          style={{ left: `${Math.min(100, (sec / now.length) * 100)}%` }}
          className="absolute -top-1 z-10 flex h-3 max-w-32 items-start gap-1 border-l border-text-primary pl-1 leading-none text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus max-sm:hidden"><span className="truncate">{label}</span></button>
      ))}
      <input
        type="range" min={0} max={now.length || 1} step={1 / fps} value={Math.min(now.at, now.length || 1)} disabled={!now.length}
        aria-label="Time" aria-valuetext={`${now.at.toFixed(1)} of ${now.length.toFixed(1)} seconds`}
        onChange={(event) => {
          if (!video) return;
          const at = event.target.valueAsNumber;
          video.currentTime = at;
          // Shown at once: the old value put back first would be read as another move of the slider.
          setNow((current) => ({ ...current, at }));
        }}
        className="h-8 w-full min-w-0 cursor-pointer accent-[var(--text-primary)]"
      />
      </div>
      <IconButton size="icon-sm" variant="quiet" label={muted ? 'Sound on' : 'Sound off'} onClick={() => { if (heard) heard.muted = !heard.muted; }}>
        {muted ? <VolumeX /> : <Volume2 />}
      </IconButton>
      <IconButton size="icon-sm" variant="quiet" label="Full screen" onClick={() => void video?.requestFullscreen?.().catch(() => {})}><Maximize /></IconButton>
      {children}
    </div>
  );
}
