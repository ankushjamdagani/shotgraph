import { LayoutGrid, Maximize, Undo2 } from 'lucide-react';
import { Button, IconButton } from '../../ui/button';
import { Tooltip } from '../../ui/tooltip';

export interface GraphLayoutActionsProps {
  onArrange: () => void;
  onUndo?: () => void;
  onFit?: () => void;
  canUndo?: boolean;
}

export function GraphLayoutActions({ onArrange, onUndo, onFit, canUndo }: GraphLayoutActionsProps) {
  return (
    <div role="group" aria-label="Graph layout" className="flex items-center gap-1">
      <Button size="sm" variant="secondary" borderTone="subtle" onClick={onArrange}><LayoutGrid />Auto-arrange</Button>
      {onUndo && <Tooltip label="Undo auto-arrange">
        <IconButton size="icon-sm" label="Undo auto-arrange" disabled={!canUndo} onClick={onUndo}><Undo2 /></IconButton>
      </Tooltip>}
      {onFit && <Tooltip label="Fit graph">
        <IconButton size="icon-sm" label="Fit graph" onClick={onFit}><Maximize /></IconButton>
      </Tooltip>}
    </div>
  );
}
