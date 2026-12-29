import { activePrevis, activeShot, type ChoiceProject } from './activeChoices.js';
import { framesToSeconds, type TimelineDocument, type TimelineClip } from './timeline.js';
import { planPreviewPicture } from './planPicture.js';
import type { ShotPlan } from './storyboard.js';

import { filmedPlan } from './reframe.js';
import { approvedCameraOf, type CameraProject } from './shotCameras.js';

interface PanelProject extends Omit<ChoiceProject, 'nodes'> {
  aspectRatio?: string;
  assets?: CameraProject['assets'];
  nodes: Record<string, {
    id: string;
    stage: string;
    title: string;
    parentId?: string | null;
    versionOfId?: string;
    keyframes?: import('./storyboard.js').ShotKeyframes;
    shotList?: ShotPlan[];
    previsShots?: Record<string, import('../services/projectService.js').PrevisShot>;
    filmTimelineSource?: { kind: string; ownerId: string; itemId: string; placeholder: boolean };
    artifacts: { mediaUrl?: string; metadata?: { aspectRatio?: string } };
  }>;
}

export function panelPreview(project: PanelProject, sourceId: string) {
  const source = project.nodes[sourceId], origin = source?.filmTimelineSource;
  if (source?.artifacts.mediaUrl || origin?.kind !== 'panel' || !origin.placeholder) return;
  const board = project.nodes[origin.ownerId];
  const panel = board?.shotList?.find(entry => entry.id === origin.itemId);
  if (!panel) return;
  const picture = planPreviewPicture(project, board, panel, project.aspectRatio);
  if (picture.kind === 'previs') return { file: picture.file };
  if (picture.kind === 'schematic') return { url: picture.url };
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
    const { ownerId, itemId: planId } = clips[0].panelOrigin!;
    const panel = project.nodes[ownerId]?.shotList?.find(entry => entry.id === planId);
    if (!panel) continue;
    if (clips.length > 1) {
      ambiguous.push({ planId, placementIds: clips.map(clip => clip.id) });
      continue;
    }
    const fromSec = filmedPlan(project, ownerId, panel).duration ?? 4, toSec = framesToSeconds(clips[0].frames, doc.fps);
    // Filmed at this length, or already asked for in the plan.
    if ([fromSec, panel.duration].some(sec => sec !== undefined && Math.abs(sec - toSec) < 1e-8)) continue;
    const needsReapproval = !!(activeShot(project, ownerId, planId)?.keyframes?.approval || approvedCameraOf(project, activePrevis(project, ownerId), planId));
    changed.push({ ownerId, planId, fromSec, toSec, needsReapproval });
  }
  return { changed, ambiguous };
}
