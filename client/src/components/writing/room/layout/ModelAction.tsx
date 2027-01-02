import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AiModelMenu } from '../../../ai/AiActionButton';
import { modelCost, shortModel } from '../../../ai/modelCost';
import type { AiActionState } from '../../../ai/useAiAction';
import { Button } from '../../../ui/button';

export function totalCost(cost: string, count: number) {
  const match = cost.match(/^([$£€₹]?)(\d+(?:\.\d+)?)$/);
  if (!match || count === 1) return cost;
  return match[1] + (Number(match[2]) * count).toFixed(match[2].split('.')[1]?.length ?? 0);
}

export function ModelAction({ action, label, count = 1, seconds, disabled, onClick, primary }: {
  action: AiActionState; label: string; count?: number; seconds?: number; disabled?: boolean; onClick: () => void; primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const variant = primary ? 'primary' : 'secondary';
  const detail = [shortModel(action.model?.label), totalCost(modelCost(action.model), count),
    seconds !== undefined && `about ${Math.max(1, Math.round(seconds))} s`].filter(Boolean).join(', ');
  return <div className={`flex min-w-0 phone:w-full ${primary ? 'max-w-[330px] phone:max-w-none' : 'w-full'}`}>
    <Button variant={variant} aria-label={label} aria-description={action.unavailableReason || detail} className="h-auto min-w-0 flex-1 flex-col gap-0 rounded-r-none py-2"
      disabled={disabled || action.loading || action.choosing} title={action.unavailableReason || detail}
      onClick={() => action.ready ? onClick() : setOpen(true)}>
      <span>{label}{action.unavailableReason && ': choose a model'}</span>
      {action.ready && <span className="max-w-full truncate text-xs font-normal opacity-75">{detail}</span>}
    </Button>
    <AiModelMenu action={action} open={open} onOpenChange={setOpen}>
      <Button variant={variant} aria-label={`Choose model for ${label}`} className="h-auto w-11 shrink-0 rounded-l-none border-l border-control"><ChevronDown /></Button>
    </AiModelMenu>
  </div>;
}
