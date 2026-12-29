import { constrainPrevisToSpec, type PrevisLayout } from '../services/previsLayout.js';
import type { VersionNode } from '../services/projectService.js';
import { planShotTypeForCamera } from './rehearsalIntent.js';
import { stableStringify } from './shotBundle.js';
import { shotSpecFromPanel } from './shotSpec.js';
import type { ShotPlan } from './storyboard.js';

export type ShotCameraSettings = Pick<NonNullable<VersionNode['shotContextOverrides']>, 'shotType' | 'lensFocalLength' | 'cameraMovement'>;

/** The plan as this camera films it. */
export function effectivePlan(plan: ShotPlan, camera: ShotCameraSettings | undefined): ShotPlan {
  if (!camera) return plan;
  return {
    ...plan,
    ...(camera.shotType ? { shotType: planShotTypeForCamera(plan, camera.shotType) } : {}),
    ...(camera.lensFocalLength ? { lens: camera.lensFocalLength } : {}),
    ...(camera.cameraMovement ? { movement: camera.cameraMovement } : {}),
  };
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
