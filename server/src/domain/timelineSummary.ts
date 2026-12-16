import { classifyTimelineSource, hasCodeSource, hasVideoMedia, isTakeForShot } from './videoSources.js';
import { timelineFrames, framesToSeconds, type TimelineDocument } from './timeline.js';
interface SummaryNode { id: string; title: string; stage: string; type?: string; parentId: string | null; isStale?: boolean; shotId?: string; videoTakeArchived?: boolean; filmTimelineSource?: { placeholder: boolean }; artifacts: { mediaUrl?: string; metadata?: Record<string, any> } }
interface SummaryProject { nodes: Record<string, SummaryNode>; timelines: Record<string, TimelineDocument>; activeWorkingCutId?: string }
export function timelineSummary(project: SummaryProject, id: string) {
  const doc = project.timelines[id];
  if (!doc) return undefined;
  const rows = doc.sequence.map(clip => {
    const source = project.nodes[clip.sourceId ?? ''];
    // A code take plays its composition natively, so its source is what makes it playable.
    const attached = source?.type === 'source.motion' ? !!source.artifacts.metadata?.motionSourceRoot : !!source?.artifacts.mediaUrl;
    return { id: clip.id, title: project.nodes[clip.shotId ?? '']?.title ?? source?.title ?? 'Unassigned placement',
      source: source?.title ?? 'Choose a Take', durationSec: framesToSeconds(clip.frames, doc.fps), attached,
      // A newer source waiting in filmAlternatives (a redrawn keyframe) is the editor's "Update available": outdated too.
      stale: !!source?.isStale || !!doc.filmAlternatives?.[clip.id] };
  });
  return { width: doc.width, height: doc.height, fps: doc.fps, durationSec: framesToSeconds(timelineFrames(doc), doc.fps),
    rows, layerCount: doc.layers.length, missingCount: rows.filter(row => !row.attached).length, staleCount: rows.filter(row => row.stale).length };
}
export type TimelineSummary = NonNullable<ReturnType<typeof timelineSummary>>;
export type VideoDeliveryIntent = 'offline_edit' | 'master_conform';

export function evaluateVideoDelivery(project: SummaryProject, doc: TimelineDocument | undefined, intent: VideoDeliveryIntent) {
  const warnings: string[] = [];
  const blocked = (code: string, message: string) => ({ blocker: { code, message }, warnings });
  if (!doc) return blocked('NO_VIDEO', 'Open the timeline and add your Shots before exporting.');
  if (!doc.sequence.length) return blocked('NO_PLACEMENTS', 'Add Shots or rendered media to the Video timeline before exporting.');

  const unassigned = doc.sequence.filter(clip => !clip.sourceId);
  if (unassigned.length) return blocked('NO_SELECTED_TAKE', `Choose a Take for ${unassigned.map(clip => project.nodes[clip.shotId ?? '']?.title ?? 'an unassigned placement').join(', ')} in the Video timeline before exporting.`);

  const missing: string[] = [];
  const stills: string[] = [];
  const slates: string[] = [];
  const needsTake: string[] = [];
  for (const clip of doc.sequence) {
    const source = project.nodes[clip.sourceId ?? ''];
    const kind = classifyTimelineSource(source);
    const title = project.nodes[clip.shotId ?? '']?.title ?? source?.title ?? 'an unassigned placement';
    const still = kind === 'still';
    // Without a picture yet a placement plays its best stand-in (previs, schematic or slate card) as a still.
    const slate = kind === 'placeholder';
    // A code take renders natively during export.
    const playable = source && !source.videoTakeArchived && (still || slate || hasVideoMedia(source) || kind === 'motion' && hasCodeSource(source));
    if (!playable) missing.push(title);
    else if (still) stills.push(title);
    else if (slate) slates.push(title);
    if (still || slate || (clip.shotId && !isTakeForShot(source, clip.shotId))) needsTake.push(title);
  }
  if (intent === 'master_conform' && needsTake.length) {
    return blocked('REAL_TAKE_REQUIRED', `Master export requires a real video Take for ${[...new Set(needsTake)].join(', ')}. Replace the selected sources in the Video timeline.`);
  }
  if (missing.length) {
    return blocked('NO_MEDIA', `Choose a Take or add playable media for ${[...new Set(missing)].join(', ')} before exporting.`);
  }
  if (stills.length) warnings.push(`Offline export uses still images for ${[...new Set(stills)].join(', ')}.`);
  if (slates.length) warnings.push(`Offline export uses stand-in pictures for ${[...new Set(slates)].join(', ')}.`);
  return { blocker: undefined, warnings };
}

export function videoDeliveryIssue(project: SummaryProject) {
  return evaluateVideoDelivery(project, project.timelines[project.activeWorkingCutId ?? ''], 'offline_edit').blocker;
}
