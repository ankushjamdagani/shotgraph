import { useMemo, useState } from 'react';
import { ListChecks, X } from 'lucide-react';
import type { ProjectReadinessReport, ReadinessItem } from '../../../../server/src/domain/readiness';
import type { FilmProject } from '../../types';
import { GROUPS } from '../project/ChecksChip';
import { Button, IconButton } from '../ui/button';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import type { LeftToDoAction, LeftToDoGroup, LeftToDoRow } from './filmLeft';

const FOLD_AFTER = 5;

const SEVERITY_META = Object.fromEntries(
  GROUPS.map((group) => [group.severity, { icon: group.icon, tone: group.tone }]),
) as Record<ReadinessItem['severity'], { icon: typeof GROUPS[number]['icon']; tone: string }>;

type DisplayEntry =
  | { kind: 'row'; row: LeftToDoRow }
  | { kind: 'fold'; category: NonNullable<ReadinessItem['category']>; remaining: number };

function foldExportRows(rows: LeftToDoRow[], expanded: ReadonlySet<string>): DisplayEntry[] {
  const counts = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.category) totals.set(row.category, (totals.get(row.category) ?? 0) + 1);
  }
  const result: DisplayEntry[] = [];
  const folded = new Set<string>();
  for (const row of rows) {
    const category = row.category;
    if (!category || expanded.has(category) || (totals.get(category) ?? 0) <= FOLD_AFTER) {
      result.push({ kind: 'row', row });
      continue;
    }
    const seen = (counts.get(category) ?? 0) + 1;
    counts.set(category, seen);
    if (seen <= FOLD_AFTER) {
      result.push({ kind: 'row', row });
    } else if (!folded.has(category)) {
      folded.add(category);
      result.push({ kind: 'fold', category, remaining: (totals.get(category) ?? 0) - FOLD_AFTER });
    }
  }
  return result;
}

/** Unified checklist of what is left to review, make, cast, and fix before export. */
export function LeftToDo({
  project,
  groups,
  report,
  inline = false,
  onAction,
}: {
  project: FilmProject;
  groups: LeftToDoGroup[];
  report: ProjectReadinessReport;
  inline?: boolean;
  onAction: (action: LeftToDoAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const totalCount = useMemo(
    () => groups.reduce((sum, group) => sum + group.rows.length, 0),
    [groups],
  );
  const triggerLabel =
    totalCount === 0
      ? 'Left to do, nothing'
      : totalCount === 1
        ? 'Left to do, 1 thing'
        : `Left to do, ${totalCount} things`;

  const runAction = (action: LeftToDoAction) => {
    setOpen(false);
    onAction(action);
  };

  const expandCategory = (category: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.add(category);
      return next;
    });
  };

  const hasExportGroup = groups.some((group) => group.id === 'export');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={triggerLabel}
          aria-expanded={open}
          title={triggerLabel}
          className={cn(
            'relative grid shrink-0 place-items-center transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
            inline ? 'size-control-sm rounded-md text-text-muted hover:text-text-primary' : 'size-11 rounded-lg text-text-primary',
            open && 'bg-hover text-text-primary',
          )}
        >
          <ListChecks className={inline ? 'size-3.5' : 'size-[18px]'} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={inline ? 'bottom' : 'top'}
        align="end"
        aria-label="Left to do"
        className="flex max-h-[min(560px,calc(100vh-160px))] w-[420px] max-w-[calc(100vw-24px)] flex-col"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-subtle px-3 py-2.5">
          <h2 className="text-sm font-medium text-text-primary">Left to do</h2>
          <IconButton label="Close" variant="quiet" size="icon-sm" onClick={() => setOpen(false)}>
            <X aria-hidden="true" />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {groups.length === 0 ? (
            <p className="px-2 py-3 text-sm text-text-muted">Nothing is left to do.</p>
          ) : (
            groups.map((group, groupIndex) => {
              const entries: DisplayEntry[] =
                group.id === 'export'
                  ? foldExportRows(group.rows, expanded)
                  : group.rows.map((row) => ({ kind: 'row', row }));
              return (
                <section key={group.id} aria-label={group.title} className={groupIndex > 0 ? 'mt-3' : undefined}>
                  <div className="flex items-baseline justify-between gap-2 px-2 pb-1 pt-1">
                    <h3 className="text-xs font-medium text-text-muted">{group.title}</h3>
                    {group.id === 'export' && (
                      <span className="font-mono text-xs tabular-nums text-text-muted">
                        {project.aspectRatio} · {project.fps} fps
                      </span>
                    )}
                  </div>
                  <ul className="space-y-0.5">
                    {entries.map((entry) => {
                      if (entry.kind === 'fold') {
                        return (
                          <li
                            key={`fold:${entry.category}`}
                            className="flex min-h-10 items-center justify-between gap-2 rounded-md px-2 py-1.5"
                          >
                            <span className="min-w-0 flex-1 text-sm text-text-muted">
                              {entry.remaining} more
                            </span>
                            <Button
                              size="sm"
                              variant="secondary"
                              borderTone="subtle"
                              onClick={() => expandCategory(entry.category)}
                            >
                              Show
                            </Button>
                          </li>
                        );
                      }
                      const { row } = entry;
                      const severity = row.severity ? SEVERITY_META[row.severity] : undefined;
                      const Icon = severity?.icon;
                      return (
                        <li
                          key={row.id}
                          className="flex min-h-10 items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-hover/60"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            {Icon && (
                              <Icon aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0', severity.tone)} />
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="block break-words text-sm leading-5 text-text-primary">
                                {row.text}
                              </span>
                              {row.detail && (
                                <span className="block truncate text-xs leading-4 text-text-muted">
                                  {row.detail}
                                </span>
                              )}
                            </div>
                          </div>
                          {(row.secondaryAction || row.action) && (
                            <div className="flex shrink-0 items-center gap-1.5">
                              {row.secondaryAction && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => runAction(row.secondaryAction!)}
                                >
                                  {row.secondaryAction.label}
                                </Button>
                              )}
                              {row.action && (
                                <Button
                                  size="sm"
                                  variant={row.isNext ? 'primary' : 'secondary'}
                                  borderTone={row.isNext ? undefined : 'subtle'}
                                  onClick={() => runAction(row.action!)}
                                >
                                  {row.action.label}
                                </Button>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </div>

        {hasExportGroup && (
          <p className="shrink-0 border-t border-subtle px-3 py-2 text-xs leading-4 text-text-muted">
            {report.limits.scope}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
