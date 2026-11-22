import { nanoid } from 'nanoid';
import { z } from 'zod';
import { getDefaultPortsForType } from './graphEngine.js';
import type { FilmProject, ShotLayer, VersionNode } from './projectService.js';

export const shotLayerSchema = z.object({
  id: z.string().min(1),
  nodeId: z.string().min(1),
  kind: z.enum(['sound', 'overlay']),
  offsetSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
});
export const sceneShotSchema = z.object({
  shotId: z.string().min(1),
  durationSec: z.number().positive(),
  trimStartSec: z.number().nonnegative(),
  videoTakeId: z.string().min(1).optional(),
  threeDTakeId: z.string().min(1).optional(),
  layers: z.array(shotLayerSchema).optional(),
});

export const productionSceneSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  order: z.number(),
  targetDurationSec: z.number().positive(),
  scriptId: z.string().min(1).optional(),
  shots: z.array(sceneShotSchema).optional(),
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
    const seen = new Set<string>();
    for (const placement of scene.shots ?? []) {
      const shot = project.nodes[placement.shotId];
      if (shot?.stage !== 'shot' || shot.sceneId !== scene.id) {
        fail('A scene can only place its own shots.');
      }
      if (seen.has(placement.shotId)) fail('Create another shot to reuse a take in this scene.');
      seen.add(placement.shotId);
      if (placement.videoTakeId) {
        const take = project.nodes[placement.videoTakeId];
        if (take?.type === 'take.threejs' || (take?.stage !== 'footage' && take?.stage !== 'motion')) {
          fail('Select a video take for this shot.');
        }
      }
      const layerIds = new Set<string>();
      for (const layer of placement.layers ?? []) {
        const node = project.nodes[layer.nodeId];
        const media = layer.kind === 'sound' ? node?.artifacts.audioUrl : node?.artifacts.alphaOverlayUrl ?? node?.artifacts.mediaUrl;
        if (!media) fail('Select a layer with a compatible media file.');
        if (layerIds.has(layer.id) || layer.offsetSec + layer.durationSec > placement.durationSec + 0.00001) {
          fail('Shot layers need a unique ID and must fit within the shot.');
        }
        layerIds.add(layer.id);
      }
      if (placement.threeDTakeId) {
        const take = project.nodes[placement.threeDTakeId];
        if (take?.type !== 'take.threejs') fail('Select an editable 3D take for this shot.');
      }
    }
  }
}

export function resolveVideoSequence(project: FilmProject) {
  const scenes = activeCutScenes(project);
  return scenes.flatMap((scene) => {
    if (!scene.shots?.length) {
      return [{
        title: scene.name,
        take: project.nodes[scene.legacyVideoTakeId ?? (project.workingCutSequence ? '' : project.activeCut[scene.id])],
        trimStartSec: 0,
        durationSec: scene.targetDurationSec,
        layers: [] as ShotLayer[],
      }];
    }
    return scene.shots.map((shot) => ({
      title: project.nodes[shot.shotId]?.title ?? scene.name,
      take: shot.videoTakeId ? project.nodes[shot.videoTakeId] : undefined,
      trimStartSec: shot.trimStartSec,
      durationSec: shot.durationSec,
      layers: shot.layers ?? [],
    }));
  });
}

export function directionNodeValue(node: VersionNode | undefined): string | undefined {
  if (!node) return undefined;
  const selected = node.artifacts.metadata?.selected;
  const options: { title: string; description?: string }[] = node.artifacts.metadata?.options ?? [];
  const option = Array.isArray(options) ? options.find(item => item.title === selected) : undefined;
  return typeof selected === 'string' && selected ? [selected, option?.description, node.direction?.notes].filter(Boolean).join(' / ') : undefined;
}

export function markDirectionChanges(project: FilmProject, before: Record<string, string>) {
  for (const take of Object.values(project.nodes)) {
    if ((take.stage !== 'footage' && take.stage !== 'motion') || !take.shotId || !project.nodes[take.shotId]) continue;
    const current = JSON.stringify(effectiveDirection(project, project.nodes[take.shotId]));
    if (before[take.shotId] !== undefined && before[take.shotId] !== current &&
        (take.artifacts.metadata?.comfyPromptId || take.type === 'take.threejs')) {
      take.isStale = true;
      take.staleReason = 'Inherited Mood or Visual Look changed.';
    }
  }
}

export function captureShotDirection(project: FilmProject) {
  return Object.fromEntries(Object.values(project.nodes).filter(node => node.stage === 'shot')
    .map(node => [node.id, JSON.stringify(effectiveDirection(project, node))]));
}

export function effectiveDirection(project: FilmProject, target: VersionNode) {
  const scene = project.scenes.find((item) => item.id === target.sceneId);
  const script = target.stage === 'script' ? target : project.nodes[scene?.scriptId ?? ''];
  const story = script?.parentId ? project.nodes[script.parentId] : undefined;
  const setup = story?.artifacts.metadata?.genesisConfig ??
    Object.values(project.nodes).find((node) => node.stage === 'story')?.artifacts.metadata?.genesisConfig;
  const source = (kind: 'mood' | 'look') => {
    const linked = Object.values(project.edges ?? {}).find(edge => edge.targetNodeId === script?.id && edge.type === 'direction_' + kind);
    const fallback = Object.values(project.nodes).find(node => node.type === 'direction.' + kind && node.artifacts.metadata?.projectDefault === true);
    return { explicit: directionNodeValue(linked ? project.nodes[linked.sourceNodeId] : undefined), baseline: directionNodeValue(fallback) };
  };
  const mood = source('mood'), look = source('look');
  const direction = {
    mood: mood.explicit || script?.direction?.mood || mood.baseline || setup?.customMood || setup?.mood,
    look: look.explicit || script?.direction?.look || look.baseline || setup?.branches?.[0]?.customLook || setup?.branches?.[0]?.aesthetic,
    notes: setup?.customSpecs || setup?.directorDirective,
    ...(script?.direction?.notes ? { notes: script.direction.notes } : {}),
    ...(target.id !== script?.id ? target.direction : {}),
  };
  return Object.fromEntries(
    Object.entries(direction).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim())),
  );
}

export function activeWorkingCut(project: FilmProject) {
  if (project.workingCutSequence) {
    const id = project.activeWorkingCutId ?? project.workingCutSequence.originalByScript[project.activeScriptId ?? ''];
    return id ? project.nodes[id] : undefined;
  }
  return Object.values(project.nodes).find((node) =>
    node.type === 'director.working_cut' && node.parentId === project.activeScriptId);
}

export function activeCutScenes(project: FilmProject) {
  const cutId = activeWorkingCut(project)?.id;
  if (!project.workingCutSequence) {
    return project.scenes.filter(scene => scene.scriptId === project.activeScriptId)
      .map(scene => ({ ...scene, legacyVideoTakeId: project.activeCut[scene.id] }));
  }
  const cut = project.workingCutSequence.cuts[cutId ?? ''];
  return (cut?.scenes ?? []).flatMap(({ sceneId, shots, legacyVideoTakeId }) => {
    const scene = project.scenes.find(candidate => candidate.id === sceneId);
    return scene ? [{ ...scene, shots, legacyVideoTakeId }] : [];
  });
}

export function activeCutLayers(project: FilmProject) {
  const cut = activeWorkingCut(project);
  return project.workingCutSequence ? project.workingCutSequence.cuts[cut?.id ?? '']?.layers ?? [] : cut?.timelineLayers ?? [];
}

const columns: Record<string, number> = {
  ideation: 120, story: 520, script: 920, scene: 1320, storyboard: 1720,
  shot: 2120, assets: 2120, previs: 2520, footage: 2920, voice: 2920,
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

export function ensureWorkingCut(project: FilmProject, script: VersionNode) {
  const current = Object.values(project.nodes).find((node) =>
    node.type === 'director.working_cut' && node.parentId === script.id);
  if (current) return current;
  const id = 'node_' + nanoid(8);
  return project.nodes[id] = {
    id, parentId: script.id, stage: 'assembly', type: 'director.working_cut',
    title: 'Working cut · ' + script.title, versionLabel: 'v1.0', modelEngine: 'external',
    prompt: '', artifacts: {},
    position: placeDirectorNode(project, 'assembly', script.position ? { x: script.position.x, y: script.position.y - 330 } : undefined),
    ...getDefaultPortsForType('assembly'),
    metadata: { status: 'idle', createdAt: new Date().toISOString() },
  };
}

export function copyScriptScenes(project: FilmProject, original: VersionNode, branch: VersionNode) {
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
    copy.shotId = remap(node.shotId) ?? undefined;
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
      shots: scene.shots?.map((shot) => ({
        ...shot,
        shotId: remap(shot.shotId)!,
        videoTakeId: remap(shot.videoTakeId) ?? undefined,
        threeDTakeId: remap(shot.threeDTakeId) ?? undefined,
        layers: shot.layers?.map((layer) => ({ ...layer, nodeId: remap(layer.nodeId)! })),
      })),
    });
    const legacyTake = project.activeCut[scene.id];
    if (legacyTake) project.activeCut[id] = remap(legacyTake)!;
  }
  const sequence = project.workingCutSequence;
  const originalId = sequence?.originalByScript[original.id];
  const originalCut = originalId ? project.nodes[originalId] : Object.values(project.nodes).find(node =>
    node.type === 'director.working_cut' && node.parentId === original.id);
  const cut = ensureWorkingCut(project, branch);
  if (originalCut) {
    cut.artifacts = structuredClone(originalCut.artifacts);
    cut.timelineLayers = originalCut.timelineLayers?.map((layer) => ({ ...layer, nodeId: remap(layer.nodeId)! }));
  }
  if (sequence) {
    sequence.originalByScript[branch.id] = cut.id;
    const copied = new Map<string, string>();
    if (originalId) copied.set(originalId, cut.id);
    const remapLayer = (layer: ShotLayer) => ({ ...layer, nodeId: remap(layer.nodeId)! });
    const sources = Object.entries(sequence.cuts).filter(([, source]) => source.scriptId === original.id);
    for (const [sourceId, source] of sources) {
      let targetId = copied.get(sourceId);
      if (!targetId) {
        targetId = 'node_' + nanoid(12);
        copied.set(sourceId, targetId);
        const variant = structuredClone(project.nodes[sourceId]);
        variant.id = targetId;
        variant.parentId = branch.id;
        variant.position = placeDirectorNode(project, 'assembly', cut.position);
        project.nodes[targetId] = variant;
      }
      sequence.cuts[targetId] = {
        scriptId: branch.id,
        scenes: source.scenes.map(scene => ({
          sceneId: sceneIds.get(scene.sceneId)!,
          legacyVideoTakeId: remap(scene.legacyVideoTakeId) ?? undefined,
          shots: scene.shots.map(shot => ({
            ...shot, shotId: remap(shot.shotId)!,
            videoTakeId: remap(shot.videoTakeId) ?? undefined,
            threeDTakeId: remap(shot.threeDTakeId) ?? undefined,
            layers: shot.layers?.map(remapLayer),
          })),
        })),
        layers: source.layers.map(remapLayer),
      };
    }
    for (const [sourceId, targetId] of copied) {
      const sourceParent = project.nodes[sourceId]?.versionOfId;
      project.nodes[targetId].versionOfId = sourceParent ? copied.get(sourceParent) : undefined;
    }
    sequence.cuts[cut.id] ??= { scriptId: branch.id, scenes: [], layers: [] };
  }
}
