import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AiModelMenu } from '../../../ai/AiActionButton';
import { modelCost } from '../../../ai/modelCost';
import type { AiActionState } from '../../../ai/useAiAction';

/** The model that makes the picture or the take, and what it costs. */
export function ModelChoice({ action, time, cost = modelCost(action.model), beside }: { action: AiActionState; /** How long it takes, where that is known. */ time?: string; cost?: string; /** Another choice in the same row. */ beside?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className={beside ? 'grid grid-cols-2 gap-3' : undefined}><div className="min-w-0">
      <span className="text-text-secondary">Model</span>
      <AiModelMenu action={action} open={open} onOpenChange={setOpen}>
        <button type="button" aria-label={`Model: ${action.model?.label ?? 'none chosen'}`} className="mt-1 flex h-9 w-full items-center justify-between gap-2 rounded-md border border-control bg-surface px-3 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
          <span className="truncate">{action.model?.label ?? (action.loading ? 'Loading models…' : 'Choose a model')}</span><ChevronDown aria-hidden className="size-4 shrink-0 text-text-muted" />
        </button>
      </AiModelMenu>
      </div>{beside}</div>
      <p className="mt-1.5 text-xs text-text-secondary">{action.ready ? `${cost}.${time ? ` ${time}.` : ''}` : action.unavailableReason}</p>
    </div>
  );
}
