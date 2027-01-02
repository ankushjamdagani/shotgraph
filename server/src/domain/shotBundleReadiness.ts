import { resolvePlan } from './shotPlan.js';
// Is a shot ready to become a ShotBundle? Pure: used by the project readiness report and by the bundle builder.
import { resolveGenerationAssets } from '../services/rehearsalContext.js';
import { castSignature, resolveNodeAssets } from './assets.js';
import { storyboardAspectRatio } from './aspectRatio.js';
import { computeStyleHash } from './styleTreatment.js';
import { basedOnImport, isFrameStale, shotPlanSignature } from './storyboard.js';

import type { FilmProject, RehearsalSnapshot, VersionNode } from '../services/projectService.js';
import { ADAPTER_CAPABILITIES } from '../services/videoAdapters/capabilities.js';
import { maxDuration } from '../services/videoAdapters/types.js';
import type { StoryboardFrame, ShotPlan } from './storyboard.js';

export type ApprovalStatus = 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';

export function approvedKeyframes(shot?: Pick<VersionNode, 'keyframes'>): { start: StoryboardFrame; end?: StoryboardFrame } | undefined {
  const keys = shot?.keyframes;
  if (!keys?.approval) return;
  const { startFrameId, endFrameId } = keys.approval;
  const start = keys.takes.find(t => t.kind === 'keyframe' && t.id === startFrameId && t.which === 'start');
  const end = keys.takes.find(t => t.kind === 'keyframe' && t.id === endFrameId && t.which === 'end');
  if (start) return { start, end };
}

/** Which camera a picture or take was made with, for the words "Made from camera 1". The number outlives the camera. */
export function madeWithCamera(rehearsal: Pick<RehearsalSnapshot, 'cameraId' | 'cameraNumber'> | undefined) {
  return rehearsal?.cameraId ? { cameraId: rehearsal.cameraId, cameraNumber: rehearsal.cameraNumber } : {};
}

export function generatedAgainst(shot: VersionNode) {
  const approval = shot.keyframes?.approval;
  if (approval) return { startFrameId: approval.startFrameId, endFrameId: approval.endFrameId, rehearsalId: shot.sourceRehearsal?.id, ...madeWithCamera(shot.sourceRehearsal) };
}

export function shotCutDurationSec(project: FilmProject, shot: VersionNode, panel?: ShotPlan): number | undefined {
  return shot.sourceRehearsal?.durationSec ?? shot.plannedDurationSec ?? panel?.duration
    ?? project.scenes.find(scene => scene.id === shot.sceneId)?.targetDurationSec;
}

export interface ShotBundleGap {
  code: 'keyframe_not_current' | 'no_panel' | 'no_keyframe' | 'keyframe_missing_image' | 'character_without_reference' | 'duration_out_of_range';
  message: string;
}

export function planSignature(project: FilmProject, board: VersionNode, panel: ShotPlan) {
  const aspectRatio = panel.aspectRatio || storyboardAspectRatio(board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  return shotPlanSignature(panel, { aspectRatio });
}

export function shotFingerprint(project: FilmProject, shotId: string) {
  const found = resolvePlan(project, shotId);
  if (!found?.shot) throw Object.assign(new Error('Shot plan not found.'), { statusCode: 404 });
  return JSON.stringify([found.planOwner.id, found.plan.id, planSignature(project, found.planOwner, found.plan), computeStyleHash(project.styleTokens), found.shot.sourceRehearsal?.id, shotCastSignature(project, found.shot)]);
}

export function shotCastSignature(project: FilmProject, shot: VersionNode) {
  return castSignature(resolveNodeAssets(project, shot.id));
}

/** Someone, or how they look, differs from what was approved. Keeping the approval on purpose stores the new cast. */
export function castChanged(project: FilmProject, shot: VersionNode): boolean {
  const approved = shot.keyframes?.approval?.castSignature;
  return approved !== undefined && approved !== shotCastSignature(project, shot);
}

/** Whether the approved frame still fits the plan, camera and cast. */
// Pure callers can check stored visual inputs. Server callers supply the full evaluation including the prompt hash.
export function currentInputs(project: FilmProject, shot: VersionNode, board: VersionNode, panel: ShotPlan) {
  const frames = approvedKeyframes(shot);
  const approval = shot.keyframes?.approval;
  if (!frames || !approval || (!frames.end && (shot.keyframes?.endFrame === 'wanted' || approval.endFrameId))) return false;
  if (castChanged(project, shot)) return false;
  if (approval.keptFor === shotFingerprint(project, shot.id)) return true;
  const aspectRatio = panel.aspectRatio || storyboardAspectRatio(board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  return [frames.start, frames.end].every(frame => {
    if (!frame) return true;
    if (basedOnImport(frame)) return approval.planSignature === planSignature(project, board, panel) && approval.rehearsalId === shot.sourceRehearsal?.id;
    return !!frame.promptHash && frame.compositionSource?.rehearsalId === shot.sourceRehearsal?.id &&
      !isFrameStale(panel, frame, { aspectRatio, style: frame.style ?? 'storyboard_sketch', styleHash: computeStyleHash(project.styleTokens) });
  });
}

/** Everything standing between this shot and a complete bundle. */
export function shotBundleGaps(project: FilmProject, shot: VersionNode, approvalStatus?: ApprovalStatus): ShotBundleGap[] {
  const gaps: ShotBundleGap[] = [];
  const found = resolvePlan(project, shot.id);
  if (!found) {
    return [{ code: 'no_panel', message: `${shot.title} is not linked to a shot plan, so it has no keyframe.` }];
  }
  const keyframes = approvedKeyframes(shot);
  if (!keyframes) {
    gaps.push({ code: 'no_keyframe', message: `${shot.title} has no approved keyframe. Approve one before any video is generated.` });
  } else if (!keyframes.start.mediaUrl || (keyframes.end && !keyframes.end.mediaUrl)) {
    gaps.push({ code: 'keyframe_missing_image', message: `${shot.title}'s approved keyframe has no image.` });
  }
  if (shot.keyframes?.approval && (approvalStatus ? approvalStatus !== 'approved' : !currentInputs(project, shot, found.planOwner, found.plan))) {
    gaps.push({ code: 'keyframe_not_current', message: shot.title + ' needs current keyframe approval.' });
  }
  const assets = resolveGenerationAssets(project, shot);
  for (const asset of assets) {
    if (project.assets?.[asset.id]?.category !== 'character') continue;
    if (!asset.mediaUrl) {
      gaps.push({ code: 'character_without_reference', message: `${asset.name} appears in ${shot.title} but their variant has no reference image.` });
    }
  }
  const cut = shotCutDurationSec(project, shot, found.plan);
  const longest = Math.max(...Object.values(ADAPTER_CAPABILITIES).map(capabilities => maxDuration(capabilities.durations)));
  if (cut !== undefined && cut > longest) {
    gaps.push({ code: 'duration_out_of_range', message: `${shot.title} needs ${Number(cut.toFixed(2))}s; no video provider generates more than ${longest}s in one clip.` });
  }
  return gaps;
}
