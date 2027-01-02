import { useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ImagePlus, Pencil, Sparkles } from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { useShotListController } from '../../../canvas/hud/shotList/useShotListController';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu';

/** "New picture" menu in Plan: Make a sketch (with model list and cost), Draw it myself, Import. */
export function SketchTools({
  plan,
  controller,
  busy,
  onMake,
  onDraw,
  onImport,
}: {
  plan: ShotPlan;
  controller: ReturnType<typeof useShotListController>;
  busy: boolean;
  onMake: () => void;
  onDraw: () => void;
  onImport: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const action = controller.sketchAction;
  const localModels = action.options.filter((o) => o.location === 'local');
  const hostedModels = action.options.filter((o) => o.location === 'hosted');
  const unavailable = !action.loading && Boolean(action.unavailableReason);

  return (
    <div className="shrink-0">
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" disabled={busy}>
            New picture
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem
            disabled={busy || action.loading || unavailable}
            onSelect={() => {
              if (action.ready) onMake();
            }}
            className="justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <Sparkles aria-hidden className="size-3.5" />
              <span>{plan.frame ? 'Make another sketch' : 'Make a sketch'}</span>
            </span>
            {action.model?.cost && (
              <span className="font-mono text-xs text-text-muted">{action.model.cost}</span>
            )}
          </DropdownMenuItem>
          {action.options.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span>Model: {action.model?.label ?? 'Choose'}</span>
                <ChevronRight />
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-[60vh] w-64 overflow-y-auto">
                {[...localModels, ...hostedModels].map((option) => (
                  <DropdownMenuItem
                    key={option.id}
                    disabled={!option.available || action.choosing}
                    onSelect={() => void action.choose(option.id)}
                    className="justify-between gap-2"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Check
                        aria-hidden
                        className={cn('size-3.5 shrink-0', option.id === action.model?.id ? 'opacity-100' : 'opacity-0')}
                      />
                      <span className="truncate">{option.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs text-text-muted">
                      {option.cost ?? (option.location === 'local' ? 'Local' : 'Hosted')}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={busy} onSelect={onDraw}>
            <Pencil aria-hidden className="size-3.5" />
            Draw it myself
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onSelect={() => input.current?.click()}>
            <ImagePlus aria-hidden className="size-3.5" />
            Import
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Import a sketch"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onImport(file);
          event.target.value = '';
        }}
      />
    </div>
  );
}
