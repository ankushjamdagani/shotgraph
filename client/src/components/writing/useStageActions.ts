import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import type { ShotPlan } from '../../../../server/src/domain/storyboard';
import { lineLengthSec } from '../../../../server/src/domain/beatTiming';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { normalizePlanPayload } from '../canvas/hud/shotList/useShotListDraft';
import type { FilmStageHandle } from './FilmStage';
import type { PipelineFlowModel, SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../services/rehearsalApproval';
import { projectShowTransform } from '../../utils/three/previsRenderConfigFor';
import { sceneGap, sceneReach, type SceneStep } from './sceneSteps';

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const reasonOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Everything the film stage can do to a scene or a shot without opening it. */
export function useStageActions({ project, latest, flowModel, stage, onUpdateProject, onFlush }: {
  project: FilmProject;
  latest: RefObject<FilmProject>;
  flowModel: PipelineFlowModel;
  stage: RefObject<FilmStageHandle | null>;
  onUpdateProject: (project: FilmProject) => void;
  onFlush: () => Promise<boolean>;
}) {
  const planning = useAiAction(project, 'shotList.breakdown', onUpdateProject);
  /** Scenes whose work was asked for, until the page hears about it. */
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const [planError, setPlanError] = useState<string>();
  /** Where to go as soon as the page has it. */
  const next = useRef<{ scene: string; step: SceneStep; planId?: string } | null>(null);

  useEffect(() => {
    const target = next.current;
    const scene = target && flowModel.scenes.find((entry) => entry.scriptScene.id === target.scene);
    if (!target || !scene) return;
    const reach = sceneReach(scene);
    const there = target.planId
      ? scene.shots.some((shot) => shot.plan?.id === target.planId)
      : reach === target.step || (target.step === 'shots' && reach !== null);
    if (!there) return;
    next.current = null;
    // The stage first has to measure itself with the new step or shot on it.
    requestAnimationFrame(() => requestAnimationFrame(() => stage.current?.showShot(scene.index, target.step, target.planId)));
  });

  const during = async (scenes: readonly SceneFlowEntry[], work: () => Promise<void>) => {
    const ids = scenes.map((scene) => scene.index);
    setBusy((prev) => new Set([...prev, ...ids]));
    try {
      await work();
    } finally {
      setBusy((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    }
  };

  const savePlans = async (scene: SceneFlowEntry, change: (plans: ShotPlan[]) => ShotPlan[]): Promise<boolean> => {
    const { current } = latest;
    const node = scene.sceneNode && current.nodes[scene.sceneNode.id];
    if (!node) return false;
    try {
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${current.id}/nodes/${node.id}`, {
        ...post({ shotList: change(node.shotList ?? []).map(normalizePlanPayload) }),
        method: 'PATCH',
      });
      onUpdateProject(result.project);
      return true;
    } catch {
      // The request already said why.
      return false;
    }
  };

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
    if (added) next.current = { scene: scene.scriptScene.id, step: 'shots', planId: plan.id };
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
      if (flowModel.scenes.some(sceneReach)) toast.error(reason);
      return;
    }
    await during(empty, async () => {
      try {
        await apiJson(`/api/projects/${project.id}/shot-plan-batch`, {
          ...post({ nodeIds: empty.map((scene) => scene.sceneNode!.id), modelEngine: engine, modelName: planning.model?.modelName }),
          errorToast: false,
        });
        if (!scenes.some(sceneReach)) next.current = { scene: empty[0].scriptScene.id, step: 'shots' };
      } catch (error) {
        const reason = reasonOf(error, 'Could not plan the shots.');
        setPlanError(reason);
        if (flowModel.scenes.some(sceneReach)) toast.error(reason);
      }
    });
  };

  /** Sets up a camera for each of the scene's shots that has none, and brings the scene into Previs. */
  const setUpCameras = async (scene: SceneFlowEntry, planIds?: readonly string[]) => {
    if (!scene.sceneNode || !(await onFlush())) return;
    const wanted = planIds ?? scene.shots.flatMap((shot) => (shot.rehearsalState === 'none' && shot.plan && !shot.plan.noCamera ? [shot.plan.id] : []));
    if (!wanted.length) return;
    await during([scene], async () => {
      try {
        await apiJson(`/api/projects/${project.id}/nodes/${scene.sceneNode!.id}/previs-batch`, {
          ...post({ revision: projectRevision(project.id), planIds: wanted }),
          errorToast: false,
        });
        next.current = { scene: scene.scriptScene.id, step: 'previs' };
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
  const [approvalErrors, setApprovalErrors] = useState<Record<string, { reason: string; camera: string }>>({});
  const cameraOf = (from: FilmProject, scene: SceneFlowEntry, planId: string) =>
    JSON.stringify(scene.previsNode && from.nodes[scene.previsNode.id]?.previsShots?.[planId]);
  const approvalError = (scene: SceneFlowEntry, shot: SceneShotEntry): string | undefined => {
    const failed = shot.plan && approvalErrors[`${scene.sceneNode?.id}/${shot.plan.id}`];
    return failed && failed.camera === cameraOf(project, scene, shot.plan!.id) ? failed.reason : undefined;
  };

  /**
   * Approves cameras one after another: the browser draws each one's pictures, so this stops when the page closes.
   * A camera that is refused keeps its reason, and the rest go on. Without `planIds`, every camera nobody has approved.
   */
  const approveCameras = async (scene: SceneFlowEntry, planIds?: readonly string[]) => {
    const { previsNode, sceneNode } = scene;
    if (!previsNode || !sceneNode || approving || !(await onFlush())) return;
    const wanted =
      planIds ??
      scene.shots.flatMap((shot) => (shot.rehearsalState === 'draft' && shot.plan?.action.trim() && !shot.plan.noCamera ? [shot.plan.id] : []));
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
        const plan = current.nodes[sceneNode.id]?.shotList?.find((item) => item.id === planId);
        const record = current.nodes[previsNode.id]?.previsShots?.[planId];
        const shotId = plan?.linkedShotId;
        // Approved before, but its pictures never arrived.
        const existing = shotId && record?.approvedRehearsal && !record.approvedRehearsal.frames && planIds
          && scene.shots.some((shot) => shot.plan?.id === planId && shot.rehearsalState === 'approved') ? { project: current, shotId } : undefined;
        const result = await approveRehearsalWithFrames({
          apiFetch,
          projectId: current.id,
          previsId: previsNode.id,
          planId,
          existing,
          capture: async (fresh) => {
            approved = fresh;
            const rehearsal = fresh.nodes[previsNode.id]?.previsShots?.[planId]?.approvedRehearsal;
            if (!rehearsal) throw new Error('The approved camera is missing.');
            return renderRehearsalStills(rehearsal, projectShowTransform(fresh));
          },
        });
        onUpdateProject(result.project);
      } catch (error) {
        refused += 1;
        if (approved) onUpdateProject(approved);
        const reason = approved
          ? 'Approved, but its picture could not be taken.'
          : error instanceof SpecMismatchError ? error.reasons[0] : reasonOf(error, 'Could not approve this camera.');
        setApprovalErrors((prev) => ({ ...prev, [key]: { reason, camera: cameraOf(approved ?? latest.current, scene, planId) } }));
      }
    }
    setApproving(undefined);
    if (refused && wanted.length > 1) toast.info(`${refused} of ${wanted.length} cameras still need a look.`);
  };

  /** Says what a scene still needs in a step, and goes to it. */
  const showGap = (scene: SceneFlowEntry, step: SceneStep) => {
    const gap = sceneGap(scene, step);
    if (!gap) return;
    toast.info(gap.todo);
    stage.current?.showShot(scene.index, step, gap.planId);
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
    showGap,
    showScene: (scene: SceneFlowEntry, step: SceneStep) => stage.current?.showShot(scene.index, step),
    openShots: (scene: SceneFlowEntry) => stage.current?.openScene(scene.index, { panel: 'shots', focusDirection: true }),
  };
}

export type StageActions = ReturnType<typeof useStageActions>;
