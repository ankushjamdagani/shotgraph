import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Layers, Plus } from 'lucide-react';
import { CARD_ACTION } from '../writing/sceneCard';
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
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export interface PillVariant {
  id: string;
  name: string;
  title?: string;
  line?: string;
  warning?: string;
  can?: { rename?: boolean; duplicate?: boolean; archive?: boolean; delete?: boolean };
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
  /** Shown as a small icon among a card's tools when the name adds nothing. */
  iconOnly?: boolean;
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

const FOCUS = 'focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-focus';

export function VariantPill({
  kind,
  of,
  variants,
  currentId,
  busy = false,
  small = false,
  iconOnly = false,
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
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hover = useRef<number | undefined>(undefined);
  const renaming = useRef(false);
  const [pointedId, setPointedId] = useState<string>();
  const [focusedId, setFocusedId] = useState<string>();

  const at = variants.findIndex((variant) => variant.id === currentId);
  const current = variants[at];
  const pointed = variants.find((variant) => variant.id === pointedId) ?? current ?? variants[0];
  const disabled = busy || working;
  const label = kind[0].toUpperCase() + kind.slice(1);
  const place = of ? ` of ${of}` : '';
  const name = `${label} variant${place}: ${current?.name ?? 'none'}`;
  const taken = draft !== undefined && variants.some((variant) =>
    variant.id !== pointed?.id && variant.name.trim().toLowerCase() === draft.trim().toLowerCase());

  const cancelHover = () => window.clearTimeout(hover.current);
  useEffect(() => cancelHover, []);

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
    cancelHover();
    renaming.current = false;
    setOpen(false);
    setDraft(undefined);
  };
  const choose = (task?: () => unknown) => {
    close();
    if (task) void run(task);
  };

  const focusRow = (index: number) => {
    const viewport = list.current;
    const row = viewport?.children[index];
    if (!viewport || !(row instanceof HTMLButtonElement)) return;
    row.focus({ preventScroll: true });
    // Scroll just the list so changing focus never moves the writing page.
    const bottom = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < viewport.scrollTop) viewport.scrollTop = row.offsetTop;
    else if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight;
  };
  const navigate = (event: KeyboardEvent, index: number) => {
    const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: variants.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    focusRow(Math.max(0, Math.min(variants.length - 1, to)));
  };

  const finishRename = (save: boolean) => {
    // Removing the field also blurs it. Escape must never commit the draft.
    if (!renaming.current || draft === undefined || !pointed || !onRename) return;
    if (save && taken) return;
    renaming.current = false;
    setDraft(undefined);
    const name = draft.trim();
    if (save && name && name !== pointed.name) void run(() => onRename(pointed.id, name));
    focusRow(variants.indexOf(pointed));
  };

  const actions = pointed ? [
    { label: 'Rename', available: onRename && pointed.can?.rename !== false, click: () => {
      cancelHover();
      renaming.current = true;
      setDraft(pointed.name);
    } },
    { label: 'Duplicate', available: onDuplicate && pointed.can?.duplicate !== false,
      click: () => choose(() => onDuplicate?.(pointed.id)) },
    { label: 'Archive', available: onArchive && pointed.can?.archive !== false,
      click: () => choose(() => onArchive?.(pointed.id)) },
    { label: 'Delete', available: onDelete && onPreviewDelete && pointed.can?.delete !== false,
      click: () => choose(async () => {
        if (onPreviewDelete) setDeleting({ variant: pointed, ...(await onPreviewDelete(pointed.id)) });
      }) },
  ].filter((action) => action.available) : [];

  return (
    <>
      <Popover open={open} onOpenChange={(next) => {
        if (!next) {
          finishRename(true);
          close();
        } else if (!disabled) {
          const initial = current ?? variants[0];
          setPointedId(initial?.id);
          setFocusedId(initial?.id);
          setOpen(true);
        }
      }}>
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            // Focus comes back here while the switch is being saved.
            aria-disabled={disabled}
            aria-label={name}
            aria-description={current && variants.length > 1 ? `${at + 1} of ${variants.length}` : undefined}
            title={iconOnly ? name : current?.name}
            className={iconOnly ? cn(CARD_ACTION, 'card-tool aria-disabled:opacity-60', FOCUS, className) : cn(
              'inline-flex min-w-0 max-w-full shrink items-center font-sans font-medium transition-colors duration-fast aria-disabled:opacity-60',
              small
                ? 'h-6 gap-1 rounded-full bg-card px-2 text-xs text-text-primary hover:bg-hover data-[state=open]:bg-hover'
                : 'h-9 gap-2 rounded text-heading tracking-[-0.02em] text-text-muted hover:text-text-primary focus-visible:text-text-primary data-[state=open]:text-text-primary',
              FOCUS,
              className,
            )}
          >
            {iconOnly ? <Layers aria-hidden="true" className="size-4" /> : <>
              <span data-pill-name className={cn('min-w-0 truncate', small && 'max-w-60')}>{current?.name ?? `Choose a ${kind}`}</span>
              {small && variants.length > 1 && <span className="shrink-0 tabular-nums text-text-muted">{variants.length}</span>}
              <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0', small && 'text-text-muted')} />
            </>}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={6}
          aria-label={`${label} variants${place}`}
          className="max-h-[var(--radix-popover-content-available-height)] w-[540px] overflow-y-auto"
          onOpenAutoFocus={(event) => {
            if (!variants.length) return;
            event.preventDefault();
            focusRow(Math.max(0, at));
          }}
          onInteractOutside={(event) => {
            if (taken) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (draft === undefined) return;
            event.preventDefault();
            finishRename(false);
          }}
        >
          <div role="group" aria-label={`${label} variants${place}`} className="flex flex-col text-sm min-[560px]:flex-row">
            <div className="shrink-0 border-b border-subtle p-1 min-[560px]:w-[220px] min-[560px]:border-b-0 min-[560px]:border-r">
              <div ref={list} className="relative max-h-[252px] overflow-y-auto overscroll-contain">
                {variants.map((variant, index) => (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={variant.id === currentId}
                    aria-label={`Switch to ${kind} ${variant.name}`}
                    title={variant.name}
                    tabIndex={variant.id === focusedId ? 0 : -1}
                    aria-disabled={disabled}
                    onFocus={() => {
                      cancelHover();
                      setFocusedId(variant.id);
                      if (!renaming.current) setPointedId(variant.id);
                    }}
                    onKeyDown={(event) => navigate(event, index)}
                    onMouseEnter={() => {
                      // Allow a diagonal crossing on the way to the actions.
                      cancelHover();
                      if (!renaming.current) hover.current = window.setTimeout(() => setPointedId(variant.id), 120);
                    }}
                    onMouseLeave={cancelHover}
                    onClick={() => {
                      if (!disabled) choose(variant.id === currentId ? undefined : () => onPick(variant.id));
                    }}
                    className={cn('flex h-9 w-full items-center gap-2 rounded-md px-3 text-left', FOCUS, variant === pointed && 'bg-hover')}
                  >
                    <span className="min-w-0 flex-1 truncate">{variant.name}</span>
                    {variant.warning && <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-warning" />}
                    {variant.id === currentId && <Check aria-hidden="true" className="size-4 shrink-0" />}
                  </button>
                ))}
              </div>
              {onCreate && (
                <div className={cn(variants.length > 0 && 'mt-1 border-t border-subtle pt-1')}>
                  <Button variant="quiet" disabled={disabled} className="h-9 w-full justify-start text-sm" onClick={() => choose(onCreate)}>
                    <Plus aria-hidden="true" /> New {kind}
                  </Button>
                </div>
              )}
            </div>
            {pointed && (
              <div className="flex min-h-[232px] min-w-0 flex-1 flex-col gap-1.5 px-4 pb-2 pt-3.5">
                {draft === undefined ? (
                  <p className="line-clamp-2 break-words text-heading font-semibold tracking-[-0.02em]" title={pointed.title ?? pointed.name}>
                    {pointed.title ?? pointed.name}
                  </p>
                ) : (
                  <div>
                    <input
                      autoFocus
                      type="text"
                      aria-label={`Rename ${pointed.name}`}
                      aria-invalid={taken}
                      maxLength={100}
                      value={draft}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          finishRename(true);
                        }
                      }}
                      onBlur={(event) => {
                        if (taken && renaming.current) event.target.focus();
                        else finishRename(true);
                      }}
                      className="h-9 w-full rounded-md border border-control bg-surface px-2 text-heading font-semibold focus:outline-focus"
                    />
                    {taken && <p role="alert" className="text-danger">Choose a different name.</p>}
                  </div>
                )}
                {pointed.line && <p className="line-clamp-4 break-words text-text-muted">{pointed.line}</p>}
                {pointed.warning && (
                  <p className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-warning" />
                    {pointed.warning}
                  </p>
                )}
                {actions.length > 0 && (
                  <div role="group" aria-label={`Actions for ${pointed.name}`} className="-mx-2 mt-auto flex flex-wrap">
                    {actions.map(({ label, click }) => (
                      <Button key={label} variant="quiet" size="sm" disabled={disabled || draft !== undefined}
                        className={cn('text-sm', label === 'Delete' && 'text-danger hover:text-danger')} onClick={click}>
                        {label}
                      </Button>
                    ))}
                  </div>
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
export function StepTitle({ children, pill, status, className }: {
  children: string;
  pill?: React.ReactNode;
  status?: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-step-title className={cn('flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1', className)}>
      <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-2.5">
        <h2 className="shrink-0 text-heading font-semibold tracking-[-0.02em] text-text-primary">{children}</h2>
        {pill && <span aria-hidden="true" className="text-heading text-control">/</span>}
        {pill}
      </div>
      {status && <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-4 empty:hidden">{status}</div>}
    </div>
  );
}
