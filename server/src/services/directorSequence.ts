import {timelineScenes,layerSeconds,framesToSeconds} from '../domain/timeline.js';
import { importMotionSource, motionRoot } from './motionSources.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { NodeDirection } from '../domain/direction.js';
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

export function directionNodeValue(node: VersionNode | undefined): string | undefined {
  if (!node) return undefined;
  const selected = node.artifacts.metadata?.selected;
  const options: { title: string; description?: string }[] = node.artifacts.metadata?.options ?? [];
  const option = Array.isArray(options) ? options.find(item => item.title === selected) : undefined;
  return typeof selected === 'string' && selected ? [selected, option?.description, node.direction?.notes].filter(Boolean).join(' / ') : undefined;
}

function directionNodeFields(node: VersionNode | undefined): NodeDirection {
  if (!node) return {};
  const label = directionNodeValue(node);
  const base: NodeDirection = { ...(node.direction ?? {}) };
  if (node.type === 'direction.mood' && label && !base.mood?.trim()) {
    base.mood = label;
  }
  if (node.type === 'direction.look' && label && !base.look?.trim()) {
    base.look = label;
  }
  return base;
}

function mergeDirection(base: NodeDirection, patch: NodeDirection | undefined): NodeDirection {
  if (!patch) return base;
  const next: NodeDirection = { ...base };
  const stringKeys = ['mood', 'tone', 'pacing', 'look', 'basePresetId', 'paletteAccent', 'lighting', 'notes'] as const;
  for (const key of stringKeys) {
    const val = patch[key];
    if (typeof val === 'string' && val.trim()) {
      next[key] = val.trim();
    }
  }
  if (typeof patch.grainIntensity === 'number' && Number.isFinite(patch.grainIntensity)) {
    next.grainIntensity = patch.grainIntensity;
  }
  if (patch.hazeAtmosphere) {
    next.hazeAtmosphere = patch.hazeAtmosphere;
  }
  if (typeof patch.monochrome === 'boolean') {
    next.monochrome = patch.monochrome;
  }
  if (Array.isArray(patch.negativeGuards) && patch.negativeGuards.length > 0) {
    next.negativeGuards = patch.negativeGuards.filter((item) => typeof item === 'string' && item.trim());
  }
  return next;
}

function resolveHierarchyChain(project: FilmProject, target: VersionNode): VersionNode[] {
  const seen = new Set<string>();
  const chain: VersionNode[] = [];
  let cursor: VersionNode | undefined = target;
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.push(cursor);
    if (cursor.parentId && project.nodes[cursor.parentId]) {
      cursor = project.nodes[cursor.parentId];
      continue;
    }
    if ((cursor.stage === 'footage' || cursor.stage === 'motion_take') && cursor.shotId && project.nodes[cursor.shotId]) {
      cursor = project.nodes[cursor.shotId];
      continue;
    }
    if (cursor.stage === 'shot' && cursor.sceneId) {
      const sceneNode = Object.values(project.nodes).find((n) => n.stage === 'scene' && n.sceneId === cursor!.sceneId);
      if (sceneNode && !seen.has(sceneNode.id)) {
        cursor = sceneNode;
        continue;
      }
    }
    if (cursor.stage === 'scene' && cursor.sceneId) {
      const scene = project.scenes.find((s) => s.id === cursor!.sceneId);
      if (scene?.scriptId && project.nodes[scene.scriptId] && !seen.has(scene.scriptId)) {
        cursor = project.nodes[scene.scriptId];
        continue;
      }
    }
    cursor = undefined;
  }
  return chain.reverse();
}

export function markDirectionChanges(project: FilmProject, before: Record<string, string>) {
  for (const take of Object.values(project.nodes)) {
    if ((take.stage !== 'footage' && take.stage !== 'motion_take') || !take.shotId || !project.nodes[take.shotId]) continue;
    const current = JSON.stringify(effectiveDirection(project, project.nodes[take.shotId]));
    if (before[take.shotId] !== undefined && before[take.shotId] !== current &&
        (take.artifacts.metadata?.comfyPromptId || take.type === 'source.motion')) {
      take.isStale = true;
      take.staleReason = 'Inherited Mood or Visual Look changed.';
    }
  }
}

export function captureShotDirection(project: FilmProject) {
  return Object.fromEntries(Object.values(project.nodes).filter(node => node.stage === 'shot')
    .map(node => [node.id, JSON.stringify(effectiveDirection(project, node))]));
}

export function effectiveDirection(project: FilmProject, target: VersionNode): NodeDirection {
  const chain = resolveHierarchyChain(project, target);
  const storyNode = chain.find((n) => n.stage === 'story') ?? Object.values(project.nodes).find((n) => n.stage === 'story');
  const ideaNode = chain.find((n) => n.stage === 'ideation') ?? Object.values(project.nodes).find((n) => n.stage === 'ideation');
  const setup = storyNode?.artifacts.metadata?.genesisConfig;

  const findRootDirection = (kind: 'mood' | 'look') => {
    const type = `direction.${kind}`;
    const edgeType = `direction_${kind}`;
    const connectedToIdea = ideaNode
      ? Object.values(project.edges ?? {}).find((e) => e.targetNodeId === ideaNode.id && e.type === edgeType)
      : undefined;
    if (connectedToIdea && project.nodes[connectedToIdea.sourceNodeId]) {
      return project.nodes[connectedToIdea.sourceNodeId];
    }
    const childOfIdea = ideaNode
      ? Object.values(project.nodes).find((n) => n.type === type && n.parentId === ideaNode.id)
      : undefined;
    if (childOfIdea) return childOfIdea;
    return Object.values(project.nodes).find((n) => n.type === type && n.artifacts.metadata?.projectDefault === true);
  };

  let resolved: NodeDirection = {};
  if (setup?.customMood || setup?.mood) {
    resolved.mood = setup.customMood || setup.mood;
  }
  if (setup?.branches?.[0]?.customLook || setup?.branches?.[0]?.aesthetic) {
    resolved.look = setup.branches[0].customLook || setup.branches[0].aesthetic;
  }
  if (setup?.customSpecs || setup?.directorDirective) {
    resolved.notes = setup.customSpecs || setup.directorDirective;
  }

  resolved = mergeDirection(resolved, directionNodeFields(findRootDirection('mood')));
  resolved = mergeDirection(resolved, directionNodeFields(findRootDirection('look')));

  for (const node of chain) {
    const linkedMood = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id && e.type === 'direction_mood');
    if (linkedMood && project.nodes[linkedMood.sourceNodeId]) {
      resolved = mergeDirection(resolved, directionNodeFields(project.nodes[linkedMood.sourceNodeId]));
    }
    const linkedLook = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id && e.type === 'direction_look');
    if (linkedLook && project.nodes[linkedLook.sourceNodeId]) {
      resolved = mergeDirection(resolved, directionNodeFields(project.nodes[linkedLook.sourceNodeId]));
    }
    resolved = mergeDirection(resolved, node.direction);
  }

  return resolved;
}

export function activeWorkingCut(project: FilmProject) {
  const id = project.activeWorkingCutId;
  return id ? project.nodes[id] : undefined;
}

export function activeCutScenes(project: FilmProject) {
  const cutId = activeWorkingCut(project)?.id;
  const cut = project.timelines[cutId ?? ''];
  return (cut ? timelineScenes(cut) : []).flatMap(({ sceneId, shots }) => {
    const scene = project.scenes.find(candidate => candidate.id === sceneId);
    return scene ? [{ ...scene, shots }] : [];
  });
}

export function activeCutLayers(project: FilmProject) {
  const cut = activeWorkingCut(project);
  const doc=project.timelines[cut?.id??''];return doc?doc.layers.filter(l=>!l.attachmentId).map(l=>layerSeconds(doc,l)):[];
}

const columns: Record<string, number> = {
  ideation: 120, story: 520, script: 920, scene: 1320, storyboard: 1720,
  previs: 2120, assets: 2120, shot: 2520, footage: 2920, motion_take: 2920, motion: 3320, voice: 1320, voice_take: 1720, sound: 2920,
  vfx: 3320, assembly: 3720,
};

export function placeDirectorNode(project: FilmProject, stage: string, preferred?: { x: number; y: number }) {
  const { x, y: start } = preferred ?? { x: columns[stage] ?? 120, y: 120 };
  const occupied = Object.values(project.nodes).flatMap(node => node.position ? [{
    ...node.position, width: node.width ?? 320,
  }] : []);
  const blockers = occupied.filter(other => x < other.x + other.width + 42 && x + 362 > other.x);
  const candidates = [start, ...blockers.flatMap(other => [other.y + 310, other.y - 310])]
    .sort((left, right) => Math.abs(left - start) - Math.abs(right - start) || right - left);
  const y = candidates.find(candidate => blockers.every(other => Math.abs(candidate - other.y) >= 310)) ?? start;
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
    for (const panel of copy.storyboardPanels ?? []) {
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
