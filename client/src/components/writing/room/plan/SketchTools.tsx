import { useRef } from 'react';
import { Video } from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { AiActionButton } from '../../../ai/AiActionButton';
import type { AiActionState } from '../../../ai/useAiAction';
import type { useShotListController } from '../../../canvas/hud/shotList/useShotListController';
import { Button } from '../../../ui/button';

/** Making, drawing and importing a sketch, and holding it against something else. */
export function SketchTools({ plan, controller, busy, onMake, onDraw, onImport, onCompare, framing }: {
  plan: ShotPlan; controller: ReturnType<typeof useShotListController>; busy: boolean;
  onMake: () => void; onDraw: () => void; onImport: (file: File) => void;
  /** Missing while there is nothing to compare with. */
  onCompare?: () => void;
  /** Makes a new camera with the framing of the sketch. `blocked` says why it cannot. Missing for a shot without a camera. */
  framing?: { action: AiActionState; busy: boolean; blocked?: string; onUse: () => void };
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="group" aria-label="Sketch" className={plan.frame ? 'flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-surface p-1' : 'flex flex-wrap items-center justify-center gap-2'}>
      <AiActionButton action={controller.sketchAction} label={plan.frame ? 'Make another' : 'Make a sketch'} size="sm" busy={busy} busyLabel="Making…" onClick={onMake} />
      <Button size="sm" variant={plan.frame ? 'ghost' : 'secondary'} disabled={busy} onClick={onDraw}>Draw</Button>
      {plan.frame && <>
        <span aria-hidden className="mx-1 h-4 w-px bg-border-subtle" />
        <Button size="sm" variant="ghost" disabled={!onCompare} title={onCompare ? undefined : 'There is nothing to compare with yet'} onClick={onCompare}>Compare</Button>
        {framing && (framing.blocked
          ? <Button size="sm" variant="ghost" disabled title={framing.blocked}>Use this framing</Button>
          : <AiActionButton action={framing.action} label="Use this framing" icon={<Video aria-hidden="true" />} size="sm" busy={framing.busy} busyLabel="Starting…" disabled={busy} onClick={framing.onUse} />)}
      </>}
      <Button size="sm" variant={plan.frame ? 'ghost' : 'secondary'} disabled={busy} onClick={() => input.current?.click()}>Import</Button>
      <input hidden ref={input} type="file" aria-label="Import a sketch" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onImport(file);
        event.target.value = '';
      }} />
    </div>
  );
}
