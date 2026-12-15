import { AlertTriangle } from 'lucide-react';
import { Fragment, useMemo } from 'react';
import type { StyleConflict, StyleConflictSource } from '../../../../../server/src/domain/styleConflicts';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';

export interface StyleConflictDialogProps {
  open?: boolean;
  conflicts: StyleConflict[];
  source: StyleConflictSource;
  onOpenStyle: () => void;
  onApproveAnyway: () => void;
  onCancel: () => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedNegative(negative: string, shared: readonly string[]) {
  const words = [...new Set(shared.map((word) => word.trim()).filter(Boolean))];
  if (words.length === 0) return negative;

  const pattern = new RegExp(`\\b(${words.map(escapeRegExp).join('|')})\\b`, 'gi');
  const sharedLower = new Set(words.map((word) => word.toLowerCase()));
  const parts = negative.split(pattern);

  return parts.map((part, index) =>
    sharedLower.has(part.toLowerCase()) ? (
      <mark
        key={index}
        className="rounded bg-amber-400/25 px-1 py-0.5 font-medium text-text-primary underline decoration-amber-400/80 underline-offset-2"
      >
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

export function StyleConflictDialog({
  open = true,
  conflicts,
  source,
  onOpenStyle,
  onApproveAnyway,
  onCancel,
}: StyleConflictDialogProps) {
  const directionSourceLabel = source.direction === 'shot' ? 'Shot direction' : 'Scene direction';

  const conflictItems = useMemo(
    () =>
      conflicts.map((conflict, index) => ({
        key: `${index}-${conflict.negative}`,
        conflict,
      })),
    [conflicts],
  );

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onCancel(); }}>
      <DialogContent
        data-preserve-canvas-draft
        className="z-[100] max-w-xl border border-subtle p-6"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
            <AlertTriangle aria-hidden="true" className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-base">Style conflicts in negative constraints</DialogTitle>
            <DialogDescription className="mt-1.5 text-xs">
              These lines in Project Style&apos;s negative constraints repeat words from the film&apos;s
              requested look, so prompts tell the model to avoid it.
            </DialogDescription>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-secondary">
          <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted">
            Look source
          </span>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-subtle bg-surface px-2 py-0.5 text-[11px] font-medium text-text-primary">
              {directionSourceLabel}
            </span>
            <span className="text-text-muted">+</span>
            <span className="rounded border border-subtle bg-surface px-2 py-0.5 text-[11px] font-medium text-text-primary">
              Project render style
            </span>
          </div>
        </div>

        <ul className="mt-4 max-h-64 space-y-2.5 overflow-y-auto pr-1">
          {conflictItems.map(({ key, conflict }) => (
            <li
              key={key}
              className="rounded-lg border border-subtle bg-canvas p-3 text-xs"
            >
              <p className="leading-relaxed text-text-primary">
                &ldquo;{renderHighlightedNegative(conflict.negative, conflict.shared)}&rdquo;
              </p>
              {conflict.shared.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-text-muted">
                  <span>Shared look words:</span>
                  {conflict.shared.map((word, wordIndex) => (
                    <span
                      key={`${word}-${wordIndex}`}
                      className="rounded bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] text-text-primary"
                    >
                      {word}
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-subtle pt-4">
          <Button variant="quiet" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="secondary" borderTone="subtle" size="sm" onClick={onOpenStyle}>
            Open style
          </Button>
          <Button variant="primary" size="sm" onClick={onApproveAnyway}>
            Approve anyway
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
