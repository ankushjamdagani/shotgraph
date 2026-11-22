import { Settings2 } from 'lucide-react';
import type { VersionNode } from '../../../types';
import { IconButton } from '../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { Tooltip } from '../../ui/tooltip';
import { GraphColorSwatches, graphColor } from './GraphNodeControls';

export function GraphNodeHeaderActions({ onEdit, colorTag, onColorTag }: {
  onEdit?: () => void;
  colorTag?: VersionNode['colorTag'];
  onColorTag?: (color: VersionNode['colorTag']) => void;
}) {
  if (!onEdit && !onColorTag) return null;
  return <div className="graph-node-configure nodrag flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {onColorTag && <DropdownMenu>
      <Tooltip label="Color tag"><DropdownMenuTrigger asChild>
        <IconButton size="icon-sm" className="!size-6" label="Color tag">
          <span className="size-2.5 rounded-full border border-control" style={{ backgroundColor: graphColor(colorTag) }} />
        </IconButton>
      </DropdownMenuTrigger></Tooltip>
      <DropdownMenuContent align="end" className="!min-w-0" onClick={event => event.stopPropagation()}>
        <GraphColorSwatches onSelect={onColorTag} menu />
      </DropdownMenuContent>
    </DropdownMenu>}
    {onEdit && <Tooltip label="Configure"><IconButton size="icon-sm" className="!size-6" label="Configure" onClick={onEdit}><Settings2 /></IconButton></Tooltip>}
  </div>;
}
