import { createHash } from 'node:crypto';
import { clipStarts, emptyTimeline, frameRate, framesToSeconds, layerFrames, secondsToFrames, type TimelineClip } from '../domain/timeline.js';
import { defaultMotionComposition } from '../domain/motionComposition.js';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../domain/voiceContracts.js';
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

/** Runs inside the project save lock, after screenplay dialogue has been refreshed. */
export function populateFilmTimeline(project: FilmProject) {
  const doc = project.timelines[project.activeWorkingCutId ?? ''];
  if (doc?.kind !== 'video' || !doc.filmSources) return;
  const script = project.nodes[doc.filmScriptId ?? project.activeScriptId ?? '']
    ?? Object.values(project.nodes).find((node) => node.stage === 'script' && !node.versionOfId);
  const scenes = script?.stage === 'script' ? script.artifacts.scenes ?? [] : [];
  if (!script || !scenes.length) return;
  const sceneNodes = activeChildren(project, script.id, 'scene');
  const seen = new Set(doc.filmSources);
  const alternatives: Record<string, string> = {};
  const frameLength = (seconds: number) => Math.max(1, secondsToFrames(seconds, doc.fps));
  const defaultDuration = Math.max(1, project.targetDurationSec / scenes.length);
  const firstScript = doc.filmScriptId ?? script.id;
  if (firstScript !== script.id) return;
  doc.filmScriptId = firstScript;
  for (const screenplay of scenes) {
    const scene = sceneNodes.find((node) => node.artifacts.scriptSceneId === screenplay.id);
    const sceneId = scene?.sceneId ?? screenplay.id;
    const production = project.scenes.find((entry) => entry.id === sceneId);
    const duration = scene?.plannedDurationSec ?? production?.targetDurationSec ?? defaultDuration;
    const board = scene && activeChildren(project, scene.id, 'storyboard').find((node) => node.storyboardPanels?.length);
    const shots = scene ? activeChildren(project, scene.id, 'shot') : [];
    const sceneKey = identity(script.id, screenplay.id, 'scene');
    const prefix = [script.id, screenplay.id];
    const pictures: Candidate[] = board ? (board.storyboardPanels ?? []).map((panel, index, panels) => ({
      key: (() => {
        const panelKey = identity(...prefix, 'panel', panel.id);
        const shotKey = panel.linkedShotId && identity(...prefix, 'shot', panel.linkedShotId);
        return !seen.has(panelKey) && shotKey && seen.has(shotKey) ? shotKey : panelKey;
      })(),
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
    const createClip = (candidate: Candidate, frames = frameLength(candidate.duration)): TimelineClip => ({
      id: candidate.key, sceneId, shotId: project.nodes[candidate.shotId ?? '']?.sceneId === sceneId ? candidate.shotId : undefined,
      sourceId: pinSource(project, candidate), sourceStartSec: 0, volume: 1, frames,
    });
    const pending = pictures.filter(({ key }) => !seen.has(key));
    const blankIndex = doc.sequence.findIndex((clip) => clip.id === sceneKey);
    const blank = doc.sequence[blankIndex];
    if (blank && pending.length && pending[0].key !== sceneKey && blank.frames >= pending.length) {
      const weight = pending.reduce((sum, entry) => sum + entry.duration, 0);
      const distributable = blank.frames - pending.length;
      let distributed = 0;
      let totalWeight = 0;
      const clips = pending.map((entry, index) => {
        totalWeight += entry.duration;
        const next = index === pending.length - 1 ? distributable : Math.round(totalWeight / weight * distributable);
        const clip = createClip(entry, next - distributed + 1);
        distributed = next;
        return clip;
      });
      if (blank.transition && clips.at(-1)!.frames > blank.transition.frames) clips.at(-1)!.transition = blank.transition;
      for (const layer of doc.layers) {
        if (layer.attachmentId !== blank.id) continue;
        layer.startFrame += clipStarts(doc)[blankIndex];
        delete layer.attachmentId;
      }
      doc.sequence.splice(blankIndex, 1, ...clips);
      pending.forEach(({ key }) => seen.add(key));
    }
    for (const candidate of pictures) {
      const placement = doc.sequence.find(({ id }) => id === candidate.key);
      const source = project.nodes[placement?.sourceId ?? ''];
      if (!placement && candidate.shotId && doc.sequence.some((clip) => clip.shotId === candidate.shotId)) {
        seen.add(candidate.key);
        continue;
      }
      if (placement && source?.filmTimelineSource?.placeholder && (candidate.file || !source.artifacts.mediaUrl)) {
        const next = pinSource(project, candidate);
        placement.sourceId = next;
        placement.sceneId = sceneId;
        if (project.nodes[candidate.shotId ?? '']?.sceneId === sceneId) placement.shotId = candidate.shotId;
      } else if (placement && candidate.file && source?.filmTimelineSource && candidate.file !== source.artifacts.mediaUrl) {
        alternatives[placement.id] = pinSource(project, candidate);
      } else if (!seen.has(candidate.key) && !(candidate.key === sceneKey && doc.sequence.some((clip) => clip.sceneId === sceneId))) {
        if (blank && pending.length > blank.frames) continue;
        const index = doc.sequence.reduce((last, clip, index) => clip.sceneId === sceneId ? index : last, -1);
        doc.sequence.splice(index < 0 ? doc.sequence.length : index + 1, 0, createClip(candidate));
      } else continue;
      seen.add(candidate.key);
    }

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
      if (layer && project.nodes[layer.nodeId]?.filmTimelineSource?.placeholder) {
        if (take && layer.sourceStartSec + framesToSeconds(layer.frames, doc.fps) > seconds) {
          const available = Math.floor((seconds - layer.sourceStartSec) * frameRate(doc.fps));
          if (available >= 1) {
            layer.frames = available;
            layer.fadeInFrames = Math.min(layer.fadeInFrames, available);
            layer.fadeOutFrames = Math.min(layer.fadeOutFrames, available - layer.fadeInFrames);
            layer.nodeId = pinSource(project, candidate);
          } else alternatives[layer.id] = pinSource(project, candidate);
        } else layer.nodeId = pinSource(project, candidate);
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
