import { framesToSeconds, type TimelineDocument, type TimelineClip } from './timeline.js';
import { renderSchematicSvg, shotSpecFromPanel } from './shotSpec.js';
import type { StoryboardPanel } from './storyboard.js';

interface PanelProject {
  aspectRatio?: string;
  nodes: Record<string, {
    storyboardPanels?: StoryboardPanel[];
    approvedRehearsal?: { frames?: { startUrl?: string } };
    filmTimelineSource?: { kind: string; ownerId: string; itemId: string; placeholder: boolean };
    artifacts: { mediaUrl?: string; metadata?: { aspectRatio?: string } };
  }>;
}

export function panelPreview(project: PanelProject, sourceId: string) {
  const source = project.nodes[sourceId], origin = source?.filmTimelineSource;
  if (source?.artifacts.mediaUrl || origin?.kind !== 'panel' || !origin.placeholder) return;
  const board = project.nodes[origin.ownerId];
  const panel = board?.storyboardPanels?.find(entry => entry.id === origin.itemId);
  if (!panel) return;
  const frame = project.nodes[panel.linkedPrevisId ?? '']?.approvedRehearsal?.frames?.startUrl;
  if (frame) return { file: frame };
  const svg = renderSchematicSvg(shotSpecFromPanel(panel), board.artifacts.metadata?.aspectRatio ?? project.aspectRatio);
  return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) };
}

export function timingPlan(project: PanelProject, doc: TimelineDocument, placementIds?: string[]) {
  const groups = new Map<string, TimelineClip[]>();
  for (const clip of doc.sequence) {
    if (!clip.panelOrigin) continue;
    const key = JSON.stringify([clip.panelOrigin.ownerId, clip.panelOrigin.itemId]);
    const group = groups.get(key) ?? [];
    group.push(clip);
    groups.set(key, group);
  }
  const changed = [], ambiguous = [];
  for (const clips of groups.values()) {
    if (placementIds && !clips.some(clip => placementIds.includes(clip.id))) continue;
    const { ownerId, itemId: panelId } = clips[0].panelOrigin!;
    const panel = project.nodes[ownerId]?.storyboardPanels?.find(entry => entry.id === panelId);
    if (!panel) continue;
    if (clips.length > 1) {
      ambiguous.push({ panelId, placementIds: clips.map(clip => clip.id) });
      continue;
    }
    const fromSec = panel.duration ?? 4, toSec = framesToSeconds(clips[0].frames, doc.fps);
    if (Math.abs(fromSec - toSec) < 1e-8) continue;
    const needsReapproval = !!(panel.keyframeApproval || project.nodes[panel.linkedPrevisId ?? '']?.approvedRehearsal);
    changed.push({ ownerId, panelId, fromSec, toSec, needsReapproval });
  }
  return { changed, ambiguous };
}
