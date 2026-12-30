import { Pause } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Plays a shot where it stands on the board. Without a clip its picture is held for as long as the shot lasts. */
export function CardPlayer({ src, seconds, label, name, onEnd, onStop }: {
  src?: string;
  seconds: number;
  /** What plays: "Take 2", "Camera move". */
  label: string;
  name: string;
  onEnd: () => void;
  onStop: () => void;
}) {
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(seconds);
  const video = useRef<HTMLVideoElement>(null);
  const pause = useRef<HTMLButtonElement>(null);
  const calls = useRef({ onEnd, onStop });
  calls.current = { onEnd, onStop };

  // The card under it can't be used while it plays, so the focus goes to Pause and back to Play.
  useLayoutEffect(() => {
    const button = pause.current;
    const card = button?.closest('[data-shot-card]');
    if (button && card?.contains(document.activeElement)) button.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === button) requestAnimationFrame(() => card?.querySelector<HTMLElement>('[data-card-play]')?.focus({ preventScroll: true }));
    };
  }, []);

  useEffect(() => {
    let live = true;
    if (src) {
      // Refused, or a file that is gone: the card goes back to its picture.
      video.current?.play().catch(() => { if (live) calls.current.onStop(); });
      return () => { live = false; };
    }
    const from = performance.now();
    const timer = window.setInterval(() => {
      const sec = (performance.now() - from) / 1000;
      if (sec < seconds) return setAt(sec);
      window.clearInterval(timer);
      calls.current.onEnd();
    }, 80);
    return () => { live = false; window.clearInterval(timer); };
  }, [src, seconds]);

  return (
    <div data-card-playing className="absolute inset-0 z-[5]">
      {src && (
        <video
          ref={video}
          src={src}
          playsInline
          className="absolute inset-0 size-full bg-black object-cover"
          onLoadedMetadata={(event) => { if (Number.isFinite(event.currentTarget.duration)) setLength(event.currentTarget.duration); }}
          onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
          onEnded={onEnd}
          // Something else on the page took the sound.
          onPause={(event) => { if (!event.currentTarget.ended && event.currentTarget.isConnected) onStop(); }}
        />
      )}
      <span className="absolute bottom-3 left-2 flex items-center gap-2 text-xs font-semibold text-white">
        <button ref={pause} type="button" aria-label={`Pause ${name}`} onClick={onStop} className="grid size-[30px] place-items-center rounded-full bg-[rgb(9_8_7/.82)] hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-white max-sm:size-11">
          <Pause aria-hidden="true" className="size-3.5 fill-current" />
        </button>
        <span className="rounded bg-[rgb(9_8_7/.82)] px-2 py-[3px]">{label}</span>
      </span>
      <span className="absolute bottom-3.5 right-2 rounded bg-[rgb(9_8_7/.82)] px-1.5 py-0.5 font-mono text-xs text-white">{at.toFixed(1)}s</span>
      <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] bg-white" style={{ width: `${Math.min(100, (at / Math.max(0.1, length)) * 100)}%` }} />
    </div>
  );
}
