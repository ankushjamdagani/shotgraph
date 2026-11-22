import { GraphNodeHeaderActions } from './GraphNodeHeaderActions';
import type { ReactNode } from 'react';
import {
  AudioLines, BookOpen, Box, Clapperboard, FileText, Film, Image, Layers,
  Lightbulb, Palette, PanelsTopLeft, ScanLine, Scissors, Volume2,
} from 'lucide-react';
import { cn } from '../../ui/cn';

export const graphNodeTypes = {
  idea: { label: 'Idea', width: 216, icon: Lightbulb },
  story: { label: 'Story', width: 248, icon: BookOpen },
  script: { label: 'Script', width: 264, icon: FileText },
  scene: { label: 'Scene', width: 232, icon: Clapperboard },
  storyboard: { label: 'Storyboard', width: 232, icon: PanelsTopLeft },
  shot: { label: 'Shot', width: 200, icon: ScanLine },
  previs: { label: 'Previs', width: 200, icon: Box },
  motion: { label: 'Motion', width: 206, icon: Box },
  take: { label: 'Take', width: 174, icon: Film },
  asset: { label: 'Asset', width: 206, icon: Image },
  mood: { label: 'Mood', width: 184, icon: AudioLines },
  look: { label: 'Visual Look', width: 206, icon: Palette },
  sound: { label: 'Sound', width: 176, icon: Volume2 },
  effect: { label: 'Effect', width: 184, icon: Layers },
  workingCut: { label: 'Video', width: 232, icon: Scissors },
} as const;

export type GraphNodeKind = keyof typeof graphNodeTypes;

export interface GraphNodeCardProps {
  kind: GraphNodeKind;
  title: string;
  sceneCode?: string;
  summary?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  width?: number;
  className?: string;
  onSelect?: () => void;
  onEdit?: () => void;
}

export function GraphNodeCard({
  kind, title, sceneCode, summary, children, actions, selected,
  width, className, onSelect, onEdit,
}: GraphNodeCardProps) {
  const { label, icon: Icon, width: defaultWidth } = graphNodeTypes[kind];

  return (
    <article
      aria-label={title}
      onClick={onSelect ? (event) => {
        if (!(event.target instanceof Element) ||
          event.target.closest('button, a, input, textarea, select, [role="button"], [contenteditable]')) return;
        onSelect();
      } : undefined}
      style={{ width: width ?? defaultWidth }}
      className={cn(
        'group relative rounded-lg border border-control bg-card text-text-primary',
        selected && 'border-focus ring-1 ring-focus',
        onSelect && 'cursor-pointer',
        className,
      )}
    >
      <header className="flex items-center justify-between gap-1 px-2 pt-1">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          {label}
        </span>
        <GraphNodeHeaderActions onEdit={onEdit} />
      </header>
      <div className="px-2.5 pb-2 pt-1">
        <div className="flex items-baseline justify-between gap-1.5">
          {onSelect ? (
            <button type="button" aria-pressed={selected ?? false} onClick={onSelect} className="min-w-0 truncate rounded-sm text-left text-sm font-semibold focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus" title={title}>{title}</button>
          ) : <h3 className="min-w-0 truncate text-sm font-semibold" title={title}>{title}</h3>}
          {sceneCode && <span className="shrink-0 rounded-sm bg-hover px-1 font-mono text-[11px]">{sceneCode}</span>}
        </div>
        {summary && <div className="mt-1 text-xs text-text-muted">{summary}</div>}
      </div>
      {children && <div className="border-t border-subtle px-2.5 py-2 text-xs leading-relaxed">{children}</div>}
      {actions}
    </article>
  );
}
