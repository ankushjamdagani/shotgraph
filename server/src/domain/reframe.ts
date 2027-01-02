import { constrainPrevisToSpec, type PrevisLayout } from '../services/previsLayout.js';
import type { VersionNode } from '../services/projectService.js';
import { activePrevis, type ChoiceProject } from './activeChoices.js';
import type { PlanNode } from './shotPlan.js';
import { parseRehearsalMove, planShotTypeForCamera } from './rehearsalIntent.js';
import { stableStringify } from './shotBundle.js';
import { shotCameraOf, type CameraOwner, type CameraProject } from './shotCameras.js';
import { shotSpecFromPanel } from './shotSpec.js';
import { shotViewpointSubject, type ShotPlan } from './storyboard.js';

export type ShotCameraSettings = Pick<NonNullable<VersionNode['shotContextOverrides']>, 'shotType' | 'seenFrom' | 'lensFocalLength' | 'cameraMovement'>;

/** The plan as this camera films it, for as long as it films. */
export function effectivePlan(plan: ShotPlan, camera: ShotCameraSettings | undefined, durationSec?: number): ShotPlan {
  if (!camera && durationSec === undefined) return plan;
  const seenFrom = camera?.seenFrom === 'straight' ? undefined : (camera?.seenFrom ?? plan.seenFrom);
  const { seenFrom: _prev, ...base } = plan;
  return {
    ...base,
    ...(seenFrom ? { seenFrom } : {}),
    ...(durationSec !== undefined ? { duration: durationSec } : {}),
    ...(camera?.shotType ? { shotType: planShotTypeForCamera(plan, camera.shotType) } : {}),
    ...(camera?.lensFocalLength ? { lens: camera.lensFocalLength } : {}),
    // The plan's own words stay as long as they mean the same move.
    ...(camera?.cameraMovement && !(plan.movement && parseRehearsalMove(plan.movement) === camera.cameraMovement) ? { movement: camera.cameraMovement } : {}),
  };
}

/** The plan as the camera that counts in the scene's active Previs films it. For whoever shows or times the shot; edits go to the plan itself. */
export function filmedPlan(project: ChoiceProject<PlanNode & CameraOwner> & CameraProject, sceneId: string, plan: ShotPlan): ShotPlan {
  const camera = shotCameraOf(project, activePrevis(project, sceneId), plan.id);
  return effectivePlan(plan, camera?.camera, camera?.plannedDurationSec);
}

type ViewpointAssets = Parameters<typeof shotViewpointSubject>[0];

export function cameraViewpointSubject(assets: ViewpointAssets, plan: ShotPlan, layout?: PrevisLayout, choosing = false) {
  if (!plan.seenFrom) return undefined;
  const camera = layout?.camera;
  if (camera) {
    if (plan.seenFrom === 'eyes' && camera.mount === 'pov' && camera.subjects[0]) return camera.subjects[0];
    if (plan.seenFrom === 'shoulder' && camera.shoulder && camera.subjects[1]) return camera.subjects[1];
    // When turning the dial, the other person becomes the wearer or foreground shoulder.
    if (choosing) {
      const other = camera.subjects[camera.mount === 'pov' ? 0 : 1]
        ?? layout.objects.find(o => o.kind === 'actor' && o.name !== camera.subjects[0])?.name;
      if (other) return other;
    }
  }
  return shotViewpointSubject(assets, plan);
}

/** The layout's framing after a camera choice: whatever depends on size, seenFrom, lens or move is worked out again. */
export function reframe(layout: PrevisLayout, plan: ShotPlan, before: ShotCameraSettings, after: ShotCameraSettings, assets?: ViewpointAssets): PrevisLayout['camera'] {
  const seenOf = (camera: ShotCameraSettings) => camera.seenFrom ?? plan.seenFrom ?? 'straight';
  const seen = seenOf(before) !== seenOf(after);
  const size = before.shotType !== after.shotType || seen;
  // The panel shows and saves this lens for a camera that names none, so saving it is not a change.
  const lensOf = (camera: ShotCameraSettings) => camera.lensFocalLength?.trim() || plan.lens?.trim() || '35mm Prime';
  const lens = lensOf(before) !== lensOf(after);
  const move = (before.cameraMovement || 'static') !== (after.cameraMovement || 'static');
  if (!layout.camera || !(size || lens || move)) return layout.camera;

  const camera = { ...layout.camera };
  if (size) {
    delete camera.fill;
    delete camera.anchor;
  }
  if (seen) {
    delete camera.shoulder;
    if (camera.mount === 'pov') delete camera.mount;
  }
  if (lens) delete camera.lensMm;
  if (move) camera.follow = after.cameraMovement === 'tracking' || after.cameraMovement === 'chase';

  // Only take the dependent fields back. The layout correction can also redirect or unmount a camera.
  const effective = effectivePlan(plan, after);
  const viewpointSubject = cameraViewpointSubject(assets, effective, layout, seen);
  const spec = shotSpecFromPanel(effective, { viewpointSubject });
  const corrected = constrainPrevisToSpec({ ...layout, camera }, spec).camera!;
  if (size) {
    camera.subjects = corrected.subjects;
    camera.fill = corrected.fill;
    camera.anchor = corrected.anchor;
  }
  if (seen) {
    if (corrected.shoulder) camera.shoulder = corrected.shoulder;
    else delete camera.shoulder;
    if (corrected.mount) camera.mount = corrected.mount;
    else delete camera.mount;
    camera.angle = corrected.angle;
  }
  if (lens) camera.lensMm = corrected.lensMm;
  return camera;
}

/** A layout edited from `base`, carried over to `now`, when only the framing changed in between. */
export function rebaseFraming(edited: PrevisLayout, base: PrevisLayout, now: PrevisLayout): PrevisLayout | undefined {
  const same = (a: unknown, b: unknown) => stableStringify(a ?? null) === stableStringify(b ?? null);
  if (!same({ ...base, camera: undefined }, { ...now, camera: undefined })) return undefined;
  if (!edited.camera || !base.camera || !now.camera) return same(base.camera, now.camera) ? edited : undefined;
  const camera: Record<string, unknown> = { ...now.camera };
  const from = base.camera as Record<string, unknown>, to = edited.camera as Record<string, unknown>;
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (same(from[key], to[key])) continue;
    if (to[key] === undefined) delete camera[key];
    else camera[key] = to[key];
  }
  return { ...edited, camera: camera as PrevisLayout['camera'] };
}
