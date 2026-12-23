import { nanoid } from 'nanoid';
import type { ScreenplayScene } from '../domain/screenplay.js';
import { resolveNodeAssets, scriptSceneAssetIds } from '../domain/assets.js';
import { formatSlugline } from '../domain/assetReferences.js';
import { boundSceneTitle } from '../domain/scene.js';
import { targetRuntimeSec } from '../domain/creativeBrief.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { initializeVariantIdentity } from '../domain/variantFamilies.js';
import { captureShotTreatment, markTreatmentChanges, placeDirectorChild } from './directorSequence.js';
import { applyGraphDeletion, previewGraphDeletion } from './graphDeletion.js';
import { ensureScenePrevis } from './scenePrevisNode.js';

export interface SyncScriptScenesOptions {
  previousScenes?: ScreenplayScene[];
  removedScenes?: Record<string, 'delete' | 'keep'>;
}

/** A removed Script scene whose Scene node(s) have work: the user decides per script scene. */
export interface SceneDeletionCandidate {
  scriptSceneId: string;
  sceneNodeId: string;
  title: string;
  /** Totals across every Scene variant bound to the script scene. */
  shotCount: number;
  hasPrevis: boolean;
  variantCount: number;
  /** Set when "delete" is not possible (e.g. a take with saved media); only "keep" is offered. */
  deleteBlocker?: string;
}

/** The slugline as the project stores it: derived from the location asset when there is one. */
function canonicalSlugline(project: FilmProject, scene: ScreenplayScene): string {
  if (scene.locationId && project.assets?.[scene.locationId]) return formatSlugline(scene, project.assets);
  return scene.slugline?.trim() || '';
}

/** Scene node titles and ProductionScene names follow their Script scene (e.g. after a location rename). */
export function followScriptSceneNames(project: FilmProject): void {
  for (const node of Object.values(project.nodes)) {
    if (node.stage !== 'scene' || node.orphaned || !node.artifacts?.scriptSceneId) continue;
    const scripts = project.nodes[node.parentId ?? '']?.artifacts?.scenes;
    if (!Array.isArray(scripts)) continue;
    const index = scripts.findIndex((s: ScreenplayScene) => s.id === node.artifacts.scriptSceneId);
    if (index < 0) continue;
    const name = canonicalSlugline(project, scripts[index]) || `Scene ${index + 1}`;
    Object.assign(node, boundSceneTitle(node.title, name, node.titleSource));
    const production = project.scenes.find((s) => s.id === node.sceneId);
    if (production) production.name = node.title;
  }
}

/** JSON with sorted object keys, so equal content from different write paths compares equal. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** What a Scene is generated from. Voice takes are server-owned and excluded. */
export function scriptSceneContentSignature(scene: ScreenplayScene): string {
  return stableJson({
    setting: scene.setting,
    locationId: scene.locationId,
    timeOfDay: scene.timeOfDay,
    slugline: scene.slugline,
    objective: scene.objective,
    elements: (scene.elements ?? []).map((el) => {
      if (el.kind !== 'dialogue') return el;
      const { voice: _voice, ...rest } = el;
      return rest;
    }),
  });
}

/** True when a value holds anything a person typed or chose: a non-empty string, a number, true, or such a value nested. */
function hasAuthoredValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return true;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.some(hasAuthoredValue);
  if (value && typeof value === 'object') return Object.values(value).some(hasAuthoredValue);
  return false;
}

function inspectSceneContent(project: FilmProject, sceneNode: VersionNode) {
  const allNodes = Object.values(project.nodes);
  // The Scene's Previs exists from the start; it counts once something is set, lit or rehearsed in it.
  const previsNodes = allNodes.filter(
    (n) => n.stage === 'previs' && (n.parentId === sceneNode.id || (sceneNode.sceneId && n.sceneId === sceneNode.sceneId)) &&
      (hasAuthoredValue(n.previsBlocking) || hasAuthoredValue(n.previsShots) || hasAuthoredValue(n.lightRig) || hasAuthoredValue(n.places)),
  );
  const shotNodes = allNodes.filter(
    (n) => n.stage === 'shot' && (n.parentId === sceneNode.id || (sceneNode.sceneId && n.sceneId === sceneNode.sceneId)),
  );
  const footageNodes = allNodes.filter(
    (n) => n.stage === 'footage' && sceneNode.sceneId && n.sceneId === sceneNode.sceneId,
  );
  const hasSound = (sceneNode.soundItems?.length ?? 0) > 0;
  const planCount = sceneNode.shotList?.length ?? 0;
  const hasKeyframesOrSketches =
    Boolean(sceneNode.sketchSelections && Object.keys(sceneNode.sketchSelections).length > 0) ||
    shotNodes.some((s) => (s.keyframes?.takes?.length ?? 0) > 0);
  const hasStaging =
    hasAuthoredValue(sceneNode.artifacts?.environment) ||
    hasAuthoredValue(sceneNode.artifacts?.sceneNotes) ||
    hasAuthoredValue(sceneNode.artifacts?.continuity) ||
    hasAuthoredValue(sceneNode.lookShift) ||
    sceneNode.titleSource === 'user';
  const hasContent =
    hasStaging ||
    previsNodes.length > 0 ||
    shotNodes.length > 0 ||
    footageNodes.length > 0 ||
    hasSound ||
    planCount > 0 ||
    hasKeyframesOrSketches;

  return {
    hasContent,
    shotCount: shotNodes.length > 0 ? shotNodes.length : planCount,
    hasPrevis: previsNodes.length > 0,
  };
}

/** Binds assets a scene would otherwise lose, following their default look. Those left out on purpose stay out. */
export function bindMissing(project: FilmProject, scene: VersionNode, assetIds: string[]): void {
  const here = new Set([...resolveNodeAssets(project, scene.id).map((entry) => entry.asset.id), ...(scene.excludedAssetIds ?? [])]);
  const missing = assetIds.filter((id) => !here.has(id));
  if (missing.length) scene.assetBindings = [...(scene.assetBindings ?? []), ...missing.map((assetId) => ({ assetId }))];
}

function markSceneChanged(project: FilmProject, sceneNode: VersionNode, name: string): void {
  const reason = `Script changed: ${name}`;
  sceneNode.isStale = true;
  sceneNode.staleReason = reason;
  for (const item of Object.values(project.nodes)) {
    if (
      (item.stage === 'previs' || item.stage === 'shot') &&
      (item.sceneId === sceneNode.sceneId || item.parentId === sceneNode.id)
    ) {
      item.isStale = true;
      item.staleReason = reason;
    }
  }
}

/** For Script text changed without a script save, such as a rename. */
export function markScriptScenesChanged(project: FilmProject, changed: ReadonlyArray<{ scriptId: string; sceneId: string }>): void {
  for (const { scriptId, sceneId } of changed) {
    const scene = (project.nodes[scriptId]?.artifacts?.scenes as ScreenplayScene[] | undefined)?.find((entry) => entry.id === sceneId);
    if (!scene) continue;
    for (const node of Object.values(project.nodes)) {
      if (node.stage === 'scene' && node.parentId === scriptId && node.artifacts?.scriptSceneId === sceneId) {
        markSceneChanged(project, node, canonicalSlugline(project, scene) || node.title);
      }
    }
  }
}

/**
 * Synchronizes a Script node's `artifacts.scenes` 1:1 with Scene nodes and ProductionScenes.
 * Throws 409 `{ error: 'Scene decision required', needsDecision }` before mutating when a removed
 * script scene has work and `options.removedScenes` has no usable decision for it.
 * Deleted Scenes leave their media files on disk: history snapshots may still reference them.
 */
export function syncScriptScenes(
  project: FilmProject,
  scriptId: string,
  options?: SyncScriptScenesOptions,
): void {
  const script = project.nodes[scriptId];
  if (!script || script.stage !== 'script') return;

  const nextScenes: ScreenplayScene[] = Array.isArray(script.artifacts?.scenes)
    ? script.artifacts.scenes
    : [];
  const nextSceneIds = new Set(nextScenes.map((s) => s.id));
  if (nextSceneIds.size !== nextScenes.length) {
    throw Object.assign(new Error('Each screenplay scene needs a unique id.'), { statusCode: 400 });
  }

  // Removed script scenes, grouped by id: Scene variants share one and get one decision.
  const removedGroups = new Map<string, VersionNode[]>();
  for (const node of Object.values(project.nodes)) {
    if (node.stage !== 'scene' || node.parentId !== scriptId || node.orphaned) continue;
    const scriptSceneId = node.artifacts?.scriptSceneId;
    // An unbound Scene (not expected) is decided on by its own id.
    const key = scriptSceneId ?? node.id;
    if (!scriptSceneId || !nextSceneIds.has(scriptSceneId)) removedGroups.set(key, [...(removedGroups.get(key) ?? []), node]);
  }

  const deleteNodeIds: string[] = [];
  const keepAsOrphanNodes: VersionNode[] = [];
  const needsDecision: SceneDeletionCandidate[] = [];
  for (const [scriptSceneId, nodes] of removedGroups) {
    const content = nodes.map((node) => inspectSceneContent(project, node));
    if (!content.some((item) => item.hasContent)) {
      deleteNodeIds.push(...nodes.map((node) => node.id));
      continue;
    }
    const deleteBlocker = previewGraphDeletion(project, nodes.map((node) => node.id)).blocker;
    const decision = options?.removedScenes?.[scriptSceneId];
    if (decision === 'keep') {
      keepAsOrphanNodes.push(...nodes);
    } else if (decision === 'delete' && !deleteBlocker) {
      deleteNodeIds.push(...nodes.map((node) => node.id));
    } else {
      needsDecision.push({
        scriptSceneId,
        sceneNodeId: nodes[0].id,
        title: nodes[0].title,
        shotCount: content.reduce((sum, item) => sum + item.shotCount, 0),
        hasPrevis: content.some((item) => item.hasPrevis),
        variantCount: nodes.length,
        ...(deleteBlocker ? { deleteBlocker } : {}),
      });
    }
  }

  if (needsDecision.length > 0) {
    throw Object.assign(new Error('Scene decision required'), {
      statusCode: 409,
      needsDecision,
    });
  }

  if (deleteNodeIds.length > 0) {
    const beforeTreatment = captureShotTreatment(project);
    applyGraphDeletion(project, previewGraphDeletion(project, deleteNodeIds));
    markTreatmentChanges(project, beforeTreatment);
  }

  const prevById = new Map((options?.previousScenes ?? []).map((s) => [s.id, s]));
  for (const orphanNode of keepAsOrphanNodes) {
    // Its script is gone: keep who and where it had, since neither can be derived any more.
    const source = prevById.get(orphanNode.artifacts.scriptSceneId ?? '');
    delete orphanNode.artifacts.scriptSceneId;
    if (source) {
      if (source.locationId) orphanNode.keptLocationId = source.locationId;
      bindMissing(project, orphanNode, scriptSceneAssetIds(project, orphanNode, source));
    }
    orphanNode.orphaned = true;
    orphanNode.isStale = true;
    orphanNode.staleReason = 'Script scene deleted';
    if (orphanNode.sceneId) {
      project.scenes = project.scenes.filter((s) => s.id !== orphanNode.sceneId);
    }
  }

  // Scene variants share their script scene id; every member of the family follows the Script.
  const boundByScriptSceneId = new Map<string, VersionNode[]>();
  for (const node of Object.values(project.nodes)) {
    if (node.stage === 'scene' && node.parentId === scriptId && !node.orphaned && node.artifacts?.scriptSceneId) {
      const list = boundByScriptSceneId.get(node.artifacts.scriptSceneId) ?? [];
      list.push(node);
      boundByScriptSceneId.set(node.artifacts.scriptSceneId, list);
    }
  }

  // Canonical estimate shared with scene creation: the project runtime split evenly across script scenes.
  const defaultDurationSec = targetRuntimeSec(project, project.nodes[scriptId]) / Math.max(1, nextScenes.length);

  for (let index = 0; index < nextScenes.length; index++) {
    const scriptScene = nextScenes[index];
    const slugline = canonicalSlugline(project, scriptScene);
    const name = slugline || `Scene ${index + 1}`;
    const bound = boundByScriptSceneId.get(scriptScene.id) ?? [];
    const prevScene = prevById.get(scriptScene.id);
    const contentChanged =
      prevScene !== undefined && scriptSceneContentSignature(prevScene) !== scriptSceneContentSignature(scriptScene);

    for (const sceneNode of bound) {
      sceneNode.sceneId ??= 'scene_' + nanoid(8);
      Object.assign(sceneNode, boundSceneTitle(sceneNode.title, name, sceneNode.titleSource));

      const prodScene = project.scenes.find((s) => s.id === sceneNode.sceneId);
      if (!prodScene) {
        project.scenes.push({
          id: sceneNode.sceneId,
          name: sceneNode.title,
          order: index,
          targetDurationSec: sceneNode.plannedDurationSec ?? defaultDurationSec,
          scriptId,
        });
      } else {
        prodScene.scriptId = scriptId;
        prodScene.order = index;
        prodScene.name = sceneNode.title;
      }

      if (contentChanged) {
        markSceneChanged(project, sceneNode, name);
      }
    }

    if (bound.length === 0) {
      const sceneId = 'scene_' + nanoid(8);
      const nodeId = 'node_scene_' + nanoid(8);
      const newNode: VersionNode = {
        id: nodeId,
        parentId: scriptId,
        sceneId,
        stage: 'scene',
        type: 'scene',
        ...getDefaultPortsForType('scene'),
        versionLabel: 'v1.0',
        title: name,
        ...(slugline ? { titleSource: 'script' as const } : {}),
        shotList: [],
        sketchSelections: {},
        plannedDurationSec: defaultDurationSec,
        modelEngine: script.modelEngine || 'antigravity-cli',
        ...(script.modelName ? { modelName: script.modelName } : {}),
        prompt: '',
        position: placeDirectorChild(project, 'scene', script),
        artifacts: {
          scriptSceneId: scriptScene.id,
        },
        metadata: {
          createdAt: new Date().toISOString(),
          status: 'idle',
        },
      };
      project.nodes[nodeId] = newNode;
      initializeVariantIdentity(project.nodes, nodeId);
      // Every Scene has its Previs: the set, lighting and one camera per shot.
      ensureScenePrevis(project, newNode, { modelEngine: newNode.modelEngine, modelName: newNode.modelName });
      project.scenes.push({
        id: sceneId,
        name,
        order: index,
        targetDurationSec: defaultDurationSec,
        scriptId,
      });
    }
  }
  // Who is in a scene follows the script.
  syncDownstreamAssetStaleness(project);
}
