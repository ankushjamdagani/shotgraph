import type { ComponentProps } from 'react';
import { Handle, Position } from '@xyflow/react';
import { Plus } from 'lucide-react';
import { cn } from '../../ui/cn';

/** Right-edge connections share the same + affordance as child creation. */
export function GraphOutputHandle({ children, className, ...props }: Omit<ComponentProps<typeof Handle>, 'type' | 'position'>) {
  return <Handle {...props} type="source" position={Position.Right}
    className={cn('!size-5 !rounded-full !border !border-subtle !bg-card !text-text-muted !z-50 flex items-center justify-center hover:!text-text-primary', className)}>
    {children ?? <Plus aria-hidden="true" size={14} className="pointer-events-none" />}
  </Handle>;
}
