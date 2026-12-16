import { resolvePlan, scenePrevis } from '../domain/shotPlan.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { currentGenerationRehearsal } from './rehearsalContext.js';

export type ShotRehearsalState =
  | { kind: 'unrehearsed' }
  | { kind: 'adopted'; rehearsalId: string }
  | { kind: 'update_available'; rehearsalId: string; previsId: string; planId: string }
  | { kind: 'outdated' };

/** The Previs a Shot rehearses in (its parent, else the Scene's selected Previs) and its shot plan there. */
export function shotRehearsalCandidate(project: FilmProject, shot: VersionNode) {
  const resolved = resolvePlan(project.nodes, shot.id);
  if (!resolved) return undefined;
  const parent = project.nodes[shot.parentId ?? ''];
  const choices = project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'];
  const previs = parent?.stage === 'previs' ? parent : scenePrevis(project.nodes, resolved.scene.id, choices);
  return previs ? { previs, planId: resolved.plan.id } : undefined;
}

export function shotRehearsalState(project: FilmProject, shot: VersionNode): ShotRehearsalState {
  const candidate = shotRehearsalCandidate(project, shot);
  const current = candidate && currentGenerationRehearsal(project, candidate.previs, candidate.planId);
  if (!candidate || !current) return shot.sourceRehearsal ? { kind: 'outdated' } : { kind: 'unrehearsed' };
  if (current.id === shot.sourceRehearsal?.id) return { kind: 'adopted', rehearsalId: current.id };
  return { kind: 'update_available', rehearsalId: current.id, previsId: candidate.previs.id, planId: candidate.planId };
}
