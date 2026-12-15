import { resolvePlan } from '../domain/shotPlan.js';
import { posix } from 'node:path';
import { realpath } from 'node:fs/promises';
import { VOICE_CONTROLLER_NODE_TYPE, VOICE_TAKE_NODE_TYPE } from '../domain/voice.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { containedPath, moveToTrash } from './fileSafety.js';
import { syncVoiceControllerStaleness } from './voiceRelationships.js';
import { removeDeletedCutReferences } from './workingCutSequence.js';

const mediaPaths = (node: VersionNode) => [
  node.artifacts.mediaUrl, node.artifacts.audioUrl, node.artifacts.alphaOverlayUrl,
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
  const candidates = new Set(nodes.filter(node => removed.has(node.id)).flatMap(mediaPaths));
  const eligible: string[] = [];
  const retained: { file: string; usedBy: string[] }[] = [];
  for (const file of candidates) {
    const usedBy = nodes.filter(node => !removed.has(node.id) && mediaPaths(node).includes(file)).map(node => node.title);
    const usedByAsset = Object.values(project.assets ?? {}).some(asset => asset.variants.some(v => v.media?.mediaUrl && posix.normalize(v.media.mediaUrl) === file));
    if (usedBy.length || usedByAsset || !/^(?:assets|raw_footage)\//.test(file) || file.split('/').includes('..'))
      retained.push({ file, usedBy });
    else eligible.push(file);
  }
  const cuts=Object.entries(project.timelines).filter(([id,doc])=>removed.has(id)||doc.sequence.some(c=>removed.has(c.shotId??'')||removed.has(c.sourceId??'')||sceneIds.has(c.sceneId??''))||doc.layers.some(l=>removed.has(l.nodeId))).map(([id])=>project.nodes[id]?.title??id);
  const protectedVoiceTake = nodes.find(
    (node) =>
      removed.has(node.id) &&
      node.type === VOICE_TAKE_NODE_TYPE &&
      Object.values(project.timelines).some(
        (doc) =>
          doc.layers.some((layer) => layer.nodeId === node.id) ||
          doc.sequence.some((clip) => clip.sourceId === node.id),
      ),
  );
  const protectedVideoTake = nodes.find(node => removed.has(node.id) && node.stage === 'footage' && node.shotId && node.artifacts.mediaUrl);
  const blocker = protectedVideoTake
    ? `“${protectedVideoTake.title}” has saved media. Archive the take to keep timeline and history references available.`
    : protectedVoiceTake
    ? `"${protectedVoiceTake.title}" is placed in a timeline. Remove or replace that placement before deleting it.`
    : undefined;
  return {
    nodes: nodes.filter(node => removed.has(node.id)).map(({ id, title }) => ({ id, title })),
    sceneIds: [...sceneIds], cuts, eligible, retained,
    edgeCount: Object.values(project.edges ?? {}).filter(edge => removed.has(edge.sourceNodeId) || removed.has(edge.targetNodeId)).length,
    ...(blocker ? { blocker } : {}),
  };
}

/**
 * The script to make active when the active one is deleted: the newest (by creation order) other script of the active
 * story. Falling back to none left the project without a script after deleting one scratch draft.
 */
export function fallbackActiveScript(project: FilmProject, removed: ReadonlySet<string>): string | undefined {
  return Object.values(project.nodes)
    .filter(node => node.stage === 'script' && !removed.has(node.id) && node.parentId === project.activeStoryId)
    .at(-1)?.id;
}

export function applyGraphDeletion(project: FilmProject, impact: ReturnType<typeof previewGraphDeletion>) {
  if (impact.blocker) {
    throw Object.assign(new Error(impact.blocker), { statusCode: 409 });
  }
  const removed = new Set(impact.nodes.map(node => node.id));
  const removedScenes = new Set(impact.sceneIds);
  const sequence=project.timelines;
  {
    for (const id of removed) removeDeletedCutReferences(project, id);
    for(const doc of Object.values(sequence))doc.sequence=doc.sequence.filter(c=>!removedScenes.has(c.sceneId??''));
  }
  const clean = (id?: string) => id && !removed.has(id) ? id : undefined;
  project.activeStoryId = clean(project.activeStoryId);
  project.activeScriptId = clean(project.activeScriptId) ?? fallbackActiveScript(project, removed);
  project.activeWorkingCutId = clean(project.activeWorkingCutId) ?? Object.keys(sequence).find(id=>sequence[id].kind==='video');
  project.activeSinkNodeId = clean(project.activeSinkNodeId) ?? project.activeWorkingCutId;
  project.activePathNodeIds = undefined;
  project.scenes = project.scenes.filter(scene => !removedScenes.has(scene.id));
  const replacements = new Map<string, string>();
  for (const candidate of Object.values(project.nodes)) {
    if (candidate.stage !== 'previs' || removed.has(candidate.id)) continue;
    const panel = resolvePlan(project.nodes, candidate.id)?.plan;
    if (panel?.linkedPrevisId && removed.has(panel.linkedPrevisId) && !replacements.has(panel.linkedPrevisId)) {
      replacements.set(panel.linkedPrevisId, candidate.id);
    }
  }
  for (const node of Object.values(project.nodes)) {
    if (removed.has(node.id)) {
      delete project.nodes[node.id];
      continue;
    }
    node.versionOfId = clean(node.versionOfId);
    for (const panel of node.storyboardPanels ?? []) {
      panel.linkedPrevisId = clean(panel.linkedPrevisId) ?? replacements.get(panel.linkedPrevisId ?? '');
      panel.linkedShotId = clean(panel.linkedShotId);
    }
    if (
      node.type === VOICE_CONTROLLER_NODE_TYPE &&
      node.voiceController?.selectedTakeId &&
      removed.has(node.voiceController.selectedTakeId)
    ) {
      node.voiceController = { ...node.voiceController, selectedTakeId: undefined };
    }
  }
  project.edges = Object.fromEntries(Object.entries(project.edges ?? {}).filter(([, edge]) => !removed.has(edge.sourceNodeId) && !removed.has(edge.targetNodeId)));
  for (const node of Object.values(project.nodes)) {
    if (node.type === VOICE_CONTROLLER_NODE_TYPE) {
      syncVoiceControllerStaleness(project, node.id);
    }
  }
  syncDownstreamAssetStaleness(project);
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
