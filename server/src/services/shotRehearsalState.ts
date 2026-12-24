import { resolvePlan } from '../domain/shotPlan.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { currentGenerationRehearsal } from './rehearsalContext.js';

export type ShotRehearsalState =
  | { kind: 'unrehearsed' }
  | { kind: 'adopted'; rehearsalId: string }
  | { kind: 'update_available'; rehearsalId: string }
  | { kind: 'outdated' };

/** Whether a Shot follows the approved camera of its own Previs. */
export function shotRehearsalState(project: FilmProject, shot: VersionNode): ShotRehearsalState {
  const { previs, plan } = resolvePlan(project, shot.id) ?? {};
  const current = currentGenerationRehearsal(project, previs, plan?.id);
  if (!current) return shot.sourceRehearsal ? { kind: 'outdated' } : { kind: 'unrehearsed' };
  if (current.id === shot.sourceRehearsal?.id) return { kind: 'adopted', rehearsalId: current.id };
  return { kind: 'update_available', rehearsalId: current.id };
}
