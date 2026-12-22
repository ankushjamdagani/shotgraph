import { effectiveBrief } from '../domain/creativeBrief.js';
import { lookPreset } from '../domain/lookPresets.js';
import { deriveTreatment, treatmentText } from '../domain/styleTreatment.js';
import { effectiveTreatment } from '../domain/treatment.js';
import type { FilmProject, VersionNode } from './projectService.js';

/** Derive Story-scoped style attributes purely from that Story's effective Treatment. */
export function resolveStoryStyle(project: FilmProject, target: VersionNode) {
  const resolvedTreatment = effectiveTreatment(project, target);
  const text = treatmentText([lookPreset(resolvedTreatment.lookPresetId)?.name, resolvedTreatment.lookWords].filter(Boolean).join(', '), resolvedTreatment.feel);
  const derived = deriveTreatment(text, effectiveBrief(project, target));
  return {
    renderStyle: derived.renderStyle,
    lightingMood: resolvedTreatment.lighting || derived.lightingMood,
    treatment: resolvedTreatment,
  };
}

export function refreshActiveStoryStyle(_project: FilmProject): void {
  // Story style is derived per Story from its effective Treatment at read time;
  // never write Treatment-derived values into shared project-level styleTokens.
}
