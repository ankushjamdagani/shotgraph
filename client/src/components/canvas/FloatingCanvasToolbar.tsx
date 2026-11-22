import { BoxSelect, Maximize2, MousePointer, Plus, RotateCcw, StickyNote, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Tooltip } from '../ui/tooltip';
import { rootGraphTypes } from './graph/graphCreation';

export type CanvasToolMode = 'select' | 'marquee';

interface FloatingCanvasToolbarProps {
  hasIdea?: boolean;
  toolMode: CanvasToolMode;
  onSetToolMode: (mode: CanvasToolMode) => void;
  onAddStickyNote: () => void;
  onAddNode: (stage: string) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onResetZoom: () => void;
}

const tools = [
  { mode: 'select', label: 'Select (V)', icon: MousePointer },
  { mode: 'marquee', label: 'Box select (S)', icon: BoxSelect },
] as const;

export function FloatingCanvasToolbar({
  hasIdea, toolMode, onSetToolMode, onAddStickyNote, onAddNode, onZoomIn, onZoomOut, onFitView, onResetZoom,
}: FloatingCanvasToolbarProps) {
  const viewActions = [
    { label: 'Zoom in', icon: ZoomIn, run: onZoomIn },
    { label: 'Zoom out', icon: ZoomOut, run: onZoomOut },
    { label: 'Reset zoom to 100%', icon: RotateCcw, run: onResetZoom },
    { label: 'Fit canvas to screen', icon: Maximize2, run: onFitView },
  ];
  return <div role="toolbar" aria-label="Canvas tools" aria-orientation="vertical"
    className="absolute left-4 top-3 z-30 flex flex-col items-center gap-1 rounded-lg border border-subtle bg-surface p-1">
    {tools.map(({ mode, label, icon: Icon }) => <Tooltip key={mode} side="right" label={label}>
      <IconButton size="icon-sm" label={label} aria-pressed={toolMode === mode} variant={toolMode === mode ? 'primary' : 'quiet'}
        onClick={() => onSetToolMode(mode)}><Icon /></IconButton>
    </Tooltip>)}
    <div className="my-0.5 h-px w-5 bg-subtle" />
    <DropdownMenu>
      <Tooltip side="right" label="Add node"><DropdownMenuTrigger asChild>
        <IconButton size="icon-sm" variant="quiet" label="Add node"><Plus /></IconButton>
      </DropdownMenuTrigger></Tooltip>
      <DropdownMenuContent side="right" align="start" className="graph-menu">
        {rootGraphTypes.filter(item => item.stage !== 'ideation' || !hasIdea).map(item => <DropdownMenuItem key={item.stage} onSelect={() => onAddNode(item.stage)}>{item.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
    <Tooltip side="right" label="Add note (N)"><IconButton size="icon-sm" variant="quiet" label="Add note" draggable
      onDragStart={event => { event.dataTransfer.setData('application/x-shotgraph-note', 'note'); event.dataTransfer.effectAllowed = 'copy'; }}
      onClick={onAddStickyNote}><StickyNote /></IconButton></Tooltip>
    <div className="my-0.5 h-px w-5 bg-subtle" />
    {viewActions.map(({ label, icon: Icon, run }) => <Tooltip key={label} side="right" label={label}>
      <IconButton size="icon-sm" variant="quiet" label={label} onClick={run}><Icon /></IconButton>
    </Tooltip>)}
  </div>;
}
