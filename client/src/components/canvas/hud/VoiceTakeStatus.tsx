import { CheckCircle2, CircleDashed, Clock, Layers } from 'lucide-react';
import type { DialogueVoiceRowState } from '../../../services/voiceTakes';

const states: Record<
  DialogueVoiceRowState,
  { Icon: typeof CheckCircle2; label: string; color: string }
> = {
  ready: {
    Icon: CheckCircle2,
    label: 'Take ready',
    color: 'text-emerald-700 dark:text-emerald-300',
  },
  missing: {
    Icon: CircleDashed,
    label: 'Missing take',
    color: 'text-text-muted',
  },
  stale: {
    Icon: Clock,
    label: 'Stale',
    color: 'text-amber-700 dark:text-amber-300',
  },
  choose: {
    Icon: Layers,
    label: 'Choose a current take',
    color: 'text-sky-700 dark:text-sky-300',
  },
};

export function VoiceTakeStatus({ state }: { state: DialogueVoiceRowState }) {
  const { Icon, label, color } = states[state];
  return (
    <span className={color} title={label} role="img" aria-label={label}>
      <Icon className="size-3.5" aria-hidden="true" />
    </span>
  );
}
