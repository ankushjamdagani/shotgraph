import { useCallback, useEffect, useRef, useState } from 'react';
import { unsentShotInputs } from '../../../../../../server/src/domain/takeInputs';
import { ApiError, apiFetch, apiJson } from '../../../../services/api';
import { saveOpenEdits } from '../../../../services/switchVariant';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { parseVideoWorkflowId, useAiAction } from '../../../ai/useAiAction';
import { draftStore } from '../../../canvas/hud/shot/frameDrafts';
import type { ComfyReview, ComfyWorkflow } from '../../../canvas/hud/shot/useTakeGeneration';
import { classifyShotJobs, mergeJobs, type ShotVideoAsked, type ShotVideoJob, type ShotVideoNoteInput, type TakeJobFailure } from './takeJobs';

const shotFailures = draftStore<TakeJobFailure[]>();
/** A press whose jobs are not known yet. Outside React: the room may be left and opened again meanwhile. */
const presses = draftStore<{ since: number; after?: string; count: number }>();
/** What each press of this page asked for, which the jobs themselves do not say. */
const groups = new Map<string, { total: number; seed?: number; reference?: string }>();
const arrivedGroups = new Set<string>();

function addFailure(key: string, failure: TakeJobFailure) {
  const known = shotFailures.read(key) ?? [];
  if (failure.jobId && known.some(({ jobId }) => jobId === failure.jobId)) return;
  shotFailures.write(key, [...known, failure]);
}
const failureOf = (job: ShotVideoJob): TakeJobFailure => {
  const { total = 1, seed, reference } = groups.get(job.group ?? '') ?? {};
  return { jobId: job.id, total, message: job.error || 'The model gave no reason.', asked: { ...job.asked, seed, reference } };
};

export interface MakeTakeInput {
  count: number;
  note?: string;
  notes?: ShotVideoNoteInput[];
  leaveOut?: string;
  after?: string;
  seed?: number;
  reference?: string;
}

/**
 * Manages take generation in the shot room: 1, 2 or 4 takes in one group, resuming across reloads via
 * `GET .../nodes/:nodeId/jobs`, serialized attach, and failure/lost classification.
 */
export function useTakeJobs({
  project,
  node,
  onUpdateProject,
  onArrived,
}: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  onArrived?: (takeId: string, job: ShotVideoJob, isFirstOfGroup: boolean) => void;
}) {
  const key = `${project.id}/${node.id}`;
  const takeAction = useAiAction(project, 'take.generate', onUpdateProject);
  const workflowId = parseVideoWorkflowId(takeAction.model?.id) ?? '';
  const [workflows, setWorkflows] = useState<ComfyWorkflow[]>([]);
  const [jobs, setJobs] = useState<ShotVideoJob[]>([]);
  /** The list of the server was read once. Before that nobody knows what is on its way. */
  const [known, setKnown] = useState(false);
  const [notSaved, setNotSaved] = useState<ReadonlySet<string>>(new Set());
  const press = presses.useValue(key);
  const [error, setError] = useState('');
  const [seed, setSeed] = useState<number>();
  const failures = shotFailures.useValue(key) ?? [];

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const onUpdateRef = useRef(onUpdateProject);
  onUpdateRef.current = onUpdateProject;
  const onArrivedRef = useRef(onArrived);
  onArrivedRef.current = onArrived;
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const attachChainRef = useRef<Promise<void>>(Promise.resolve());
  const attachingIdsRef = useRef(new Set<string>());

  const approvedStart = node.keyframes?.approval?.startFrameId;
  const storedFrame = node.keyframes?.takes?.find((t) => t.id === approvedStart)?.mediaUrl ?? node.artifacts.metadata?.referenceUrl;
  const keyframeReference = typeof storedFrame === 'string' && storedFrame.startsWith('assets/') && /\.(png|jpe?g|webp)$/i.test(storedFrame) ? storedFrame : '';
  const [overrideReference, setReference] = useState<string>();
  useEffect(() => setReference(undefined), [keyframeReference]);
  const reference = overrideReference ?? keyframeReference;

  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ workflows: ComfyWorkflow[] }>(`/api/projects/${project.id}/comfy/workflows`, { signal: controller.signal, errorToast: false })
      .then((data) => {
        if (!controller.signal.aborted) setWorkflows((data.workflows ?? []).filter((w) => w?.kind === 'video'));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load video workflows.');
      });
    return () => controller.abort();
  }, [project.id]);

  const attachJob = useCallback((job: ShotVideoJob) => {
    if (attachingIdsRef.current.has(job.id)) return attachChainRef.current;
    attachingIdsRef.current.add(job.id);
    attachChainRef.current = attachChainRef.current.then(async () => {
      if (mountedRef.current) {
        setError('');
        setNotSaved((now) => new Set([...now].filter((id) => id !== job.id)));
      }
      try {
        const res = await apiFetch(`/api/projects/${project.id}/shot-video/comfyui/jobs/${job.id}/attach`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false,
        });
        const result = await res.json();
        onUpdateRef.current(result.project);
        const takeId = result.node?.id ?? `node_comfy_${job.id}`;
        const groupKey = job.group ?? job.id;
        const isFirst = !arrivedGroups.has(groupKey);
        arrivedGroups.add(groupKey);
        if (mountedRef.current) {
          setJobs((prev) => prev.filter((item) => item.id !== job.id));
        }
        onArrivedRef.current?.(takeId, job, isFirst);
      } catch (failure) {
        if (mountedRef.current) {
          setNotSaved((now) => new Set([...now, job.id]));
          setError(failure instanceof Error ? failure.message : 'The take could not be saved.');
        }
      } finally {
        attachingIdsRef.current.delete(job.id);
      }
    });
    return attachChainRef.current;
  }, [project.id]);

  /** One without a group was asked for elsewhere (all takes of a scene, the node canvas) and is saved there. */
  const settle = useCallback((list: readonly ShotVideoJob[]) => {
    for (const job of list) {
      if (!job.group) continue;
      if (job.status === 'failed') addFailure(key, failureOf(job));
      else if (job.status === 'complete' && !job.saved) void attachJob(job);
    }
    return list.filter((job) => job.status !== 'failed' && (job.group || job.status !== 'complete'));
  }, [key, attachJob]);

  const fetchJobs = useCallback(async (signal?: AbortSignal) => {
    const knownWhenAsked = new Set(jobsRef.current.map((job) => job.id));
    try {
      const data = await apiJson<{ jobs: ShotVideoJob[] }>(
        `/api/projects/${project.id}/shot-video/comfyui/nodes/${node.id}/jobs`,
        { signal, errorToast: false },
      );
      if (signal?.aborted || !mountedRef.current) return undefined;
      const open = settle(data.jobs ?? []);
      setJobs((now) => mergeJobs(now, open, knownWhenAsked));
      setKnown(true);
      return data.jobs ?? [];
    } catch {
      // What is known stays.
      return undefined;
    }
  }, [project.id, node.id, settle]);

  useEffect(() => {
    if (known) return;
    const timer = window.setInterval(() => void fetchJobs(), 4000);
    return () => window.clearInterval(timer);
  }, [known, fetchJobs]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchJobs(controller.signal);
    return () => controller.abort();
  }, [fetchJobs, project.revision]);

  const classified = classifyShotJobs(jobs, failures, notSaved);
  const running = classified.waiting.filter((job) => job.status !== 'complete');
  const waitingKey = running.map((j) => j.id).join(',');
  const waitingIdsRef = useRef<string[]>([]);
  waitingIdsRef.current = running.map((j) => j.id);

  useEffect(() => {
    if (!waitingKey) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const poll = async () => {
      try {
        const waitingIds = waitingIdsRef.current;
        const updated = await Promise.all(waitingIds.map(async (id) => {
          const data = await apiJson<{ job: ShotVideoJob }>(`/api/projects/${project.id}/shot-video/comfyui/jobs/${id}`, {
            signal: controller.signal, errorToast: false,
          });
          return data.job;
        }));
        if (controller.signal.aborted || !mountedRef.current) return;
        const open = new Map(settle(updated).map((job) => [job.id, job]));
        const asked = new Set(waitingIds);
        setJobs((prev) => prev.flatMap((job) => asked.has(job.id) ? open.get(job.id) ?? [] : job));
        if (updated.some((j) => j.status === 'preparing' || j.status === 'waiting' || (j.status === 'submitting' && !j.error))) {
          timer = window.setTimeout(() => void poll(), 2000);
        }
      } catch {
        if (!controller.signal.aborted && mountedRef.current) {
          timer = window.setTimeout(() => void poll(), 4000);
        }
      }
    };
    timer = window.setTimeout(() => void poll(), 2000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [waitingKey, project.id, settle]);

  /** Starts them one after the other. Undefined when nothing was tried. */
  const start = async (count: number, asked: TakeJobFailure['asked'], allowed: () => boolean, settled: () => void): Promise<string[] | undefined> => {
    if (presses.read(key) || !known || classified.waiting.length > 0 || !allowed()) return undefined;
    if (!takeAction.ready || !workflowId) {
      setError(takeAction.unavailableReason || 'Choose a model first.');
      return undefined;
    }
    // From here on the button is off, in every room that shows this shot, until the jobs are known.
    presses.write(key, { since: Date.now(), after: asked.after, count });
    setError('');
    const ids: string[] = [];
    const group = crypto.randomUUID();
    const takesSeed = Boolean(workflows.find((item) => item.id === workflowId)?.seed);
    const from = asked.reference ?? (reference || undefined);
    const words: ShotVideoAsked = { note: asked.note, notes: asked.notes, leaveOut: asked.leaveOut, after: asked.after };
    // Only one of them can have the seed somebody chose. The others would be the same take again.
    const bodyOf = (index: number) => ({ nodeId: node.id, modelId: workflowId, reference: from, seed: takesSeed && index === 0 ? asked.seed : undefined, ...words });
    const post = <T,>(action: 'review' | 'generate', body: object) => apiJson<T>(`/api/projects/${project.id}/shot-video/comfyui/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, body: JSON.stringify(body),
    });
    try {
      if (!(await saveOpenEdits(project.id))) {
        toast.error('Your words could not be saved, so no take was made.');
        return undefined;
      }
      settled();
      groups.set(group, { total: count, seed: asked.seed, reference: asked.reference });
      let reviewId = '';
      for (let index = 0; index < count; index += 1) {
        const body = bodyOf(index);
        const failed = (failure: unknown, unclear = false) => addFailure(key, {
          total: count, unclear, message: failure instanceof Error ? failure.message : 'The model gave no reason.',
          asked: { ...words, seed: body.seed, reference: asked.reference },
        });
        try {
          if (index === 0 || (index === 1 && bodyOf(0).seed !== undefined)) {
            reviewId = (await post<{ review: ComfyReview }>('review', body)).review.reviewId ?? '';
          }
        } catch (failure) {
          // Without it nothing can be sent, this one and the rest.
          for (let rest = index; rest < count; rest += 1) failed(failure);
          break;
        }
        try {
          const { job } = await post<{ job: ShotVideoJob }>('generate', { ...body, fresh: true, reviewId, group });
          ids.push(job.id);
          if (job.status === 'failed') addFailure(key, { ...failureOf(job), asked: { ...words, seed: body.seed, reference: asked.reference } });
          else if (mountedRef.current) setJobs((now) => now.some(({ id }) => id === job.id) ? now : [...now, job]);
        } catch (failure) {
          // Only an answer of the server itself says that nothing was started.
          const refused = failure instanceof ApiError && failure.hasJsonBody;
          if (refused) { failed(failure); continue; }
          // It may be on the list of jobs, which then says how it went.
          const there = (await fetchJobs())?.filter((job) => job.group === group && !ids.includes(job.id)) ?? [];
          if (there.length) ids.push(...there.map(({ id }) => id));
          else failed(failure, true);
          // The server is not there: the rest was never sent.
          for (let rest = index + 1; rest < count; rest += 1) failed(failure);
          break;
        }
      }
      return ids;
    } finally {
      presses.write(key);
      void fetchJobs();
    }
  };

  const makeTakes = ({ count, ...asked }: MakeTakeInput) =>
    start(count, asked, () => !classified.owed, () => shotFailures.write(key));
  /** Makes what was refused once more, with the words it was asked with. */
  const retryFailed = () => {
    const list = classified.failed;
    return list.length ? start(list.length, list[0].asked, () => true, () => shotFailures.write(key)) : Promise.resolve(undefined);
  };
  /** Somebody looked at the queue: those that may have been lost are not there. What was refused keeps its own way. */
  const remakeLost = () => {
    const list = classified.lost;
    return list.length ? start(list.length, list[0].asked, () => classified.unsaved.length === 0, () => {
      shotFailures.write(key, (shotFailures.read(key) ?? []).filter(({ unclear }) => !unclear));
      const gone = new Set(list.map(({ jobId }) => jobId));
      setJobs((now) => now.filter(({ id }) => !gone.has(id)));
    }) : Promise.resolve(undefined);
  };

  const attachAll = async () => {
    for (const job of classified.unsaved) {
      await attachJob(job);
    }
  };

  const cancelAll = async () => {
    for (const job of running) {
      if (job.status === 'waiting') {
        await apiFetch(`/api/projects/${project.id}/jobs/${job.id}/cancel`, { method: 'POST', errorToast: false }).catch(() => undefined);
        if (mountedRef.current) {
          setJobs((prev) => prev.map((item) => (item.id === job.id ? { ...item, cancellationRequested: true } : item)));
        }
      }
    }
  };

  const workflow = workflows.find((item) => item.id === workflowId);
  const references = Object.values(project.assets ?? {}).flatMap((asset) =>
    asset.variants
      .filter((v) => v.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(v.media.mediaUrl))
      .map((v) => ({ id: `${asset.id}:${v.id}`, label: `${asset.name} (${v.label})`, url: v.media!.mediaUrl })),
  );

  return {
    takeAction,
    workflow,
    workflowId,
    workflows,
    jobs,
    waiting: classified.waiting,
    lost: classified.lost,
    unsaved: classified.unsaved,
    failures: classified.failed,
    owed: classified.owed,
    /** A press whose jobs are not known yet. */
    press,
    busy: Boolean(press) || !known || classified.waiting.length > 0,
    error,
    seed,
    setSeed,
    reference,
    setReference,
    keyframeReference,
    references,
    unsentInputs: workflow ? unsentShotInputs(workflow.bindings ?? {}, node) : [],
    makeTakes,
    retryFailed,
    remakeLost,
    attachAll,
    cancelAll,
  };
}
