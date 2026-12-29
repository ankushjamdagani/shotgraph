import { useEffect, useState } from 'react';
import { Maximize, Pause, Play, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react';
import { IconButton } from '../../ui/button';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The controls of the video above it, in the room's own bar. `video` is the element, or nothing until it is on the page. */
export function RoomPlayer({ video, fps, name }: { video: HTMLVideoElement | null; fps: number; name: string }) {
  const [now, setNow] = useState({ playing: false, at: 0, length: 0, muted: false });
  useEffect(() => {
    if (!video) return;
    const read = () => setNow({ playing: !video.paused, at: video.currentTime, length: Number.isFinite(video.duration) ? video.duration : 0, muted: video.muted });
    // In full screen this bar is out of sight, so the browser's own controls take over.
    const onFullScreen = () => { video.controls = document.fullscreenElement === video; };
    const events = ['play', 'pause', 'timeupdate', 'seeked', 'loadedmetadata', 'durationchange', 'volumechange', 'ended'];
    read();
    for (const event of events) video.addEventListener(event, read);
    document.addEventListener('fullscreenchange', onFullScreen);
    return () => {
      for (const event of events) video.removeEventListener(event, read);
      document.removeEventListener('fullscreenchange', onFullScreen);
    };
  }, [video]);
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
      <input
        type="range" min={0} max={now.length || 1} step={1 / fps} value={Math.min(now.at, now.length || 1)} disabled={!now.length}
        aria-label="Time" aria-valuetext={`${now.at.toFixed(1)} of ${now.length.toFixed(1)} seconds`}
        onChange={(event) => { if (video) video.currentTime = event.target.valueAsNumber; }}
        className="mx-1 h-8 min-w-0 flex-1 cursor-pointer accent-[var(--text-primary)]"
      />
      <IconButton size="icon-sm" variant="quiet" label={now.muted ? 'Sound on' : 'Sound off'} onClick={() => { if (video) video.muted = !video.muted; }}>
        {now.muted ? <VolumeX /> : <Volume2 />}
      </IconButton>
      <IconButton size="icon-sm" variant="quiet" label="Full screen" onClick={() => void video?.requestFullscreen?.().catch(() => {})}><Maximize /></IconButton>
    </div>
  );
}
