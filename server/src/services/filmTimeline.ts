import { createHash } from 'node:crypto';
import { clipStarts, emptyTimeline, framesToSeconds, layerFrames, secondsToFrames, type TimelineClip } from '../domain/timeline.js';
import { defaultMotionComposition } from '../domain/motionComposition.js';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../domain/voiceContracts.js';
import { classifyTimelineSource } from '../domain/videoSources.js';
import type { FilmProject, VersionNode } from './projectService.js';

export interface FilmTimelineSource {
  ownerId: string;
  itemId: string;
  kind: 'scene' | 'panel' | 'shot' | 'dialogue';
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
  const audio = candidate.origin.kind === 'dialogue';
  const id = identity('source', candidate.key, candidate.origin.ownerId, candidate.file ?? '', candidate.title);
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
    const pictures: Candidate[] = board ? (board.storyboardPanels ?? []).map((panel, index, panels) => ({
      key: identity(...prefix, 'panel', panel.id),
      origin: { ownerId: board.id, itemId: panel.id, kind: 'panel', sceneTitle: screenplay.slugline, placeholder: !panel.frame?.mediaUrl,
        reference: !panel.frame?.mediaUrl && Boolean(localReference(panel.reference)) },
      file: panel.frame?.mediaUrl ?? localReference(panel.reference),
      duration: panel.duration ?? duration / panels.length,
      title: panel.label || `Panel ${index + 1}`,
      shotId: panel.linkedShotId,
    })) : shots.map((shot) => ({
      key: identity(...prefix, 'shot', shot.id),
      origin: { ownerId: shot.id, itemId: shot.id, kind: 'shot' as const, sceneTitle: screenplay.slugline, placeholder: true },
      title: shot.title, duration: shot.plannedDurationSec ?? duration / shots.length, shotId: shot.id,
    }));
    if (!pictures.length) pictures.push({
      key: sceneKey, origin: { ownerId: scene?.id ?? script.id, itemId: screenplay.id, kind: 'scene', sceneTitle: screenplay.slugline, placeholder: true },
      title: screenplay.slugline, duration,
    });
    return { screenplay, scene, sceneId, sceneKey, prefix, pictures };
  });
  const live = new Set(projections.flatMap(({ pictures, screenplay, prefix }) => [
    ...pictures.map(candidate => candidate.key),
    ...screenplay.elements.flatMap(beat => beat.kind === 'dialogue' ? [identity(...prefix, 'dialogue', beat.id)] : []),
  ]));
  const isPlaceholder = (sourceId?: string) => {
    const node = project.nodes[sourceId ?? ''];
    return node?.filmTimelineSource?.placeholder && !node.artifacts.mediaUrl && !node.artifacts.audioUrl;
  };
  const attachmentIds = new Set(doc.layers.flatMap(layer => layer.attachmentId ? [layer.attachmentId] : []));
  const protectedClip = (clip: TimelineClip, index: number) =>
    edited.has(clip.id) || clip.sourceStartSec !== 0 || clip.volume !== 1 || clip.transition ||
    doc.sequence[index - 1]?.transition || attachmentIds.has(clip.id);
  const replacedSceneKeys = new Set(projections.filter(({ pictures, sceneKey }) => pictures[0].key !== sceneKey).map(({ sceneKey }) => sceneKey));
  doc.sequence = doc.sequence.filter((clip, index) =>
    !seen.has(clip.id) || live.has(clip.id) || replacedSceneKeys.has(clip.id) || !isPlaceholder(clip.sourceId) || protectedClip(clip, index));
  doc.layers = doc.layers.filter(layer => !seen.has(layer.id) || live.has(layer.id) ||
    !isPlaceholder(layer.nodeId) || edited.has(layer.id) || layer.attachmentId || layer.sourceStartSec ||
    layer.volume !== 1 || layer.fadeInFrames || layer.fadeOutFrames || layer.laneId !== 'editorial-dialogue');
  // Keep user deletions as tombstones, but let an upstream beat reappear after an automatic removal.
  for (const key of seen) {
    if (!live.has(key) && !edited.has(key) && !doc.sequence.some(clip => clip.id === key) && !doc.layers.some(layer => layer.id === key)) {
      seen.delete(key);
    }
  }

  for (const { sceneId, sceneKey, pictures } of projections) {
    const createClip = (candidate: Candidate, frames = frameLength(candidate.duration)): TimelineClip => ({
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

  for (const { screenplay, scene, sceneId, prefix } of projections) {
    const sceneIndex = doc.sequence.findIndex((clip) => clip.sceneId === sceneId);
    if (sceneIndex < 0) continue;
    let cursor = framesToSeconds(clipStarts(doc)[sceneIndex], doc.fps);
    const voice = scene && Object.values(project.nodes).find((node) => {
      const source = node.voiceController?.source;
      return source?.mode === 'linked-scene' && source.sceneNodeId === scene.id && source.scriptSceneId === screenplay.id;
    });
    const controller = voice?.voiceController;
    for (const beat of screenplay.elements) {
      const line = controller?.lines?.find((entry) => entry.elementId === beat.id);
      if (beat.kind === 'silence') cursor += line?.pauseSec ?? 1.5;
      if (beat.kind !== 'dialogue') continue;
      const selected = line && selectedLineTake(line);
      const take = line && controller && selected
        && isCurrentLineTake(line, resolveLineVoiceSettings(controller.settings, line, project.assets), selected) ? selected : undefined;
      const seconds = take?.durationSec ?? Math.max(0.6, beat.line.trim().split(/\s+/).length / 2.5);
      const key = identity(...prefix, 'dialogue', beat.id);
      const candidate: Candidate = {
        key, origin: { ownerId: voice?.id ?? script.id, itemId: beat.id, kind: 'dialogue', placeholder: !take },
        title: `${beat.speaker} · ${beat.line.slice(0, 80)}`, duration: seconds, file: take?.audioUrl,
      };
      const layer = doc.layers.find(({ id }) => id === key);
      const laneId = 'editorial-dialogue';
      if (layer && isPlaceholder(layer.nodeId) && !edited.has(layer.id) && !layer.attachmentId &&
          layer.sourceStartSec === 0 && layer.volume === 1 && layer.fadeInFrames === 0 && layer.fadeOutFrames === 0 &&
          layer.laneId === laneId) {
        layer.startFrame = secondsToFrames(cursor, doc.fps);
        layer.frames = frameLength(seconds);
        layer.nodeId = pinSource(project, candidate);
      } else if (layer && take && project.nodes[layer.nodeId]?.filmTimelineSource && take.audioUrl !== project.nodes[layer.nodeId]?.artifacts.audioUrl) {
        alternatives[layer.id] = pinSource(project, candidate);
      } else if (!seen.has(key) && doc.lanes.some((lane) => lane.id === laneId)) {
        doc.layers.push(layerFrames(doc, { id: key, nodeId: pinSource(project, candidate), kind: 'sound', laneId,
          offsetSec: cursor, durationSec: seconds }));
      }
      seen.add(key);
      cursor = Math.max(cursor, layer ? framesToSeconds(layer.startFrame + layer.frames, doc.fps) : cursor + seconds) + (line?.pauseSec ?? 0.35);
    }
  }
  doc.filmSources = [...seen];
  doc.filmAlternatives = alternatives;
}

function localReference(reference?: string) {
  return reference?.startsWith('assets/') && !reference.split('/').includes('..') ? reference : undefined;
}
