import { planPreviewPicture } from '../domain/planPicture.js';
import { DIALOGUE_TRAILING_PAUSE_SEC, SILENCE_DEFAULT_SEC, lineLengthSec, panelForBeat } from '../domain/beatTiming.js';
import { resolveActiveSoundTake } from '../domain/audio.js';
import { createHash } from 'node:crypto';
import { clipStarts, emptyTimeline, framesToSeconds, layerFrames, secondsToFrames, type TimelineClip } from '../domain/timeline.js';
import { defaultMotionComposition } from '../domain/motionComposition.js';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../domain/voiceContracts.js';
import { angleOptions, inCut, type StoryboardPanel } from '../domain/storyboard.js';
import { classifyTimelineSource, isRealTakeForShot, videoSourceDuration } from '../domain/videoSources.js';
import type { FilmProject, VersionNode } from './projectService.js';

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

function activeChildren(project: FilmProject, parentId: string, stage: VersionNode['stage']) {
  return Object.values(project.nodes).filter((node) => {
    if (node.stage !== stage || node.parentId !== parentId || node.filmTimelineSource) return false;
    const selected = node.variantFamilyId && project.variantChoices?.[parentId]?.[node.variantFamilyId];
    return selected ? selected === node.id : !node.versionOfId;
  });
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

function panelPicture(project: FilmProject, board: VersionNode, panel: StoryboardPanel, key: string, sceneTitle: string | undefined,
  index: number, duration: number): Candidate {
  const picture = planPreviewPicture(project.nodes, board, panel, project.aspectRatio);
  const file = picture.kind === 'frame' || picture.kind === 'reference' ? picture.file : undefined;
  return {
    key, origin: { ownerId: board.id, itemId: panel.id, kind: 'panel', sceneTitle,
      placeholder: !panel.frame?.mediaUrl, reference: !panel.frame?.mediaUrl && !!file },
    file, duration: panel.duration ?? duration, title: panel.label || `Panel ${index + 1}`, shotId: panel.linkedShotId,
  };
}

function bindPicture(project: FilmProject, clip: TimelineClip, picture: Candidate, sourceId?: string) {
  clip.sourceId = sourceId ?? pinSource(project, picture);
  clip.panelOrigin = { ownerId: picture.origin.ownerId, itemId: picture.origin.itemId };
  const shot = project.nodes[picture.shotId ?? ''];
  clip.shotId = shot?.stage === 'shot' && shot.sceneId === clip.sceneId ? shot.id : undefined;
}

export function switchAngle(project: FilmProject, timelineId: string, placementId: string, panelId: string) {
  const doc = project.timelines[timelineId];
  const clip = doc?.kind === 'video' && doc.sequence.find(item => item.id === placementId);
  if (!clip || !clip.panelOrigin) throw Object.assign(new Error('Storyboard placement not found.'), { statusCode: 404 });
  const board = project.nodes[clip.panelOrigin.ownerId];
  const panels = board?.storyboardPanels ?? [];
  const panel = angleOptions(panels, clip.panelOrigin.itemId).find(item => item.id === panelId);
  if (!panel) throw Object.assign(new Error('Choose an angle from this coverage group.'), { statusCode: 422 });
  if (clip.panelOrigin.itemId !== panelId) {
    const shot = project.nodes[panel.linkedShotId ?? ''];
    const take = project.nodes[shot?.preferredVideoTakeId ?? ''];
    const useTake = shot?.stage === 'shot' && shot.sceneId === clip.sceneId && isRealTakeForShot(take, shot.id);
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

export function openFilmTimeline(project: FilmProject): boolean {
  const active = project.activeWorkingCutId;
  const existing = active && project.timelines[active]?.kind === 'video' ? active
    : Object.keys(project.timelines).find((id) => project.timelines[id].kind === 'video');
  const id = existing ?? identity('timeline', project.id);
  const doc = project.timelines[id];
  if (doc?.filmSources && active === id) return false;
  if (!doc) {
    const size = defaultMotionComposition(1, project.fps, project.aspectRatio);
    project.nodes[id] = {
      id, type: 'editor.video', stage: 'assembly', title: 'Timeline', parentId: null,
      prompt: '', modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    project.timelines[id] = emptyTimeline('video', size.fps, size.width, size.height);
  }
  const film = project.timelines[id];
  film.filmSources ??= [];
  for (const [id, name] of [['editorial-dialogue', 'Dialogue'], ['editorial-sound', 'Sound']]) {
    if (!film.lanes.some((lane) => lane.id === id)) film.lanes.push({ id, name, kind: 'sound', muted: false, volume: 1 });
  }
  project.activeWorkingCutId = id;
  return true;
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
  for (const [id, node] of Object.entries(project.nodes)) {
    if (node.type === 'source.film-picture' && classifyTimelineSource(node) === 'placeholder' &&
        !node.artifacts.mediaUrl && !node.artifacts.audioUrl && !referenced.has(id)) {
      delete project.nodes[id];
    }
  }
}

/** Runs inside the project save lock, after screenplay dialogue has been refreshed. */
export function populateFilmTimeline(project: FilmProject) {
  const doc = project.timelines[project.activeWorkingCutId ?? ''];
  if (doc?.kind !== 'video' || !doc.filmSources) return;
  const script = project.nodes[doc.filmScriptId ?? project.activeScriptId ?? '']
    ?? Object.values(project.nodes).find((node) => node.stage === 'script' && !node.versionOfId);
  const scenes = script?.stage === 'script' ? script.artifacts.scenes ?? [] : [];
  if (!script || script.stage !== 'script') return;
  const sceneNodes = activeChildren(project, script.id, 'scene');
  const seen = new Set(doc.filmSources);
  const edited = new Set(doc.filmEdited);
  const alternatives: Record<string, string> = {};
  const frameLength = (seconds: number) => Math.max(1, secondsToFrames(seconds, doc.fps));
  const defaultDuration = Math.max(1, project.targetDurationSec / Math.max(1, scenes.length));
  const firstScript = doc.filmScriptId ?? script.id;
  if (firstScript !== script.id) return;
  doc.filmScriptId = firstScript;
  const projections = scenes.map(screenplay => {
    const scene = sceneNodes.find((node) => node.artifacts.scriptSceneId === screenplay.id);
    const sceneId = scene?.sceneId ?? screenplay.id;
    const production = project.scenes.find((entry) => entry.id === sceneId);
    const duration = scene?.plannedDurationSec ?? production?.targetDurationSec ?? defaultDuration;
    const board = scene && activeChildren(project, scene.id, 'storyboard').find((node) => node.storyboardPanels?.length);
    const shots = scene ? activeChildren(project, scene.id, 'shot') : [];
    const sceneKey = identity(script.id, screenplay.id, 'scene');
    const prefix = [script.id, screenplay.id];
    const panels = board?.storyboardPanels ?? [];
    const selected = panels.filter(inCut).map(panel => {
      const key = identity(...prefix, 'panel', panel.coverageGroupId ?? panel.id);
      const clip = doc.sequence.find(entry => entry.id === key);
      const chosen = clip?.angle && angleOptions(panels, panel.id).find(option => option.id === clip.angle);
      if (clip?.angle && !chosen) delete clip.angle;
      return { key, panel: chosen || panel };
    });
    const pictures: Candidate[] = board ? selected.map(({ key, panel }, index) =>
      panelPicture(project, board, panel, key, screenplay.slugline, index, duration / selected.length)) : shots.map((shot) => ({
      key: identity(...prefix, 'shot', shot.id),
      origin: { ownerId: shot.id, itemId: shot.id, kind: 'shot' as const, sceneTitle: screenplay.slugline, placeholder: true },
      title: shot.title, duration: shot.plannedDurationSec ?? duration / shots.length, shotId: shot.id,
    }));
    if (!pictures.length) pictures.push({
      key: sceneKey, origin: { ownerId: scene?.id ?? script.id, itemId: screenplay.id, kind: 'scene', sceneTitle: screenplay.slugline, placeholder: true },
      title: screenplay.slugline, duration,
    });
    return { screenplay, scene, sceneId, sceneKey, prefix, pictures, board, selected };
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

  // Split and duplicated placements retain their own angle and update offer.
  for (const clip of doc.sequence) {
    if (!clip.panelOrigin || seen.has(clip.id)) continue;
    const board = project.nodes[clip.panelOrigin.ownerId];
    const panels = board?.storyboardPanels ?? [];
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

  const starts = clipStarts(doc);
  const sounds = Object.values(project.nodes).flatMap(owner => (owner.soundItems ?? []).map(item => ({ owner, item })));
  for (const { screenplay, scene, sceneId, prefix, board, selected } of projections) {
    const sceneIndex = doc.sequence.findIndex((clip) => clip.sceneId === sceneId);
    if (sceneIndex < 0) continue;
    let cursor = framesToSeconds(starts[sceneIndex], doc.fps);
    const offsets = new Map<string, number>();
    const voice = scene && Object.values(project.nodes).find((node) => {
      const source = node.voiceController?.source;
      return source?.mode === 'linked-scene' && source.sceneNodeId === scene.id && source.scriptSceneId === screenplay.id;
    });
    const controller = voice?.voiceController;
    for (const beat of screenplay.elements) {
      const line = controller?.lines?.find((entry) => entry.elementId === beat.id);
      if (beat.kind === 'silence') cursor += line?.pauseSec ?? SILENCE_DEFAULT_SEC;
      if (beat.kind !== 'dialogue' && !(beat.kind === 'cue' && ['sound', 'music'].includes(beat.cueType))) continue;
      const panel = panelForBeat(beat, selected.map(entry => entry.panel));
      const index = panel ? doc.sequence.findIndex(clip => clip.panelOrigin?.ownerId === board?.id &&
        clip.panelOrigin?.itemId === panel.id) : -1;
      const start = panel && index >= 0 ? framesToSeconds(starts[index], doc.fps) + (offsets.get(panel.id) ?? 0) : cursor;
      const kind = beat.kind === 'dialogue' ? 'dialogue' : 'sound';
      const key = identity(...prefix, kind, beat.id);
      const laneId = 'editorial-' + kind;
      const layer = doc.layers.find(entry => entry.id === key);
      let candidate: Candidate;
      if (beat.kind === 'dialogue') {
        const selected = line && selectedLineTake(line);
        const take = line && controller && selected &&
          isCurrentLineTake(line, resolveLineVoiceSettings(controller.settings, line, project.assets), selected) ? selected : undefined;
        candidate = {
          key, origin: { ownerId: voice?.id ?? script.id, itemId: beat.id, kind, placeholder: !take },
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
        const pause = line?.pauseSec ?? DIALOGUE_TRAILING_PAUSE_SEC;
        if (panel) offsets.set(panel.id, (offsets.get(panel.id) ?? 0) + seconds + pause);
        const end = layer && !followsBeat ? framesToSeconds(layer.startFrame + layer.frames, doc.fps) : start + seconds;
        cursor = Math.max(cursor, end + pause);
      }
    }
  }
  doc.filmSources = [...seen];
  doc.filmAlternatives = alternatives;
}
