import { approvedCameraOf } from '../../../../../server/src/domain/shotCameras';
import { cameraSettled } from '../../writing/sceneSteps';
import { needsNoCamera } from '../../../../../server/src/domain/shotSpec';
import { takeFlag } from '../../../../../server/src/domain/takeFreshness';
import { layerPicture } from '../../../../../server/src/domain/planPicture';
import { usableShotTakes } from '../../../../../server/src/domain/shotTakes';
import type { FilmProject } from '../../../types';
import type { PipelineFlowModel, SceneFlowEntry, SceneShotEntry } from '../../writing/pipelineFlowModel';
import type { AssemblyShot } from '../assemblyModel';

/** The versions a shot is made through, each from the one before it. */
export const LEVELS = ['script', 'camera', 'frame', 'take'] as const;
export type ShotLevel = (typeof LEVELS)[number];
export const LEVEL_NAME: Record<ShotLevel, string> = { script: 'Script', camera: 'Camera', frame: 'Frame', take: 'Take' };

export interface LevelNote {
  note: string;
  /** Something here is missing or out of date. */
  warn?: boolean;
}

/** The planned shot a placement plays, by the angle it uses. Nothing for imported media and scenes without shots. */
export function shotOfClip(flow: PipelineFlowModel, clip: AssemblyShot | undefined): { scene: SceneFlowEntry; shot: SceneShotEntry } | undefined {
  if (!clip) return undefined;
  const planId = clip.angle ?? clip.panelOrigin?.itemId;
  for (const scene of flow.scenes) {
    if (clip.panelOrigin && scene.sceneNode?.id !== clip.panelOrigin.ownerId) continue;
    const shot = [...scene.shots, ...scene.otherAngles].find((entry) => (planId ? entry.plan?.id === planId : Boolean(clip.nodeId) && entry.shotNode?.id === clip.nodeId));
    if (shot) return { scene, shot };
  }
  return undefined;
}

/** Whether a placement plays a take, rather than a picture standing in for one. */
export function playsTake(project: FilmProject, clip: AssemblyShot): boolean {
  const source = project.nodes[clip.takeId ?? ''];
  return Boolean(source && !source.filmTimelineSource);
}

/** A scene without shots holds one place in the cut, which is not a shot to make a take for. */
export function holdsScene(project: FilmProject, clip: AssemblyShot): boolean {
  return Boolean(clip.placeholder) || project.nodes[clip.takeId ?? '']?.filmTimelineSource?.kind === 'scene';
}

/** What a placement shows while it has no take. */
export function standIn(project: FilmProject, clip: AssemblyShot, found: ReturnType<typeof shotOfClip>): string | undefined {
  if (playsTake(project, clip)) return undefined;
  if (clip.placeholder || !found) return 'No shots yet';
  const { sceneNode } = found.scene;
  if (!sceneNode || !found.shot.plan) return 'Sketch';
  return layerPicture(project, sceneNode, found.shot.plan, 'keyframe') ? 'Frame'
    : layerPicture(project, sceneNode, found.shot.plan, 'previs') ? 'Camera' : 'Sketch';
}

/** The approved picture of a level, to look at beside the cut. */
export function levelPicture(project: FilmProject, { scene, shot }: { scene: SceneFlowEntry; shot: SceneShotEntry }, level: 'camera' | 'frame'): string | undefined {
  if (!scene.sceneNode || !shot.plan) return undefined;
  return layerPicture(project, scene.sceneNode, shot.plan, level === 'camera' ? 'previs' : 'keyframe')?.file;
}

/** What changed under the take a clip plays since it was made. */
export function takeBehind(project: FilmProject, shot: SceneShotEntry, clip: AssemblyShot): 'camera' | 'frame' | undefined {
  const take = project.nodes[clip.takeId ?? ''];
  if (!shot.shotNode || !take || take.filmTimelineSource || take.parentId !== shot.shotNode.id) return undefined;
  if (shot.rehearsalState === 'stale') return 'camera';
  const flag = takeFlag(shot.shotNode, take);
  return flag === 'camera_changed' ? 'camera' : flag === 'frame_changed' ? 'frame' : undefined;
}

const sentence = (words: string) => words.replace(/_/g, ' ').replace(/^./, (first) => first.toUpperCase());

/** The camera in words: what the approved one uses, otherwise what the shot plan asks for. */
export function cameraFacts(project: FilmProject, { scene, shot }: { scene: SceneFlowEntry; shot: SceneShotEntry }): { size?: string; lens?: string; move?: string } {
  const camera = approvedCameraOf(project, scene.previsNode, shot.plan?.id ?? '')?.approvedRehearsal?.camera;
  const lens = camera?.lensFocalLength ?? shot.plan?.lens;
  const move = camera?.cameraMovement ?? shot.plan?.movement;
  return {
    size: shot.plan?.shotType,
    lens: lens?.replace(/(\d)mm/i, '$1 mm').replace(/ prime$/i, ''),
    move: move && (/^(static|none|still)$/i.test(move) ? 'Holds still' : sentence(move)),
  };
}

export function levelNotes(project: FilmProject, found: { scene: SceneFlowEntry; shot: SceneShotEntry }, clip: AssemblyShot): Record<ShotLevel, LevelNote> {
  const { shot } = found;
  const lines = shot.beats.length;
  const behind = takeBehind(project, shot, clip);
  const stale = shot.rehearsalState === 'stale';
  const camera = cameraFacts(project, found);
  const facts = [camera.size, camera.lens].filter(Boolean).join(', ');
  const takes = usableShotTakes(project, shot.shotNode?.id ?? '').length;
  return {
    script: { note: lines ? `${lines} ${lines === 1 ? 'line' : 'lines'}` : 'No lines' },
    camera: shot.plan && needsNoCamera(shot.plan) ? { note: 'Not needed' }
      : stale || behind === 'camera' ? { note: 'Changed since', warn: true }
      : shot.rehearsalState === 'approved' ? { note: facts || 'Approved' }
      : shot.rehearsalState === 'draft' ? { note: 'Not approved', warn: true }
      : { note: 'Not set up', warn: true },
    frame: shot.dots.keyframe ? (stale ? { note: 'Old camera', warn: true } : { note: 'Approved' })
      : shot.hasFrames ? { note: 'Not approved', warn: true }
      : cameraSettled(shot) ? { note: 'Not made yet', warn: true }
      : { note: 'Needs a camera' },
    take: shot.takeJob?.state === 'working' ? { note: 'Making one' }
      : behind ? { note: behind === 'camera' ? 'Old camera' : 'Old frame', warn: true }
      : takes ? { note: `${takes} ${takes === 1 ? 'take' : 'takes'}` }
      : shot.dots.keyframe ? { note: 'Not made yet', warn: true }
      : { note: 'Needs a frame' },
  };
}

/** The level a shot opens on: the furthest one with something in it or ready to be made. */
export function openingLevel(shot: SceneShotEntry): ShotLevel {
  if (shot.dots.take || shot.dots.keyframe || shot.takeJob) return 'take';
  return shot.hasFrames || cameraSettled(shot) ? 'frame' : 'camera';
}
