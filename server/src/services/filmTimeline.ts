import { planPreviewPicture } from '../domain/planPicture.js';
import { activeScenes, activeShot } from '../domain/activeChoices.js';
import { DIALOGUE_TRAILING_PAUSE_SEC, SILENCE_DEFAULT_SEC, lineLengthSec, panelForBeat } from '../domain/beatTiming.js';
import { resolveActiveSoundTake } from '../domain/audio.js';
import { createHash, randomUUID } from 'node:crypto';
import { clipStarts, emptyTimeline, frameRate, framesToSeconds, layerFrames, secondsToFrames, timelineIssues, type TimelineClip, type TimelineDocument } from '../domain/timeline.js';
import { defaultMotionComposition } from '../domain/motionComposition.js';
import { preferredDialogueTake } from '../domain/voiceContracts.js';
import { angleOptions, inCut, type ShotPlan } from '../domain/storyboard.js';
import { classifyTimelineSource, isTakeForShot, videoSourceDuration } from '../domain/videoSources.js';
import { targetRuntimeSec } from '../domain/creativeBrief.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { alignedSourceStart } from '../domain/generationTiming.js';

export interface FilmTimelineSource {
  ownerId: string;
  itemId: string;
  kind: 'scene' | 'panel' | 'shot' | 'dialogue' | 'sound';
  placeholder: boolean;
  sceneTitle?: string;
  reference?: boolean;
}

type Candidate = {
  key: string;
  origin: FilmTimelineSource;
  title: string;
  duration: number;
  file?: string;
  shotId?: string;
};

const identity = (...parts: string[]) => 'film_' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);

/** The placement ids a Scene's shot list and its stand-in have in a cut. */
export function scenePictureKeys(scene: VersionNode) {
  const prefix = [scene.parentId ?? '', scene.artifacts.scriptSceneId ?? ''];
  return [identity(...prefix, 'scene'), ...(scene.shotList ?? []).map((panel) => identity(...prefix, 'panel', panel.coverageGroupId ?? panel.id))];
}

function pinSource(project: FilmProject, candidate: Candidate) {
  const audio = candidate.origin.kind === 'dialogue' || candidate.origin.kind === 'sound';
  const id = identity('source', candidate.key, candidate.origin.ownerId, candidate.origin.itemId, candidate.file ?? '', candidate.title);
  project.nodes[id] ??= {
    id, type: audio ? 'source.audio' : 'source.film-picture', stage: audio ? 'sound' : 'footage',
    title: candidate.title, parentId: null, prompt: '', modelEngine: 'external', versionLabel: 'v1',
    filmTimelineSource: candidate.origin,
    artifacts: audio
      ? { audioUrl: candidate.file, metadata: candidate.file ? { durationSec: candidate.duration } : {} }
      : { mediaUrl: candidate.file, metadata: { image: true } },
    metadata: { createdAt: new Date().toISOString(), status: candidate.file ? 'ready' : 'idle' },
  };
  return id;
}

export function panelPicture(project: FilmProject, board: VersionNode, panel: ShotPlan, key: string, sceneTitle: string | undefined,
  index: number, duration: number): Candidate {
  const picture = planPreviewPicture(project, board, panel, project.aspectRatio);
  const file = picture.kind === 'frame' || picture.kind === 'reference' ? picture.file : undefined;
  return {
    key, origin: { ownerId: board.id, itemId: panel.id, kind: 'panel', sceneTitle,
      placeholder: picture.kind !== 'frame', reference: picture.kind === 'reference' },
    file, duration: panel.duration ?? duration, title: panel.label || `Panel ${index + 1}`, shotId: activeShot(project, board.id, panel.id)?.id,
  };
}

export function bindPicture(project: FilmProject, clip: TimelineClip, picture: Candidate, sourceId?: string) {
  clip.sourceId = sourceId ?? pinSource(project, picture);
  clip.panelOrigin = { ownerId: picture.origin.ownerId, itemId: picture.origin.itemId };
  const shot = project.nodes[picture.shotId ?? ''];
  clip.shotId = shot?.stage === 'shot' && shot.sceneId === clip.sceneId ? shot.id : undefined;
}

export function switchAngle(project: FilmProject, timelineId: string, placementId: string, planId: string) {
  const doc = project.timelines[timelineId];
  const clip = doc?.sequence.find(item => item.id === placementId);
  if (!clip || !clip.panelOrigin) throw Object.assign(new Error('Shot list placement not found.'), { statusCode: 404 });
  const board = project.nodes[clip.panelOrigin.ownerId];
  const panels = board?.shotList ?? [];
  const panel = angleOptions(panels, clip.panelOrigin.itemId).find(item => item.id === planId);
  if (!panel) throw Object.assign(new Error('Choose an angle from this coverage group.'), { statusCode: 422 });
  if (clip.panelOrigin.itemId !== planId) {
    const shot = activeShot(project, board.id, panel.id);
    const take = project.nodes[doc.takes?.[shot?.id ?? ''] ?? ''];
    const useTake = shot?.stage === 'shot' && shot.sceneId === clip.sceneId && isTakeForShot(take, shot.id);
    if (useTake) {
      const duration = videoSourceDuration(take);
      if (!Number.isFinite(duration) || duration + 0.001 < clip.sourceStartSec + framesToSeconds(clip.frames, doc.fps)) {
        throw Object.assign(new Error('The angle take does not cover the placement trim.'), { statusCode: 422 });
      }
    }
    const title = project.nodes[clip.sourceId ?? '']?.filmTimelineSource?.sceneTitle;
    bindPicture(project, clip, panelPicture(project, board, panel, clip.id, title, panels.indexOf(panel),
      framesToSeconds(clip.frames, doc.fps)), useTake ? take.id : undefined);
    if (doc.filmAlternatives) delete doc.filmAlternatives[clip.id];
  }
  clip.angle = panel.id;
}

function fail(message: string, statusCode: number): never {
  throw Object.assign(new Error(message), { statusCode });
}

/** Stars a take in one cut version, the open one unless told otherwise; the first pick opens the first cut. */
export function pickTake(project: FilmProject, shotId: string, takeId: string, timelineId?: string) {
  if (!timelineId && !project.timelines[project.activeWorkingCutId ?? '']) openFilmTimeline(project);
  const doc = project.timelines[timelineId ?? project.activeWorkingCutId!];
  if (!doc) fail('Cut version not found.', 404);
  (doc.takes ??= {})[shotId] = takeId;
}

/** Plays a take in one placement, keeping its trim where the take is long enough and shortening the clip where it is not. */
export function playTakeAt(project: FilmProject, timelineId: string, clipId: string, take: VersionNode) {
  const doc = project.timelines[timelineId];
  const clip = doc?.sequence.find((entry) => entry.id === clipId);
  if (!clip || clip.shotId !== take.parentId) fail('This shot is no longer in the cut.', 404);
  const duration = videoSourceDuration(take);
  const before = { ...clip };
  clip.sourceId = take.id;
  if (duration !== undefined && Number.isFinite(duration)) {
    clip.frames = Math.max(1, Math.min(clip.frames, Math.floor((duration + 0.001) * frameRate(doc.fps))));
    clip.sourceStartSec = Math.max(0, Math.min(clip.sourceStartSec, duration - framesToSeconds(clip.frames, doc.fps)));
  }
  if (clip.frames < before.frames && timelineIssues(doc).length) {
    Object.assign(clip, before);
    fail('This take is too short for the transitions around the shot. Shorten them first.', 422);
  }
  if (doc.filmAlternatives) delete doc.filmAlternatives[clip.id];
}

/** Shots and script lines moved from one scene to another: their clips and layers keep their edits and follow. */
export function moveFilmPanels(project: FilmProject, move: {
  scriptId: string; from: VersionNode; to: VersionNode; plans: ShotPlan[]; shotIds: ReadonlySet<string>; elementIds: string[];
}) {
  const { scriptId, from, to, shotIds } = move;
  const renamed = new Map<string, string>();
  const rename = (...parts: string[]) => renamed.set(
    identity(scriptId, from.artifacts.scriptSceneId!, ...parts), identity(scriptId, to.artifacts.scriptSceneId!, ...parts));
  for (const plan of move.plans) rename('panel', plan.coverageGroupId ?? plan.id);
  for (const id of move.elementIds) { rename('dialogue', id); rename('sound', id); }
  const key = (id: string) => renamed.get(id) ?? id;
  const planIds = new Set(move.plans.map((plan) => plan.id));
  for (const node of Object.values(project.nodes)) {
    const origin = node.filmTimelineSource;
    if (origin?.ownerId === from.id && planIds.has(origin.itemId)) origin.ownerId = to.id;
  }
  for (const doc of Object.values(project.timelines)) {
    for (const clip of doc.sequence) {
      if (!renamed.has(clip.id) && !shotIds.has(clip.shotId ?? '')) continue;
      clip.id = key(clip.id);
      clip.sceneId = to.sceneId;
      if (clip.panelOrigin?.ownerId === from.id) clip.panelOrigin.ownerId = to.id;
    }
    for (const layer of doc.layers) {
      layer.id = key(layer.id);
      if (layer.attachmentId) layer.attachmentId = key(layer.attachmentId);
    }
    if (doc.filmSources) doc.filmSources = doc.filmSources.map(key);
    if (doc.filmEdited) doc.filmEdited = doc.filmEdited.map(key);
    if (doc.filmAlternatives) {
      doc.filmAlternatives = Object.fromEntries(Object.entries(doc.filmAlternatives).map(([id, value]) => [key(id), value]));
    }
  }
}

/** The cut versions of one Script, oldest first. */
export function scriptCutIds(project: FilmProject, scriptId: string) {
  return Object.keys(project.timelines).filter((id) => project.timelines[id].filmSources && project.timelines[id].filmScriptId === scriptId);
}

function addCut(project: FilmProject, id: string, title: string, scriptId: string | undefined, from?: TimelineDocument) {
  const size = from ?? defaultMotionComposition(1, project.fps, project.aspectRatio);
  project.nodes[id] = {
    id, type: 'editor.video', stage: 'assembly', title, parentId: null,
    prompt: '', modelEngine: 'external', versionLabel: 'v1', artifacts: {},
    // Its output port carries Export nodes until Export moves to the header (Phase 9).
    ...getDefaultPortsForType('editor.video'),
    metadata: { createdAt: new Date().toISOString(), status: 'ready' },
  };
  const doc = from ? structuredClone(from) : emptyTimeline(size.fps, size.width, size.height);
  doc.filmSources ??= [];
  doc.filmScriptId = scriptId;
  for (const [lane, name] of [['editorial-dialogue', 'Dialogue'], ['editorial-sound', 'Sound']]) {
    if (!doc.lanes.some((entry) => entry.id === lane)) doc.lanes.push({ id: lane, name, kind: 'sound', muted: false, volume: 1 });
  }
  project.timelines[id] = doc;
  // Variants chosen before the Script had a cut are the first cut's choices.
  const chosen = project.variantChoices?.[scriptId ?? ''];
  if (chosen) project.variantChoices![id] = structuredClone(chosen);
  return id;
}

export function activateCut(project: FilmProject, id: string) {
  project.activeWorkingCutId = id;
  project.activeSinkNodeId = id;
  const scriptId = project.timelines[id]?.filmScriptId;
  if (scriptId) (project.scriptCuts ??= {})[scriptId] = id;
}

/** The cut a Script was last seen in, or its first one. */
function scriptCut(project: FilmProject, scriptId: string | undefined) {
  const remembered = project.scriptCuts?.[scriptId ?? ''];
  if (remembered && project.timelines[remembered]?.filmScriptId === scriptId) return remembered;
  return scriptId ? scriptCutIds(project, scriptId)[0] : undefined;
}

/** Opens the active Script's cut, or the active Story's empty one while it has no Script. */
export function openFilmTimeline(project: FilmProject): boolean {
  const active = project.activeWorkingCutId;
  if (active && project.timelines[active]?.filmSources) return false;
  const first = identity('timeline', project.id);
  const own = identity('timeline', project.id, project.activeScriptId ?? project.activeStoryId ?? '');
  const free = Object.keys(project.timelines).find((id) => !project.timelines[id].filmSources);
  const id = (active && project.timelines[active] ? active : undefined) ?? scriptCut(project, project.activeScriptId) ?? free
    ?? (project.timelines[own] ? own : addCut(project, project.timelines[first] ? own : first, 'Cut 1', project.activeScriptId));
  project.timelines[id].filmSources ??= [];
  activateCut(project, id);
  return true;
}

/** A new cut version of the active Script: a copy of the open cut, or a fresh assembly. Both start with its Previs and takes. */
export function createCutVersion(project: FilmProject, title: string, start: 'copy' | 'assembly') {
  const current = project.timelines[project.activeWorkingCutId ?? ''];
  if (!current?.filmSources) fail('Open the timeline before adding a cut version.', 409);
  const scriptId = current.filmScriptId ?? project.activeScriptId;
  const id = identity('timeline', project.id, randomUUID());
  const from = project.activeWorkingCutId!;
  if (start === 'copy') {
    addCut(project, id, title, scriptId, current);
    if (project.sceneEdits?.[from]) project.sceneEdits[id] = structuredClone(project.sceneEdits[from]);
  } else {
    const blank = emptyTimeline(current.fps, current.width, current.height);
    addCut(project, id, title, scriptId, { ...blank, filmSources: [], takes: current.takes });
  }
  if (project.variantChoices?.[from]) project.variantChoices[id] = structuredClone(project.variantChoices[from]);
  activateCut(project, id);
  return id;
}

export function deleteCutVersion(project: FilmProject, cutId: string) {
  const doc = project.timelines[cutId];
  if (!doc) fail('Cut version not found.', 404);
  const siblings = doc.filmScriptId ? scriptCutIds(project, doc.filmScriptId) : Object.keys(project.timelines);
  if (siblings.length < 2) fail('A Script keeps at least one cut version.', 409);
  const at = siblings.indexOf(cutId);
  delete project.timelines[cutId];
  for (const node of Object.values(project.nodes)) if (node.parentId === cutId) delete project.nodes[node.id];
  delete project.nodes[cutId];
  delete project.variantChoices?.[cutId];
  delete project.sceneEdits?.[cutId];
  for (const edge of Object.keys(project.edges ?? {})) {
    const entry = project.edges![edge];
    if (entry.sourceNodeId === cutId || entry.targetNodeId === cutId) delete project.edges![edge];
  }
  if (project.activeWorkingCutId === cutId || project.scriptCuts?.[doc.filmScriptId ?? ''] === cutId)
    activateCut(project, siblings[at + 1] ?? siblings[at - 1]);
}

/** Switching the Active Script opens that Script's last cut version, or its first one. */
export function followActiveScript(project: FilmProject) {
  const active = project.timelines[project.activeWorkingCutId ?? ''];
  const scriptId = project.activeScriptId;
  if (!scriptId || project.nodes[scriptId]?.stage !== 'script' || active && !active.filmSources) return;
  if (!active && !Object.values(project.timelines).some((doc) => doc.filmSources)) return;
  if (active && (active.filmScriptId === scriptId || !active.filmScriptId && !scriptCut(project, scriptId))) {
    active.filmScriptId = scriptId;
    activateCut(project, project.activeWorkingCutId!);
    return;
  }
  const own = identity('timeline', project.id, scriptId);
  activateCut(project, scriptCut(project, scriptId) ?? addCut(project, project.timelines[own] ? identity(own, randomUUID()) : own, 'Cut 1', scriptId,
    active && { ...emptyTimeline(active.fps, active.width, active.height), filmSources: [] }));
}

/** Collect after projecting the active cut, while the project save lock is held. */
export function collectOrphanFilmPictures(project: FilmProject) {
  const referenced = new Set<string>();
  for (const timeline of Object.values(project.timelines)) {
    for (const clip of timeline.sequence) {
      if (clip.sourceId) referenced.add(clip.sourceId);
    }
    for (const layer of timeline.layers) referenced.add(layer.nodeId);
    for (const alternative of Object.values(timeline.filmAlternatives ?? {})) referenced.add(alternative);
  }
  for (const edit of Object.values(project.sceneEdits ?? {}).flatMap((edits) => Object.values(edits))) {
    for (const { item } of edit.clips) if (item.sourceId) referenced.add(item.sourceId);
  }
  for (const [id, node] of Object.entries(project.nodes)) {
    if (node.type === 'source.film-picture' && classifyTimelineSource(node) === 'placeholder' &&
        !node.artifacts.mediaUrl && !node.artifacts.audioUrl && !referenced.has(id)) {
      delete project.nodes[id];
    }
  }
}

/**
 * Best available picture: wherever a Shot is placed, the placement plays the Shot's ★ take. A placement the
 * user edited keeps its take and is offered the ★ take as an update instead; so is one the take cannot cover.
 * Clearing or archiving the ★ take returns an unedited placement to its stand-in picture.
 */
export function followPreferredTakes(project: FilmProject, doc: TimelineDocument, edited: Set<string>, alternatives: Record<string, string>) {
  for (const clip of doc.sequence) {
    const shot = project.nodes[clip.shotId ?? ''];
    if (shot?.stage !== 'shot') continue;
    const take = project.nodes[doc.takes?.[shot.id] ?? ''];
    const current = project.nodes[clip.sourceId ?? ''];
    const standIn = !!current?.filmTimelineSource && clip.sourceStartSec === 0;
    const onTake = !!current && !current.filmTimelineSource && (current.parentId === shot.id || current.shotId === shot.id);
    if (!isTakeForShot(take, shot.id)) {
      if (onTake && !edited.has(clip.id) && clip.panelOrigin) {
        const board = project.nodes[clip.panelOrigin.ownerId];
        const panels = board?.shotList ?? [];
        const panel = panels.find((entry) => entry.id === (clip.angle ?? clip.panelOrigin!.itemId));
        if (board && panel) {
          bindPicture(project, clip, panelPicture(project, board, panel, clip.id, undefined, panels.indexOf(panel), framesToSeconds(clip.frames, doc.fps)));
          clip.sourceStartSec = 0;
        }
      }
      continue;
    }
    if (clip.sourceId === take.id) continue;
    const duration = videoSourceDuration(take);
    const start = alignedSourceStart(take, clip.frames, doc.fps, duration).sourceStartSec;
    const covers = Number.isFinite(duration) && duration + 0.001 >= start + framesToSeconds(clip.frames, doc.fps);
    if ((!edited.has(clip.id) || standIn) && covers && (!current || current.filmTimelineSource || onTake)) {
      clip.sourceId = take.id;
      clip.sourceStartSec = start;
      clip.shotId = shot.id;
      delete alternatives[clip.id];
    } else {
      alternatives[clip.id] = take.id;
    }
  }
}

/** Runs inside the project save lock, after screenplay dialogue has been refreshed. */
export function populateFilmTimeline(project: FilmProject) {
  followActiveScript(project);
  const doc = project.timelines[project.activeWorkingCutId ?? ''];
  if (!doc?.filmSources) return;
  // A Story without a Script has an empty film, never another Story's.
  if (!project.activeScriptId && project.activeStoryId) return;
  const script = project.nodes[project.activeScriptId ?? doc.filmScriptId ?? '']
    ?? Object.values(project.nodes).find((node) => node.stage === 'script' && !node.versionOfId);
  const scenes = script?.stage === 'script' ? script.artifacts.scenes ?? [] : [];
  if (!script || script.stage !== 'script') return;
  const sceneNodes = activeScenes(project, script.id);
  const seen = new Set(doc.filmSources);
  const edited = new Set(doc.filmEdited);
  const alternatives: Record<string, string> = {};
  const frameLength = (seconds: number) => Math.max(1, secondsToFrames(seconds, doc.fps));
  const defaultDuration = Math.max(1, targetRuntimeSec(project) / Math.max(1, scenes.length));
  doc.filmScriptId = script.id;
  // The film plays the active Script's scenes only: clips of another Script's scenes, or of orphaned
  // (deleted) scenes, leave the timeline with the layers attached to them, edited or not.
  const activeSceneIds = new Set([
    ...project.scenes.filter((s) => s.scriptId === script.id).map((s) => s.id),
    ...scenes.map((screenplay) => screenplay.id),
  ]);
  const dropped = new Set(doc.sequence.filter((clip) => clip.sceneId && !activeSceneIds.has(clip.sceneId)).map((clip) => clip.id));
  if (dropped.size) {
    doc.sequence = doc.sequence.filter((clip) => !dropped.has(clip.id));
    doc.layers = doc.layers.filter((layer) => !layer.attachmentId || !dropped.has(layer.attachmentId));
    for (const id of dropped) { seen.delete(id); edited.delete(id); }
    doc.filmEdited = [...edited];
  }
  const projections = scenes.map(screenplay => {
    const scene = sceneNodes.find((node) => node.artifacts.scriptSceneId === screenplay.id);
    const sceneId = scene?.sceneId ?? screenplay.id;
    const production = project.scenes.find((entry) => entry.id === sceneId);
    const duration = scene?.plannedDurationSec ?? production?.targetDurationSec ?? defaultDuration;
    const sceneKey = identity(script.id, screenplay.id, 'scene');
    const prefix = [script.id, screenplay.id];
    const panels = scene?.shotList ?? [];
    const selected = panels.filter(inCut).map(panel => {
      const key = identity(...prefix, 'panel', panel.coverageGroupId ?? panel.id);
      const clip = doc.sequence.find(entry => entry.id === key);
      const chosen = clip?.angle && angleOptions(panels, panel.id).find(option => option.id === clip.angle);
      if (clip?.angle && !chosen) delete clip.angle;
      return { key, panel: chosen || panel };
    });
    const pictures: Candidate[] = scene ? selected.map(({ key, panel }, index) =>
      panelPicture(project, scene, panel, key, screenplay.slugline, index, duration / selected.length)) : [];
    if (!pictures.length) pictures.push({
      key: sceneKey, origin: { ownerId: scene?.id ?? script.id, itemId: screenplay.id, kind: 'scene', sceneTitle: screenplay.slugline, placeholder: true },
      title: screenplay.slugline, duration,
    });
    return { screenplay, scene, sceneId, sceneKey, prefix, pictures, selected };
  });
  const live = new Set(projections.flatMap(({ pictures, screenplay, prefix }) => [
    ...pictures.map(candidate => candidate.key),
    ...screenplay.elements.flatMap(beat => beat.kind === 'dialogue' ? [identity(...prefix, 'dialogue', beat.id)] :
      beat.kind === 'cue' && ['sound', 'music'].includes(beat.cueType) ? [identity(...prefix, 'sound', beat.id)] : []),
  ]));
  const isPlaceholder = (sourceId?: string) => {
    const node = project.nodes[sourceId ?? ''];
    return node?.filmTimelineSource?.placeholder && !node.artifacts.mediaUrl && !node.artifacts.audioUrl;
  };
  const attachmentIds = new Set(doc.layers.flatMap(layer => layer.attachmentId ? [layer.attachmentId] : []));
  const protectedClip = (clip: TimelineClip, index: number) =>
    edited.has(clip.id) || !!clip.angle || clip.sourceStartSec !== 0 || clip.volume !== 1 || clip.transition ||
    doc.sequence[index - 1]?.transition || attachmentIds.has(clip.id);
  const replacedSceneKeys = new Set(projections.filter(({ pictures, sceneKey }) => pictures[0].key !== sceneKey).map(({ sceneKey }) => sceneKey));
  doc.sequence = doc.sequence.filter((clip, index) =>
    !seen.has(clip.id) || live.has(clip.id) || replacedSceneKeys.has(clip.id) || !isPlaceholder(clip.sourceId) || protectedClip(clip, index));
  doc.layers = doc.layers.filter(layer => !seen.has(layer.id) || live.has(layer.id) ||
    !isPlaceholder(layer.nodeId) || edited.has(layer.id) || layer.attachmentId || layer.sourceStartSec ||
    layer.volume !== 1 || layer.fadeInFrames || layer.fadeOutFrames || layer.laneId !== (project.nodes[layer.nodeId]?.filmTimelineSource?.kind === 'sound' ? 'editorial-sound' : 'editorial-dialogue'));
  // Keep user deletions as tombstones, but let an upstream beat reappear after an automatic removal.
  for (const key of seen) {
    if (!live.has(key) && !edited.has(key) && !doc.sequence.some(clip => clip.id === key) && !doc.layers.some(layer => layer.id === key)) {
      seen.delete(key);
    }
  }

  for (const { sceneId, sceneKey, pictures } of projections) {
    const createClip = (candidate: Candidate, frames = frameLength(candidate.duration)): TimelineClip => ({
      panelOrigin: candidate.origin.kind === 'panel' ? { ownerId: candidate.origin.ownerId, itemId: candidate.origin.itemId } : undefined,
      id: candidate.key, sceneId, shotId: project.nodes[candidate.shotId ?? '']?.sceneId === sceneId ? candidate.shotId : undefined,
      sourceId: pinSource(project, candidate), sourceStartSec: 0, volume: 1, frames,
    });
    const pending = pictures.filter(({ key }) => !seen.has(key));
    const blankIndex = doc.sequence.findIndex((clip) => clip.id === sceneKey);
    const blank = doc.sequence[blankIndex];
    if (!blank && edited.has(sceneKey) && !doc.sequence.some(clip => clip.sceneId === sceneId)) continue;
    if (blank && pending.length && pending[0].key !== sceneKey) {
      if (!isPlaceholder(blank.sourceId) || protectedClip(blank, blankIndex)) continue;
      doc.sequence.splice(blankIndex, 1, ...pending.map(candidate => createClip(candidate)));
      pending.forEach(({ key }) => seen.add(key));
    }
    for (const candidate of pictures) {
      const placement = doc.sequence.find(({ id }) => id === candidate.key);
      const source = project.nodes[placement?.sourceId ?? ''];
      // The placement id is derived from the panel slot, so the slot names its origin even when the clip was edited.
      if (placement && !placement.panelOrigin && candidate.origin.kind === 'panel') {
        placement.panelOrigin = { ownerId: candidate.origin.ownerId, itemId: candidate.origin.itemId };
      }
      if (placement?.panelOrigin && candidate.origin.kind === 'panel' &&
          placement.panelOrigin.ownerId === candidate.origin.ownerId && placement.panelOrigin.itemId !== candidate.origin.itemId) {
        bindPicture(project, placement, candidate);
        continue;
      }
      if (placement && project.nodes[candidate.shotId ?? '']?.sceneId === sceneId) {
        placement.shotId = candidate.shotId;
      }
      if (!placement && candidate.shotId && doc.sequence.some((clip) => clip.shotId === candidate.shotId)) {
        seen.add(candidate.key);
        continue;
      }
      if (placement && isPlaceholder(placement.sourceId) && !edited.has(placement.id)) {
        if (!protectedClip(placement, doc.sequence.indexOf(placement))) placement.frames = frameLength(candidate.duration);
        const next = pinSource(project, candidate);
        placement.sourceId = next;
        placement.sceneId = sceneId;
        if (candidate.origin.kind === 'panel') placement.panelOrigin = { ownerId: candidate.origin.ownerId, itemId: candidate.origin.itemId };
        if (project.nodes[candidate.shotId ?? '']?.sceneId === sceneId) placement.shotId = candidate.shotId;
      } else if (placement && candidate.file && source?.filmTimelineSource && candidate.file !== source.artifacts.mediaUrl) {
        alternatives[placement.id] = pinSource(project, candidate);
      } else if (!seen.has(candidate.key) && !(candidate.key === sceneKey && doc.sequence.some((clip) => clip.sceneId === sceneId))) {
        const index = doc.sequence.reduce((last, clip, index) => clip.sceneId === sceneId ? index : last, -1);
        doc.sequence.splice(index < 0 ? doc.sequence.length : index + 1, 0, createClip(candidate));
      } else continue;
      seen.add(candidate.key);
    }

  }

  // Auto-assembled clips follow ProductionScene order (the active Script's scene order). Edited and manually
  // placed clips keep their slots; the auto-assembled clips are re-sorted among their own slots.
  const sceneOrder = new Map(
    project.scenes.filter((s) => s.scriptId === script.id).map((s) => [s.id, s.order]),
  );
  const movable = doc.sequence
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => clip.sceneId !== undefined && sceneOrder.has(clip.sceneId) && seen.has(clip.id) && !edited.has(clip.id));
  const sorted = [...movable].sort((a, b) =>
    sceneOrder.get(a.clip.sceneId!)! - sceneOrder.get(b.clip.sceneId!)! || a.index - b.index);
  movable.forEach(({ index }, slot) => { doc.sequence[index] = sorted[slot].clip; });

  // Split and duplicated placements retain their own angle and update offer.
  for (const clip of doc.sequence) {
    if (!clip.panelOrigin || seen.has(clip.id)) continue;
    const board = project.nodes[clip.panelOrigin.ownerId];
    const panels = board?.shotList ?? [];
    const options = angleOptions(panels, clip.panelOrigin.itemId);
    const panel = options.find(item => item.id === clip.angle) ?? options.find(inCut);
    if (!panel) continue;
    const source = project.nodes[clip.sourceId ?? ''];
    const picture = panelPicture(project, board, panel, clip.id, source?.filmTimelineSource?.sceneTitle,
      panels.indexOf(panel), framesToSeconds(clip.frames, doc.fps));
    if (panel.id !== clip.panelOrigin.itemId) bindPicture(project, clip, picture);
    else if (source?.filmTimelineSource && picture.file && picture.file !== source.artifacts.mediaUrl) {
      alternatives[clip.id] = pinSource(project, picture);
    }
  }

  followPreferredTakes(project, doc, edited, alternatives);

  const starts = clipStarts(doc);
  const sounds = Object.values(project.nodes).flatMap(owner => (owner.soundItems ?? []).map(item => ({ owner, item })));
  for (const { screenplay, scene, sceneId, prefix, selected } of projections) {
    const sceneIndex = doc.sequence.findIndex((clip) => clip.sceneId === sceneId);
    if (sceneIndex < 0) continue;
    let cursor = framesToSeconds(starts[sceneIndex], doc.fps);
    const offsets = new Map<string, number>();
    for (const beat of screenplay.elements) {
      if (beat.kind === 'silence') cursor += SILENCE_DEFAULT_SEC;
      if (beat.kind !== 'dialogue' && !(beat.kind === 'cue' && ['sound', 'music'].includes(beat.cueType))) continue;
      const panel = panelForBeat(beat, selected.map(entry => entry.panel));
      const index = panel ? doc.sequence.findIndex(clip => clip.panelOrigin?.ownerId === scene?.id &&
        clip.panelOrigin?.itemId === panel.id) : -1;
      const start = panel && index >= 0 ? framesToSeconds(starts[index], doc.fps) + (offsets.get(panel.id) ?? 0) : cursor;
      const kind = beat.kind === 'dialogue' ? 'dialogue' : 'sound';
      const key = identity(...prefix, kind, beat.id);
      const laneId = 'editorial-' + kind;
      const layer = doc.layers.find(entry => entry.id === key);
      let candidate: Candidate;
      if (beat.kind === 'dialogue') {
        const take = preferredDialogueTake(beat);
        candidate = {
          key, origin: { ownerId: script.id, itemId: beat.id, kind, placeholder: !take },
          title: `${beat.speaker} · ${beat.line.slice(0, 80)}`, duration: lineLengthSec(beat, take), file: take?.audioUrl,
        };
      } else {
        const linked = sounds.filter(({ item: { cue } }) => cue?.scriptNodeId === script.id &&
          cue.scriptSceneId === screenplay.id && cue.elementId === beat.id);
        const manual = doc.layers.some(entry => {
          const ref = project.nodes[entry.nodeId]?.editorialAudio;
          return ref?.kind === 'sound' && linked.some(({ owner, item }) => ref.ownerId === owner.id && ref.itemId === item.id);
        });
        if (manual) {
          if (layer && !edited.has(key) && layer.laneId === laneId && !layer.attachmentId && !layer.sourceStartSec &&
              layer.volume === 1 && !layer.fadeInFrames && !layer.fadeOutFrames) doc.layers.splice(doc.layers.indexOf(layer), 1);
          seen.add(key);
          continue;
        }
        const link = linked.find(({ item }) => resolveActiveSoundTake(item.spec)) ?? linked[0];
        const take = resolveActiveSoundTake(link?.item.spec);
        candidate = {
          key, origin: { ownerId: link?.owner.id ?? script.id, itemId: link?.item.id ?? beat.id, kind, placeholder: !take },
          title: link?.item.title ?? beat.description, duration: take?.durationSec || SILENCE_DEFAULT_SEC, file: take?.audioUrl,
        };
      }
      const seconds = candidate.duration;
      const followsBeat = layer && !edited.has(layer.id) && !layer.attachmentId &&
        layer.sourceStartSec === 0 && layer.volume === 1 && layer.fadeInFrames === 0 && layer.fadeOutFrames === 0 &&
        layer.laneId === laneId && project.nodes[layer.nodeId]?.filmTimelineSource?.kind === kind;
      if (layer && followsBeat) layer.startFrame = secondsToFrames(start, doc.fps);
      if (layer && followsBeat && isPlaceholder(layer.nodeId)) {
        layer.frames = frameLength(seconds);
        layer.nodeId = pinSource(project, candidate);
      } else if (layer && candidate.file && project.nodes[layer.nodeId]?.filmTimelineSource && candidate.file !== project.nodes[layer.nodeId]?.artifacts.audioUrl) {
        alternatives[layer.id] = pinSource(project, candidate);
      } else if (!seen.has(key) && doc.lanes.some((lane) => lane.id === laneId)) {
        doc.layers.push(layerFrames(doc, { id: key, nodeId: pinSource(project, candidate), kind: 'sound', laneId,
          offsetSec: start, durationSec: seconds }));
      }
      seen.add(key);
      if (kind === 'dialogue') {
        const pause = DIALOGUE_TRAILING_PAUSE_SEC;
        if (panel) offsets.set(panel.id, (offsets.get(panel.id) ?? 0) + seconds + pause);
        const end = layer && !followsBeat ? framesToSeconds(layer.startFrame + layer.frames, doc.fps) : start + seconds;
        cursor = Math.max(cursor, end + pause);
      }
    }
  }
  doc.filmSources = [...seen];
  doc.filmAlternatives = alternatives;
}
