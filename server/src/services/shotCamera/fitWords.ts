import { setChangeSentence } from '../../domain/setChanges.js';
import type { CameraFit } from '../recheckCameras.js';
import { cameraProblemWords } from './check.js';

/** Why a camera needs a look after its 3D set changed. Empty when it still fits. */
export function cameraFitWords(fit: CameraFit): string {
  switch (fit.fit) {
    case 'fits': return '';
    case 'blocked': return cameraProblemWords(fit.problems[0]);
    case 'changed': return fit.seen.length ? `In its picture: ${setChangeSentence(fit.seen).replace(/^./, (first) => first.toLowerCase())}` : 'The set was made anew, so it cannot be compared.';
    case 'also_changed': return 'Its shot, light or people changed as well.';
    case 'unchecked': return 'Not checked against the detailed set yet.';
    case 'made_without_set': return 'Place it in the set, then approve it again.';
  }
}
