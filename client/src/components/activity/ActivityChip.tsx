import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, File, FileQuestion, Folder, Loader2, TriangleAlert, Volume2 } from 'lucide-react';
import { apiJson } from '../../services/api';
import {
  GENERATION_KIND_ITEM_LABELS,
  previewKind,
  sortGenerations,
  type GenerationRow,
} from '../../services/generations';
import type { FilmProject } from '../../types';
import { formatRelativeTime } from '../../utils/relativeTime';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { Button, IconButton } from '../ui/button';
import { Popover, PopoverContent } from '../ui/popover';
import { backToMore, StatusTrigger } from '../project/HeaderMore';
import { describeJob, formatElapsed, isActiveProjectJob, jobTitle, type ProjectJob } from './projectJobs';

const RECENT_RESULTS_LIMIT = 6;
const FINISHED_JOBS_LIMIT = 5;

export function ActivityChip({
  project,
  jobs,
  error,
  onCancel,
  onRefreshJobs,
  onOpenNode,
  onOpenGenerations,
  quiet,
  open: shown,
  onOpenChange,
}: {
  project: FilmProject;
  jobs: ProjectJob[];
  error: string;
  onCancel: (job: ProjectJob) => Promise<void> | void;
  /** Reload the job list, e.g. to recover from a failed load or a missed event. */
  onRefreshJobs: () => void;
  onOpenNode: (nodeId: string) => void;
  onOpenGenerations: () => void;
  /** In the header: the button only shows while something runs or has failed. */
  quiet?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = shown ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  const [recentResults, setRecentResults] = useState<GenerationRow[]>([]);
  const [recentError, setRecentError] = useState('');
  const requestSeq = useRef(0);

  const fetchRecent = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const result = await apiJson<{ generations: GenerationRow[]; revision: number }>(
        `/api/projects/${project.id}/generations`,
        { errorToast: false },
      );
      if (seq !== requestSeq.current) return;
      setRecentResults(sortGenerations(result.generations, 'date').slice(0, RECENT_RESULTS_LIMIT));
      setRecentError('');
    } catch (err) {
      if (seq === requestSeq.current) setRecentError((err as Error).message);
    }
  }, [project.id]);

  // Reset recent results when switching projects.
  useEffect(() => {
    requestSeq.current += 1;
    setRecentResults([]);
    setRecentError('');
  }, [project.id]);

  // Fetch jobs and results when the popover opens.
  useEffect(() => {
    if (!open) return;
    onRefreshJobs();
    void fetchRecent();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh once per opening
  }, [open, fetchRecent]);

  // Fetch when a job completes.
  const completedSignature = useMemo(
    () => jobs.filter(job => job.status === 'complete').map(job => job.id).sort().join(','),
    [jobs],
  );
  const prevCompletedSignature = useRef(completedSignature);
  useEffect(() => {
    if (prevCompletedSignature.current === completedSignature) return;
    prevCompletedSignature.current = completedSignature;
    if (completedSignature) void fetchRecent();
  }, [completedSignature, fetchRecent]);

  return (
    <ActivityView
      projectId={project.id}
      jobs={jobs}
      jobsError={error}
      recentResults={recentResults}
      recentError={recentError}
      resolveLabel={job => jobTitle(job, project)}
      hasNode={nodeId => Boolean(project.nodes[nodeId])}
      open={open}
      onOpenChange={setOpen}
      onCancel={onCancel}
      onOpenNode={onOpenNode}
      onOpenGenerations={onOpenGenerations}
      quiet={quiet}
    />
  );
}

function ResultThumbnail({ row, projectId }: { row: GenerationRow; projectId: string }) {
  const kind = previewKind(row);
  const src = row.path ? resolveMediaPreviewSrc(projectId, row.path) : undefined;
  return (
    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border border-subtle bg-card text-text-muted">
      {kind === 'image' && row.exists && src ? (
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : kind === 'video' && row.exists && src ? (
        <video src={src} preload="metadata" muted className="h-full w-full object-cover" />
      ) : kind === 'audio' ? (
        <Volume2 className="size-4" aria-hidden="true" />
      ) : kind === 'folder' ? (
        <Folder className="size-4" aria-hidden="true" />
      ) : kind === 'none' ? (
        <TriangleAlert className="size-4 text-danger" aria-hidden="true" />
      ) : !row.exists ? (
        <FileQuestion className="size-4" aria-hidden="true" />
      ) : (
        <File className="size-4" aria-hidden="true" />
      )}
    </div>
  );
}

export function ActivityView({
  projectId,
  jobs,
  jobsError = '',
  recentResults,
  recentError = '',
  resolveLabel,
  hasNode,
  open,
  defaultOpen,
  onOpenChange,
  onCancel,
  onOpenNode,
  onOpenGenerations,
  quiet = false,
  now: fixedNow,
}: {
  projectId: string;
  jobs: ProjectJob[];
  jobsError?: string;
  recentResults: GenerationRow[];
  recentError?: string;
  resolveLabel: (job: ProjectJob) => string;
  hasNode: (nodeId: string) => boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCancel: (job: ProjectJob) => Promise<void> | void;
  onOpenNode: (nodeId: string) => void;
  onOpenGenerations: () => void;
  quiet?: boolean;
  /** Fixed clock for stories. */
  now?: number;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(Boolean(defaultOpen));
  const isOpen = open ?? uncontrolledOpen;

  const [seenFailedIds, setSeenFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [liveNow, setLiveNow] = useState(() => fixedNow ?? Date.now());
  const [copiedTraceId, setCopiedTraceId] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const activeJobs = useMemo(() => jobs.filter(isActiveProjectJob), [jobs]);
  const failedJobs = useMemo(() => jobs.filter(job => job.status === 'failed'), [jobs]);
  const finishedJobs = useMemo(
    () => jobs
      .filter(job => job.status === 'complete' || job.status === 'cancelled')
      .sort((a, b) => (b.updatedAt ?? b.startedAt) - (a.updatedAt ?? a.startedAt))
      .slice(0, FINISHED_JOBS_LIMIT),
    [jobs],
  );
  const hasUnseenFailure = useMemo(
    () => failedJobs.some(job => !seenFailedIds.has(job.id)),
    [failedJobs, seenFailedIds],
  );

  const handleOpenChange = useCallback((next: boolean) => {
    if (open === undefined) setUncontrolledOpen(next);
    if (next) {
      setLiveNow(fixedNow ?? Date.now());
      setSeenFailedIds(prev => {
        const updated = new Set(prev);
        for (const job of failedJobs) updated.add(job.id);
        return updated;
      });
    }
    onOpenChange?.(next);
  }, [open, fixedNow, failedJobs, onOpenChange]);

  // Mark failures seen if the popover is already open when a failure arrives.
  useEffect(() => {
    if (!isOpen || failedJobs.length === 0) return;
    setSeenFailedIds(prev => {
      if (failedJobs.every(job => prev.has(job.id))) return prev;
      const updated = new Set(prev);
      for (const job of failedJobs) updated.add(job.id);
      return updated;
    });
  }, [isOpen, failedJobs]);

  // Tick elapsed time every second only while the popover is open.
  useEffect(() => {
    if (fixedNow !== undefined || !isOpen || activeJobs.length === 0) return;
    setLiveNow(Date.now());
    const timer = setInterval(() => setLiveNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [fixedNow, isOpen, activeJobs.length]);

  useEffect(() => () => { clearTimeout(copyTimer.current); }, []);

  const clock = fixedNow ?? liveNow;
  const triggerLabel = [
    'Activity',
    activeJobs.length > 0 && `${activeJobs.length} running`,
    failedJobs.length > 0 && `${failedJobs.length} failed`,
  ].filter(Boolean).join(', ');

  const openAndClose = (nodeId: string) => {
    handleOpenChange(false);
    onOpenNode(nodeId);
  };

  const copyTraceId = async (jobId: string, traceId: string) => {
    try {
      await navigator.clipboard.writeText(traceId);
      setCopiedTraceId(jobId);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedTraceId(current => (current === jobId ? null : current)), 1500);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  };

  const isEmpty = activeJobs.length === 0 && failedJobs.length === 0 && finishedJobs.length === 0 && recentResults.length === 0;

  return (
    <Popover open={open} defaultOpen={defaultOpen} onOpenChange={handleOpenChange}>
      <StatusTrigger shown={!quiet || activeJobs.length > 0 || hasUnseenFailure}>
        <Button
          size="sm"
          variant="quiet"
          aria-label={triggerLabel}
          className="h-full rounded-none px-1 text-xs tabular-nums"
        >
          {activeJobs.length > 0 && (
            <Loader2 aria-hidden="true" className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
          )}
          <span>Activity{activeJobs.length > 0 ? ` · ${activeJobs.length}` : ''}</span>
          {hasUnseenFailure && (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-danger" />
          )}
        </Button>
      </StatusTrigger>
      <PopoverContent
        data-preserve-canvas-draft
        aria-label="Activity"
        onCloseAutoFocus={quiet ? backToMore : undefined}
        className="flex max-h-[60vh] w-[380px] flex-col overflow-hidden text-xs"
      >
        {jobsError && (
          <p role="alert" className="shrink-0 px-3 pt-2.5 text-xs text-danger">
            {jobsError}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isEmpty ? (
            recentError ? (
              <p role="alert" className="px-3 py-3 text-xs text-danger">{recentError}</p>
            ) : !jobsError ? (
              <p className="px-3 py-4 text-xs text-text-muted">No generations yet.</p>
            ) : null
          ) : (
            <div className="py-1">
              {activeJobs.length > 0 && (
                <section aria-label="Running and queued">
                  <h3 className="px-3 pt-2 pb-1 text-xs font-medium text-text-muted">Running and queued</h3>
                  <ul>
                    {activeJobs.map(job => {
                      const canOpen = Boolean(job.nodeId && hasNode(job.nodeId));
                      const cancellable = job.canCancel ?? (job.status === 'waiting' && !job.cancellationRequested);
                      return (
                        <li key={job.id} className="flex items-start justify-between gap-2 px-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-text-primary">{resolveLabel(job)}</p>
                            <p className="truncate text-text-muted">
                              {describeJob(job)} · <span className="font-mono tabular-nums">{formatElapsed(job.startedAt, clock)}</span>
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {canOpen && (
                              <Button size="sm" variant="quiet" onClick={() => openAndClose(job.nodeId)}>
                                Open
                              </Button>
                            )}
                            {cancellable && (
                              <Button size="sm" variant="quiet" onClick={() => void onCancel(job)}>
                                {job.registry === 'comfy' || !job.registry ? 'Request cancellation' : 'Cancel'}
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {failedJobs.length > 0 && (
                <section aria-label="Failed">
                  <h3 className="px-3 pt-2 pb-1 text-xs font-medium text-text-muted">Failed</h3>
                  <ul>
                    {failedJobs.map(job => {
                      const canOpen = Boolean(job.nodeId && hasNode(job.nodeId));
                      return (
                        <li key={job.id} className="flex items-start justify-between gap-2 px-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-text-primary">{resolveLabel(job)}</p>
                            {job.error && (
                              <p className="line-clamp-2 text-danger" title={job.error}>
                                {job.error}
                              </p>
                            )}
                            {job.traceId && (
                              <div className="mt-0.5 flex items-center gap-1 text-text-muted">
                                <span className="truncate font-mono text-[11px]">{job.traceId}</span>
                                <IconButton
                                  size="icon-sm"
                                  variant="quiet"
                                  label={copiedTraceId === job.id ? 'Trace ID copied' : 'Copy trace ID'}
                                  className="size-5 shrink-0"
                                  onClick={() => void copyTraceId(job.id, job.traceId!)}
                                >
                                  {copiedTraceId === job.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                                </IconButton>
                              </div>
                            )}
                          </div>
                          {canOpen && (
                            <div className="shrink-0">
                              <Button size="sm" variant="quiet" onClick={() => openAndClose(job.nodeId)}>
                                Open
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {finishedJobs.length > 0 && (
                <section aria-label="Finished">
                  <h3 className="px-3 pt-2 pb-1 text-xs font-medium text-text-muted">Finished</h3>
                  <ul>
                    {finishedJobs.map(job => {
                      const canOpen = Boolean(job.nodeId && hasNode(job.nodeId));
                      return (
                        <li key={job.id} className="flex items-start justify-between gap-2 px-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-text-primary">{resolveLabel(job)}</p>
                            <p className="truncate text-text-muted">{describeJob(job)}</p>
                          </div>
                          {canOpen && (
                            <div className="shrink-0">
                              <Button size="sm" variant="quiet" onClick={() => openAndClose(job.nodeId)}>
                                Open
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {(recentResults.length > 0 || recentError) && (
                <section aria-label="Recent results">
                  <h3 className="px-3 pt-2 pb-1 text-xs font-medium text-text-muted">Recent results</h3>
                  {recentError && (
                    <p role="alert" className="px-3 py-2 text-xs text-danger">{recentError}</p>
                  )}
                  <ul>
                    {recentResults.map(row => {
                      const nodeId = row.owner?.nodeId;
                      const canOpen = Boolean(nodeId && hasNode(nodeId));
                      const title = row.owner?.title ?? row.target ?? GENERATION_KIND_ITEM_LABELS[row.kind];
                      const createdMs = Date.parse(row.createdAt);
                      return (
                        <li key={row.id} className="flex items-center gap-2.5 px-3 py-2">
                          <ResultThumbnail row={row} projectId={projectId} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-text-primary">{title}</p>
                            <p className="truncate text-text-muted">
                              {GENERATION_KIND_ITEM_LABELS[row.kind]} ·{' '}
                              <time dateTime={row.createdAt} title={new Date(row.createdAt).toLocaleString()}>
                                {formatRelativeTime(createdMs, clock)}
                              </time>
                            </p>
                          </div>
                          {canOpen && nodeId && (
                            <div className="shrink-0">
                              <Button size="sm" variant="quiet" onClick={() => openAndClose(nodeId)}>
                                Open
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end border-t border-subtle px-3 py-2">
          <Button
            size="sm"
            variant="secondary"
            borderTone="subtle"
            onClick={() => {
              handleOpenChange(false);
              onOpenGenerations();
            }}
          >
            All generations
          </Button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}
