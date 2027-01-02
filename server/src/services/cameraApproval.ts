import { nanoid } from 'nanoid';
import { z } from 'zod';
import { shotInPrevis } from '../domain/activeChoices.js';
import { cameraBodySchema } from '../domain/cameraPackage.js';
import { invalidActionMarks, sortActionMarks } from '../domain/generationTiming.js';
import { effectiveOptics, pathFrames, plannedDirections, planPrevisCamera, previsHoldsScreenDirection } from '../domain/previs/camera.js';
import type { PlacePlan } from '../domain/placePlan.js';
import { createRehearsalTrajectory } from '../domain/previs/trajectory.js';
import { cameraProblemWords, checkShotCamera, type CameraProblem } from './shotCamera/check.js';
import { cameraViewpointSubject, effectivePlan } from '../domain/reframe.js';
import { REHEARSAL_MOVES, rehearsalPanelAspectRatio } from '../domain/rehearsalIntent.js';
import { notInSet, planFacts } from '../domain/shotCameras.js';
import { rehearsalCameraDefaults, rehearsalDuration, snapshotChange, NOT_IN_SET_WORDS } from '../domain/shotRehearsal.js';
import { shotLayout } from '../domain/shotSet.js';
import { shotSpecFromPanel } from '../domain/shotSpec.js';
import { type ShotPlan } from '../domain/storyboard.js';
import { validatePrevisAgainstSpec, type PrevisSpecIssue } from './previsLayout.js';
import type { FilmProject, PrevisShot, RehearsalSnapshot, ShotCamera, VersionNode } from './projectService.js';
import { rehearsalAction, resolveRehearsalContext } from './rehearsalContext.js';
import { adoptRehearsal, createShot } from './shotCreation.js';

const finite = z.number().finite();
const point = z.tuple([finite, finite, finite]);
export const cameraPathSchema = z.object({
  easing: z.enum(['linear', 'smooth']),
  keys: z.array(z.object({
    at: z.number().min(0).max(1),
    position: point,
    target: point,
    fov: z.number().positive().lt(180),
    roll: finite.optional(),
    near: z.number().positive().optional(),
  })).min(1).max(4096).refine(keys => keys.every((key, i) => !i || key.at > keys[i - 1].at), 'Camera keys must be in increasing time order'),
});

const offset = z.tuple([finite.min(-10).max(10), finite.min(-10).max(10), finite.min(-10).max(10)]);
const approvableCamera = z.object({
  cameraBody: cameraBodySchema.optional(),
  cameraMovement: z.enum(REHEARSAL_MOVES),
  path: cameraPathSchema.optional(),
  cameraOffset: offset.optional(),
  targetOffset: offset.optional(),
  lensFocalLength: z.string().optional(),
  aperture: z.string().optional(),
}).passthrough();

/** A reason against a camera: its plan asks for something else, or the set is in its way. */
export type ApprovalIssue = PrevisSpecIssue | (CameraProblem & { message: string });

const refuse = (error: string, details: { reasons?: string[]; issues?: ApprovalIssue[] } = {}) =>
  Object.assign(new Error(error), { statusCode: 422, details: { error, ...details } });
export type ApprovalRefusal = ReturnType<typeof refuse>;

type FilmedTarget = { previs: VersionNode; scene: VersionNode; plan: ShotPlan; camera: ShotCamera; /** The plan of the 3D set the camera stands in. */ set?: PlacePlan };

/** The camera as it films the shot, with every default filled in. */
function filmedCamera(project: FilmProject, { previs, scene, plan, camera }: FilmedTarget) {
  const durationSec = rehearsalDuration(plan, camera);
  if (!durationSec || durationSec <= 0 || durationSec > 300 || !Number.isFinite(durationSec)) {
    throw refuse('A saved shot plan and positive rehearsal duration are required.');
  }
  const settings = camera.camera;
  const effective = effectivePlan(plan, settings, durationSec);
  const defaults = rehearsalCameraDefaults(plan, settings);
  const parsed = approvableCamera.safeParse({
    cameraMovement: 'static', lensFocalLength: defaults.lens ?? '35mm Prime', aperture: defaults.aperture, ...settings,
  });
  if (!parsed.success) throw refuse('Choose a supported camera move and valid framing offsets.');
  const filmed = parsed.data;
  const aspectRatio = rehearsalPanelAspectRatio(plan, filmed.aspectRatio ?? scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
  // Judge the camera that will actually be rendered, not only the layout's side: cutaways can move it across the line.
  const layout = shotLayout(project, previs, scene.shotList, plan.id, camera.id);
  const spec = shotSpecFromPanel(effective, { aperture: settings?.aperture, viewpointSubject: cameraViewpointSubject(project.assets, effective, layout) });
  const [ratioWidth, ratioHeight] = aspectRatio.split(':').map(Number);
  const aspect = ratioWidth && ratioHeight ? ratioWidth / ratioHeight : 16 / 9;
  const frames = filmed.path ? pathFrames(filmed.path, durationSec) : layout && planPrevisCamera(
    layout, filmed.cameraMovement, durationSec, filmed.lensFocalLength, aspect, settings?.shotType, filmed.cameraOffset, filmed.targetOffset,
    effectiveOptics(project.camera, filmed.cameraBody, aspect, filmed.lensFocalLength));
  const optics = effectiveOptics(project.camera, filmed.cameraBody, aspect, filmed.lensFocalLength);
  return { durationSec, settings, effective, spec, filmed, aspectRatio, aspect, layout, frames, optics };
}

/** What is needed to hold a camera against a set. Nothing when it has no layout. Throws when the camera cannot be filmed as it is saved. */
export function cameraToCheck(project: FilmProject, target: FilmedTarget, camera = filmedCamera(project, target)) {
  const { durationSec, settings, effective, filmed, aspect, layout, optics } = camera;
  return layout && {
    layout, plan: effective, durationSec, aspect, unplaced: target.camera.unplaced?.map(({ name }) => name),
    trajectory: createRehearsalTrajectory(filmed.cameraMovement, durationSec, filmed.lensFocalLength, filmed.cameraOffset, filmed.targetOffset,
      settings?.shotType, layout, aspect, optics, filmed.path),
  };
}
export type CameraToCheck = NonNullable<ReturnType<typeof cameraToCheck>>;

/** What the 3D set says about the camera that stands in it. Throws an `ApprovalRefusal` when something is in its way. */
export function checkAgainstSet(project: FilmProject, target: FilmedTarget, camera = filmedCamera(project, target)): ApprovalIssue[] {
  const held = target.set && cameraToCheck(project, target, camera);
  if (!target.set || !held) return [];
  const inSet: ApprovalIssue[] = checkShotCamera({ ...held, set: target.set }).map((problem) => ({ ...problem, message: cameraProblemWords(problem) }));
  const inTheWay = inSet.filter(issue => issue.severity === 'block');
  if (inTheWay.length) {
    throw refuse('The camera runs into its 3D set.', { reasons: inTheWay.map(issue => issue.message), issues: inTheWay });
  }
  return inSet;
}

/**
 * Approves a camera of a shot and hands it to the shot's Shot, made here when there is none. A camera that has not
 * changed since its last approval gets that one back, so the frames and takes made from it are current again.
 * Throws an `ApprovalRefusal` when the camera does not match its plan.
 */
export function approveCamera(project: FilmProject, target: {
  previs: VersionNode; scene: VersionNode; plan: ShotPlan; shot: PrevisShot; camera: ShotCamera;
  /** The plan of the 3D set the camera stands in. */
  set?: PlacePlan;
}): { shotId: string; warnings: ApprovalIssue[]; first: boolean } {
  const { previs, scene, plan, shot, camera } = target;
  if (notInSet(project, previs, plan.id, camera)) throw refuse(NOT_IN_SET_WORDS);
  const film = filmedCamera(project, target);
  const { durationSec, settings, spec, filmed, aspectRatio, layout, frames } = film;
  const issues = validatePrevisAgainstSpec(layout, spec, { lensFocalLength: settings?.lensFocalLength, aperture: settings?.aperture }, layout && {
    holdsDirection: previsHoldsScreenDirection(layout, filmed.cameraMovement, settings?.shotType),
    ...plannedDirections(layout, frames),
  });
  const blockers = issues.filter(issue => issue.severity === 'block');
  if (blockers.length) {
    throw refuse('The previs does not match the shot plan spec.', { reasons: blockers.map(issue => issue.message), issues: blockers });
  }
  const inSet = checkAgainstSet(project, target, film);
  const outside = invalidActionMarks(camera.actionMarks, durationSec);
  if (outside.length) {
    throw refuse(`Action marks must fall within the ${durationSec.toFixed(2)}s rehearsal duration.`, {
      reasons: outside.map(mark => `"${mark.label}" at ${mark.atSec.toFixed(2)}s exceeds ${durationSec.toFixed(2)}s.`),
    });
  }

  camera.plannedDurationSec = durationSec;
  if (snapshotChange(project, previs, plan.id, camera) !== 'current') {
    const context = resolveRehearsalContext(project, scene, plan, aspectRatio, previs, camera.id);
    camera.approvedRehearsal = {
      id: nanoid(12),
      cameraId: camera.id,
      cameraNumber: camera.number,
      durationSec,
      aspectRatio,
      fps: project.fps,
      camera: filmed as RehearsalSnapshot['camera'],
      context,
      action: rehearsalAction(context.panel),
      referenceUrl: context.panel.referenceUrl,
      detailLevel: 'look',
      blocking: structuredClone(layout),
      ownChanges: structuredClone(camera.changes),
      ...(camera.lightRig ? { ownLight: structuredClone(camera.lightRig) } : {}),
      ownCamera: structuredClone(settings ?? {}),
      ...(camera.actionMarks?.length ? { actionMarks: structuredClone(sortActionMarks(camera.actionMarks)) } : {}),
    };
    // Approving it is saying that it suits the plan as it is now.
    camera.madeFor = planFacts(plan);
  }
  shot.approved = camera.id;
  shot.inUse = camera.id;
  const existing = shotInPrevis(project, previs.id, plan.id);
  if (existing) adoptRehearsal(project, existing);
  const { id: shotId } = existing ?? createShot(project, scene, plan, { owner: previs });
  return { shotId, warnings: [...issues, ...inSet].filter(issue => issue.severity === 'warn'), first: !existing };
}
