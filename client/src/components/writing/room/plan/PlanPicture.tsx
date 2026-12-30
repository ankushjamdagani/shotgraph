import { Loader2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { diagramSrc, planDiagram } from '../../../../../../server/src/domain/planPicture';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { Button } from '../../../ui/button';
import { formatElapsed } from '../shoot/shootStep';

/** The picture of a plan without a sketch: drawn from what is written, as it is written. */
export function PlanDiagram({ project, scene, plan, ratio, children }: { project: FilmProject; scene: VersionNode; plan: ShotPlan; ratio?: string; children?: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center gap-5 px-6 pb-6 pt-14">
      <span className="absolute left-3 top-3 rounded-md bg-surface px-3 py-2 text-xs font-medium text-text-primary">Diagram</span>
      <img draggable={false} alt={`Diagram of ${plan.label || 'this shot'}`} src={diagramSrc(planDiagram(project, scene.id, plan, ratio))} className="min-h-0 max-w-full flex-1 object-contain" />
      {children}
    </div>
  );
}

/** Over the picture while a sketch is on its way. */
export function MakingSketch({ since, note, onCancel }: { since: number; note?: string; onCancel?: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-canvas/60">
      <div className="space-y-2 rounded-xl bg-surface px-8 py-6 text-center">
        <p role="status" className="flex items-center justify-center gap-2 font-semibold"><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />Making a sketch</p>
        <p className="text-xs tabular-nums text-text-secondary">{formatElapsed((now - since) / 1000)} so far</p>
        {note && <p className="max-w-xs text-xs text-text-secondary">{note}</p>}
        {onCancel && <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}
