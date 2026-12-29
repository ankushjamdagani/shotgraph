import type { PlaceShotReason } from './placeStaging.js';

/** Why a batch left a shot without a new camera. */
export type CameraReason = PlaceShotReason | 'spec.skips_previs' | 'panel.removed' | 'panel.changed' | 'cancelled';

/** A sentence for the user, or undefined when there is nothing to say: already done, removed or cancelled. */
export function cameraReasonWords(reason: string | undefined, setName?: string): string | undefined {
  const set = setName ? `The 3D set of ${setName}` : 'The 3D set';
  switch (reason as CameraReason | undefined) {
    case 'set.shot_missing': return `${set} was made before this shot. Make the set again to include it, or set the camera up by hand.`;
    case 'set.no_plan': return `${set} has no plan, so cameras cannot be placed in it. Make the set again.`;
    case 'set.no_camera_keys': return `${set} has no camera for this shot.`;
    case 'panel.changed': return 'The shot changed while its camera was being set up. Try again.';
    default: return undefined;
  }
}

/** For someone who asked about this one shot: always a sentence. */
export function skippedShotWords(reason: CameraReason, setName?: string): string {
  const words = cameraReasonWords(reason, setName);
  if (words) return words;
  switch (reason) {
    case 'camera.approved': return 'This camera is approved.';
    case 'camera.placed': return 'This camera is already in a 3D set.';
    case 'camera.custom': return 'This camera has a custom path.';
    case 'already.has_changes': return 'This shot has its own layout.';
    case 'spec.skips_previs': return 'This shot needs no camera.';
    default: return 'This camera was not set up.';
  }
}
