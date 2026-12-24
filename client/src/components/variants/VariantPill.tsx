import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, MoreHorizontal, Plus } from 'lucide-react';
import { toast } from '../../services/toastService';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { IconButton } from '../ui/button';
import { cn } from '../ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export interface PillVariant {
  id: string;
  name: string;
}

export interface VariantPillProps {
  /** What one of them is called, in lower case: "story". */
  kind: string;
  /** The scene or shot they belong to, on a page with a pill for each: "scene 2". */
  of?: string;
  variants: readonly PillVariant[];
  currentId?: string;
  busy?: boolean;
  /** In a card or a caption, beside smaller text. */
  small?: boolean;
  className?: string;
  /** Switches to one. It is in use at once. */
  onPick: (id: string) => unknown;
  onCreate?: () => Promise<unknown>;
  onRename?: (id: string, name: string) => Promise<unknown>;
  onDuplicate?: (id: string) => Promise<unknown>;
  /** Puts it away without deleting it. */
  onArchive?: (id: string) => Promise<unknown>;
  /** Says what goes with it and what takes its place, or why it cannot go. Absent when it has to stay. */
  onPreviewDelete?: (id: string) => Promise<{ text: string; blocked?: boolean }>;
  onDelete?: (id: string) => Promise<unknown>;
}

const ROW = 28;
const FOCUS = 'focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-focus';

/**
 * The variant in use, beside the title of what it is a variant of. It opens a small wheel of the others, with what can
 * be done to this one below it.
 */
export function VariantPill({
  kind,
  of,
  variants,
  currentId,
  busy = false,
  small = false,
  className,
  onPick,
  onCreate,
  onRename,
  onDuplicate,
  onArchive,
  onPreviewDelete,
  onDelete,
}: VariantPillProps) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [deleting, setDeleting] = useState<{ variant: PillVariant; text: string; blocked?: boolean }>();
  const wheel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu gives focus back to its button when it closes, but renaming and deleting take it elsewhere.
  const keepFocus = useRef(false);
  const renaming = useRef(false);

  const at = variants.findIndex((variant) => variant.id === currentId);
  const current = variants[at];
  const disabled = busy || working;
  const label = kind[0].toUpperCase() + kind.slice(1);
  const place = of ? ` of ${of}` : '';
  const hasActions = Boolean(current && (onRename || onDuplicate || onArchive || onDelete));
  const taken = (name: string) =>
    variants.some((variant) => variant.id !== currentId && variant.name.trim().toLowerCase() === name.trim().toLowerCase());

  const run = async (task: () => unknown) => {
    setWorking(true);
    try {
      await task();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not change the ${kind}.`);
      return false;
    } finally {
      setWorking(false);
    }
  };
  const close = () => {
    setOpen(false);
    setDraft(undefined);
  };
  const pick = (id: string) => {
    close();
    if (id !== currentId) void run(() => onPick(id));
  };
  const stopRenaming = () => {
    // Removing the field reports it as left, which must not save it.
    renaming.current = false;
    setDraft(undefined);
    requestAnimationFrame(() => wheel.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true }));
  };
  const rename = () => {
    if (!current || draft === undefined || !renaming.current || !onRename) return;
    const name = draft.trim();
    if (name && name !== current.name) {
      if (taken(name)) return;
      void run(() => onRename(current.id, name));
    }
    stopRenaming();
  };

  const centre = (row: Element | null | undefined) => row?.scrollIntoView({ block: 'center' });
  useEffect(() => {
    if (open) requestAnimationFrame(() => centre(wheel.current?.querySelector('[aria-pressed="true"]')));
  }, [open, currentId]);

  const turn = (event: KeyboardEvent) => {
    const rows = [...(wheel.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const from = rows.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined || from < 0) return;
    event.preventDefault();
    const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
    row.focus({ preventScroll: true });
    centre(row);
  };

  return (
    <>
      <Popover open={open} onOpenChange={(next) => (next ? !disabled && setOpen(true) : close())}>
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            // Not `disabled`: focus comes back here while the switch is being saved.
            aria-disabled={disabled}
            aria-label={`${label} variant${place}: ${current?.name ?? 'none'}`}
            aria-description={current && variants.length > 1 ? `${at + 1} of ${variants.length}` : undefined}
            title={current?.name}
            className={cn(
              'inline-flex min-w-0 max-w-full shrink items-center rounded-full bg-card font-sans font-medium text-text-primary transition-colors duration-fast hover:bg-hover aria-disabled:opacity-60 data-[state=open]:bg-hover',
              small ? 'h-6 gap-1 px-2 text-xs' : 'h-[30px] gap-2 px-3 text-sm',
              FOCUS,
              className,
            )}
          >
            <span data-pill-name className="min-w-0 max-w-60 truncate">{current?.name ?? `Choose a ${kind}`}</span>
            {variants.length > 1 && <span className="shrink-0 tabular-nums text-text-muted">{variants.length}</span>}
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-text-muted" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="center"
          sideOffset={6}
          aria-label={`${label} variants${place}`}
          className="w-max min-w-[150px] max-w-[260px] overflow-hidden rounded-xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const row = wheel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? wheel.current?.querySelector('button');
            (row ?? (event.currentTarget as HTMLElement).querySelector('button'))?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            if (draft === undefined) return;
            event.preventDefault();
            stopRenaming();
          }}
          onCloseAutoFocus={(event) => {
            if (keepFocus.current) event.preventDefault();
            keepFocus.current = false;
          }}
        >
          <div role="group" aria-label={`${label} variants${place}`}>
            {variants.length > 0 && (
              <div className="px-1.5 py-2">
                {draft !== undefined && current ? (
                  <>
                    <input
                      autoFocus
                      type="text"
                      aria-label={`Rename ${current.name}`}
                      aria-invalid={taken(draft)}
                      maxLength={100}
                      value={draft}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          rename();
                        }
                      }}
                      onBlur={rename}
                      className="h-8 w-56 max-w-full rounded-md border border-control bg-card px-2 text-center text-sm text-text-primary outline-none focus-visible:border-focus"
                    />
                    {taken(draft) && <p role="alert" className="px-1 pt-1.5 text-center text-xs text-warning">Choose a different name.</p>}
                  </>
                ) : (
                  <div
                    ref={wheel}
                    onKeyDown={turn}
                    className={cn(
                      'snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]',
                      variants.length > 3 && '[mask-image:linear-gradient(to_bottom,transparent,black_35%,black_65%,transparent)]',
                    )}
                    style={{ height: Math.min(3, variants.length) * ROW }}
                  >
                    {/* Room for the first and the last to reach the middle of a wheel that turns. */}
                    {variants.length > 3 && <div style={{ height: ROW }} />}
                    {variants.map((variant) => {
                      const chosen = variant.id === currentId;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          aria-pressed={chosen}
                          aria-label={`Switch to ${kind} ${variant.name}`}
                          title={variant.name}
                          disabled={disabled}
                          onClick={() => pick(variant.id)}
                          style={{ height: ROW }}
                          className={cn(
                            'block w-full snap-center truncate rounded-md px-3 text-center transition-colors duration-fast hover:text-text-primary',
                            chosen ? 'text-[15px] font-semibold text-text-primary' : 'text-sm text-text-muted',
                            FOCUS,
                          )}
                        >
                          {variant.name}
                        </button>
                      );
                    })}
                    {variants.length > 3 && <div style={{ height: ROW }} />}
                  </div>
                )}
              </div>
            )}
            {(onCreate || hasActions) && (
              <div className={cn('flex h-9 items-center justify-center gap-2', variants.length > 0 && 'border-t border-subtle')}>
                {onCreate && (
                  <IconButton
                    size="icon-sm"
                    variant="quiet"
                    label={`New ${kind}`}
                    disabled={disabled}
                    onClick={() => {
                      close();
                      void run(onCreate);
                    }}
                  >
                    <Plus aria-hidden="true" />
                  </IconButton>
                )}
                {hasActions && current && (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <IconButton size="icon-sm" variant="quiet" label={`Actions for ${current.name}`} disabled={disabled}>
                        <MoreHorizontal aria-hidden="true" />
                      </IconButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="center"
                      onCloseAutoFocus={(event) => {
                        if (keepFocus.current) event.preventDefault();
                        keepFocus.current = false;
                      }}
                    >
                      <div className="max-w-60 truncate px-2 py-1.5 text-xs text-text-muted">{current.name}</div>
                      {onRename && (
                        <DropdownMenuItem
                          onSelect={() => {
                            keepFocus.current = true;
                            renaming.current = true;
                            setDraft(current.name);
                          }}
                        >
                          Rename
                        </DropdownMenuItem>
                      )}
                      {onDuplicate && (
                        <DropdownMenuItem
                          onSelect={() => {
                            close();
                            void run(() => onDuplicate(current.id));
                          }}
                        >
                          Duplicate
                        </DropdownMenuItem>
                      )}
                      {onArchive && (
                        <DropdownMenuItem
                          onSelect={() => {
                            close();
                            void run(() => onArchive(current.id));
                          }}
                        >
                          Archive
                        </DropdownMenuItem>
                      )}
                      {onDelete && onPreviewDelete && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            destructive
                            onSelect={() => {
                              keepFocus.current = true;
                              close();
                              void run(async () => setDeleting({ variant: current, ...(await onPreviewDelete(current.id)) }));
                            }}
                          >
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(next) => {
          if (!next && !working) setDeleting(undefined);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus({ preventScroll: true });
          }}
        >
          <div className="p-7">
            <AlertDialogTitle>Delete “{deleting?.variant.name}”?</AlertDialogTitle>
            <AlertDialogDescription>{deleting?.text}</AlertDialogDescription>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={working}>{deleting?.blocked ? 'Close' : 'Cancel'}</AlertDialogCancel>
            {!deleting?.blocked && (
              <AlertDialogAction
                disabled={working}
                onClick={(event) => {
                  event.preventDefault();
                  if (!deleting) return;
                  void run(() => onDelete?.(deleting.variant.id)).then((done) => done && setDeleting(undefined));
                }}
              >
                Delete
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** A step's name at the top of its part of the page, with the variant in use beside it. */
export function StepTitle({ children, pill, className }: { children: string; pill?: React.ReactNode; className?: string }) {
  return (
    <div data-step-title className={cn('flex min-h-9 min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1', className)}>
      <h2 className="shrink-0 text-section font-semibold tracking-[-0.03em] text-text-primary">{children}</h2>
      {pill}
    </div>
  );
}
