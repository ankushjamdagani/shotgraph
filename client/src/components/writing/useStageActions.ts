import { approvedCameraOf } from '../../../../server/src/domain/shotCameras';
import { shotInPrevis } from '../../../../server/src/domain/activeChoices';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import type { ShotPlan } from '../../../../server/src/domain/storyboard';
import type { StyleConflict } from '../../../../server/src/domain/styleConflicts';
import { lineLengthSec } from '../../../../server/src/domain/beatTiming';
import { ApiError, apiFetch, apiJson, decisionRequired, latestProject } from '../../services/api';
import { projectSaveState } from '../../services/projectSaveState';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';
import { parseImageModelId, parseVideoWorkflowId, textModelEngine, useAiAction } from '../ai/useAiAction';
import { normalizePlanPayload } from '../canvas/hud/shotList/mergePlans';
import type { FilmStageHandle } from './FilmStage';
import { workingFrame, type PipelineFlowModel, type SceneFlowEntry, type SceneShotEntry } from './pipelineFlowModel';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../services/rehearsalApproval';
import { captureMoveClips } from '../../services/moveClips';
import { projectShowTransform } from '../../utils/three/previsRenderConfigFor';
import { startCameras } from '../../services/missingSets';
import { sceneJobs, setsToMake } from './sceneJobs';
import { sceneGap, hasShots, type GapTarget, type SceneStep } from './sceneSteps';

type Batch = 'plan' | 'cameras' | 'frames' | 'takes';

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const reasonOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Everything the film stage can do to a scene or a shot without opening it. */
export function useStageActions({ project, latest, flowModel, stage, onUpdateProject, onFlush, onOpenShot, onEdit }: {
  project: FilmProject;
  latest: RefObject<FilmProject>;
  flowModel: PipelineFlowModel;
  stage: RefObject<FilmStageHandle | null>;
  onUpdateProject: (project: FilmProject) => void;
  onFlush: () => Promise<boolean>;
  /** Opens a shot where its frames and takes are made. */
  onOpenShot: (scene: SceneFlowEntry, planId: string) => void;
  onEdit: () => void;
}) {
  const pictures = useAiAction(project, 'keyframe.generate', onUpdateProject, {
    requireReference: flowModel.scenes.some((scene) => scene.approvedPrevisCount > 0),
  });
  const videos = useAiAction(project, 'take.generate', onUpdateProject);
  const sets = useAiAction(project, 'place.plan', onUpdateProject);
  const planning = useAiAction(project, 'shotList.breakdown', onUpdateProject);
  /** Scenes whose work was asked for, until the page hears about it. */
  const [busy, setBusy] = useState<ReadonlyMap<number, Batch>>(new Map());
  const [planError, setPlanError] = useState<string>();
  /** Where to go as soon as the page has it. */
  const next = useRef<{ scene: string; planId?: string } | null>(null);

  useEffect(() => {
    const target = next.current;
    const scene = target && flowModel.scenes.find((entry) => entry.scriptScene.id === target.scene);
    if (!target || !scene) return;
    const there = target.planId
      ? scene.shots.some((shot) => shot.plan?.id === target.planId)
      : hasShots(scene);
    if (!there) return;
    next.current = null;
    // The stage first has to measure itself with the new scene or shot on it.
    requestAnimationFrame(() => requestAnimationFrame(() => stage.current?.showShot(scene.index, target.planId)));
  });

  const during = async (kind: Batch, scenes: readonly SceneFlowEntry[], work: () => Promise<void>) => {
    const ids = scenes.map((scene) => scene.index);
    setBusy((prev) => new Map([...prev, ...ids.map((id) => [id, kind] as const)]));
    try {
      await work();
    } finally {
      setBusy((prev) => new Map([...prev].filter(([id]) => !ids.includes(id))));
    }
  };

  /** Saves of shot lists, one after another: each changes the list the one before it left. */
  const planSaves = useRef<Promise<unknown>>(Promise.resolve());
  const savePlans = (scene: SceneFlowEntry, change: (plans: ShotPlan[]) => ShotPlan[]): Promise<boolean> => {
    const save = async () => {
      const url = `/api/projects/${latest.current.id}`;
      let current = latest.current;
      // The page may not have drawn the last save yet.
      if (saved.current?.id === current.id && (saved.current.revision ?? 0) > (current.revision ?? 0)) current = saved.current;
      for (let attempt = 0; ; attempt += 1) {
        const node = scene.sceneNode && current.nodes[scene.sceneNode.id];
        if (!node) return false;
        const rebases = attempt < 3 && projectSaveState(current.id).canRebase();
        try {
          const result = await apiJson<{ project: FilmProject }>(`${url}/nodes/${node.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            rebases,
            prepare: () => {
              // A save queued before this one, such as a cast change, may have changed the list since.
              const newest = latestProject(current.id);
              const now = newest && (newest.revision ?? 0) >= (current.revision ?? 0) ? newest : current;
              return {
                revision: now.revision ?? 0,
                body: JSON.stringify({ shotList: change(now.nodes[node.id]?.shotList ?? []).map(normalizePlanPayload) }),
              };
            },
          });
          saved.current = result.project;
          onUpdateProject(result.project);
          return true;
        } catch (error) {
          // The request already said why.
          if (!rebases || !(error instanceof ApiError) || error.status !== 409) return false;
          // Background work saved something first. Make the same change to what is there now.
          try {
            current = await apiJson<FilmProject>(url);
          } catch {
            return false;
          }
          onUpdateProject(current);
        }
      }
    };
    const result = planSaves.current.then(save);
    planSaves.current = result;
    return result;
  };
  const saved = useRef<FilmProject | null>(null);

  /** Adds a shot for these script lines, after the shot that covers the line before them. Without any, at the end. */
  const addShot = async (scene: SceneFlowEntry, beats: readonly ScriptBeat[] = []) => {
    if (!(await onFlush())) return;
    const order = (scene.scriptScene.elements ?? []).map((beat) => beat.id);
    const from = beats.length ? order.indexOf(beats[0].id) : order.length;
    const spoken = beats.reduce((sum, beat) => sum + (beat.kind === 'dialogue' ? lineLengthSec(beat) + 0.35 : 1), 0);
    const plan: ShotPlan = {
      id: crypto.randomUUID(),
      label: 'Shot',
      action: '',
      shotType: 'MS',
      notes: '',
      duration: Math.max(beats.length ? 2 : 3.5, Math.ceil(spoken * 2) / 2),
      ...(beats.length ? { beatIds: beats.map((beat) => beat.id) } : {}),
    };
    const added = await savePlans(scene, (plans) => {
      const after = beats.length
        ? plans
            .map((item) => Boolean(item.beatIds?.some((id) => order.indexOf(id) >= 0 && order.indexOf(id) < from)))
            .lastIndexOf(true) + 1
        : plans.length;
      return [...plans.slice(0, after), plan, ...plans.slice(after)];
    });
    if (added) next.current = { scene: scene.scriptScene.id, planId: plan.id };
  };

  const describe = (scene: SceneFlowEntry, planId: string, action: string) =>
    savePlans(scene, (plans) => plans.map((plan) => (plan.id === planId ? { ...plan, action } : plan)));

  /** Drafts shots for every given scene that has none, and goes to the first of them. */
  const planShots = async (scenes: readonly SceneFlowEntry[]) => {
    const empty = scenes.filter((scene) => scene.shots.length === 0 && scene.sceneNode);
    setPlanError(undefined);
    if (!empty.length || !(await onFlush())) return;
    const engine = textModelEngine(planning.model?.id);
    if (!planning.ready || !engine) {
      const reason = planning.unavailableReason || 'Choose a text model to plan the shots.';
      setPlanError(reason);
      if (flowModel.scenes.some(hasShots)) toast.error(reason);
      return;
    }
    await during('plan', empty, async () => {
      try {
        await apiJson(`/api/projects/${project.id}/shot-plan-batch`, {
          ...post({ nodeIds: empty.map((scene) => scene.sceneNode!.id), modelEngine: engine, modelName: planning.model?.modelName }),
          errorToast: false,
        });
        if (!scenes.some(hasShots)) next.current = { scene: empty[0].scriptScene.id };
      } catch (error) {
        const reason = reasonOf(error, 'Could not plan the shots.');
        setPlanError(reason);
        if (flowModel.scenes.some(hasShots)) toast.error(reason);
      }
    });
  };

  /** Sets up a camera for each of the scene's shots that has none, and first makes the 3D sets they need. */
  const setUpCameras = async (scene: SceneFlowEntry, planIds?: readonly string[]) => {
    if (!scene.sceneNode || !(await onFlush())) return;
    const wanted = planIds ?? sceneJobs(scene).find((job) => job.kind === 'set-up-cameras')?.planIds ?? [];
    if (!wanted.length) return;
    await during('cameras', [scene], async () => {
      try {
        // A single shot is tried again by a button that says nothing about sets, so there it asks.
        const agreed = planIds ? [] : setsToMake(scene.shots, wanted).map(({ locationId }) => locationId);
        await startCameras(project.id, scene.sceneNode!.id, wanted, sets, agreed);
      } catch (error) {
        toast.error(reasonOf(error, 'Could not set up the cameras.'));
      }
    });
  };

  const [approving, setApproving] = useState<{ scene: number; planId: string; done: number; total: number }>();
  const stopped = useRef(false);
  useEffect(() => () => {
    stopped.current = true;
  }, []);
  /** Why a camera was not approved, until that camera changes. */
  const [approvalErrors, setApprovalErrors] = useState<Record<string, { reason: string; camera: string; cameraId?: string }>>({});
  const cameraOf = (from: FilmProject, scene: SceneFlowEntry, planId: string) =>
    JSON.stringify(scene.previsNode && from.nodes[scene.previsNode.id]?.previsShots?.[planId]);
  const approvalError = (scene: SceneFlowEntry, shot: SceneShotEntry): { reason: string; cameraId?: string } | undefined => {
    const failed = shot.plan && approvalErrors[`${scene.sceneNode?.id}/${shot.plan.id}`];
    return failed && failed.camera === cameraOf(project, scene, shot.plan!.id) ? failed : undefined;
  };

  /**
   * Approves cameras one after another: the browser draws each one's pictures, so this stops when the page closes.
   * A camera that is refused keeps its reason, and the rest go on. Without `planIds`, every camera nobody has approved.
   * `cameraId` names one of a single shot's cameras; else the one in use is approved.
   */
  const approveCameras = async (scene: SceneFlowEntry, planIds?: readonly string[], cameraId?: string) => {
    const { previsNode, sceneNode } = scene;
    if (!previsNode || !sceneNode || approving || !(await onFlush())) return;
    const wanted = planIds ?? sceneJobs(scene).find((job) => job.kind === 'approve-cameras')?.planIds ?? [];
    stopped.current = false;
    let refused = 0;
    for (const [done, planId] of wanted.entries()) {
      if (stopped.current) break;
      setApproving({ scene: scene.index, planId, done, total: wanted.length });
      const key = `${sceneNode.id}/${planId}`;
      setApprovalErrors(({ [key]: _, ...rest }) => rest);
      let approved: FilmProject | undefined;
      try {
        const { renderRehearsalStills } = await import('../../utils/three/previsFrames');
        // Drawing holds the page still, so let it show the progress first.
        await new Promise((resolve) => setTimeout(resolve, 30));
        const { current } = latest;
        const counts = approvedCameraOf(current, current.nodes[previsNode.id], planId);
        const rehearsed = counts?.approvedRehearsal;
        const shotId = shotInPrevis(current, previsNode.id, planId)?.id;
        // Approved before, but its pictures never arrived.
        const existing = (!cameraId || cameraId === counts?.id) && shotId && rehearsed && !rehearsed.frames && planIds
          && scene.shots.some((shot) => shot.plan?.id === planId && shot.rehearsalState === 'approved') ? { project: current, shotId } : undefined;
        const result = await approveRehearsalWithFrames({
          apiFetch,
          projectId: current.id,
          previsId: previsNode.id,
          planId,
          cameraId,
          existing,
          capture: async (fresh) => {
            approved = fresh;
            const rehearsal = approvedCameraOf(fresh, fresh.nodes[previsNode.id], planId)?.approvedRehearsal;
            if (!rehearsal) throw new Error('The approved camera is missing.');
            return renderRehearsalStills(rehearsal, projectShowTransform(fresh), { projectId: fresh.id });
          },
        });
        onUpdateProject(result.project);
        const approvedRehearsal = approvedCameraOf(result.project, result.project.nodes[previsNode.id], planId)?.approvedRehearsal;
        if (approvedRehearsal) {
          void captureMoveClips({
            projectId: result.project.id,
            previsId: previsNode.id,
            planId,
            rehearsal: approvedRehearsal,
            transform: projectShowTransform(result.project),
            apiFetch,
            onUpdateProject,
          });
        }
      } catch (error) {
        refused += 1;
        if (approved) onUpdateProject(approved);
        const reason = approved
          ? 'Approved, but its picture could not be taken.'
          : error instanceof SpecMismatchError ? error.reasons[0] : reasonOf(error, 'Could not approve this camera.');
        setApprovalErrors((prev) => ({ ...prev, [key]: { reason, camera: cameraOf(approved ?? latest.current, scene, planId), cameraId } }));
      }
    }
    setApproving(undefined);
    if (refused && wanted.length > 1) toast.info(`${refused} of ${wanted.length} cameras still need a look.`);
  };

  /** Without a model there is still a way on: a picture or video of one's own. */
  const offerImport = (scene: SceneFlowEntry, planId: string, reason: string) =>
    toast.show(reason, 'error', undefined, 8000, { label: 'Import instead', onClick: () => onOpenShot(scene, planId) });

  /** Draws a frame for each given shot, or for every one that has none. */
  const makeFrames = async (scene: SceneFlowEntry, planIds?: readonly string[]) => {
    const wanted = planIds ?? sceneJobs(scene).find((job) => job.kind === 'make-frames')?.planIds ?? [];
    if (!scene.sceneNode || !wanted.length) return;
    const model = parseImageModelId(pictures.model?.id);
    if (!pictures.ready || !model) return void offerImport(scene, wanted[0], pictures.unavailableReason || 'Choose a model for the frames.');
    if (!(await onFlush())) return;
    await during('frames', [scene], async () => {
      try {
        await apiJson(`/api/projects/${project.id}/nodes/${scene.sceneNode!.id}/keyframes/batch`, {
          ...post({ scope: 'selected', planIds: wanted, onlyMissing: true, ...model }),
          errorToast: false,
        });
      } catch (error) {
        toast.error(reasonOf(error, 'Could not make the frames.'));
      }
    });
  };

  /** Why a frame was not approved, until another one is picked. */
  const [frameErrors, setFrameErrors] = useState<Record<string, { reason: string; style?: boolean }>>({});
  const frameError = (shot: SceneShotEntry) => frameErrors[workingFrame(shot.shotNode)?.id ?? ''];
  const [approvingFrames, setApprovingFrames] = useState<ReadonlySet<string>>(new Set());

  /** Approves the frame each shot is working with, or `frameId` for a single shot. `anyway` accepts a style that contradicts itself. */
  const approveFrames = async (
    scene: SceneFlowEntry,
    planIds?: readonly string[],
    { frameId, anyway }: { frameId?: string; anyway?: boolean } = {},
  ) => {
    const shots = scene.shots.filter((shot) =>
      planIds ? shot.plan && planIds.includes(shot.plan.id) : shot.hasFrames && !shot.dots.keyframe && !shot.dots.take);
    if (approvingFrames.size || !shots.length || !(await onFlush())) return;
    setApprovingFrames(new Set(shots.map((shot) => shot.plan!.id)));
    try {
      for (const { shotNode } of shots) {
        const { current } = latest;
        const node = shotNode && current.nodes[shotNode.id];
        const start = frameId ?? workingFrame(node)?.id;
        if (!node || !start) continue;
        const url = `/api/projects/${current.id}/nodes/${node.id}`;
        setFrameErrors(({ [start]: _, ...rest }) => rest);
        try {
          if (frameId) {
            onUpdateProject((await apiJson<{ project: FilmProject }>(`${url}/keyframes/select`, {
              ...post({ which: 'start', frameId }), errorToast: false,
            })).project);
          }
          const end = node.keyframes?.endFrame === 'wanted' ? workingFrame(node, 'end')?.id : undefined;
          onUpdateProject((await apiJson<{ project: FilmProject }>(`${url}/keyframe-approval`, {
            ...post({
              approved: true, startFrameId: start, ...(end ? { endFrameId: end } : {}), ...(anyway ? { acknowledgeStyleConflict: true } : {}),
            }),
            errorToast: false,
          })).project);
        } catch (error) {
          const conflicts = decisionRequired<StyleConflict>(error);
          const failed = conflicts
            ? { reason: `The project style contradicts itself: ${conflicts.map((item) => item.negative).join(', ')}.`, style: true }
            : { reason: reasonOf(error, 'Could not approve this frame.') };
          setFrameErrors((prev) => ({ ...prev, [start]: failed }));
        }
      }
    } finally {
      setApprovingFrames(new Set());
    }
  };

  /** Makes and saves takes in the background. The caller has shown what it involves. */
  const makeTakes = async (scene: SceneFlowEntry, planIds?: readonly string[], another?: { note?: string }) => {
    const modelId = parseVideoWorkflowId(videos.model?.id);
    const first = planIds?.[0] ?? scene.shots.find((shot) => shot.plan && !shot.dots.take)?.plan?.id;
    if (!scene.sceneNode || !first) return;
    if (!videos.ready || !modelId) return void offerImport(scene, first, videos.unavailableReason || 'Choose a model for the takes.');
    if (!(await onFlush())) return;
    await during('takes', [scene], async () => {
      try {
        await apiJson(`/api/projects/${project.id}/nodes/${scene.sceneNode!.id}/take-batch`, {
          ...post({ modelId, ...(planIds ? { planIds } : {}), ...(another ? { another } : {}) }),
          errorToast: false,
        });
      } catch (error) {
        toast.error(reasonOf(error, 'Could not make the takes.'));
      }
    });
  };

  /** Chooses the take a shot plays, wherever it is in the film. `placement` is a clip that must play it even if it was edited. */
  const pickTake = async (shot: SceneShotEntry, takeId: string, placement?: { timelineId: string; clipId: string }): Promise<boolean> => {
    if (!shot.shotNode || !(await onFlush())) return false;
    try {
      onUpdateProject((await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${shot.shotNode.id}/prefer-video-take`, post({ takeId, placement }))).project);
      return true;
    } catch {
      // The request already said why.
      return false;
    }
  };

  /** Accepts a take whose frame or camera changed after it was made. */
  const keepTake = async (takeId: string) => {
    if (!(await onFlush())) return;
    try {
      onUpdateProject((await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${takeId}/keep-video-take`, { method: 'POST' })).project);
    } catch {
      // The request already said why.
    }
  };

  const stopJob = async (jobId: string) => {
    try {
      await apiJson(`/api/projects/${project.id}/jobs/${jobId}/cancel`, { method: 'POST' });
    } catch {
      // The request already said why.
    }
  };

  /** Goes on to Edit, or to the first thing the film still needs before it is finished. */
  const reviewCut = () => {
    const behind = flowModel.scenes.find((scene) => sceneGap(scene, 'takes'));
    if (!behind) return onEdit();
    const step = sceneGap(behind, 'shots') ? 'shots' : sceneGap(behind, 'previs') ? 'previs' : 'takes';
    showGap(behind, step);
  };

  /** Says what a scene still needs in a step, and goes to it. */
  const showGap = (scene: SceneFlowEntry, step: SceneStep, target?: GapTarget) => {
    const gap = sceneGap(scene, step, target);
    if (!gap) return;
    toast.info(gap.todo);
    stage.current?.showShot(scene.index, gap.planId, step === 'shots' && !gap.planId && scene.shots.length > 0);
  };

  return {
    busy,
    planError,
    planShots,
    addShot,
    describe,
    setUpCameras,
    approving,
    approvalError,
    approveCameras,
    stopApproving: () => {
      stopped.current = true;
    },
    pictures,
    videos,
    makeFrames,
    approvingFrames,
    frameError,
    approveFrames,
    makeTakes,
    pickTake,
    keepTake,
    stopJob,
    reviewCut,
    project,
    showGap,
    showScene: (scene: SceneFlowEntry) => stage.current?.showShot(scene.index),
    openShots: (scene: SceneFlowEntry) => stage.current?.openScene(scene.index, { panel: 'shots', focusDirection: true }),
  };
}

export type StageActions = ReturnType<typeof useStageActions>;
