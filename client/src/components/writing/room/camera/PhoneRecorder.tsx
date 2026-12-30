import { useEffect, useRef, useState, type RefObject } from 'react';
import { Square } from 'lucide-react';
import type { CameraRecorder } from '../../../canvas/hud/VirtualCamera';
import { Button } from '../../../ui/button';
import { PopoverContent, SheetTitle } from '../../../ui/popover';
import { gazeSince, thumb } from './phoneCamera';

export type RecordWith = 'turn' | 'fingers';
type Asking = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

const KEY = 'record-with';
/** For as long as the page is open, which is how long a phone remembers it too. */
let allowed = false;

const whyNot = () => typeof window === 'undefined' ? '' : !window.isSecureContext ? 'Turning the phone needs a secure address, one that starts with https.'
  : typeof DeviceOrientationEvent === 'undefined' ? 'This browser does not say how your phone moves.' : '';

/** With what somebody records on a phone: by turning it, once it lets them, or with their fingers. */
export function useRecordWith() {
  const [chosen, setChosen] = useState<RecordWith>(() => (typeof window !== 'undefined' && localStorage.getItem(KEY) === 'fingers' ? 'fingers' : 'turn'));
  /** Why turning does not work here. */
  const [refused, setRefused] = useState(whyNot);
  const choose = (value: RecordWith) => { localStorage.setItem(KEY, value); setChosen(value); };
  /** Has to follow a press directly, or the phone does not ask. */
  const ask = async () => {
    try {
      const answer = await (DeviceOrientationEvent as Asking).requestPermission?.();
      if (answer === 'denied') throw new Error('denied');
      allowed = true;
      return true;
    } catch {
      setRefused('Your phone was told not to share how it moves. To be asked again, close this page and open it anew.');
      return false;
    }
  };
  return {
    by: refused ? 'fingers' as const : chosen, refused, choose, ask,
    /** The phone will ask the first time, so we say why before it does. */
    mustAsk: () => !refused && chosen === 'turn' && !allowed && typeof DeviceOrientationEvent !== 'undefined' && Boolean((DeviceOrientationEvent as Asking).requestPermission),
  };
}

/** Said before the phone asks for its sensors. */
export function PhoneAsks({ onTurn, onFingers }: { onTurn: () => void; onFingers: () => void }) {
  return (
    <PopoverContent sheet aria-label="Use your phone as the camera">
      <SheetTitle always>Use your phone as the camera</SheetTitle>
      <p className="px-1 pb-4 text-sm text-text-secondary">Turn the phone to look around, and walk with your thumb. Your phone will ask to share how it moves. It is only used while you record.</p>
      <Button className="h-12 w-full text-sm" onClick={onTurn}>Turn the phone</Button>
      <Button variant="secondary" className="mt-2 h-12 w-full text-sm" onClick={onFingers}>Fingers only</Button>
    </PopoverContent>
  );
}

const PAD = 60;

/** What lies over the picture while a phone records. The picture under it still takes the drag of a finger. */
export function PhoneRecorder({ recorder, by, sec, duration }: { recorder: RefObject<CameraRecorder | null>; by: RecordWith; sec: number; duration: number }) {
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const [silent, setSilent] = useState(false);
  const from = useRef<[number, number]>(undefined);

  useEffect(() => {
    if (by !== 'turn') return;
    const gaze = gazeSince();
    let heard = false;
    const read = ({ alpha, beta, gamma }: DeviceOrientationEvent) => {
      if (alpha === null || beta === null || gamma === null) return;
      if (!heard) setSilent(false);
      heard = true;
      recorder.current?.gaze(gaze({ alpha, beta, gamma }));
    };
    window.addEventListener('deviceorientation', read);
    const wait = window.setTimeout(() => { if (!heard) setSilent(true); }, 1000);
    return () => { window.removeEventListener('deviceorientation', read); window.clearTimeout(wait); };
  }, [by, recorder]);

  const rest = () => { from.current = undefined; setKnob([0, 0]); recorder.current?.walk(0, 0); };
  const turning = by === 'turn' && !silent;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 text-white [&_button]:pointer-events-auto">
      <p role="status" className="absolute inset-x-0 top-[max(12px,env(safe-area-inset-top))] text-center text-sm font-semibold">
        <span aria-hidden className="mr-2 inline-block size-2.5 rounded-full bg-danger-solid" />Recording <span className="ml-1 font-mono tabular-nums">{sec.toFixed(1)} / {duration.toFixed(1)}s</span>
      </p>
      <p className="absolute inset-x-6 top-[calc(max(12px,env(safe-area-inset-top))+32px)] text-center text-sm text-white/75 landscape:hidden">
        {turning ? 'Turn the phone to look around. Hold it sideways for a bigger picture.' : `${silent ? 'Your phone does not say how it moves. ' : ''}Drag the picture to look around. Walk with your other thumb.`}
      </p>
      <div className="absolute bottom-[max(24px,env(safe-area-inset-bottom))] left-[max(24px,env(safe-area-inset-left))] text-center text-xs text-white/75">
        <div role="group" aria-label="Walk" style={{ width: PAD * 2, height: PAD * 2 }}
          className="pointer-events-auto relative touch-none rounded-full border border-white/40 bg-black/40"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            const box = event.currentTarget.getBoundingClientRect();
            from.current = [box.left + box.width / 2, box.top + box.height / 2];
            const at: [number, number] = [event.clientX - from.current[0], event.clientY - from.current[1]];
            setKnob(at);
            const { across, forward } = thumb(...at, PAD);
            recorder.current?.walk(across, forward);
          }}
          onPointerMove={(event) => {
            if (!from.current) return;
            const at: [number, number] = [event.clientX - from.current[0], event.clientY - from.current[1]];
            const { across, forward } = thumb(...at, PAD);
            setKnob([across * PAD, -forward * PAD]);
            recorder.current?.walk(across, forward);
          }}
          onPointerUp={rest} onPointerCancel={rest}>
          <span aria-hidden className="absolute left-1/2 top-1/2 -ml-6 -mt-6 size-12 rounded-full bg-white/80" style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
        </div>
        <span className="mt-1.5 block">Walk</span>
      </div>
      <div className="absolute bottom-[max(24px,env(safe-area-inset-bottom))] right-[max(24px,env(safe-area-inset-right))] flex flex-col items-center gap-2">
        <button type="button" data-room-cancel aria-label="Stop and keep it" onClick={() => recorder.current?.stop()}
          className="grid size-[72px] place-items-center rounded-full border-4 border-white bg-danger-solid focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><Square aria-hidden className="size-6 fill-current" /></button>
        <button type="button" onClick={() => recorder.current?.discard()} className="min-h-11 rounded-md px-2 text-xs text-white/80 underline underline-offset-4">Stop and throw away</button>
      </div>
    </div>
  );
}
