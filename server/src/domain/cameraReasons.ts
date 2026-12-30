/** Marks the answer that asks whether sets should be made first. */
export const SETS_MISSING = 'sets_missing';

/** Why a batch left a shot without a new camera. */
export type CameraReason =
  | 'already.has_changes' | 'place.missing' | 'set.missing' | 'set.no_plan' | 'set.changed' | 'camera.approved' | 'camera.custom' | 'camera.placed'
  | 'spec.skips_previs' | 'panel.removed' | 'panel.changed' | 'cancelled';

/** A sentence for the user, or undefined when there is nothing to say: already done, removed or cancelled. */
export function cameraReasonWords(reason: string | undefined, setName?: string): string | undefined {
  const set = setName ? `The 3D set of ${setName}` : 'The 3D set';
  switch (reason as CameraReason | undefined) {
    case 'place.missing': return 'This shot has no place yet. Choose one in its plan, then set the camera up.';
    case 'set.missing': return `${setName ?? 'The place of this shot'} has no 3D set yet. Make it first.`;
    case 'set.no_plan': return `${set} has no plan, so cameras cannot be placed in it. Make the set again.`;
    case 'set.changed': return `${set} changed while the camera was being set up. Try again.`;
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
