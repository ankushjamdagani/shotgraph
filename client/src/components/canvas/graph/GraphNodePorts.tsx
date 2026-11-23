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
      // The adjacent action rail uses z-40; it must not intercept connector drags.
      return <Handle key={direction + port.id} id={port.id} title={showPlus ? undefined : port.name}
        type={direction === 'input' ? 'target' : 'source'} position={direction === 'input' ? Position.Left : Position.Right}
        isConnectable={port.connectable}
        data-port-id={port.id}
        style={{ top: group.length === 1 ? '50%' : (20 + index * 60 / (group.length - 1)) + '%',
          backgroundColor: !showPlus && port.type ? PORT_COLOR_MAP[port.type] : undefined }}
        className={showPlus ? '!size-5 !border-0 !bg-transparent !z-50' :
          '!size-2.5 !border !border-black !z-50 ' + (port.connectable ? 'cursor-crosshair' : '!opacity-0 !pointer-events-none')}>
        {showPlus && <GraphNodeAdd options={childrenTypes!} onAdd={onAdd!} />}
      </Handle>;
    });
  })}</>;
}
