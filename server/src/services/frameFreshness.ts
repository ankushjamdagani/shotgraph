import { castChanged, planSignature, shotFingerprint, type ApprovalStatus } from '../domain/shotBundleReadiness.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { keyframeStyleGate } from './styleConflictInputs.js';
import { basedOnImport, isFrameStale, STORYBOARD_FRAME_STYLES, type KeyframeEnd, type StoryboardFrame, type ShotPlan } from '../domain/storyboard.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { resolveStoryboardContext } from './storyboardContext.js';
import { buildStoryboardFramePrompt, framePromptCut, resolveShotComposition } from './storyboardFramePrompt.js';

export type FrameFreshness = 'fresh' | 'stale' | 'missing' | 'imported';

export function frameFreshness(
  project: FilmProject, board: VersionNode, panel: ShotPlan,
  frame: StoryboardFrame | undefined, which: KeyframeEnd,
  options: { style?: string; aspectRatio?: string }, shot?: VersionNode,
): FrameFreshness {
  if (!frame) return 'missing';
  if (basedOnImport(frame)) return 'imported';
  const aspectRatio = panel.aspectRatio || options.aspectRatio || resolveStoryboardContext(project, board).aspectRatio;
  const style = STORYBOARD_FRAME_STYLES.find(value => value === options.style) ?? frame.style ?? 'storyboard_sketch';
  if (isFrameStale(panel, frame, { aspectRatio, style, styleHash: computeStyleHash(project.styleTokens) }) || !frame.promptHash) return 'stale';
  const current = buildStoryboardFramePrompt({
    ...framePromptCut(project, board, panel, shot),
    panel, style, aspectRatio, which,
    supportedAspectRatios: frame.renderAspectRatio ? [frame.renderAspectRatio] : [],
    refinement:frame.refinement, keyframe: !!shot, referenceLimit: frame.madeFrom?.limit, composition: shot && resolveShotComposition(project, shot, which),
  });
  return current.promptHash === frame.promptHash ? 'fresh' : 'stale';
}

export function shotKeyframeFreshness(project: FilmProject, shot: VersionNode, frame: StoryboardFrame | undefined, which: KeyframeEnd): FrameFreshness {
  if (!frame || frame.kind !== 'keyframe' || frame.which !== which) return 'missing';
  if (basedOnImport(frame)) return 'imported';
  const found = resolvePlan(project, shot.id);
  if (!found || frame.compositionSource?.rehearsalId !== shot.sourceRehearsal?.id) return 'stale';
  return frameFreshness(project, found.planOwner, found.plan, frame, which, {}, shot);
}

export interface ShotApprovalState {
  status: ApprovalStatus;
  reasons: string[];
  start?: FrameFreshness;
  end?: FrameFreshness;
}

export function shotApprovalState(project: FilmProject, shot: VersionNode): ShotApprovalState {
  const keys = shot.keyframes;
  const approval = keys?.approval;
  if (!keys || !approval) return { status: 'none', reasons: [] };
  const first = keys.takes.find(t => t.id === approval.startFrameId);
  const last = keys.takes.find(t => t.id === approval.endFrameId);
  const start = shotKeyframeFreshness(project, shot, first, 'start');
  const end = approval.endFrameId ? shotKeyframeFreshness(project, shot, last, 'end') : undefined;
  const result = (status: ShotApprovalState['status'], ...reasons: string[]) => ({ status, reasons, start, end });
  const found = resolvePlan(project, shot.id);
  if (!found || start === 'missing' || end === 'missing') return result('invalid', 'Approved frame missing or assigned to the wrong end.');
  if (keys.endFrame === 'wanted' && !end) return result('incomplete', 'A current end keyframe is required.');
  const gate = keyframeStyleGate(project, shot.id);
  if ((gate.conflicts.length ? gate.fingerprint : undefined) !== approval.styleConflictFingerprint) return result('reconfirm', 'Style conflicts changed.');
  if (castChanged(project, shot)) return result('reconfirm', 'The cast or a look changed.');
  if (approval.keptFor === shotFingerprint(project, shot.id)) return result('approved');
  if (keys.endFrame === 'wanted' && end === 'stale') return result('incomplete', 'A current end keyframe is required.');
  if (start === 'stale' || end === 'stale') {
    const uncomposed = shot.sourceRehearsal && ((start === 'stale' && !first?.compositionSource) || (end === 'stale' && !last?.compositionSource));
    return result('stale', uncomposed ? 'Rehearsal adopted after this frame was drawn' : 'Keyframe inputs changed.');
  }
  if ((start === 'imported' || end === 'imported') && (approval.rehearsalId !== shot.sourceRehearsal?.id ||
    approval.planSignature !== planSignature(project, found.planOwner, found.plan))) return result('reconfirm', 'The plan or adopted rehearsal changed.');
  return result('approved');
}
