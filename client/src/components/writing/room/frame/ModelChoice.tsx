import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { AiModelMenu } from '../../../ai/AiActionButton';
import { modelCost } from '../../../ai/modelCost';
import type { AiActionState } from '../../../ai/useAiAction';

/** The model that makes the picture, and what it costs. */
export function ModelChoice({ action }: { action: AiActionState }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <span className="text-text-secondary">Model</span>
      <AiModelMenu action={action} open={open} onOpenChange={setOpen}>
        <button type="button" aria-label={`Model: ${action.model?.label ?? 'none chosen'}`} className="mt-1 flex h-9 w-full items-center justify-between gap-2 rounded-md border border-control bg-surface px-3 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
          <span className="truncate">{action.model?.label ?? (action.loading ? 'Loading models…' : 'Choose a model')}</span><ChevronDown aria-hidden className="size-4 shrink-0 text-text-muted" />
        </button>
      </AiModelMenu>
      <p className="mt-1.5 text-xs text-text-secondary">{action.ready ? `${modelCost(action.model)}.` : action.unavailableReason}</p>
    </div>
  );
}
