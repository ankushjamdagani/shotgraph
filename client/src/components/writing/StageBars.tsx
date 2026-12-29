import { cn } from '../ui/cn';
import { STAGE_NAME, STAGES, type ShotStage, type StageState } from './shotStages';

export const STAGE_BAR: Record<StageState, string> = { done: 'bg-text-primary', next: 'bg-warning', review: 'bg-warning', later: 'bg-hover' };

/** How far a shot is, as three bars. The names stand under them where there is room. */
export function StageBars({ stages, named = false, className }: { stages: Record<ShotStage, StageState>; named?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('grid grid-cols-3 gap-1', className)}>
      {STAGES.map((stage) => (
        <span key={stage} data-stage={stage} data-state={stages[stage]} className="min-w-0">
          <span className={cn('block h-[3px] rounded-full', STAGE_BAR[stages[stage]])} />
          {named && (
            <span className={cn('mt-1 block truncate text-xs', stages[stage] === 'next' || stages[stage] === 'review' ? 'font-semibold text-text-primary' : 'text-text-muted')}>
              {STAGE_NAME[stage]}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}
