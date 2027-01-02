import { setMovedOn } from '../../../../server/src/domain/setCameras';
import { setHasPlan } from '../../../../server/src/domain/builtPlace';
import { isUntouched } from '../../../../server/src/domain/shotCameras';
import { filmedPlan } from '../../../../server/src/domain/reframe';
import { approvedCameraOf, notInSet, shotCameraOf } from '../../../../server/src/domain/shotCameras';
import { evaluateProjectReadiness } from '../../../../server/src/domain/readiness';
import { beatsForPanel } from '../../../../server/src/domain/beatTiming';
import { layerPicture, planPreviewPicture, type PictureLayer } from '../../../../server/src/domain/planPicture';
import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';
import { shotPlaceId } from '../../../../server/src/domain/assets';
import { cameraReasonWords } from '../../../../server/src/domain/cameraReasons';
import { shotLayout } from '../../../../server/src/domain/shotSet';
import { activePrevis, activeTake, shotInPrevis } from '../../../../server/src/domain/activeChoices';
import { rehearsalDuration } from '../../../../server/src/domain/shotRehearsal';
import { inCut, type ShotPlan } from '../../../../server/src/domain/storyboard';
import { currentGenerationRehearsal } from '../../../../server/src/services/rehearsalContext';
import { currentInputs } from '../../../../server/src/domain/shotBundleReadiness';
import { takeFlag } from '../../../../server/src/domain/takeFreshness';
import type { FilmProject, VersionNode } from '../../types';
import { isActiveProjectJob, type ProjectJob } from '../activity/projectJobs';
import {
  indexShotTakes,
  jobForNode,
  nodeStatus,
  usableShotTakes,
  type NodeStatus,
} from '../canvas/graph/nodeStatus';
import { resolveSceneNodeForScriptScene } from './writingUtils';

export type SceneRailStation = 'plan' | 'previs' | 'shots';

export type BestCutLayer = PictureLayer | 'slate';

/** One scene's or shot's part of a batch: still being made, or why it failed. */
export interface PartWork {
  state: 'working' | 'failed';
  error?: string;
  /** The batch it is part of, to stop it. */
  jobId?: string;
  /** Its 3D set is made first. */
  waitsForSet?: boolean;
}

/** Reads the newest batch that holds this scene or shot. */
function partWork(jobs: readonly ProjectJob[], registry: ProjectJob['registry'], nodeId: string, planId?: string,
  /** The Previs in use and its shot's 3D set, for a batch of cameras. */
  camera?: { previsId?: string; setName?: string }): PartWork | undefined {
  let newest: { startedAt: number; work?: PartWork } | undefined;
  for (const job of jobs) {
    if (job.registry !== registry || (newest && newest.startedAt >= job.startedAt)) continue;
    const item = job.items?.find((part) => part.nodeId === nodeId && part.planId === planId
      && (!camera || !part.previsId || part.previsId === camera.previsId));
    if (!item) continue;
    const working = isActiveProjectJob(job) && !['done', 'skipped', 'failed'].includes(item.status);
    const error = item.status === 'failed' ? item.error : item.status === 'skipped' ? cameraReasonWords(item.reason, camera?.setName) : undefined;
    newest = {
      startedAt: job.startedAt,
      work: working ? { state: 'working', jobId: job.id, ...(item.status === 'waiting_for_set' ? { waitsForSet: true } : {}) } : item.status === 'failed' || error ? { state: 'failed', error } : undefined,
    };
  }
  return newest?.work;
}

/** A frame that failed is remembered on its shot, so it still says why after the batch is gone. */
function frameWork(jobs: readonly ProjectJob[], sceneId: string, planId: string, shot: VersionNode | undefined): PartWork | undefined {
  const batch = partWork(jobs, 'plan', sceneId, planId);
  const error = shot?.keyframes?.errors?.start ?? shot?.keyframes?.errors?.end;
  return batch?.state === 'working' ? batch : error ? { state: 'failed', error } : undefined;
}

export function frameChoices(shot: VersionNode | undefined, which: 'start' | 'end' = 'start') {
  const frames = shot?.keyframes?.takes?.filter(frame => frame.kind === 'keyframe' && (frame.which ?? 'start') === which) ?? [];
  const selected = shot?.keyframes?.selection?.[`${which}FrameId`];
  return { frames, working: frames.find(frame => frame.id === selected) ?? frames.at(-1) };
}

/** The frame a shot is working with: the one picked, otherwise the newest. */
export function workingFrame(shot: VersionNode | undefined, which: 'start' | 'end' = 'start') {
  return frameChoices(shot, which).working;
}

export interface SceneShotEntry {
  id: string;
  label: string;
  shotType?: string;
  plan?: ShotPlan;
  shotNode?: VersionNode;
  status: NodeStatus;
  durationSec: number;
  rehearsalState: 'approved' | 'stale' | 'draft' | 'none';
  /** Its camera was opened but never touched, and shows nothing of its own: it is still to be set up. */
  emptyCamera?: boolean;
  bestLayer: BestCutLayer;
  previewPath?: string;
  /** Drawn from the shot plan when no picture has been made yet. */
  diagramUrl?: string;
  /** At least one start or end frame has been made, approved or not. */
  hasFrames: boolean;
  /** Its camera is being set up in the background, or that failed. */
  cameraJob?: PartWork;
  /** Its camera is from before the location had a 3D set, and has to be placed in it. */
  withoutSet?: boolean;
  /** Its approved camera has to be looked at because this 3D set changed. */
  setChanged?: string;
  /** Where it plays, as far as its camera needs a 3D set. */
  place?: { locationId: string; name: string; hasSet: boolean };
  /** The same for its frames, and for the takes made of the whole scene. */
  frameJob?: PartWork;
  takeJob?: PartWork;
  /** Made from something that has changed since: its approved frame, or the take the film plays. */
  behind?: 'frame' | 'take';
  /** The script lines, sounds and actions this shot covers. */
  beats: ScriptBeat[];
  dots: {
    sketch: boolean;
    previs: boolean;
    keyframe: boolean;
    take: boolean;
  };
}

export interface SceneFlowEntry {
  index: number;
  scriptScene: ScreenplayScene;
  sceneNode?: VersionNode;
  sceneStatus?: NodeStatus;
  previsNode?: VersionNode;
  previsStatus?: NodeStatus;
  /** Every version of this scene's previs, oldest first; `previsNode` is the chosen one. */
  previsVersions: string[];
  plans: ShotPlan[];
  cutPlans: ShotPlan[];
  shots: SceneShotEntry[];
  /** Angles of its shots that the film does not use by default. The cut can still play one. */
  otherAngles: SceneShotEntry[];
  /** Its shots are being drafted in the background, or that failed. */
  planning?: PartWork;
  /** Spoken lines and cues in the script that no shot covers yet. */
  uncoveredBeats: ScriptBeat[];
  plannedDurationSec: number;
  approvedPrevisCount: number;
  createdShotCount: number;
  readyTakeCount: number;
}

export interface CombinedCutShot {
  id: string;
  sceneIndex: number;
  sceneTitle: string;
  planId?: string;
  shotId?: string;
  label: string;
  shotType?: string;
  durationSec: number;
  bestLayer: BestCutLayer;
  previewPath?: string;
  diagramUrl?: string;
  beats: ScriptBeat[];
  hasPreferredTake: boolean;
}

export interface PipelineFlowModel {
  scenes: SceneFlowEntry[];
  combinedCut: CombinedCutShot[];
  totalCutDurationSec: number;
  totalShots: number;
  readyShots: number;
  approvedPrevis: number;
  readiness: ReturnType<typeof evaluateProjectReadiness>;
}

function resolveBestLayer(
  project: FilmProject,
  sceneNode: VersionNode,
  plan: ShotPlan,
): { bestLayer: BestCutLayer; previewPath?: string } {
  const take = layerPicture(project, sceneNode, plan, 'take');
  if (take) {
    // A video take uses the shot's approved keyframe or previs still as a thumbnail preview if needed.
    const thumb =
      layerPicture(project, sceneNode, plan, 'keyframe')?.file ??
      layerPicture(project, sceneNode, plan, 'previs')?.file ??
      layerPicture(project, sceneNode, plan, 'sketch')?.file;
    return { bestLayer: 'take', previewPath: thumb ?? take.file };
  }
  const keyframe = layerPicture(project, sceneNode, plan, 'keyframe');
  if (keyframe) return { bestLayer: 'keyframe', previewPath: keyframe.file };
  const previs = layerPicture(project, sceneNode, plan, 'previs');
  if (previs) return { bestLayer: 'previs', previewPath: previs.file };
  const sketch = layerPicture(project, sceneNode, plan, 'sketch');
  if (sketch) return { bestLayer: 'sketch', previewPath: sketch.file };
  return { bestLayer: 'slate' };
}

function madeFromOld(project: FilmProject, sceneNode: VersionNode, plan: ShotPlan, shot: VersionNode | undefined, camera: string | undefined): SceneShotEntry['behind'] {
  if (!shot) return undefined;
  // The server calls a frame old by the same two things: its plan, and the camera it was made with.
  if (shot.keyframes?.approval && (!currentInputs(project, shot, sceneNode, plan) || (camera && shot.sourceRehearsal && shot.sourceRehearsal.id !== camera))) return 'frame';
  const take = activeTake(project, shot.id);
  return take && ['frame_changed', 'camera_changed'].includes(takeFlag(shot, take)) ? 'take' : undefined;
}

function resolveRehearsalState(
  project: FilmProject,
  previsNode: VersionNode | undefined,
  planId: string,
): SceneShotEntry['rehearsalState'] {
  if (!previsNode) return 'none';
  const record = shotCameraOf(project, previsNode, planId);
  if (approvedCameraOf(project, previsNode, planId)) {
    return currentGenerationRehearsal(project, previsNode, planId) ? 'approved' : 'stale';
  }
  return record?.changes || record?.camera ? 'draft' : 'none';
}

/** A camera as it was seeded, with nobody in front of it or not yet in the 3D set of its location. */
function isEmptyCamera(project: FilmProject, scene: VersionNode, previs: VersionNode | undefined, plan: ShotPlan, setName: string | undefined): boolean {
  const record = shotCameraOf(project, previs, plan.id);
  if (!previs || !record || !isUntouched(record, plan)) return false;
  return Boolean(setName) || !shotLayout(project, previs, scene.shotList, plan.id)?.objects.length;
}

/**
 * Builds the end-to-end production state for the active Script across
 * Script scenes -> Scene/Shot plans -> Previs -> Shots -> Combined Edit cut.
 */
export function buildPipelineFlowModel(
  project: FilmProject,
  scriptNode: VersionNode | undefined,
  jobs: readonly ProjectJob[] = [],
): PipelineFlowModel {
  const scriptScenes: ScreenplayScene[] = Array.isArray(scriptNode?.artifacts?.scenes)
    ? scriptNode.artifacts.scenes
    : [];
  const takesByShot = indexShotTakes(project);

  const scenes: SceneFlowEntry[] = scriptScenes.map((scriptScene, index) => {
    const sceneNode = resolveSceneNodeForScriptScene(project, scriptNode, scriptScene.id);
    const sceneStatus = sceneNode
      ? nodeStatus(project, sceneNode, jobForNode(project, jobs, sceneNode.id), { takesByShot })
      : undefined;

    const previsNode = sceneNode ? activePrevis(project, sceneNode.id) : undefined;
    const previsStatus = previsNode
      ? nodeStatus(project, previsNode, jobForNode(project, jobs, previsNode.id), { takesByShot })
      : undefined;

    const previsVersions = sceneNode
      ? Object.values(project.nodes)
          .filter((node) => node.stage === 'previs' && node.parentId === sceneNode.id)
          .map((node) => node.id)
      : [];

    const plans = sceneNode?.shotList ?? [];
    const cutPlans = plans.filter(inCut);

    const entries = (list: readonly ShotPlan[]): SceneShotEntry[] => sceneNode
      ? list.map((plan, shotIdx) => {
          const shotNode = shotInPrevis(project, previsNode?.id, plan.id);
          const status = shotNode
            ? nodeStatus(project, shotNode, jobForNode(project, jobs, shotNode.id), { takesByShot })
            : ({ state: 'empty', label: 'Planned' } satisfies NodeStatus);

          const hasSketch = Boolean(layerPicture(project, sceneNode, plan, 'sketch'));
          const rehearsalState = resolveRehearsalState(project, previsNode, plan.id);
          const location = project.assets?.[shotPlaceId(project, sceneNode, plan) ?? ''];
          const set = location?.builtPlaceId ? project.builtPlaces?.[location.builtPlaceId] : undefined;
          const setName = set?.name;
          const emptyCamera = isEmptyCamera(project, sceneNode, previsNode, plan, setName);
          const counting = shotCameraOf(project, previsNode, plan.id);
          const withoutSet = Boolean(previsNode && counting && !emptyCamera && notInSet(project, previsNode, plan.id, counting));
          const hasPrevis = rehearsalState === 'approved' || rehearsalState === 'stale';
          const hasKeyframe = Boolean(layerPicture(project, sceneNode, plan, 'keyframe'));
          const usableTakes = shotNode
            ? (takesByShot.get(shotNode.id) ?? usableShotTakes(project, shotNode.id))
            : [];
          const hasTake =
            Boolean(layerPicture(project, sceneNode, plan, 'take')) || usableTakes.length > 0;

          const { bestLayer, previewPath } = resolveBestLayer(project, sceneNode, plan);
          const picture = previewPath
            ? undefined
            : planPreviewPicture(project, sceneNode, plan, project.aspectRatio);
          const durationSec =
            rehearsalDuration(plan, shotCameraOf(project, previsNode, plan.id)) ??
            shotNode?.plannedDurationSec ??
            plan.duration ??
            4;

          return {
            id: shotNode?.id ?? plan.id,
            label: plan.label || shotNode?.title || `Shot ${shotIdx + 1}`,
            shotType: filmedPlan(project, sceneNode.id, plan).shotType,
            plan,
            shotNode,
            status,
            durationSec,
            rehearsalState,
            ...(emptyCamera ? { emptyCamera } : {}),
            ...(withoutSet ? { withoutSet } : {}),
            ...(set && rehearsalState === 'stale' && previsNode && counting && setMovedOn(project, set.id, { scene: sceneNode, previs: previsNode, plan, camera: counting }) ? { setChanged: set.id } : {}),
            ...(location ? { place: { locationId: location.id, name: location.name, hasSet: setHasPlan(set) } } : {}),
            cameraJob: rehearsalState === 'none' || emptyCamera
              ? partWork(jobs, 'previs-batch', sceneNode.id, plan.id, { previsId: previsNode?.id, setName }) : undefined,
            frameJob: frameWork(jobs, sceneNode.id, plan.id, shotNode),
            takeJob: partWork(jobs, 'take-batch', sceneNode.id, plan.id),
            behind: madeFromOld(project, sceneNode, plan, shotNode, rehearsalState === 'approved' ? approvedCameraOf(project, previsNode, plan.id)?.approvedRehearsal?.id : undefined),
            bestLayer,
            previewPath: previewPath ?? (picture && 'file' in picture ? picture.file : undefined),
            diagramUrl: picture?.kind === 'diagram' ? picture.url : undefined,
            hasFrames: Boolean(workingFrame(shotNode)),
            beats: beatsForPanel(plan, scriptScene.elements ?? []),
            dots: {
              sketch: hasSketch,
              previs: hasPrevis,
              keyframe: hasKeyframe,
              take: hasTake,
            },
          };
        })
      : [];
    const shots = entries(cutPlans);

    const coveredBeatIds = new Set(shots.flatMap((shot) => shot.beats.map((beat) => beat.id)));

    const plannedDurationSec =
      shots.length > 0
        ? shots.reduce((sum, s) => sum + s.durationSec, 0)
        : (sceneNode?.plannedDurationSec ?? 0);

    return {
      index,
      scriptScene,
      sceneNode,
      sceneStatus,
      previsNode,
      previsStatus,
      previsVersions,
      plans,
      cutPlans,
      shots,
      otherAngles: entries(plans.filter((plan) => !inCut(plan))),
      planning: sceneNode && shots.length === 0 ? partWork(jobs, 'shot-plan', sceneNode.id) : undefined,
      uncoveredBeats: (scriptScene.elements ?? []).filter(
        (beat) => (beat.kind === 'dialogue' || beat.kind === 'cue') && !coveredBeatIds.has(beat.id),
      ),
      plannedDurationSec,
      approvedPrevisCount: shots.filter((s) => s.rehearsalState === 'approved').length,
      createdShotCount: shots.filter((s) => Boolean(s.shotNode)).length,
      readyTakeCount: shots.filter((s) => s.bestLayer === 'take').length,
    };
  });

  const combinedCut: CombinedCutShot[] = scenes.flatMap((scene): CombinedCutShot[] => {
    const sceneTitle = scene.scriptScene.slugline || scene.sceneNode?.title || `Scene ${scene.index + 1}`;
    if (scene.shots.length > 0) {
      return scene.shots.map((shot) => ({
        id: shot.id,
        sceneIndex: scene.index,
        sceneTitle,
        planId: shot.plan?.id,
        shotId: shot.shotNode?.id,
        label: shot.label,
        shotType: shot.shotType,
        durationSec: shot.durationSec,
        bestLayer: shot.bestLayer,
        previewPath: shot.previewPath,
        diagramUrl: shot.diagramUrl,
        beats: shot.beats,
        hasPreferredTake: shot.bestLayer === 'take',
      }));
    }
    if (scene.sceneNode || scene.scriptScene.slugline) {
      return [
        {
          id: `scene-placeholder-${scene.scriptScene.id}`,
          sceneIndex: scene.index,
          sceneTitle,
          label: sceneTitle,
          durationSec: scene.sceneNode?.plannedDurationSec ?? 10,
          bestLayer: 'slate' as const,
          beats: [],
          hasPreferredTake: false,
        },
      ];
    }
    return [];
  });

  const allShots = scenes.flatMap((s) => s.shots);
  const totalCutDurationSec = combinedCut.reduce((sum, c) => sum + c.durationSec, 0);
  const readiness = evaluateProjectReadiness(
    project as Parameters<typeof evaluateProjectReadiness>[0],
  );

  return {
    scenes,
    combinedCut,
    totalCutDurationSec,
    totalShots: allShots.length,
    readyShots: allShots.filter((s) => s.bestLayer === 'take').length,
    approvedPrevis: allShots.filter((s) => s.rehearsalState === 'approved').length,
    readiness,
  };
}
