import { createPortal } from 'react-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { useEffect, useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseVideoWorkflowId, useAiAction } from '../../ai/useAiAction';
import { Button } from '../../ui/button';
import { Input, Textarea } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

type Workflow = {
  id: string;
  name: string;
  kind: 'image' | 'video';
  seed: boolean;
  reference: boolean;
  bindings?: string[];
};
type Job = {
  cancellationRequested?: boolean;
  id: string;
  startedAt: number;
  status: string;
  phase?: 'queued' | 'running' | 'unknown';
  error?: string;
  media?: string;
};
const statuses: Record<string, string> = {
  cancelled: 'Generation cancelled',
  preparing: 'Preparing the workflow and reference',
  submitting: 'Submitting to ComfyUI',
  waiting: 'Waiting for ComfyUI to finish',
  complete: 'Generated file saved',
  failed: 'Generation failed',
};

export function ComfyGenerationPanel({
  node,
  project,
  onUpdateProject,
  expanded,
  blocked,
  embedded,
  actionTarget,
}: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  expanded?: boolean;
  blocked?: boolean;
  embedded?: boolean;
  actionTarget?: HTMLElement | null;
}) {
  const kind = node.stage === 'shot' ? 'video' : 'image';
  const endpoint = `/api/projects/${project.id}/comfy`;
  const storage = `shotgraph-comfy:${project.id}:${node.id}`;
  const takeAction = useAiAction(project, 'take.generate', onUpdateProject);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const workflowId = parseVideoWorkflowId(takeAction.model?.id) ?? '';
  const [jobId, setJobId] = useState(() => localStorage.getItem(storage + ':job') ?? '');
  const [job, setJob] = useState<Job>();
  const [promptOverride, setPromptOverride] = useState<string>();
  const prompt = promptOverride ?? node.prompt;
  const approvedStart = node.keyframes?.approval?.startFrameId;
  const storedFrame =
    node.keyframes?.takes?.find((t) => t.id === approvedStart)?.mediaUrl ?? node.artifacts.metadata?.referenceUrl;
  const keyframeReference =
    typeof storedFrame === 'string' && storedFrame.startsWith('assets/') && /\.(png|jpe?g|webp)$/i.test(storedFrame)
      ? storedFrame
      : '';
  const [overrideReference, setReference] = useState<string>();
  useEffect(() => setReference(undefined), [keyframeReference]);
  const reference = overrideReference ?? keyframeReference;
  const [seed, setSeed] = useState(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [review, setReview] = useState<{
    workflowName: string;
    reviewId?: string;
    prompt: string;
    reference?: string;
    seed?: number;
    cachedJob?: Job;
    appliedParameters?: Record<string, number>;
    unsupportedSettings?: string[];
  }>();
  const inputs = {
    nodeId: node.id,
    workflowId,
    prompt,
    reference: reference || undefined,
    seed: workflowId ? seed : undefined,
  };
  const reviewGeneration = async () => {
    if (!takeAction.ready || !workflowId) {
      toast.error(takeAction.unavailableReason || 'Choose a model first.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      setReview((await submitRequest('review', inputs)).review);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  };
  const workflow = workflows.find((item) => item.id === workflowId);
  const references = Object.values(project.assets ?? {}).flatMap((asset) =>
    asset.variants
      .filter((v) => v.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(v.media.mediaUrl))
      .map((v) => ({ id: `${asset.id}:${v.id}`, label: `${asset.name} (${v.label})`, url: v.media!.mediaUrl })),
  );
  const busy = blocked || submitting || saving || Boolean(jobId && !job) || job?.status === 'waiting';

  async function request(path: string, data?: unknown, signal?: AbortSignal) {
    const base = kind === 'video' && path !== '/workflows' ? `/api/projects/${project.id}/shot-video/comfyui` : endpoint;
    const response = await apiFetch(base + path, {
      errorToast: false,
      signal,
      ...(data === undefined
        ? {}
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'ComfyUI request failed.');
    return result;
  }

  async function submitRequest(action: 'review' | 'generate', input: typeof inputs & { fresh?: boolean }) {
    if (kind !== 'video') return request(action === 'review' ? '/jobs/review' : '/jobs', input);
    const { workflowId: modelId, ...fields } = input;
    const response = await apiFetch(`/api/projects/${project.id}/shot-video/comfyui/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      errorToast: false,
      body: JSON.stringify({ ...fields, modelId, ...(action === 'generate' ? { reviewId: review?.reviewId } : {}) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Shot video request failed.');
    return result;
  }

  useEffect(() => {
    const controller = new AbortController();
    void request('/workflows', undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const matching = data.workflows.filter((item: Workflow) => item?.kind === kind);
        setWorkflows(matching);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [endpoint, kind]);

  useEffect(() => {
    if (jobId) return;
    const controller = new AbortController();
    void request('/nodes/' + node.id + '/latest', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || !result.job) return;
        setReview(undefined);
        setJob(result.job);
        setJobId(result.job.id);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [endpoint, jobId, node.id]);

  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const result = await request('/jobs/' + jobId, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setJob(result.job);
        setError('');
        if (['preparing', 'waiting'].includes(result.job.status)) timer = window.setTimeout(poll, 2000);
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : 'Lost connection to the generation service.');
        timer = window.setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [endpoint, jobId]);

  useEffect(() => {
    if (!job || job.status !== 'waiting') return;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [job?.startedAt, job?.status]);

  const start = async (fresh: boolean) => {
    if (!takeAction.ready || !workflow) {
      toast.error(takeAction.unavailableReason || 'Choose a model first.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await submitRequest('generate', {
        nodeId: node.id,
        workflowId,
        prompt,
        reference: reference || undefined,
        seed: workflow.seed ? seed : undefined,
        fresh,
      });
      setJob(result.job);
      setJobId(result.job.id);
      localStorage.setItem(storage + ':job', result.job.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Generation failed.');
    } finally {
      setSubmitting(false);
    }
  };
  const attach = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await request('/jobs/' + jobId + '/attach', {});
      onUpdateProject(result.project);
      setJob(undefined);
      setJobId('');
      localStorage.removeItem(storage + ':job');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the variant.');
    } finally {
      setSaving(false);
    }
  };
  const cancelJob = async () => {
    if (!job || job.status !== 'waiting') return;
    try {
      const res = await apiFetch(`/api/projects/${project.id}/jobs/${job.id}/cancel`, { method: 'POST', errorToast: false });
      if (!res.ok) throw new Error((await res.json()).error || 'Unable to cancel generation');
      setJob((old) => (old?.id === job.id ? { ...old, cancellationRequested: true } : old));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const trigger = (
    <div className="flex flex-wrap gap-2">
      <AiActionButton
        action={takeAction}
        label={actionTarget ? 'Generate video' : 'Review generation inputs'}
        busy={submitting}
        disabled={busy || job?.status === 'submitting' || !prompt.trim() || Boolean(workflow?.reference && !reference)}
        onClick={() => void reviewGeneration()}
      />
    </div>
  );
  const progress = (
    <>
      {(submitting || saving || job) && (
        <p role="status" className="text-xs text-text-muted">
          {submitting
            ? 'Preparing and submitting the request…'
            : saving
              ? 'Attaching the variant…'
              : job?.phase === 'queued' && job.status === 'waiting'
                ? 'Queued in ComfyUI'
                : job?.phase === 'running' && job.status === 'waiting'
                  ? 'Generating in ComfyUI'
                  : statuses[job?.status ?? '']}
          {job?.status === 'waiting' && <span aria-hidden="true"> · {elapsed}s elapsed</span>}
        </p>
      )}
      {job?.status === 'complete' && (
        <Button disabled={saving} onClick={() => void attach()}>
          Save take to Shot
        </Button>
      )}
    </>
  );
  const content = (
    <>
      <details open={!embedded || undefined} className="space-y-2">
        <summary className="cursor-pointer text-xs text-text-secondary">Generation settings</summary>
        {!workflows.length && <p className="text-xs text-text-muted">Import a workflow in Settings → AI Providers.</p>}
        {kind === 'image' && (
          <Textarea
            aria-label="Generation prompt"
            value={prompt}
            disabled={busy}
            onChange={(event) => setPromptOverride(event.target.value)}
          />
        )}
        {workflow?.reference && (
          <Select value={reference} disabled={busy} onValueChange={setReference}>
            <SelectTrigger aria-label="Reference image" className="w-full">
              <SelectValue placeholder="Choose a project image" />
            </SelectTrigger>
            <SelectContent>
              {keyframeReference && <SelectItem value={keyframeReference}>Keyframe</SelectItem>}
              {references
                .filter((item) => item.url !== keyframeReference)
                .map((item) => (
                  <SelectItem key={item.id} value={item.url}>
                    {item.label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
        {workflow?.seed && (
          <label className="block text-xs">
            Seed
            <Input
              type="number"
              min="0"
              step="1"
              value={seed}
              disabled={busy}
              onChange={(event) => setSeed(Number(event.target.value))}
            />
          </label>
        )}
      </details>
      {actionTarget
        ? createPortal(
            job?.status === 'waiting' ? (
              <Button size="sm" disabled={job.cancellationRequested} onClick={() => void cancelJob()}>
                {job.cancellationRequested ? 'Cancelling…' : 'Cancel generation'}
              </Button>
            ) : job?.status === 'complete' || saving || submitting ? null : (
              trigger
            ),
            actionTarget,
          )
        : actionTarget === undefined
          ? trigger
          : null}
      {workflow?.bindings && workflow.bindings.length > 0 && (
        <p className="text-[11px] text-text-muted">Workflow bindings: {workflow.bindings.join(', ')}</p>
      )}
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !submitting) setReview(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Review generation</DialogTitle>
          <DialogDescription>{review?.workflowName} · ComfyUI. An estimated cost is unavailable.</DialogDescription>
          <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-sm">{review?.prompt}</p>
          {review?.appliedParameters && Object.keys(review.appliedParameters).length > 0 && (
            <p className="text-xs text-text-muted">
              Applied settings ·{' '}
              {Object.entries(review.appliedParameters)
                .map(
                  ([key, value]) =>
                    `${{ width: 'Width', height: 'Height', fps: 'FPS', frames: 'Frames', durationSec: 'Duration (s)' }[key] ?? key} ${value}`,
                )
                .join(' · ')}
            </p>
          )}
          {kind === 'video' && (
            <p className="text-xs text-text-muted">
              Action, camera direction and selected screenplay beats are passed as prompt text.
            </p>
          )}
          {review?.unsupportedSettings && review.unsupportedSettings.length > 0 && (
            <div className="rounded border border-subtle bg-card p-2 text-xs text-text-muted">
              {review.unsupportedSettings.map((item, idx) => (
                <div key={idx}>• {item}</div>
              ))}
            </div>
          )}
          {review?.reference && <p className="break-all text-xs text-text-muted">Reference: {review.reference}</p>}
          {review?.seed !== undefined && <p className="text-xs text-text-muted">Seed: {review.seed}</p>}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {review?.cachedJob ? (
              <>
                <Button
                  disabled={submitting}
                  onClick={() => {
                    if (!review.cachedJob) return;
                    setJob(review.cachedJob);
                    setJobId(review.cachedJob.id);
                    localStorage.setItem(storage + ':job', review.cachedJob.id);
                    setReview(undefined);
                  }}
                >
                  Use existing result
                </Button>
                <Button variant="secondary" disabled={submitting} onClick={() => void start(true)}>
                  Generate new variant
                </Button>
              </>
            ) : (
              <Button loading={submitting} onClick={() => void start(false)}>
                Start generation
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {actionTarget ? createPortal(progress, actionTarget) : progress}
      {(error || job?.error) && (
        <p role="alert" className="text-xs text-danger">
          {error || job?.error}
        </p>
      )}
    </>
  );
  if (embedded)
    return expanded || jobId ? (
      <section aria-label="Generation settings" className="space-y-3 border-t border-subtle pt-3">
        {content}
      </section>
    ) : null;
  return (
    <details
      className="space-y-3 border-t border-subtle p-4 text-text-primary"
      open={expanded || Boolean(jobId) || undefined}
    >
      <summary className="cursor-pointer text-sm font-medium">Generate {kind} with ComfyUI</summary>
      {content}
    </details>
  );
}
