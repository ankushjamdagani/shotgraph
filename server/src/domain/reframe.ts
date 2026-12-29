import { constrainPrevisToSpec, type PrevisLayout } from '../services/previsLayout.js';
import type { VersionNode } from '../services/projectService.js';
import { activePrevis, type ChoiceProject } from './activeChoices.js';
import type { PlanNode } from './shotPlan.js';
import { parseRehearsalMove, planShotTypeForCamera } from './rehearsalIntent.js';
import { stableStringify } from './shotBundle.js';
import { shotCameraOf, type CameraOwner, type CameraProject } from './shotCameras.js';
import { shotSpecFromPanel } from './shotSpec.js';
import type { ShotPlan } from './storyboard.js';

export type ShotCameraSettings = Pick<NonNullable<VersionNode['shotContextOverrides']>, 'shotType' | 'lensFocalLength' | 'cameraMovement'>;

/** The plan as this camera films it, for as long as it films. */
export function effectivePlan(plan: ShotPlan, camera: ShotCameraSettings | undefined, durationSec?: number): ShotPlan {
  if (!camera && durationSec === undefined) return plan;
  return {
    ...plan,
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

/** The layout's framing after a camera choice: whatever depends on size, lens or move is worked out again. */
export function reframe(layout: PrevisLayout, plan: ShotPlan, before: ShotCameraSettings, after: ShotCameraSettings): PrevisLayout['camera'] {
  const size = before.shotType !== after.shotType;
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
  if (lens) delete camera.lensMm;
  if (move) camera.follow = after.cameraMovement === 'tracking' || after.cameraMovement === 'chase';

  // Only take the dependent fields back. The layout correction can also redirect or unmount a camera.
  const spec = shotSpecFromPanel(effectivePlan(plan, after));
  const corrected = constrainPrevisToSpec({ ...layout, camera }, spec).camera!;
  if (size) {
    camera.subjects = corrected.subjects;
    camera.fill = corrected.fill;
    camera.anchor = corrected.anchor;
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
