import { GraphOutputHandle } from './GraphOutputHandle';
import { GraphNodeAdd } from './GraphNodeControls';
import { useEffect } from 'react';
import { Handle, Position, useNodeId, useUpdateNodeInternals } from '@xyflow/react';
import type { TypedPortDefinition } from '../../../types';
import { PORT_COLOR_MAP } from '../../../utils/graphTopology';

export type GraphPort = Pick<TypedPortDefinition, 'id' | 'name' | 'direction'> & {
  type?: TypedPortDefinition['type'];
  connectable: boolean;
  growth?: boolean;
};

export function GraphNodePorts({ ports = [], childrenTypes, onAdd, variants }: {
  ports?: readonly GraphPort[];
  variants?: boolean;
  childrenTypes?: readonly { stage: string; label: string }[];
  onAdd?: (stage: string) => void;
}) {
  const nodeId = useNodeId();
  const updateInternals = useUpdateNodeInternals();
  const layout = String(variants) + ports.map(port => port.direction + port.id + port.connectable).join('|');
  useEffect(() => { if (nodeId) updateInternals(nodeId); }, [nodeId, updateInternals, layout]);
  return <>{variants && <>
    <Handle id="variant-in" title="Variant connection" type="target" position={Position.Top} isConnectable={false} className="!size-2 !bg-surface !border-text-muted" />
    <Handle id="variant-out" title="Variant connection" type="source" position={Position.Bottom} isConnectable={false} className="!size-2 !bg-surface !border-text-muted" />
  </>}{(['input', 'output'] as const).flatMap(direction => {
    const group = ports.filter(port => port.direction === direction);
    return group.map((port, index) => {
      const showPlus = port.growth && !!childrenTypes?.length && !!onAdd;
      const top = group.length === 1 ? '50%' : (20 + index * 60 / (group.length - 1)) + '%';
      if (direction === 'output') return <GraphOutputHandle key={port.id} id={port.id}
        title={showPlus ? undefined : port.name} aria-label={port.name}
        isConnectable={port.connectable} data-port-id={port.id} style={{ top }}
        className={showPlus ? '!border-0 !bg-transparent' : port.connectable ? 'cursor-crosshair' : '!opacity-50 !pointer-events-none'}>
        {showPlus ? <GraphNodeAdd options={childrenTypes!} onAdd={onAdd!} /> : undefined}
      </GraphOutputHandle>;
      return <Handle key={port.id} id={port.id} title={port.name}
        type="target" position={Position.Left} isConnectable={port.connectable}
        data-port-id={port.id} style={{ top, backgroundColor: port.type ? PORT_COLOR_MAP[port.type] : undefined }}
        className={'!size-2.5 !border !border-black !z-50 ' + (port.connectable ? 'cursor-crosshair' : '!opacity-0 !pointer-events-none')} />;
    });
  })}</>;
}
