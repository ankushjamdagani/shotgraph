import { resolvePlan } from './shotPlan.js';
// Is a shot ready to become a ShotBundle? Pure: used by the project readiness report and by the bundle builder.
import { resolveGenerationAssets } from '../services/rehearsalContext.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { ADAPTER_CAPABILITIES } from '../services/videoAdapters/capabilities.js';
import { maxDuration } from '../services/videoAdapters/types.js';
import type { StoryboardFrame, StoryboardPanel } from './storyboard.js';

/** The approved keyframe pictures of a panel, or undefined while none is approved (or the approved one is gone). */
export function approvedKeyframes(panel: StoryboardPanel): { start: StoryboardFrame; end?: StoryboardFrame } | undefined {
  const approval = panel.keyframeApproval;
  if (!approval) return undefined;
  const find = (id: string) => [panel.frame, panel.endFrame, ...(panel.frameTakes ?? [])].find(frame => frame?.id === id);
  const start = find(approval.startFrameId);
  if (!start) return undefined;
  const end = approval.endFrameId ? find(approval.endFrameId) : undefined;
  return { start, ...(end ? { end } : {}) };
}

export function shotCutDurationSec(project: FilmProject, shot: VersionNode, panel?: StoryboardPanel): number | undefined {
  return shot.sourceRehearsal?.durationSec ?? shot.plannedDurationSec ?? panel?.duration
    ?? project.scenes.find(scene => scene.id === shot.sceneId)?.targetDurationSec;
}

export interface ShotBundleGap {
  code: 'no_panel' | 'no_keyframe' | 'keyframe_missing_image' | 'character_without_reference' | 'duration_out_of_range';
  message: string;
}

/** Everything standing between this shot and a complete bundle. */
export function shotBundleGaps(project: FilmProject, shot: VersionNode): ShotBundleGap[] {
  const gaps: ShotBundleGap[] = [];
  const found = resolvePlan(project.nodes, shot.id);
  if (!found) {
    return [{ code: 'no_panel', message: `${shot.title} is not linked to a storyboard panel, so it has no keyframe.` }];
  }
  const keyframes = approvedKeyframes(found.plan);
  if (!keyframes) {
    gaps.push({ code: 'no_keyframe', message: `${shot.title} has no approved keyframe. Approve one before any video is generated.` });
  } else if (!keyframes.start.mediaUrl) {
    gaps.push({ code: 'keyframe_missing_image', message: `${shot.title}'s approved keyframe has no image.` });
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
