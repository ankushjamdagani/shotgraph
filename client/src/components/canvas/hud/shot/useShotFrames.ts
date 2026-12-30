import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';
import type { StyleConflict, StyleConflictSource } from '../../../../../../server/src/domain/styleConflicts';
import { ApiError, apiFetch, decisionRequired } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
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

type Words = Record<string, FrameRefinement>;
/** What was written for frames that are not made yet, by shot. Outside the component: a frame may be done while another shot is open. */
const unsentWords = new Map<string, Words>();
const noWords: Words = {};
const listeners = new Set<() => void>();
const onWords = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function changeWords(shotId: string, change: (words: Words) => Words) {
  unsentWords.set(shotId, change(unsentWords.get(shotId) ?? noWords));
  listeners.forEach((listener) => listener());
}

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
  const edits = useSyncExternalStore(onWords, () => unsentWords.get(node.id) ?? noWords);
  const [statusError, setStatusError] = useState('');
  const [generating, setGenerating] = useState<Partial<Record<KeyframeEnd, boolean>>>({});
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

  const editKey = (which: KeyframeEnd, take?: StoryboardFrame) => which + ':' + (take?.id ?? 'new');
  const settings = (which: KeyframeEnd, take?: StoryboardFrame) => edits[editKey(which, take)] ?? take?.refinement ?? {};
  const updateRefinement = (which: KeyframeEnd, take: StoryboardFrame | undefined, patch: Partial<FrameRefinement>) => {
    const current = settings(which, take);
    changeWords(node.id, (old) => ({ ...old, [editKey(which, take)]: { ...current, ...patch } }));
  };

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
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not load frame status.');
      }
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
  const takes = keyframes?.takes ?? [];
  const endWanted = keyframes?.endFrame === 'wanted';
  const startTakes = takes.filter((t) => (t.which ?? 'start') === 'start');
  const endTakes = takes.filter((t) => t.which === 'end');
  const startWorkingTake = startTakes.find((t) => t.id === keyframes?.selection?.startFrameId) ?? startTakes.at(-1);
  const endWorkingTake = endTakes.find((t) => t.id === keyframes?.selection?.endFrameId) ?? endTakes.at(-1);

  const pollKeyframeJob = useCallback(
    async (jobId: string, signal?: AbortSignal) => {
      for (let attempt = 0; attempt < 240; attempt += 1) {
        if (signal?.aborted) return undefined;
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 300 : 1200));
        if (signal?.aborted) return undefined;
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/plan-jobs/${jobId}`, {
          errorToast: false,
          signal: signal ?? AbortSignal.timeout(15_000),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Could not check frame generation.');
        if (data.job?.status === 'complete') return data;
        if (data.job?.status === 'failed' || data.job?.status === 'cancelled') {
          const fresh = await apiFetch(`/api/projects/${project.id}`, { errorToast: false, signal });
          return { ...data, project: fresh.ok ? await fresh.json() : undefined };
        }
      }
      throw new Error('Generation timed out.');
    },
    [project.id, node.id],
  );

  const activePollRef = useRef<Set<string>>(new Set());
  const applyJobResult = useCallback(
    async (which: KeyframeEnd, final: { project?: FilmProject; stale?: boolean; job?: { status?: string; error?: string; stale?: boolean } }) => {
      if (final.project) onUpdateProject(final.project);
      if (!mountedRef.current) return;
      if (final.job?.status === 'failed') {
        const message = final.job.error || `Could not generate ${which} frame.`;
        setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
      } else if (final.stale || final.job?.stale) {
        toast.warning('The shot changed while this frame was drawn. It is kept in history but not picked.');
      }
      await fetchStatus();
    },
    [fetchStatus, onUpdateProject],
  );

  // Resume any running keyframe job for this shot on mount.
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/jobs`, { signal: controller.signal, errorToast: false })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const data = await res.json().catch(() => ({}));
        const running = (data.jobs ?? []).find(
          (j: { registry?: string; nodeId?: string; kind?: string; status?: string; jobId?: string; which?: KeyframeEnd }) =>
            j.registry === 'plan' && j.nodeId === node.id && j.kind === 'keyframe' && j.status === 'waiting',
        );
        if (!running?.jobId || activePollRef.current.has(running.jobId)) return;
        activePollRef.current.add(running.jobId);
        const which: KeyframeEnd = running.which ?? 'start';
        setGenerating((prev) => ({ ...prev, [which]: true }));
        try {
          const final = await pollKeyframeJob(running.jobId, controller.signal);
          if (final && !controller.signal.aborted) await applyJobResult(which, final);
        } catch (err) {
          if (!controller.signal.aborted && mountedRef.current) {
            const msg = err instanceof Error ? err.message : 'Could not check frame generation.';
            setLocalErrors((prev) => ({ ...prev, [which]: msg }));
          }
        } finally {
          activePollRef.current.delete(running.jobId);
          if (mountedRef.current) setGenerating((prev) => ({ ...prev, [which]: false }));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project.id, node.id, pollKeyframeJob, applyJobResult]);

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
      if (!response.ok) throw new Error(result.error || 'Could not update end frame setting.');
      onEndToggled?.(nextIntent === 'wanted');
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update end frame setting.');
    } finally {
      if (mountedRef.current) setTogglingEndIntent(false);
    }
  };

  const handleGenerate = async (which: KeyframeEnd) => {
    const workingTake = which === 'start' ? startWorkingTake : endWorkingTake;
    const action = which === 'end' ? endKeyframeAction : startKeyframeAction;
    if (!action.ready) {
      toast.error(action.unavailableReason || 'Choose a model first.');
      return;
    }
    const parsed = parseImageModelId(action.model?.id);
    if (!parsed) return;
    if (which === 'end' && !(status?.next ?? status?.composition)?.end) return;

    const sent = settings(which, workingTake);
    setGenerating((prev) => ({ ...prev, [which]: true }));
    setLocalErrors((prev) => ({ ...prev, [which]: undefined }));
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          which,
          refinement: sent,
          providerId: parsed.providerId,
          modelId: parsed.modelId,
          workflowId: parsed.workflowId,
          style: 'cinematic_frame',
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result.error || `Could not generate ${which} frame.`;
        if (mountedRef.current) setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
        return;
      }
      if (result.job?.id) activePollRef.current.add(result.job.id);
      try {
        const final = result.job?.id ? await pollKeyframeJob(result.job.id) : result;
        if (final?.job?.status === 'complete') changeWords(node.id, ({ [editKey(which, workingTake)]: now, ...rest }) =>
          // The new frame carries these words now. What was typed meanwhile goes on with it.
          now && now !== sent && final.job.frameId ? { ...rest, [`${which}:${final.job.frameId}`]: now } : rest);
        await applyJobResult(which, final);
      } finally {
        if (result.job?.id) activePollRef.current.delete(result.job.id);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not generate ${which} frame.`;
      if (mountedRef.current) setLocalErrors((prev) => ({ ...prev, [which]: message }));
      toast.error(message);
    } finally {
      if (mountedRef.current) setGenerating((prev) => ({ ...prev, [which]: false }));
    }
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
      if (!response.ok) {
        const message = result.error || `Could not import ${which} frame.`;
        if (mountedRef.current) setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
        return false;
      }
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
      if (!response.ok) throw new Error(result.error || 'Could not select frame.');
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
      if (!response.ok) throw new Error(result.error || 'Could not update frame approval.');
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
      if (!response.ok) throw new Error(result.error || 'Could not keep frame.');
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
    generating,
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
