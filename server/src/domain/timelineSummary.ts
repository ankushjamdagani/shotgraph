import { timelineFrames, framesToSeconds, type TimelineDocument } from './timeline.js';
interface SummaryNode { id: string; title: string; stage: string; type?: string; parentId: string | null; isStale?: boolean; artifacts: { mediaUrl?: string; metadata?: Record<string, any> } }
interface SummaryProject { nodes: Record<string, SummaryNode>; timelines: Record<string, TimelineDocument>; activeWorkingCutId?: string }
export function timelineSummary(project: SummaryProject, id: string) {
  const doc = project.timelines[id];
  if (!doc) return undefined;
  const rows = doc.sequence.map(clip => {
    const source = project.nodes[clip.sourceId ?? ''];
    const attached = doc.kind === 'motion' ? !!source?.artifacts.metadata?.motionSourceRoot : !!source?.artifacts.mediaUrl;
    return { id: clip.id, title: project.nodes[clip.shotId ?? '']?.title ?? source?.title ?? 'Unassigned placement',
      source: source?.title ?? 'Choose a Take', durationSec: framesToSeconds(clip.frames, doc.fps), attached, stale: !!source?.isStale };
  });
  return { kind: doc.kind, width: doc.width, height: doc.height, fps: doc.fps, durationSec: framesToSeconds(timelineFrames(doc), doc.fps),
    rows, layerCount: doc.layers.length, missingCount: rows.filter(row => !row.attached).length, staleCount: rows.filter(row => row.stale).length };
}
export type TimelineSummary = NonNullable<ReturnType<typeof timelineSummary>>;
export function videoDeliveryIssue(project: SummaryProject) {
  const doc = project.timelines[project.activeWorkingCutId ?? ''];
  if (!doc || doc.kind !== 'video') return { code: 'NO_VIDEO', message: 'Create a Video editor and add your Shots or rendered media before exporting.' };
  if (!doc.sequence.length) return { code: 'NO_PLACEMENTS', message: 'Add Shots or rendered media to the Video timeline before exporting.' };
  const unassigned = doc.sequence.filter(clip => !clip.sourceId);
  if (unassigned.length) return { code: 'NO_SELECTED_TAKE', message: `Choose a Take for ${unassigned.map(clip => project.nodes[clip.shotId ?? '']?.title ?? 'an unassigned placement').join(', ')} in the Video timeline before exporting.` };
  const missingMedia = doc.sequence.filter(clip => !project.nodes[clip.sourceId!]?.artifacts.mediaUrl);
  if (missingMedia.length) return { code: 'NO_MEDIA', message: `Generate, render, or import video for ${missingMedia.map(clip => project.nodes[clip.sourceId!]?.title ?? project.nodes[clip.shotId ?? '']?.title ?? 'the missing source').join(', ')} before exporting.` };
}
