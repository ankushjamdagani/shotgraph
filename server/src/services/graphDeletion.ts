import { posix } from 'node:path';
import { realpath } from 'node:fs/promises';
import type { FilmProject, VersionNode } from './projectService.js';
import { containedPath, moveToTrash } from './fileSafety.js';
import { removeDeletedCutReferences } from './workingCutSequence.js';

const mediaPaths = (node: VersionNode) => [
  node.artifacts.mediaUrl, node.artifacts.audioUrl, node.artifacts.alphaOverlayUrl,
  node.assetMetadata?.styleReferenceAssetUrl,
].filter((file): file is string => !!file).map(file => posix.normalize(file));

export function previewGraphDeletion(project: FilmProject, roots: readonly string[]) {
  const removed = new Set(roots.filter(id => !!project.nodes[id]));
  const nodes = Object.values(project.nodes);
  const sceneIds = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (removed.has(node.id) && node.stage === 'scene' && node.sceneId && !sceneIds.has(node.sceneId)) {
        sceneIds.add(node.sceneId); changed = true;
      }
      if (!removed.has(node.id) && ((node.parentId && removed.has(node.parentId)) || (node.sceneId && sceneIds.has(node.sceneId)))) {
        removed.add(node.id); changed = true;
      }
    }
    for (const scene of project.scenes) if (scene.scriptId && removed.has(scene.scriptId) && !sceneIds.has(scene.id)) {
      sceneIds.add(scene.id); changed = true;
    }
  }
  const protectedCut = Object.entries(project.workingCutSequence?.originalByScript ?? {})
    .find(([scriptId, cutId]) => removed.has(cutId) && !removed.has(scriptId));
  const candidates = new Set(nodes.filter(node => removed.has(node.id)).flatMap(mediaPaths));
  const eligible: string[] = [];
  const retained: { file: string; usedBy: string[] }[] = [];
  for (const file of candidates) {
    const usedBy = nodes.filter(node => !removed.has(node.id) && mediaPaths(node).includes(file)).map(node => node.title);
    usedBy.push(...(project.subjectAnchors ?? []).filter(anchor => anchor.variants.some(variant => variant.mediaUrl && posix.normalize(variant.mediaUrl) === file)).map(anchor => anchor.name));
    if (project.masterStyleAnchorAssetUrl && posix.normalize(project.masterStyleAnchorAssetUrl) === file) usedBy.push('Project style reference');
    if (usedBy.length || !/^(?:assets|raw_footage)\//.test(file) || file.split('/').includes('..'))
      retained.push({ file, usedBy });
    else eligible.push(file);
  }
  const cuts = Object.entries(project.workingCutSequence?.cuts ?? {}).filter(([id, cut]) =>
    removed.has(id) || cut.layers.some(layer => removed.has(layer.nodeId)) ||
    cut.scenes.some(scene => sceneIds.has(scene.sceneId) || removed.has(scene.legacyVideoTakeId ?? '') ||
      scene.shots.some(shot => removed.has(shot.shotId) || removed.has(shot.videoTakeId ?? '') || removed.has(shot.threeDTakeId ?? '') ||
        shot.layers?.some(layer => removed.has(layer.nodeId)))))
    .map(([id]) => project.nodes[id]?.title ?? id);
  return {
    nodes: nodes.filter(node => removed.has(node.id)).map(({ id, title }) => ({ id, title })),
    sceneIds: [...sceneIds], cuts, eligible, retained,
    edgeCount: Object.values(project.edges ?? {}).filter(edge => removed.has(edge.sourceNodeId) || removed.has(edge.targetNodeId)).length,
    ...(protectedCut ? { blocker: 'Delete the Script with its original Working Cut, or remove a cut variant.' } : {}),
  };
}

export function applyGraphDeletion(project: FilmProject, impact: ReturnType<typeof previewGraphDeletion>) {
  const removed = new Set(impact.nodes.map(node => node.id));
  const removedScenes = new Set(impact.sceneIds);
  const sequence = project.workingCutSequence;
  if (sequence) {
    for (const id of removed) delete sequence.originalByScript[id];
    for (const id of removed) removeDeletedCutReferences(project, id);
    for (const cut of Object.values(sequence.cuts)) cut.scenes = cut.scenes.filter(scene => !removedScenes.has(scene.sceneId));
  }
  const clean = (id?: string) => id && !removed.has(id) ? id : undefined;
  project.activeScriptId = clean(project.activeScriptId);
  project.activeStoryId = clean(project.activeStoryId);
  project.activeWorkingCutId = project.activeScriptId
    ? clean(project.activeWorkingCutId) ?? sequence?.originalByScript[project.activeScriptId] : undefined;
  project.activeSinkNodeId = clean(project.activeSinkNodeId) ?? project.activeWorkingCutId;
  project.activePathNodeIds = undefined;
  project.scenes = project.scenes.filter(scene => !removedScenes.has(scene.id));
  for (const scene of project.scenes) {
    scene.shots = scene.shots?.filter(shot => !removed.has(shot.shotId)).map(shot => ({
      ...shot, videoTakeId: clean(shot.videoTakeId), threeDTakeId: clean(shot.threeDTakeId),
      layers: shot.layers?.filter(layer => !removed.has(layer.nodeId)),
    }));
  }
  for (const node of Object.values(project.nodes)) {
    if (removed.has(node.id)) {
      delete project.nodes[node.id];
      continue;
    }
    node.versionOfId = clean(node.versionOfId);
    node.timelineLayers = node.timelineLayers?.filter(layer => !removed.has(layer.nodeId));
  }
  project.activeCut = Object.fromEntries(Object.entries(project.activeCut).filter(([sceneId, nodeId]) => !removedScenes.has(sceneId) && !removed.has(nodeId)));
  project.edges = Object.fromEntries(Object.entries(project.edges ?? {}).filter(([, edge]) => !removed.has(edge.sourceNodeId) && !removed.has(edge.targetNodeId)));
}

export async function trashGraphDeletionMedia(projectRoot: string, files: readonly string[]) {
  const failed: string[] = [];
  const root = await realpath(projectRoot);
  for (const file of files) {
    try {
      const candidate = containedPath(root, file);
      if (await realpath(candidate) !== candidate) throw new Error('Media path traverses a symlink.');
      await moveToTrash(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed.push(file);
    }
  }
  return failed;
}
