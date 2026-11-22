import { Copy, Ellipsis, Layers, type LucideIcon } from 'lucide-react';
import { IconButton } from '../../ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { Tooltip } from '../../ui/tooltip';

export interface GraphVersion {
  id: string;
  label: string;
  status?: string;
}
export interface GraphAction {
  label: string;
  icon: LucideIcon;
  run: () => void;
}

interface GraphNodeActionsProps {
  versions: readonly GraphVersion[];
  onSelectVersion: (id: string) => void;
  onCreateVariant?: () => void;
  actions?: readonly GraphAction[];
  secondary?: readonly GraphAction[];
}

export function GraphNodeActions({ versions, onSelectVersion, onCreateVariant, actions = [], secondary = [] }: GraphNodeActionsProps) {
  return <div role="group" aria-label="Node actions" className="graph-action-rail nodrag nopan"
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {versions.length > 1 && <DropdownMenu>
      <Tooltip label="Choose variant"><DropdownMenuTrigger asChild>
        <IconButton size="icon-sm" className="!size-6" label="Choose variant"><Layers /></IconButton>
      </DropdownMenuTrigger></Tooltip>
      <DropdownMenuContent side="right" align="start" className="graph-menu">
        {versions.map(({ id, label, status }) => (
          <DropdownMenuItem key={id} onSelect={() => onSelectVersion(id)}>
            <span>{label}</span>{status && <span className="ml-auto pl-2 text-text-muted">{status}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>}
    {onCreateVariant && <Tooltip label="Create variant">
      <IconButton size="icon-sm" className="!size-6" label="Create variant" onClick={onCreateVariant}><Copy /></IconButton>
    </Tooltip>}
    {actions.map(({ label, icon: Icon, run }) => <Tooltip key={label} label={label}>
      <IconButton size="icon-sm" className="!size-6" label={label} onClick={run}><Icon /></IconButton>
    </Tooltip>)}
    {(secondary.length > 0) && <DropdownMenu>
      <Tooltip label="More actions"><DropdownMenuTrigger asChild>
        <IconButton size="icon-sm" className="!size-6" label="More actions"><Ellipsis /></IconButton>
      </DropdownMenuTrigger></Tooltip>
      <DropdownMenuContent side="right" align="start" className="graph-menu">
        {secondary.map(({ label, icon: Icon, run }) => (
          <DropdownMenuItem key={label} onSelect={run}><Icon /> {label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>;
}
