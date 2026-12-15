import { resolvePlan } from '../domain/shotPlan.js';
import { selectedPanelPrevis } from '../domain/variantFamilies.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { currentGenerationRehearsal } from './rehearsalContext.js';

export type ShotRehearsalState =
  | { kind: 'unrehearsed' }
  | { kind: 'adopted'; rehearsalId: string }
  | { kind: 'update_available'; rehearsalId: string; previsId: string }
  | { kind: 'outdated' };

export function shotRehearsalCandidate(project: FilmProject, shot: VersionNode) {
  const resolved = resolvePlan(project.nodes, shot.id);
  if (!resolved || resolved.previs) return resolved?.previs;
  const choices = project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'];
  return selectedPanelPrevis(project.nodes, resolved.plan, choices);
}

export function shotRehearsalState(project: FilmProject, shot: VersionNode): ShotRehearsalState {
  const previs = shotRehearsalCandidate(project, shot);
  const current = currentGenerationRehearsal(project, previs);
  if (!previs || !current) return shot.sourceRehearsal ? { kind: 'outdated' } : { kind: 'unrehearsed' };
  if (current.id === shot.sourceRehearsal?.id) return { kind: 'adopted', rehearsalId: current.id };
  return { kind: 'update_available', rehearsalId: current.id, previsId: previs.id };
}
