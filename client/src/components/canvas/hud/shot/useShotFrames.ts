import { changes, directions, draftStore, type Notes } from './frameDrafts';
import type { ProjectJob } from '../../../activity/projectJobs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';
import type { StyleConflict, StyleConflictSource } from '../../../../../../server/src/domain/styleConflicts';
import { ApiError, apiFetch, decisionRequired } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { frameChoices } from '../../../writing/pipelineFlowModel';
import { parseImageModelId, useAiAction } from '../../../ai/useAiAction';

export type KeyframeEnd = 'start' | 'end';

type FrameState = 'fresh' | 'stale' | 'missing' | 'imported';

export interface KeyframesStatusResponse {
  approval: {
    status: 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';
    reasons: string[];
    /** How each approved frame stands on its own. */
    start?: FrameState;
    end?: FrameState;
  };
  takes: Record<string, 'fresh' | 'stale' | 'imported'>;
  composition: { start?: string; end?: string };
  /** The same of a newer approved camera, which the next frame is made with. */
  next?: { start?: string; end?: string };
  rehearsal: {
    kind: 'unrehearsed' | 'adopted' | 'update_available' | 'outdated';
    rehearsalId?: string;
  };
}

export type FrameRefinement = NonNullable<StoryboardFrame['refinement']>;

export interface FrameStyleConflict {
  startFrameId: string;
  endFrameId?: string;
  conflicts: StyleConflict[];
  source: StyleConflictSource;
}

interface Waiting {
  id?: string;
  which: KeyframeEnd;
  changeOf?: string;
  startedAt: number;
  total: number;
  model?: string;
  cancelled?: boolean;
  received?: () => void;
}
const pending = draftStore<Waiting[]>();
const failed = draftStore<(Waiting & { message: string })[]>();

export function useShotFrames({
  project,
  node,
  onUpdateProject,
  onApproved,
  onEndToggled,
}: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onApproved?: () => void;
  onEndToggled?: (endWanted: boolean) => void;
}) {
  const [status, setStatus] = useState<KeyframesStatusResponse>();
  const key = project.id + '/' + node.id + '/';
  const edits = { start: directions.useValue(key + 'start'), end: directions.useValue(key + 'end') };
  const [statusError, setStatusError] = useState('');
  const [importing, setImporting] = useState<Partial<Record<KeyframeEnd, boolean>>>({});
  const [selecting, setSelecting] = useState(false);
  const [togglingEndIntent, setTogglingEndIntent] = useState(false);
  const [approving, setApproving] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [localErrors, setLocalErrors] = useState<Partial<Record<KeyframeEnd, string>>>({});
  const [styleConflict, setStyleConflict] = useState<FrameStyleConflict | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const startKeyframeAction = useAiAction(project, 'keyframe.generate', onUpdateProject, {
    requireReference: Boolean((status?.next ?? status?.composition)?.start),
  });
  const endKeyframeAction = useAiAction(project, 'keyframe.generate', onUpdateProject, {
    requireReference: Boolean((status?.next ?? status?.composition)?.end),
  });

  const statusAbortRef = useRef<AbortController | null>(null);
  const fetchStatus = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/status`, {
        signal: controller.signal,
        errorToast: false,
      });
      const data = (await response.json()) as KeyframesStatusResponse;
      if (!controller.signal.aborted && mountedRef.current) {
        setStatus(data);
        setStatusError('');
      }
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setStatusError(err instanceof Error ? err.message : 'Could not load frame status.');
    }
  }, [project.id, node.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchStatus();
    }, 200);
    return () => {
      window.clearTimeout(timer);
      statusAbortRef.current?.abort();
    };
  }, [fetchStatus, project]);

  const keyframes = node.keyframes;
  const endWanted = keyframes?.endFrame === 'wanted';
  const { frames: startTakes, working: startWorkingTake } = frameChoices(node);
  const { frames: endTakes, working: endWorkingTake } = frameChoices(node, 'end');

  const pollKeyframeJob = useCallback(
    async (jobId: string, signal?: AbortSignal) => {
      // Several frames wait for each other at the provider, so this outlasts a slow model.
      for (let attempt = 0; attempt < 1500; attempt += 1) {
        if (signal?.aborted) return undefined;
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 300 : 1200));
        if (signal?.aborted) return undefined;
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/plan-jobs/${jobId}`, {
          errorToast: false,
          signal: signal ?? AbortSignal.timeout(15_000),
        });
        const data = await response.json().catch(() => ({}));
        if (data.job?.status === 'complete') return data;
        if (data.job?.status === 'failed' || data.job?.status === 'cancelled') {
          const fresh = await apiFetch(`/api/projects/${project.id}`, { errorToast: false, signal });
          return { ...data, project: await fresh.json() };
        }
      }
      throw new Error('Generation timed out.');
    },
    [project.id, node.id],
  );

  const settings = (which: KeyframeEnd) =>
    edits[which] ?? (which === 'start' ? startWorkingTake : endWorkingTake)?.refinement ?? {};
  const updateRefinement = (which: KeyframeEnd, patch: Partial<FrameRefinement>) =>
    directions.write(key + which, { ...settings(which), ...patch });

  const jobs = pending.useValue(key) ?? [];
  const failures = failed.useValue(key) ?? [];
  const generating = { start: jobs.some(j => j.which === 'start'), end: jobs.some(j => j.which === 'end') };
  const updateJobs = (fn: (list: Waiting[]) => Waiting[]) => pending.write(key, fn(pending.read(key) ?? []));
  const cancel = async (job: Waiting) => {
    job.cancelled = true;
    if (job.id) await apiFetch(`/api/projects/${project.id}/jobs/${job.id}/cancel`, { method: 'POST' });
  };

  async function follow(job: Waiting, start?: () => Promise<string>) {
    updateJobs(list => [...list, job]);
    try {
      if (start) job.id = await start();
      if (!job.id) throw new Error('The frame job could not be started.');
      if (job.cancelled) await cancel(job);
      const final = await pollKeyframeJob(job.id);
      if (final?.project) onUpdateProject(final.project);
      if (final?.job?.status === 'failed') throw new Error(final.job.error || 'The frame was not made.');
      if (final?.job?.status === 'complete') {
        job.received?.();
        if (final.job.stale) toast.warning('The shot changed while this frame was drawn. It is kept in history but not picked.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The frame was not made.';
      failed.write(key, [...failed.read(key) ?? [], { ...job, message }]);
      if (mountedRef.current && !job.changeOf) setLocalErrors(prev => ({ ...prev, [job.which]: message }));
    } finally {
      updateJobs(list => list.filter(item => item !== job));
      if (mountedRef.current) void fetchStatus();
    }
  }

  const resume = useRef(follow);
  resume.current = follow;
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/jobs`, { signal: controller.signal, errorToast: false })
      .then(res => res.json()).then(({ jobs }: { jobs: ProjectJob[] }) => {
        if (controller.signal.aborted) return;
        const running = jobs.filter(j => j.registry === 'plan' && j.nodeId === node.id && j.kind === 'keyframe' && j.status === 'waiting');
        for (const j of running) {
          if (pending.read(key)?.some(item => item.id === j.id || !item.id)) continue;
          void resume.current({ id: j.id, which: j.which ?? 'start', changeOf: j.changeOf, model: j.modelId,
            startedAt: j.startedAt, total: running.filter(other => other.which === j.which && other.changeOf === j.changeOf).length });
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [key, node.id, project.id]);

  const handleToggleEndIntent = async () => {
    setTogglingEndIntent(true);
    try {
      const nextIntent = endWanted ? 'none' : 'wanted';
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/end-intent`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endFrame: nextIntent }),
      });
      const result = await response.json().catch(() => ({}));
      onEndToggled?.(nextIntent === 'wanted');
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update end frame setting.');
    } finally {
      if (mountedRef.current) setTogglingEndIntent(false);
    }
  };

  const changeAction = useAiAction(project, 'keyframe.generate', onUpdateProject, { requireReference: true });
  const handleGenerate = async (which: KeyframeEnd, count = 1, change?: { frameId: string; draft: Notes; marked?: string }) => {
    const action = change ? changeAction : which === 'end' ? endKeyframeAction : startKeyframeAction;
    const parsed = parseImageModelId(action.model?.id);
    if (!action.ready || !parsed) {
      toast.error(action.unavailableReason || 'Choose a model first.');
      return;
    }
    if (!change && which === 'end' && !(status?.next ?? status?.composition)?.end) return;
    const sent = settings(which);
    const received = () => change ? changes.received(change.frameId, change.draft) : directions.received(key + which, sent);
    const body = change ? {
      frameId: change.frameId, direction: change.draft.direction, marked: change.marked,
      notes: change.draft.notes.filter(note => note.text.trim()),
    } : { refinement: sent };
    const url = `/api/projects/${project.id}/nodes/${node.id}/keyframes${change ? '/change' : ''}`;
    failed.write(key, (failed.read(key) ?? []).filter(j => j.which !== which || j.changeOf !== change?.frameId));
    setLocalErrors(prev => ({ ...prev, [which]: undefined }));
    await Promise.all(Array.from({ length: count }, () => follow({
      which, changeOf: change?.frameId, startedAt: Date.now(), model: action.model?.label, total: count, received,
    }, async () => {
      const response = await apiFetch(url, {
        method: 'POST', errorToast: false, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...parsed, which, ...body, style: 'cinematic_frame', requestId: crypto.randomUUID() }),
      });
      return (await response.json()).job.id;
    })));
  };

  /** False when the picture was not kept. */
  const handleImport = async (which: KeyframeEnd, file: File): Promise<boolean> => {
    if (file.size > 12 * 1024 * 1024) {
      const msg = 'Frame image must be under 12 MB.';
      setLocalErrors((prev) => ({ ...prev, [which]: msg }));
      toast.error(msg);
      return false;
    }
    setImporting((prev) => ({ ...prev, [which]: true }));
    setLocalErrors((prev) => ({ ...prev, [which]: undefined }));
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/import`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64, which }),
      });
      const result = await response.json().catch(() => ({}));
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not import ${which} frame.`;
      if (mountedRef.current) setLocalErrors((prev) => ({ ...prev, [which]: message }));
      toast.error(message);
      return false;
    } finally {
      if (mountedRef.current) setImporting((prev) => ({ ...prev, [which]: false }));
    }
  };

  const handleSelectTake = async (which: KeyframeEnd, frameId: string) => {
    setSelecting(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/select`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ which, frameId }),
      });
      const result = await response.json().catch(() => ({}));
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not select frame.');
    } finally {
      if (mountedRef.current) setSelecting(false);
    }
  };

  const handleApproval = async (approved: boolean, acknowledged?: { startFrameId: string; endFrameId?: string }) => {
    const startFrameId = acknowledged?.startFrameId ?? startWorkingTake?.id;
    const endFrameId = acknowledged ? acknowledged.endFrameId : endWanted ? endWorkingTake?.id : undefined;

    if (approved && !startFrameId) {
      toast.error('Generate or import a start frame before approving.');
      return;
    }

    setApproving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframe-approval`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          approved
            ? {
                startFrameId,
                ...(endFrameId ? { endFrameId } : {}),
                approved: true,
                ...(acknowledged ? { acknowledgeStyleConflict: true } : {}),
              }
            : {
                startFrameId: keyframes?.approval?.startFrameId ?? startFrameId ?? '',
                approved: false,
              },
        ),
      });
      const result = await response.json().catch(() => ({}));
      if (approved) onApproved?.();
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      const conflicts = decisionRequired<StyleConflict>(err);
      if (conflicts) {
        const { source } = (err as ApiError).body as { source: StyleConflictSource };
        setStyleConflict({ startFrameId: startFrameId!, endFrameId, conflicts, source });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Could not update frame approval.');
    } finally {
      if (mountedRef.current) setApproving(false);
    }
  };

  const handleKeep = async (): Promise<boolean> => {
    setKeeping(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframe-approval/keep`, {
        method: 'POST',
        errorToast: false,
      });
      const result = await response.json().catch(() => ({}));
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not keep frame.');
      return false;
    } finally {
      if (mountedRef.current) setKeeping(false);
    }
  };

  return {
    status,
    statusError,
    fetchStatus,
    keyframes,
    endWanted,
    startTakes,
    endTakes,
    startWorkingTake,
    endWorkingTake,
    generating, jobs, failures, changeAction, cancel,
    importing,
    selecting,
    togglingEndIntent,
    approving,
    keeping,
    localErrors,
    styleConflict,
    setStyleConflict,
    startKeyframeAction,
    endKeyframeAction,
    settings,
    updateRefinement,
    handleToggleEndIntent,
    handleGenerate,
    handleImport,
    handleSelectTake,
    handleApproval,
    handleKeep,
  };
}
