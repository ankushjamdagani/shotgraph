import type { FilmProject, VersionNode } from './projectService.js';
import { effectiveDirection } from './directorSequence.js';
import { resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import { canonicalAspectRatio } from '../domain/aspectRatio.js';

export interface StoryboardSceneEnvironment {
  locationLook?: string;
  timeAndWeather?: string;
  lightingSetup?: string;
}

export interface StoryboardSceneBlocking {
  spatialLayout?: string;
  cameraAxisNote?: string;
}

export interface StoryboardSceneContinuity {
  enteringState?: string;
  exitingState?: string;
}

export interface StoryboardSceneContext {
  sceneNode?: VersionNode;
  environment?: StoryboardSceneEnvironment;
  blocking?: StoryboardSceneBlocking;
  continuity?: StoryboardSceneContinuity;
  direction: ReturnType<typeof effectiveDirection>;
  /** Effective asset pool: scene ancestry (Story → Script → Scene) + storyboard bindings − exclusions. */
  assets: ResolvedAssetEntry[];
  aspectRatio: string;
}

const DEFAULT_STORYBOARD_RATIO = '16:9';

/**
 * Ownership is defined by the `parentId` chain. `sceneId` is only a fallback for
 * legacy/root-created storyboards, matching the resolver used by shots.
 */
export function resolveStoryboardSceneNode(
  project: FilmProject,
  node: VersionNode,
): VersionNode | undefined {
  const seen = new Set<string>();
  let current: VersionNode | undefined = node.parentId ? project.nodes[node.parentId] : undefined;
  while (current && !seen.has(current.id)) {
    if (current.stage === 'scene') return current;
    seen.add(current.id);
    current = current.parentId ? project.nodes[current.parentId] : undefined;
  }
  if (node.sceneId) {
    return Object.values(project.nodes).find(
      (candidate) => candidate.stage === 'scene' && candidate.sceneId === node.sceneId,
    );
  }
  return undefined;
}

/**
 * The asset pool a storyboard inherits. If the node is root-created (no parent
 * chain) but carries a `sceneId`, fall back to that scene so asset inheritance
 * does not silently diverge from scene context.
 */
export function resolveStoryboardAssetPool(
  project: FilmProject,
  node: VersionNode,
): ResolvedAssetEntry[] {
  const direct = resolveNodeAssets(project, node.id);
  if (direct.length > 0 || node.parentId) return direct;

  const scene = resolveStoryboardSceneNode(project, node);
  if (!scene) return direct;

  const excluded = new Set(node.excludedAssetIds ?? []);
  const resolved = new Map<string, ResolvedAssetEntry>();
  for (const entry of resolveNodeAssets(project, scene.id)) {
    if (excluded.has(entry.asset.id)) continue;
    resolved.set(entry.asset.id, { ...entry, source: 'inherited' });
  }
  for (const entry of direct) resolved.set(entry.asset.id, entry);
  return Array.from(resolved.values());
}

export function resolveStoryboardContext(
  project: FilmProject,
  node: VersionNode,
): StoryboardSceneContext {
  const sceneNode = resolveStoryboardSceneNode(project, node);
  const artifacts = (sceneNode?.artifacts ?? {}) as Record<string, unknown>;
  const environment = artifacts.environment as StoryboardSceneEnvironment | undefined;
  const blocking = artifacts.blocking as StoryboardSceneBlocking | undefined;
  const continuity = artifacts.continuity as StoryboardSceneContinuity | undefined;

  const requestedRatio =
    canonicalAspectRatio(node.artifacts?.metadata?.aspectRatio) ??
    canonicalAspectRatio(project.aspectRatio) ??
    DEFAULT_STORYBOARD_RATIO;

  return {
    ...(sceneNode ? { sceneNode } : {}),
    ...(environment ? { environment } : {}),
    ...(blocking ? { blocking } : {}),
    ...(continuity ? { continuity } : {}),
    direction: effectiveDirection(project, node),
    assets: resolveStoryboardAssetPool(project, node),
    aspectRatio: requestedRatio,
  };
}

/** The panel-level asset subset, or the whole inherited pool when no subset is set. */
export function resolveStoryboardSubjectAssets(
  assets: ResolvedAssetEntry[],
  subjectAssetIds?: string[],
): ResolvedAssetEntry[] {
  if (!subjectAssetIds || subjectAssetIds.length === 0) return assets;
  const wanted = new Set(subjectAssetIds);
  return assets.filter((entry) => wanted.has(entry.asset.id));
}
