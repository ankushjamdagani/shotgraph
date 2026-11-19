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
  const scenes = project.scenes.filter((scene) => scene.scriptId === project.activeScriptId);
  return scenes.flatMap((scene) => {
    if (!scene.shots?.length) {
      return [{
        title: scene.name,
        take: project.nodes[project.activeCut[scene.id]],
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

export function effectiveDirection(project: FilmProject, target: VersionNode) {
  const scene = project.scenes.find((item) => item.id === target.sceneId);
  const script = target.stage === 'script' ? target : project.nodes[scene?.scriptId ?? ''];
  const story = script?.parentId ? project.nodes[script.parentId] : undefined;
  const setup = story?.artifacts.metadata?.genesisConfig ??
    Object.values(project.nodes).find((node) => node.stage === 'story')?.artifacts.metadata?.genesisConfig;
  const direction = {
    mood: setup?.customMood || setup?.mood,
    look: setup?.branches?.[0]?.customLook || setup?.branches?.[0]?.aesthetic,
    notes: setup?.customSpecs || setup?.directorDirective,
    ...script?.direction,
    ...target.direction,
  };
  return Object.fromEntries(
    Object.entries(direction).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim())),
  );
}

export function activeWorkingCut(project: FilmProject) {
  return Object.values(project.nodes).find((node) =>
    node.type === 'director.working_cut' && node.parentId === project.activeScriptId);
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
  let y = start;
  while (occupied.some(other => x < other.x + other.width + 42 &&
    x + 362 > other.x && Math.abs(y - other.y) < 310)) y += 310;
  return { x, y };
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
    position: placeDirectorNode(project, 'assembly'),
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
    copy.position = placeDirectorNode(project, copy.stage, node.position);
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
  const originalCut = Object.values(project.nodes).find((node) =>
    node.type === 'director.working_cut' && node.parentId === original.id);
  const cut = ensureWorkingCut(project, branch);
  if (originalCut) {
    cut.artifacts = structuredClone(originalCut.artifacts);
    cut.timelineLayers = originalCut.timelineLayers?.map((layer) => ({ ...layer, nodeId: remap(layer.nodeId)! }));
  }
  project.activeScriptId = branch.id;
  project.activeSinkNodeId = cut.id;
}
