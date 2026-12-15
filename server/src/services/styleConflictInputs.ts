import { effectiveDirection } from '../domain/direction.js';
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

/**
 * Resolves the look texts used to detect negative-constraint conflicts for a storyboard panel.
 * Prefers the panel's linked Shot effective direction when that Shot node exists, falling back
 * to the storyboard node's effective direction, and includes the project's image-treatment renderStyle.
 */
export function styleConflictLookTexts(
  project: FilmProject,
  boardNodeId: string,
  panelId: string,
): StyleConflictLookInputs {
  const board = project.nodes[boardNodeId];
  const panel = board?.storyboardPanels?.find((candidate) => candidate.id === panelId);
  const linkedShot = panel?.linkedShotId ? project.nodes[panel.linkedShotId] : undefined;
  const shotNode = linkedShot?.stage === 'shot' ? linkedShot : undefined;

  const target = shotNode ?? board;
  const source: StyleConflictSource = shotNode
    ? { direction: 'shot', nodeId: shotNode.id }
    : { direction: 'board', nodeId: board?.id ?? boardNodeId };

  const direction = target ? effectiveDirection(project, target) : {};
  const treatment = (project.styleTokens?.imageTreatment as { renderStyle?: string } | undefined)?.renderStyle;
  const lookTexts = [direction.look, treatment].filter(
    (text): text is string => typeof text === 'string' && text.trim().length > 0,
  );

  return { lookTexts, source };
}

/**
 * Computes style conflicts and their fingerprint for the keyframe-approval gate.
 */
export function keyframeStyleGate(
  project: FilmProject,
  boardNodeId: string,
  panelId: string,
): KeyframeStyleGateResult {
  const { lookTexts, source } = styleConflictLookTexts(project, boardNodeId, panelId);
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
