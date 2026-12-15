import { isFrameStale, STORYBOARD_FRAME_STYLES, type KeyframeEnd, type StoryboardFrame, type StoryboardPanel } from '../domain/storyboard.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { resolveStoryboardContext } from './storyboardContext.js';
import { buildStoryboardFramePrompt, framePromptCut, resolveKeyframeComposition } from './storyboardFramePrompt.js';

export type FrameFreshness = 'fresh' | 'stale' | 'missing' | 'imported';

export function frameFreshness(
  project: FilmProject, board: VersionNode, panel: StoryboardPanel,
  frame: StoryboardFrame | undefined, which: KeyframeEnd,
  options: { style?: string; aspectRatio?: string },
): FrameFreshness {
  if (!frame) return 'missing';
  if (frame.source === 'imported') return 'imported';
  const aspectRatio = panel.aspectRatio || options.aspectRatio || resolveStoryboardContext(project, board).aspectRatio;
  const style = STORYBOARD_FRAME_STYLES.find(value => value === options.style) ?? frame.style ?? 'storyboard_sketch';
  if (isFrameStale(panel, frame, { aspectRatio, style, styleHash: computeStyleHash(project.styleTokens) }) || !frame.promptHash) return 'stale';
  const current = buildStoryboardFramePrompt({
    ...framePromptCut(project, board, panel),
    panel, style, aspectRatio,
    supportedAspectRatios: frame.renderAspectRatio ? [frame.renderAspectRatio] : [],
    composition: resolveKeyframeComposition(project, board, panel, which),
  });
  return current.promptHash === frame.promptHash ? 'fresh' : 'stale';
}

export interface KeyframeApprovalState {
  start: FrameFreshness;
  end?: FrameFreshness;
  startFrameId?: string;
  endFrameId?: string;
}

export function keyframeApprovalFreshness(project: FilmProject, board: VersionNode, panel: StoryboardPanel): KeyframeApprovalState | undefined {
  if (!panel.keyframeApproval) return;
  const { startFrameId, endFrameId } = panel.keyframeApproval;
  const frames = [panel.frame, panel.endFrame, ...(panel.frameTakes ?? [])];
  const evaluate = (id: string, which: KeyframeEnd) => {
    const frame = frames.find(entry => entry?.id === id && (entry.which ?? 'start') === which);
    return frameFreshness(project, board, panel, frame, which, {});
  };
  return {
    startFrameId, start: evaluate(startFrameId, 'start'),
    ...(endFrameId ? { endFrameId, end: evaluate(endFrameId, 'end') } : {}),
  };
}
