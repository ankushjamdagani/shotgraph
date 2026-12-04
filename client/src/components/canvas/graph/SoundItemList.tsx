import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLines, ChevronDown, Music2, Play, Square, Waves } from 'lucide-react';
import { resolveActiveSoundTake, type SoundItem } from '../../../../../server/src/domain/audio';
import { playMixedClip, startAudition } from '../../../services/audioAudition';
import { toast } from '../../../services/toastService';
import { IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';

const roleIcons = { ambience: Waves, sfx: AudioLines, music: Music2 } as const;
const roleLabels = { ambience: 'Ambience', sfx: 'SFX / Foley', music: 'Music' } as const;

export function SoundItemList({ projectId, items, selectedId, disabled, onSelect, cueStatus, leadingRows, expandedContent }: {
  projectId: string;
  items: SoundItem[];
  selectedId?: string;
  disabled?: boolean;
  onSelect?: (id: string) => void;
  leadingRows?: ReactNode;
  expandedContent?: ReactNode;
  cueStatus?: (item: SoundItem) => string;
}) {
  const audition = useRef<AbortController | undefined>(undefined);
  const [playingId, setPlayingId] = useState<string>();
  useEffect(() => () => audition.current?.abort(), []);
  if (!items.length && !leadingRows) return <p className="text-xs text-text-muted">No sounds yet.</p>;
  return <ul aria-label="Sounds" className={cn(onSelect ? 'space-y-2' : 'nodrag nopan nowheel max-h-56 divide-y divide-subtle overflow-y-auto')}>
    {leadingRows}
    {items.map((item) => {
      const take = resolveActiveSoundTake(item.spec);
      const playing = playingId === item.id;
      const expanded = selectedId === item.id;
      const RoleIcon = roleIcons[item.spec.role];
      const summary = <>
        <span className={cn('block font-medium', onSelect ? 'line-clamp-2 break-words text-sm leading-snug' : 'truncate')} title={item.title}>{item.title}</span>
        <span className="block truncate text-text-muted">
          {roleLabels[item.spec.role]} · {take ? `${take.label} · ${take.durationSec.toFixed(1)}s` : 'No take selected'}{cueStatus?.(item)}
        </span>
      </>;
      return <li key={item.id} className={cn(onSelect && 'rounded-lg border border-subtle', expanded && 'bg-card/40')}>
        <div className={cn('flex items-center gap-2 rounded-md text-xs', onSelect ? 'px-2 py-1.5' : 'px-1 py-1', expanded && 'bg-hover')}>
          {onSelect ? <button type="button" aria-label={item.title} aria-expanded={expanded}
            aria-controls={expanded ? `sound-settings-${item.id}` : undefined} aria-disabled={disabled || undefined}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1 text-left hover:bg-hover aria-disabled:opacity-60"
            onClick={() => { if (!disabled) onSelect(item.id); }}>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-hover text-text-muted">
              <RoleIcon aria-hidden="true" className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 space-y-0.5">{summary}</span>
            <ChevronDown aria-hidden="true" className={cn('size-3 shrink-0 text-text-muted', !expanded && '-rotate-90')} />
          </button> : <div className="min-w-0 flex-1 p-1">{summary}</div>}
          {(!onSelect || take) && <IconButton size="icon-sm" variant="quiet" label={`${playing ? 'Stop' : 'Play'} ${item.title}`} disabled={!take} onClick={() => {
            if (!take) return;
            if (playing) { audition.current?.abort(); return; }
            const run = startAudition();
            audition.current = run;
            setPlayingId(item.id);
            const path = take.audioUrl.split('/').map(encodeURIComponent).join('/');
            void playMixedClip(`/api/projects/${projectId}/media/${path}`, run.signal, { ...item.spec, loop: false })
              .catch((error: Error) => { if (!run.signal.aborted) toast.error(error.message); })
              .finally(() => { if (audition.current === run) setPlayingId(undefined); });
          }}>{playing ? <Square /> : <Play />}</IconButton>}
        </div>
        {expanded && expandedContent && <div id={`sound-settings-${item.id}`} className="border-t border-subtle px-3 py-3">
          {expandedContent}
        </div>}
      </li>;
    })}
  </ul>;
}
