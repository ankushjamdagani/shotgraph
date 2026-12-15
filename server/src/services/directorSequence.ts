import {layerSeconds,framesToSeconds} from '../domain/timeline.js';
import { importMotionSource, motionRoot } from './motionSources.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { effectiveStyleFrames, effectiveTreatment } from '../domain/treatment.js';
export { effectiveTreatment } from '../domain/treatment.js';
import type { FilmProject, VersionNode } from './projectService.js';

export const shotLayerSchema = z.object({
  id: z.string().min(1),
  nodeId: z.string().min(1),
  kind: z.enum(['sound', 'overlay', 'text']),
  laneId: z.string().min(1).optional(),
  sourceStartSec: z.number().finite().nonnegative().optional(),
  x: z.number().finite().min(0).max(100).optional(),
  y: z.number().finite().min(0).max(100).optional(),
  scale: z.number().finite().min(.1).max(4).optional(),
  opacity: z.number().finite().min(0).max(1).optional(),
  volume: z.number().finite().min(0).max(1).optional(),
  fadeInSec: z.number().finite().nonnegative().optional(),
  fadeOutSec: z.number().finite().nonnegative().optional(),
  blendMode: z.enum(['normal', 'screen', 'multiply', 'additive']).optional(),
  offsetSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
});
export const sceneShotSchema = z.object({
  placementId: z.string().min(1).optional(),
  shotId: z.string().min(1),
  durationSec: z.number().positive(),
  trimStartSec: z.number().nonnegative(),
  videoTakeId: z.string().min(1).optional(),
  layers: z.array(shotLayerSchema).optional(),
});

export const productionSceneSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  order: z.number(),
  targetDurationSec: z.number().positive(),
  scriptId: z.string().min(1).optional(),
});

export function validateDirectorSequence(project: FilmProject) {
  const fail = (message: string): never => {
    throw Object.assign(new Error(message), { statusCode: 400 });
  };
  if (project.activeScriptId && project.nodes[project.activeScriptId]?.stage !== 'script') {
    fail('Select an existing script branch.');
  }
  for (const scene of project.scenes) {
    if (scene.scriptId && project.nodes[scene.scriptId]?.stage !== 'script') {
      fail('A scene must belong to an existing script branch.');
    }
  }
}

export function resolveVideoSequence(project:FilmProject){
 const doc=project.timelines[project.activeWorkingCutId??''];if(!doc)return[];
 return doc.sequence.map(c=>({title:project.nodes[c.shotId??c.sourceId??'']?.title??'Scene',take:project.nodes[c.sourceId??''],trimStartSec:c.sourceStartSec,durationSec:framesToSeconds(c.frames,doc.fps),layers:doc.layers.filter(l=>l.attachmentId===c.id).map(l=>layerSeconds(doc,l))}));
}

function shotTreatmentSignature(project: FilmProject, shot: VersionNode): string {
  const style = effectiveStyleFrames(project, shot);
  return JSON.stringify({
    treatmentNodeId: style.treatmentNodeId ?? null,
    treatment: effectiveTreatment(project, shot),
    styleFrameIds: style.frames.map((frame) => frame.id),
  });
}

export function markTreatmentChanges(project: FilmProject, before: Record<string, string>) {
  for (const take of Object.values(project.nodes)) {
    if ((take.stage !== 'footage' && take.stage !== 'motion_take') || !take.shotId || !project.nodes[take.shotId]) continue;
    const current = shotTreatmentSignature(project, project.nodes[take.shotId]);
    if (before[take.shotId] !== undefined && before[take.shotId] !== current &&
        (take.artifacts.metadata?.comfyPromptId || take.type === 'source.motion')) {
      take.isStale = true;
      take.staleReason = 'Inherited Treatment or Scene look shift changed.';
    }
  }
}

export function captureShotTreatment(project: FilmProject) {
  return Object.fromEntries(Object.values(project.nodes).filter(node => node.stage === 'shot')
    .map(node => [node.id, shotTreatmentSignature(project, node)]));
}

function activeWorkingCut(project: FilmProject) {
  const id = project.activeWorkingCutId;
  return id ? project.nodes[id] : undefined;
}

export function activeCutLayers(project: FilmProject) {
  const cut = activeWorkingCut(project);
  const doc=project.timelines[cut?.id??''];return doc?doc.layers.filter(l=>!l.attachmentId).map(l=>layerSeconds(doc,l)):[];
}

const columns: Record<string, number> = {
  ideation: 120, treatment: 120, story: 520, script: 920, scene: 1320,
  previs: 1720, assets: 1720, shot: 2120, footage: 2520, motion_take: 2520, motion: 2920, voice: 1320, voice_take: 1720, sound: 2920,
  vfx: 3320, assembly: 3720,
};

export function cardHeight(node: { stage: string; height?: number; shotList?: unknown[] }): number {
  if (typeof node.height === 'number' && Number.isFinite(node.height) && node.height > 0) return node.height;
  if (node.stage === 'scene') return (node.shotList?.length ?? 0) > 0 ? 440 : 300;
  if (node.stage === 'previs' || node.stage === 'shot') return 360;
  return 310;
}

export function placeDirectorNode(project: FilmProject, stage: string, preferred?: { x: number; y: number }) {
  const { x, y: start } = preferred ?? { x: columns[stage] ?? 120, y: 120 };
  // A scene grows once plans are drafted, so reserve its full height up front.
  const newHeight = cardHeight({ stage, shotList: stage === 'scene' ? [{}] : undefined });
  const occupied = Object.values(project.nodes).flatMap(node => node.position ? [{
    ...node.position, width: node.width ?? 320, height: cardHeight(node),
  }] : []);
  const blockers = occupied.filter(other => x < other.x + other.width + 42 && x + 362 > other.x);
  const candidates = [start, ...blockers.flatMap(other => [other.y + other.height + 32, other.y - newHeight - 32])]
    // Prefer slots below the preferred one so scenes read top to bottom in script order.
    .sort((left, right) => (left < start ? 1e5 : 0) + Math.abs(left - start) - (right < start ? 1e5 : 0) - Math.abs(right - start));
  const y = candidates.find(candidate =>
    blockers.every(other => candidate >= other.y + other.height + 32 || candidate + newHeight + 32 <= other.y)
  ) ?? start;
  return { x, y };
}

export function placeDirectorChild(project: FilmProject, stage: string, parent?: VersionNode) {
  const origin = parent?.position;
  return placeDirectorNode(project, stage, origin && { x: origin.x + (parent?.width ?? 320) + 56, y: origin.y });
}

export async function copyScriptScenes(project: FilmProject, original: VersionNode, branch: VersionNode) {
  const originals = project.scenes.filter((scene) => scene.scriptId === original.id);
  const sceneIds = new Map(originals.map((scene) => [scene.id, 'scene_' + nanoid(8)]));
  const owned = Object.values(project.nodes).filter((node) => node.sceneId && sceneIds.has(node.sceneId));
  const nodeIds = new Map(owned.map((node) => [node.id, 'node_' + nanoid(8)]));
  const remap = (id?: string | null) => id === original.id ? branch.id : id ? nodeIds.get(id) ?? id : id;
  for (const node of owned) {
    const copy = structuredClone(node);
    copy.id = nodeIds.get(node.id)!;
    copy.sceneId = sceneIds.get(node.sceneId!);
    copy.parentId = remap(node.parentId) ?? null;
    copy.versionOfId = remap(node.versionOfId) ?? undefined;
    copy.variantFamilyId = remap(node.variantFamilyId) ?? undefined;
    copy.shotId = remap(node.shotId) ?? undefined;
    copy.preferredVideoTakeId = remap(node.preferredVideoTakeId) ?? undefined;
    for (const panel of copy.shotList ?? []) {
      panel.linkedPrevisId = remap(panel.linkedPrevisId) ?? undefined;
      panel.linkedShotId = remap(panel.linkedShotId) ?? undefined;
    }
    if (node.type === 'source.motion' && node.artifacts.metadata?.motionSourceRoot) copy.artifacts.metadata!.motionSourceRoot = await importMotionSource(project, motionRoot(project, node), node.artifacts.metadata.motion);
    const position = node.position && original.position && branch.position
      ? { x: node.position.x + branch.position.x - original.position.x, y: node.position.y + branch.position.y - original.position.y }
      : node.position;
    copy.position = placeDirectorNode(project, copy.stage, position);
    project.nodes[copy.id] = copy;
  }
  for (const edge of Object.values(project.edges ?? {})) {
    if (!nodeIds.has(edge.targetNodeId)) continue;
    const id = 'edge_' + nanoid(8);
    project.edges![id] = {
      ...edge, id, sourceNodeId: remap(edge.sourceNodeId)!, targetNodeId: remap(edge.targetNodeId)!,
    };
  }
  for (const scene of originals) {
    const id = sceneIds.get(scene.id)!;
    project.scenes.push({
      ...scene,
      id,
      scriptId: branch.id,

    });
  }
}
