import { isCurrentLineTake } from '../../../../../server/src/domain/voiceContracts';
import type { VoiceLineCue } from '../../../types';
import { CheckCircle2, CircleDashed, Clock, Layers, Pause } from 'lucide-react';

const states = {
  ready: { Icon: CheckCircle2, label: 'Take ready', color: 'text-emerald-700 dark:text-emerald-300' },
  missing: { Icon: CircleDashed, label: 'Missing take', color: 'text-text-muted' },
  outdated: { Icon: Clock, label: 'Out of date', color: 'text-amber-700 dark:text-amber-300' },
  choose: { Icon: Layers, label: 'Choose a current take', color: 'text-sky-700 dark:text-sky-300' },
  pause: { Icon: Pause, label: 'Pause', color: 'text-text-muted' },
};

export function voiceTakeStatus(line: VoiceLineCue, settings: Parameters<typeof isCurrentLineTake>[1]): keyof typeof states {
  if (line.kind === 'silence') return 'pause';
  if (isCurrentLineTake(line, settings)) return 'ready';
  if (line.takes.some((take) => isCurrentLineTake(line, settings, take))) return 'choose';
  return line.takes.length ? 'outdated' : 'missing';
}

export function VoiceTakeStatus({ state }: { state: keyof typeof states }) {
  const { Icon, label, color } = states[state];
  return <span className={color} title={label} role="img" aria-label={label}>
    <Icon className="size-3.5" aria-hidden="true" />
  </span>;
}
