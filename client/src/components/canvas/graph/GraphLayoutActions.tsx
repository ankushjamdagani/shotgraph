import { LayoutGrid, Maximize } from 'lucide-react';
import { Button, IconButton } from '../../ui/button';
import { Tooltip } from '../../ui/tooltip';

export interface GraphLayoutActionsProps {
  onArrange: () => void;
  onFit?: () => void;
}

export function GraphLayoutActions({ onArrange, onFit }: GraphLayoutActionsProps) {
  return (
    <div role="group" aria-label="Graph layout" className="flex items-center gap-1">
      <Button size="sm" variant="secondary" borderTone="subtle" onClick={onArrange}><LayoutGrid />Auto-arrange</Button>
      {onFit && <Tooltip label="Fit graph">
        <IconButton size="icon-sm" label="Fit graph" onClick={onFit}><Maximize /></IconButton>
      </Tooltip>}
    </div>
  );
}
