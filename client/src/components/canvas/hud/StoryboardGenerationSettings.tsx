import { createContext, useContext, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import type { StoryboardTextModel } from './useStoryboardModels';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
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

export function StoryboardTextSettings({ action, model, actionButton }: { action: string; model: StoryboardTextModel; actionButton?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <StoryboardGenerationSettings action={action} selected={model.label} value={model.value}
        options={model.options} onChange={model.onChange} triggerRef={triggerRef} actionButton={actionButton}>
        {model.engine === 'ollama' && model.installed.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup aria-label="Installed Ollama models" value={model.modelInput} onValueChange={model.onModelChange}>
              <DropdownMenuRadioItem value="">Use configured Ollama model</DropdownMenuRadioItem>
              {model.installed.map((id) => <DropdownMenuRadioItem key={id} value={id}>{id}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </>
        )}
        {model.available && model.value !== 'inherited' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => {
              setDraft(model.modelInput);
              setEditing(true);
            }}>Custom model name…</DropdownMenuItem>
          </>
        )}
      </StoryboardGenerationSettings>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-sm" onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}>
          <DialogTitle>Custom model name</DialogTitle>
          <DialogDescription>Enter the model ID accepted by the selected provider.</DialogDescription>
          <form className="mt-4 space-y-4" onSubmit={(event) => {
            event.preventDefault();
            model.onModelChange(draft.trim());
            setEditing(false);
          }}>
            <input aria-label="Model name" value={draft} onChange={(event) => setDraft(event.target.value)}
              placeholder={model.configuredModel || 'Use provider default'} maxLength={200}
              className="h-9 w-full rounded-md border border-control bg-canvas px-2 text-sm focus-visible:outline focus-visible:outline-focus" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="quiet" onClick={() => setEditing(false)}>Cancel</Button>
              <Button type="submit">Use model</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
