import type { PlaceShotReason } from './placeStaging.js';

export function skippedShotWords(reason: PlaceShotReason, setName?: string): string {
  const set = setName || 'This 3D set';
  switch (reason) {
    case 'camera.approved': return 'This camera is approved.';
    case 'camera.placed': return 'This camera is already in a 3D set.';
    case 'camera.custom': return 'This camera has a custom path.';
    case 'already.has_changes': return 'This shot has its own layout.';
    case 'set.no_plan': return `${set} has no readable plan.`;
    case 'set.shot_missing': return `${set} has no plan for this shot.`;
    case 'set.no_camera_keys': return `${set} has no camera keys for this shot.`;
  }
}
