import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Tooltip } from '../ui/tooltip';
import { shortModel } from './modelCost';
import type { AiActionState, AiModelOption } from './useAiAction';

export interface AiActionButtonProps {
  action: AiActionState;
  label: string;
  busyLabel?: string;
  icon?: ReactNode;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'secondary';
  busy?: boolean;
  disabled?: boolean;
  className?: string;
  menuExtra?: ReactNode;
  onClick: () => void;
}

/** The models an AI action can run on, behind the button passed as `children`. */
export function AiModelMenu({ action, open, onOpenChange, align = 'end', extra, children }: {
  action: AiActionState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: 'start' | 'end';
  extra?: ReactNode;
  children: ReactNode;
}) {
  const localModels = action.options.filter((option) => option.location === 'local');
  const hostedModels = action.options.filter((option) => option.location === 'hosted');

  const handleSelect = async (option: AiModelOption) => {
    if (!option.available || action.choosing) return;
    await action.choose(option.id);
  };

  const renderGroup = (title: string, items: AiModelOption[]) => {
    if (items.length === 0) return null;
    return (
      <>
        <div className="px-3 py-1 text-xs font-medium uppercase tracking-wider text-text-muted">
          {title}
        </div>
        {items.map((option) => {
          const isCurrent = option.id === action.model?.id;
          const isDefault = option.id === action.defaultId;
          return (
            <DropdownMenuItem
              key={option.id}
              disabled={!option.available}
              onSelect={() => void handleSelect(option)}
              className="items-start justify-between gap-3 py-2"
            >
              <span className="flex min-w-0 items-start gap-2">
                <Check
                  aria-hidden="true"
                  className={cn(
                    'mt-0.5 size-3.5 shrink-0',
                    isCurrent ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                    <span className="break-words">{/^default\b/i.test(option.label) ? shortModel(option.label) : option.label}</span>
                    {isDefault && (
                      <span className="shrink-0 rounded border border-subtle bg-card px-1.5 py-0.5 text-xs font-normal text-text-muted">
                        Default
                      </span>
                    )}
                  </span>
                  {!option.available && option.reason && (
                    <span className="mt-0.5 block text-xs text-text-muted">
                      {option.reason}
                    </span>
                  )}
                </span>
              </span>
              <span className="shrink-0 text-right font-mono text-xs text-text-muted">
                <span>{option.location === 'local' ? 'Local' : 'Hosted'}</span>
                {option.cost ? <span className="block">{option.cost}</span> : null}
              </span>
            </DropdownMenuItem>
          );
        })}
      </>
    );
  };

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="z-[90] max-h-[60vh] w-72 overflow-y-auto">
        {renderGroup('Local', localModels)}
        {localModels.length > 0 && hostedModels.length > 0 && <DropdownMenuSeparator />}
        {renderGroup('Hosted', hostedModels)}
        {action.options.length === 0 && (
          <DropdownMenuItem disabled>
            {action.loading ? 'Loading models…' : (action.unavailableReason ?? 'No models available')}
          </DropdownMenuItem>
        )}
        {extra && (
          <>
            <DropdownMenuSeparator />
            {extra}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AiActionButton({
  action,
  label,
  busyLabel,
  icon,
  size = 'md',
  variant = 'secondary',
  busy = false,
  disabled = false,
  className,
  menuExtra,
  onClick,
}: AiActionButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const unavailable = !action.loading && Boolean(action.unavailableReason);
  // Unavailable is not disabled: the main part then opens the model menu, the one way forward.
  const mainDisabled = disabled || busy || action.loading || action.choosing;
  const mainIcon = icon ?? <Sparkles aria-hidden="true" />;

  const mainContent = unavailable ? (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {mainIcon}
      <span className="truncate">{label}: choose a model</span>
    </span>
  ) : (
    <>
      <span
        className={cn(
          'inline-flex min-w-0 items-center gap-1.5',
          busy && 'invisible',
        )}
        aria-hidden={busy || undefined}
      >
        {action.loading && !busy ? (
          <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          mainIcon
        )}
        <span className="truncate">{label}</span>
        {action.isOverridden && action.model && (
          <span
            className={cn(
              'truncate font-normal max-w-[130px]',
              variant === 'primary' ? 'opacity-75' : 'text-text-muted',
            )}
          >
            {action.model.label}
          </span>
        )}
      </span>
      {busy && (
        <span className="absolute inset-0 inline-flex items-center justify-center gap-1.5 px-2">
          <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span className="truncate">{busyLabel ?? label}</span>
        </span>
      )}
    </>
  );

  const mainButton = (
    <Button
      size={size}
      variant={variant}
      borderTone={variant === 'secondary' ? 'control' : undefined}
      disabled={mainDisabled}
      aria-busy={busy || action.loading || undefined}
      onClick={unavailable ? () => setMenuOpen(true) : onClick}
      className="relative min-w-0 rounded-r-none"
    >
      {mainContent}
    </Button>
  );

  return (
    <div className={cn('inline-flex min-w-0 items-center rounded-md', className)}>
      {unavailable && action.unavailableReason ? (
        <Tooltip label={action.unavailableReason}>
          <span className="inline-flex min-w-0">{mainButton}</span>
        </Tooltip>
      ) : (
        mainButton
      )}

      <AiModelMenu action={action} open={menuOpen} onOpenChange={setMenuOpen} extra={menuExtra}>
        <Button
          size={size === 'sm' ? 'icon-sm' : 'icon'}
          variant={variant}
          borderTone={variant === 'secondary' ? 'control' : undefined}
          disabled={busy || action.choosing}
          aria-label={`Choose model for ${label}`}
          className={cn(
            'rounded-l-none border-l',
            variant === 'primary' ? 'border-surface/20' : 'border-control',
          )}
        >
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </Button>
      </AiModelMenu>
    </div>
  );
}
