import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../../ui/button';

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Over the picture while a new one is on its way. */
export function MakingPicture({ title, since, note, onCancel }: { title: string; since: number; note?: string; onCancel?: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="absolute inset-0 z-10 flex overflow-y-auto bg-canvas/60">
      <div className="m-auto space-y-2 rounded-xl bg-surface px-8 py-6 text-center phone:py-3 phone:[&_button]:h-11 phone:[&_button]:px-4">
        <p role="status" className="flex items-center justify-center gap-2 font-semibold"><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />{title}</p>
        <p className="text-xs tabular-nums text-text-secondary">{clock(Math.max(0, now - since) / 1000)} so far</p>
        {note && <p className="max-w-xs text-xs text-text-secondary">{note}</p>}
        {onCancel && <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}
