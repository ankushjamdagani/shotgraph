import { randomUUID } from 'node:crypto';
import { activePrevis } from '../domain/activeChoices.js';
import { conformTimelineOutput, framesToSeconds, type TimelineClip, type TimelineDocument, type TimelineLayer, type TimelineTransition } from '../domain/timeline.js';
import { bindPicture, followPreferredTakes, panelPicture, scenePictureKeys } from './filmTimeline.js';
import type { FilmProject, VersionNode } from './projectService.js';

/** One item of a list and the item before it that is not part of the scene, so it can go back to its place. */
type Placed<T> = { item: T; after?: string };

/** How a scene was cut under one of its Previs, kept while another one is chosen. */
export interface SceneEdit {
  fps: number;
  clips: Placed<TimelineClip>[];
  layers: Placed<TimelineLayer>[];
  lanes: TimelineDocument['lanes'];
  /** The transitions into the scene, by the clip that holds them. */
  leads: Record<string, TimelineTransition | null>;
  /** Placements and lines of the scene that were already added to the cut, and those the user edited. */
  sources: string[];
  edited: string[];
  /** The scene's shot list at the time: a shot removed since does not come back. */
  plans: string[];
}

function pick<T extends { id: string }>(items: T[], mine: (item: T) => boolean): Placed<T>[] {
  let after: string | undefined;
  return items.flatMap((item) => {
    if (mine(item)) return [{ item, after }];
    after = item.id;
    return [];
  });
}

const oneRun = (placed: Placed<unknown>[]) => placed.every((entry) => entry.after === placed[0].after);

/** Puts items back among `rest`. A block replaces a block where it now is; scattered items go behind their old neighbours. */
function put<T extends { id: string }>(rest: T[], placed: Placed<T>[], leaving: Placed<T>[], fallback = rest.length): T[] {
  const at = (after: string | undefined) => after === undefined ? 0 : rest.findIndex((item) => item.id === after) + 1;
  const now = leaving.length ? at(leaving[0].after) : fallback;
  const inPlace = leaving.length > 0 && oneRun(placed) && oneRun(leaving);
  const slots = new Map<number, T[]>();
  let last = now;
  for (const { item, after } of placed) {
    const known = after === undefined || rest.some((entry) => entry.id === after);
    if (inPlace) last = now;
    else if (known) last = at(after);
    slots.set(last, [...slots.get(last) ?? [], item]);
  }
  return Array.from({ length: rest.length + 1 }, (_, index) => [...slots.get(index) ?? [], ...rest.slice(index, index + 1)]).flat();
}

function dropImpossibleTransitions(doc: TimelineDocument) {
  doc.sequence.forEach((clip, index) => {
    const next = doc.sequence[index + 1];
    const incoming = doc.sequence[index - 1]?.transition?.frames ?? 0;
    const frames = clip.transition?.frames ?? 0;
    if (frames && (!next || frames >= Math.min(clip.frames, next.frames) || incoming + frames > clip.frames)) delete clip.transition;
  });
}

/** Points a scene's clips at the Shots of the Previs that is now active. They keep their ids, order and lengths. */
function rebind(project: FilmProject, doc: TimelineDocument, scene: VersionNode, clips: TimelineClip[]) {
  const panels = scene.shotList ?? [];
  const moved = clips.filter((clip) => {
    const planId = clip.panelOrigin ? clip.angle ?? clip.panelOrigin.itemId : project.nodes[clip.shotId ?? '']?.artifacts.metadata?.planId;
    const panel = panels.find((entry) => entry.id === planId);
    if (!panel) return false;
    const title = project.nodes[clip.sourceId ?? '']?.filmTimelineSource?.sceneTitle;
    bindPicture(project, clip, panelPicture(project, scene, panel, clip.id, title, panels.indexOf(panel), framesToSeconds(clip.frames, doc.fps)));
    clip.sourceStartSec = 0;
    return true;
  });
  followPreferredTakes(project, { ...doc, sequence: moved }, new Set(), {});
}

/**
 * Switches one scene of the open cut to another Previs, or to another version of the scene. The scene's clips and
 * the layers attached to them are kept under the Previs that is left, and those of the chosen one come back as they
 * were. A Previs seen for the first time starts from the cut as it is. No other scene or cut changes.
 */
export function switchScene(project: FilmProject, leave: VersionNode, enter: VersionNode, choose: () => void) {
  const cutId = project.activeWorkingCutId ?? '';
  const doc = project.timelines[cutId];
  const branch = (scene: VersionNode) => activePrevis(project, scene.id)?.id ?? scene.id;
  const left = branch(leave);
  choose();
  const entered = branch(enter);
  if (!doc || left === entered) return;

  const mine = (clip: TimelineClip) => !!clip.sceneId && clip.sceneId === leave.sceneId;
  const clips = pick(doc.sequence, mine);
  const clipIds = new Set(clips.map(({ item }) => item.id));
  const layers = pick(doc.layers, (layer) => clipIds.has(layer.attachmentId ?? ''));
  const keys = (scene: VersionNode, more: Placed<{ id: string }>[] = []) => new Set([...scenePictureKeys(scene), ...more.map(({ item }) => item.id)]);
  const own = keys(leave, [...clips, ...layers]);
  const anchors = new Set(clips.map(({ after }) => after));
  const edits = (project.sceneEdits ??= {})[cutId] ??= {};
  edits[left] = structuredClone({
    fps: doc.fps, clips, layers,
    lanes: doc.lanes.filter((lane) => layers.some(({ item }) => item.laneId === lane.id)),
    leads: Object.fromEntries(doc.sequence.filter((clip) => anchors.has(clip.id)).map((clip) => [clip.id, clip.transition ?? null])),
    sources: (doc.filmSources ?? []).filter((id) => own.has(id)),
    edited: (doc.filmEdited ?? []).filter((id) => own.has(id)),
    plans: (leave.shotList ?? []).map((plan) => plan.id),
  });

  const saved = edits[entered];
  delete edits[entered];
  const plans = new Set((enter.shotList ?? []).map((plan) => plan.id));
  if (!saved) {
    const kept = clips.filter(({ item }) => leave.id === enter.id || !item.panelOrigin || plans.has(item.angle ?? item.panelOrigin.itemId));
    const keptIds = new Set(kept.map(({ item }) => item.id));
    for (const { item } of kept) item.sceneId = enter.sceneId;
    doc.sequence = doc.sequence.filter((clip) => !clipIds.has(clip.id) || keptIds.has(clip.id));
    doc.layers = doc.layers.filter((layer) => !clipIds.has(layer.attachmentId ?? '') || keptIds.has(layer.attachmentId!));
    rebind(project, doc, enter, kept.map(({ item }) => item));
    dropImpossibleTransitions(doc);
    return;
  }

  const gone = new Set(saved.plans.filter((id) => !plans.has(id)));
  const restored = saved.clips.filter(({ item }) => !gone.has(item.panelOrigin?.itemId ?? ''));
  const attached = saved.layers.filter(({ item }) => restored.some((clip) => clip.item.id === item.attachmentId));
  // The project's frame rate may have changed meanwhile.
  conformTimelineOutput({ ...doc, fps: saved.fps, sequence: restored.map(({ item }) => item), layers: attached.map(({ item }) => item) }, doc.fps, project.aspectRatio);
  const layerIds = new Set(layers.map(({ item }) => item.id));
  const otherLayers = doc.layers.filter((layer) => !layerIds.has(layer.id));
  for (const { item } of attached) {
    if (otherLayers.some((layer) => layer.id === item.id)) item.id = randomUUID();
    const lane = saved.lanes.find((entry) => entry.id === item.laneId);
    if (lane && !doc.lanes.some((entry) => entry.id === lane.id)) doc.lanes.push(lane);
  }
  const others = doc.sequence.filter((clip) => !clipIds.has(clip.id));
  for (const clip of others) {
    const lead = saved.leads[clip.id];
    if (lead) clip.transition = lead;
    else if (lead === null) delete clip.transition;
  }
  const order = new Map(project.scenes.map((scene) => [scene.id, scene.order]));
  const later = others.findIndex((clip) => (order.get(clip.sceneId ?? '') ?? 0) > (order.get(enter.sceneId ?? '') ?? 0));
  doc.sequence = put(others, restored, clips, later < 0 ? others.length : later);
  doc.layers = put(otherLayers, attached, layers);
  const known = keys(enter, [...clips, ...layers, ...saved.clips, ...saved.layers]);
  doc.filmSources = [...(doc.filmSources ?? []).filter((id) => !known.has(id)), ...saved.sources];
  doc.filmEdited = [...(doc.filmEdited ?? []).filter((id) => !known.has(id)), ...saved.edited];
  dropImpossibleTransitions(doc);
}

/** Forgets a deleted node in the scene edits that are kept for later. */
export function forgetInSceneEdits(project: FilmProject, nodeId: string) {
  delete project.sceneEdits?.[nodeId];
  for (const edits of Object.values(project.sceneEdits ?? {})) {
    delete edits[nodeId];
    for (const edit of Object.values(edits)) {
      const gone = new Set(edit.clips.filter(({ item }) => item.shotId === nodeId || item.sourceId === nodeId).map(({ item }) => item.id));
      edit.clips = edit.clips.filter(({ item }) => !gone.has(item.id));
      edit.layers = edit.layers.filter(({ item }) => item.nodeId !== nodeId && !gone.has(item.attachmentId ?? ''));
    }
  }
}
