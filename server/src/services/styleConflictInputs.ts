import { lookPreset } from '../domain/lookPresets.js';
import { effectiveTreatment } from '../domain/treatment.js';
import {
  conflictFingerprint,
  negativeStyleConflicts,
  type StyleConflict,
  type StyleConflictSource,
} from '../domain/styleConflicts.js';
import type { FilmProject } from './projectService.js';

export interface StyleConflictLookInputs {
  lookTexts: string[];
  source: StyleConflictSource;
}

export interface KeyframeStyleGateResult {
  conflicts: StyleConflict[];
  fingerprint: string;
  source: StyleConflictSource;
}

export function styleConflictLookTexts(project: FilmProject, shotId: string): StyleConflictLookInputs {
  const target = project.nodes[shotId];
  const source: StyleConflictSource = { direction: 'shot', nodeId: shotId };
  const direction = target ? effectiveTreatment(project, target) : {};
  const treatment = (project.styleTokens?.imageTreatment as { renderStyle?: string } | undefined)?.renderStyle;
  const lookTexts = [lookPreset(direction.lookPresetId)?.name, direction.lookWords, treatment].filter(
    (text): text is string => typeof text === 'string' && text.trim().length > 0,
  );

  return { lookTexts, source };
}

/**
 * Computes style conflicts and their fingerprint for the keyframe-approval gate.
 */
export function keyframeStyleGate(
  project: FilmProject,
  shotId: string,
): KeyframeStyleGateResult {
  const { lookTexts, source } = styleConflictLookTexts(project, shotId);
  const negatives = Array.isArray(project.styleTokens?.negativeConstraints)
    ? (project.styleTokens.negativeConstraints as string[])
    : undefined;
  const conflicts = negativeStyleConflicts(negatives, lookTexts);
  return {
    conflicts,
    fingerprint: conflictFingerprint(conflicts),
    source,
  };
}
