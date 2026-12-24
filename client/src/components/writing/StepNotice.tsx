import { useState } from 'react';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { quietButton } from './StorySuggestions';

/** Something in a step waits for a decision: said beside its title, with the choices in a popover. */
export function StepNotice({ label, detail, muted, status, actions, onOpen }: {
  label: string;
  detail?: string;
  /** Good to know, but nothing is wrong. */
  muted?: boolean;
  /** Names the state of the script's draft, for the header's link to it. */
  status?: string;
  actions?: readonly { label: string; primary?: boolean; onClick: () => void }[];
  /** Where to go when there is nothing more to say here. */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const face = (
    <>
      <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${muted ? 'border-[1.5px] border-text-muted' : 'bg-warning'}`} />
      <span className="truncate">{label}</span>
    </>
  );
  const button = cn(quietButton, 'min-w-0 max-w-full', !muted && 'text-text-primary');
  return (
    <span data-script-draft-status={status} className="inline-flex min-w-0 max-w-full">
      {detail || actions?.length ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" title={label} className={button}>{face}</button>
          </PopoverTrigger>
          <PopoverContent side="bottom" aria-label={label} className="w-80 p-4 text-sm">
            <p>{detail ?? label}</p>
            <div className="mt-3 flex flex-wrap items-center gap-4 empty:hidden">
              {actions?.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    action.onClick();
                  }}
                  className={action.primary
                    ? 'inline-flex min-h-9 items-center rounded-lg border border-control px-3 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none'
                    : quietButton}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <button type="button" title={label} onClick={onOpen} className={button}>{face}</button>
      )}
    </span>
  );
}
