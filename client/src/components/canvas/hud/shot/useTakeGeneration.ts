import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import { unsentShotInputs } from '../../../../../../server/src/domain/takeInputs';
import type { FilmProject, VersionNode } from '../../../../types';
import { parseVideoWorkflowId, useAiAction } from '../../../ai/useAiAction';

export type ComfyWorkflow = {
  id: string;
  name: string;
  kind: 'image' | 'video';
  seed: boolean;
  reference: boolean;
  bindings?: Record<string, boolean>;
};

export type ComfyJob = {
  cancellationRequested?: boolean;
  id: string;
  startedAt: number;
  status: string;
  phase?: 'queued' | 'running' | 'unknown';
  error?: string;
  media?: string;
};

export type ComfyReview = {
  workflowName: string;
  reviewId?: string;
  prompt: string;
  reference?: string;
  seed?: number;
  cachedJob?: ComfyJob;
  appliedParameters?: Record<string, number>;
  unsupportedSettings?: string[];
};

export function useTakeGeneration({
  project,
  node,
  onUpdateProject,
  autoAttach = false,
}: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  autoAttach?: boolean;
}) {
  const kind = node.stage === 'shot' ? 'video' : 'image';
  const endpoint = `/api/projects/${project.id}/comfy`;
  const storage = `shotgraph-comfy:${project.id}:${node.id}`;
  const takeAction = useAiAction(project, 'take.generate', onUpdateProject);
  const [workflows, setWorkflows] = useState<ComfyWorkflow[]>([]);
  const workflowId = parseVideoWorkflowId(takeAction.model?.id) ?? '';
  const [jobId, setJobId] = useState(() => localStorage.getItem(storage + ':job') ?? '');
  const [job, setJob] = useState<ComfyJob>();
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

  /** Nothing is a new one for every further take. */
  const [seed, setSeed] = useState<number>();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [review, setReview] = useState<ComfyReview>();
  const [unsupportedSettings, setUnsupportedSettings] = useState<string[]>([]);

  useEffect(() => {
    setJobId(localStorage.getItem(storage + ':job') ?? '');
    setJob(undefined);
    setError('');
    setReview(undefined);
  }, [storage]);

  const request = useCallback(
    async (path: string, data?: unknown, signal?: AbortSignal) => {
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
    },
    [endpoint, kind, project.id],
  );

  const submitRequest = useCallback(
    async (
      action: 'review' | 'generate',
      input: { nodeId: string; workflowId: string; prompt?: string; reference?: string; seed?: number; fresh?: boolean; reviewId?: string; note?: string },
    ) => {
      if (kind !== 'video') return request(action === 'review' ? '/jobs/review' : '/jobs', input);
      const { workflowId: modelId, prompt: _prompt, ...fields } = input;
      const response = await apiFetch(`/api/projects/${project.id}/shot-video/comfyui/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        errorToast: false,
        body: JSON.stringify({
          ...fields,
          modelId,
          ...(action === 'generate' ? { reviewId: input.reviewId ?? review?.reviewId } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Shot video request failed.');
      return result;
    },
    [kind, project.id, request, review?.reviewId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void request('/workflows', undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const matching = data.workflows.filter((item: ComfyWorkflow) => item?.kind === kind);
        setWorkflows(matching);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [request, kind]);

  useEffect(() => {
    if (jobId) return;
    const controller = new AbortController();
    void request('/nodes/' + node.id + '/latest', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || !result.job) return;
        // The latest job stays listed after its take is saved; only follow one that is still running.
        if (autoAttach && !['preparing', 'waiting'].includes(result.job.status)) return;
        setReview(undefined);
        setJob(result.job);
        setJobId(result.job.id);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [request, jobId, node.id, autoAttach]);

  const attach = useCallback(
    async (targetJobId = jobId) => {
      if (!targetJobId) return;
      setSaving(true);
      setError('');
      try {
        const result = await request('/jobs/' + targetJobId + '/attach', {});
        onUpdateProject(result.project);
        setJob(undefined);
        setJobId('');
        localStorage.removeItem(storage + ':job');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Could not save the variant.');
      } finally {
        setSaving(false);
      }
    },
    [jobId, onUpdateProject, request, storage],
  );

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
        if (['preparing', 'waiting'].includes(result.job.status)) {
          timer = window.setTimeout(poll, 2000);
        } else if (autoAttach && result.job.status === 'complete') {
          void attach(jobId);
        }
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
  }, [request, jobId, autoAttach, attach]);

  useEffect(() => {
    if (!job || job.status !== 'waiting') return;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [job?.startedAt, job?.status]);

  const workflow = workflows.find((item) => item.id === workflowId);
  const references = Object.values(project.assets ?? {}).flatMap((asset) =>
    asset.variants
      .filter((v) => v.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(v.media.mediaUrl))
      .map((v) => ({ id: `${asset.id}:${v.id}`, label: `${asset.name} (${v.label})`, url: v.media!.mediaUrl })),
  );

  const inputs = {
    nodeId: node.id,
    workflowId,
    ...(kind === 'image' ? { prompt } : {}),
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
      const result = (await submitRequest('review', inputs)).review as ComfyReview;
      setReview(result);
      setUnsupportedSettings(result.unsupportedSettings ?? []);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const start = async (fresh: boolean, reviewIdOverride?: string) => {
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
        ...(kind === 'image' ? { prompt } : {}),
        reference: reference || undefined,
        seed: workflow.seed ? seed : undefined,
        fresh,
        reviewId: reviewIdOverride ?? review?.reviewId,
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

  /** Runs review and immediately starts generation (no dialog), reusing a cached result unless `fresh` is true. `note` is for this take only. Answers with the job. */
  const startDirect = async (fresh: boolean, note?: string): Promise<string | undefined> => {
    if (!takeAction.ready || !workflowId) {
      setError(takeAction.unavailableReason || 'Choose a model first.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const reviewed = (await submitRequest('review', { ...inputs, note })).review as ComfyReview;
      setUnsupportedSettings(reviewed.unsupportedSettings ?? []);
      if (!fresh && reviewed.cachedJob) {
        if (autoAttach) {
          await attach(reviewed.cachedJob.id);
        } else {
          setJob(reviewed.cachedJob);
          setJobId(reviewed.cachedJob.id);
          localStorage.setItem(storage + ':job', reviewed.cachedJob.id);
        }
        return reviewed.cachedJob.id;
      }
      const result = await submitRequest('generate', {
        nodeId: node.id,
        workflowId,
        reference: reference || undefined,
        seed: workflow?.seed ? seed : undefined,
        fresh,
        note,
        reviewId: reviewed.reviewId,
      });
      setJob(result.job);
      setJobId(result.job.id);
      localStorage.setItem(storage + ':job', result.job.id);
      return result.job.id;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Generation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const showCachedJob = (cachedJob: ComfyJob) => {
    setJob(cachedJob);
    setJobId(cachedJob.id);
    localStorage.setItem(storage + ':job', cachedJob.id);
    setReview(undefined);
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

  const busy = submitting || saving || Boolean(jobId && !job) || ['preparing', 'waiting'].includes(job?.status ?? '');

  return {
    kind,
    takeAction,
    workflows,
    workflow,
    workflowId,
    jobId,
    job,
    elapsed,
    error,
    submitting,
    saving,
    busy,
    seed,
    setSeed,
    reference,
    setReference,
    keyframeReference,
    references,
    prompt,
    setPromptOverride,
    review,
    setReview,
    unsupportedSettings,
    /** Known from the chosen workflow, so it can be shown before anything is generated. */
    unsentInputs: kind === 'video' && workflow ? unsentShotInputs(workflow.bindings ?? {}, node) : [],
    reviewGeneration,
    start,
    startDirect,
    attach,
    cancelJob,
    showCachedJob,
  };
}
