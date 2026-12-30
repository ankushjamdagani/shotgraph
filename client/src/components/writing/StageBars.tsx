import { cn } from '../ui/cn';
import type { SceneShotEntry } from './pipelineFlowModel';
import { waitsForYou } from './shotFilter';
import { shotStages, STAGES } from './shotStages';

/** `waiting`: a person has to approve, pick or check. `make`: it is next, and only has to be made. */
export type StageTone = 'done' | 'waiting' | 'make' | 'later';

export const STAGE_BAR: Record<StageTone, string> = { done: 'bg-text-primary', waiting: 'bg-warning', make: 'bg-text-muted/60', later: 'bg-hover' };
/** The same over the dark foot of a picture, in every theme. */
const ON_PICTURE: Record<StageTone, string> = { done: 'bg-[#e9e5df]', waiting: 'bg-[#f5a524]', make: 'bg-[#8a847d]', later: 'bg-white/15' };
const TONE_WORDS: Record<StageTone, string> = { done: 'done', waiting: 'waits for you', make: 'is next', later: 'not made' };

export function stageTones(shot: SceneShotEntry) {
  const stages = shotStages(shot);
  const waiting = waitsForYou(shot);
  const tone = (state: (typeof stages)['camera']): StageTone =>
    state === 'review' ? 'waiting' : state === 'next' ? (waiting ? 'waiting' : 'make') : state;
  return { camera: tone(stages.camera), frame: tone(stages.frame), take: tone(stages.take) };
}

/** The one tone of a whole shot, for places with room for a single bar. */
export function shotTone(shot: SceneShotEntry): StageTone {
  const tones = Object.values(stageTones(shot));
  return tones.includes('waiting') ? 'waiting' : tones.includes('make') ? 'make' : 'done';
}

/** How far a shot is, as three bars along the foot of its picture. */
export function StageBars({ shot, onPage, className }: { shot: SceneShotEntry; /** They lie on the page, not on the picture. */ onPage?: boolean; className?: string }) {
  const tones = stageTones(shot);
  return (
    <span role="img" aria-label={STAGES.map((stage) => `${stage[0].toUpperCase()}${stage.slice(1)} ${TONE_WORDS[tones[stage]]}`).join(', ')} className={cn('flex gap-1', className)}>
      {STAGES.map((stage) => (
        <span key={stage} data-stage={stage} data-state={tones[stage]} className={cn('h-[3px] flex-1 rounded-full', (onPage ? STAGE_BAR : ON_PICTURE)[tones[stage]])} />
      ))}
    </span>
  );
}
