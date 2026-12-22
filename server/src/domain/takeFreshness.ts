import type { VersionNode } from '../services/projectService.js';
import { generatedAgainst } from './shotBundleReadiness.js';

/** A generated take is flagged when the approved frames or camera moved on since it was made. */
export function takeFlag(shot: VersionNode, take: VersionNode): 'current' | 'frame_changed' | 'camera_changed' | 'imported' {
  if (!take.generatedAgainst) return 'imported';
  if (take.movedPlace) return 'camera_changed';
  const baseline = take.keptAgainst ?? take.generatedAgainst;
  const current = generatedAgainst(shot);
  if (!current || baseline.startFrameId !== current.startFrameId || baseline.endFrameId !== current.endFrameId) {
    return 'frame_changed';
  }
  if (baseline.rehearsalId !== current.rehearsalId) {
    return 'camera_changed';
  }
  return 'current';
}
