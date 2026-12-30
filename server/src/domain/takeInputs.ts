// What a take leaves out because the chosen video workflow has no input for it. Shared by the server's review and the
// page, which must say so before the click that generates.
import { approvedKeyframes } from './shotBundleReadiness.js';

interface TakeInputs { endReference?: unknown; motionReference?: unknown; cleanMotionReference?: unknown }
type Shot = Parameters<typeof approvedKeyframes>[0] & { sourceRehearsal?: { clips?: unknown } };

export function unsentShotInputs(workflow: TakeInputs, shot: Shot): string[] {
  const notes: string[] = [];
  if (!workflow.endReference && approvedKeyframes(shot)?.end) {
    notes.push('This model has no input for an end frame, so it is not sent.');
  }
  if (!workflow.motionReference && !workflow.cleanMotionReference && shot.sourceRehearsal?.clips) {
    notes.push('This model has no input for the move. It gets the move in words.');
  }
  return notes;
}
