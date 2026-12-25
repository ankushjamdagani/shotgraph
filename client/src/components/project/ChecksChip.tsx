import { useMemo, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, Info, ListChecks, TriangleAlert, type LucideIcon } from 'lucide-react';
import { evaluateProjectReadiness, type ProjectReadinessReport, type ReadinessItem } from '../../../../server/src/domain/readiness';
import type { FilmProject } from '../../types';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export const GROUPS: { severity: ReadinessItem['severity']; label: string; icon: LucideIcon; tone: string }[] = [
  { severity: 'blocker', label: 'Blocks export', icon: CircleAlert, tone: 'text-danger' },
  { severity: 'warning', label: 'Warnings', icon: TriangleAlert, tone: 'text-warning' },
  { severity: 'info', label: 'Notes', icon: Info, tone: 'text-text-muted' },
];

export const CATEGORY: Record<ReadinessItem['category'], string> = {
  screenplay: 'Screenplay', coverage: 'Coverage', sources: 'Footage', stale: 'Out of date', continuity: 'Continuity',
  audio: 'Dialogue', timeline: 'Timeline', duration: 'Duration', bundle: 'Shot inputs', scale: 'Timeline size',
};

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

/** The canvas node a check is about: its own, or the Scene node of a check about a whole scene. */
export function targetNode(project: FilmProject, item: ReadinessItem) {
  if (item.nodeId) return project.nodes[item.nodeId];
  return item.sceneId ? Object.values(project.nodes).find(node => node.stage === 'scene' && node.sceneId === item.sceneId) : undefined;
}

/** Status-bar chip with the project's delivery checks; a check opens the node it is about. */
export function ChecksChip({ project, onOpenNode }: { project: FilmProject; onOpenNode(nodeId: string): void }) {
  const report = useMemo(() => evaluateProjectReadiness(project as Parameters<typeof evaluateProjectReadiness>[0]), [project]);
  return <ChecksView project={project} report={report} onOpenNode={onOpenNode} />;
}

export function ChecksView({ project, report, onOpenNode, defaultOpen = false }: {
  project: FilmProject;
  report: ProjectReadinessReport;
  onOpenNode(nodeId: string): void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const { blockerCount, warningCount } = report;
  const summary = [blockerCount && count(blockerCount, 'blocker'), warningCount && count(warningCount, 'warning')].filter(Boolean).join(', ') || 'no problems';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="quiet" className="h-full gap-1.5 rounded-none px-1 text-xs tabular-nums" aria-label={`Checks: ${summary}`} title={`Checks: ${summary}`}>
          <ListChecks aria-hidden="true" />
          <span className="hidden sm:inline">Checks</span>
          {blockerCount > 0 && <span className="flex items-center gap-0.5"><CircleAlert aria-hidden="true" className="text-danger" />{blockerCount}</span>}
          {warningCount > 0 && <span className="flex items-center gap-0.5"><TriangleAlert aria-hidden="true" className="text-warning" />{warningCount}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent data-preserve-canvas-draft aria-label="Checks" className="flex max-h-[min(32rem,calc(100vh-48px))] w-96 flex-col text-xs">
        <header className="flex shrink-0 items-baseline justify-between gap-3 border-b border-subtle px-3 py-2.5">
          <h2 className="text-sm font-medium">{report.readyForExport ? 'Ready to export' : 'Not ready to export'}</h2>
          <span className="font-mono tabular-nums text-text-muted">{project.aspectRatio} · {project.fps} fps</span>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto pb-1.5">
          {report.items.length === 0 && (
            <p className="flex items-center gap-2 px-3 pt-3 pb-1.5 text-text-muted">
              <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />No missing takes, stale nodes or timing problems.
            </p>
          )}
          {GROUPS.map(({ severity, label, icon: Icon, tone }) => {
            const items = report.items.filter(item => item.severity === severity);
            if (items.length === 0) return null;
            return (
              <section key={severity} aria-label={label}>
                <h3 className="flex justify-between px-3 pb-1 pt-2.5 text-text-muted"><span>{label}</span><span className="tabular-nums">{items.length}</span></h3>
                <ul className="px-1.5">
                  {items.map(item => {
                    const node = targetNode(project, item);
                    const title = node?.title?.trim() || project.scenes.find(scene => scene.id === item.sceneId)?.name?.trim();
                    const row = <>
                      <Icon aria-hidden="true" className={cn('mt-px size-3.5 shrink-0', tone)} />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words leading-4 text-text-primary">{item.message}</span>
                        <span className="mt-0.5 block truncate leading-4 text-text-muted">
                          {CATEGORY[item.category]}{title && !item.message.includes(title) && ` · ${title}`}
                        </span>
                      </span>
                    </>;
                    return (
                      <li key={item.id}>
                        {node ? (
                          <button type="button" onClick={() => { setOpen(false); onOpenNode(node.id); }}
                            className="group flex w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-card focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                            {row}
                            <ChevronRight aria-hidden="true" className="mt-px size-3.5 shrink-0 text-text-muted opacity-50 group-hover:opacity-100" />
                          </button>
                        ) : <div className="flex items-start gap-2 px-1.5 py-1.5">{row}</div>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
        <p className="shrink-0 border-t border-subtle px-3 py-2 text-[11px] leading-4 text-text-muted">{report.limits.scope}</p>
      </PopoverContent>
    </Popover>
  );
}
