import { createContext, useContext, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '../../ui/dropdown-menu';

export const StoryboardMenuContext = createContext<{
  active: string | null;
  setActive: Dispatch<SetStateAction<string | null>>;
} | null>(null);

export function StoryboardMenu({ id, children }: { id: string; children: ReactNode }) {
  const menu = useContext(StoryboardMenuContext);
  return <DropdownMenu modal={false} open={menu ? menu.active === id : undefined}
    onOpenChange={(open) => menu?.setActive((current) => open ? id : current === id ? null : current)}>
    {children}
  </DropdownMenu>;
}

export function StoryboardMenuContent({ id, children, align = 'end' }: { id: string; children: ReactNode; align?: 'start' | 'end' }) {
  const menu = useContext(StoryboardMenuContext);
  return <DropdownMenuContent align={align} className="z-[90] max-h-[60vh] max-w-[85vw] overflow-auto"
    onInteractOutside={(event) => {
      if (event.target instanceof Element && event.target.closest('[data-storyboard-menu-trigger]')) event.preventDefault();
    }}
    onCloseAutoFocus={(event) => { if (menu?.active && menu.active !== id) event.preventDefault(); }}>
    {children}
  </DropdownMenuContent>;
}

export function StoryboardFieldMenu({ label, value, options, onChange }: {
  label: string; value: string; options: ModelChoice[]; onChange: (value: string) => void;
}) {
  return <StoryboardMenu id={label}>
    <DropdownMenuTrigger asChild>
      <Button data-storyboard-menu-trigger size="sm" variant="secondary" aria-label={label} className="w-full min-w-0 justify-between gap-1">
        <span className="truncate">{options.find(({ id }) => id === value)?.label ?? value}</span><ChevronDown />
      </Button>
    </DropdownMenuTrigger>
    <StoryboardMenuContent id={label} align="start">
      <DropdownMenuRadioGroup value={value} onValueChange={onChange} aria-label={label}>
        {options.map(({ id, label }) => <DropdownMenuRadioItem key={id} value={id}>{label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </StoryboardMenuContent>
  </StoryboardMenu>;
}

interface ModelChoice {
  id: string;
  label: string;
  disabled?: boolean;
}

export function StoryboardGenerationSettings({ action, selected, value, options, onChange, children, triggerRef, actionButton }: {
  action: string;
  selected: string;
  value: string;
  options: ModelChoice[];
  onChange: (value: string) => void;
  children?: ReactNode;
  actionButton?: ReactNode;
  triggerRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <div className="inline-flex min-w-0 rounded-md border border-control bg-surface">
    {actionButton}
    <StoryboardMenu id={action}>
      <DropdownMenuTrigger asChild>
        <Button ref={triggerRef} data-storyboard-menu-trigger size="icon-sm" variant="quiet" aria-label={`Model for ${action}`} title={selected}
          className="rounded-l-none border-l border-control">
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <StoryboardMenuContent id={action}>
        <DropdownMenuRadioGroup aria-label="AI model" value={value} onValueChange={onChange}>
          {options.map(({ id, label, disabled }) => (
            <DropdownMenuRadioItem key={id} value={id} disabled={disabled}>{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {options.length === 0 && <DropdownMenuItem disabled>No models available</DropdownMenuItem>}
        {children}
      </StoryboardMenuContent>
    </StoryboardMenu>
    </div>
  );
}
