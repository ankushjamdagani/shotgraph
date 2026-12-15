import type { FilmProject, VersionNode } from './projectService.js';
import { effectiveDirection } from '../domain/direction.js';
import { resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import { storyboardAspectRatio } from '../domain/aspectRatio.js';

export interface StoryboardSceneEnvironment {
  locationLook?: string;
  timeAndWeather?: string;
  lightingSetup?: string;
  lightRig?: import('../domain/scene.js').LightRig;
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
  return undefined;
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

  const requestedRatio = storyboardAspectRatio(node.artifacts?.metadata?.aspectRatio, project.aspectRatio);

  return {
    ...(sceneNode ? { sceneNode } : {}),
    ...(environment ? { environment } : {}),
    ...(blocking ? { blocking } : {}),
    ...(continuity ? { continuity } : {}),
    direction: effectiveDirection(project, node),
    assets: resolveNodeAssets(project, node.id),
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
