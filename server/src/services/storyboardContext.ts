import type { FilmProject, VersionNode } from './projectService.js';
import { effectiveTreatment } from '../domain/treatment.js';
import { assetsAtPlace, resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import { storyboardAspectRatio } from '../domain/aspectRatio.js';
import { sceneSettingFacts, timeAndWeatherText } from '../domain/sceneSetting.js';

/** Prompt-ready Setting of the Scene, derived by `sceneSettingFacts`. */
export interface StoryboardSceneEnvironment {
  location?: string;
  timeAndWeather?: string;
  practicals?: string;
  lightRig?: import('../domain/scene.js').LightRig;
}

export interface StoryboardSceneContinuity {
  enteringState?: string;
  exitingState?: string;
}

export interface StoryboardSceneContext {
  sceneNode?: VersionNode;
  environment?: StoryboardSceneEnvironment;
  continuity?: StoryboardSceneContinuity;
  direction: ReturnType<typeof effectiveTreatment>;
  /** Effective asset pool: scene ancestry (Story → Script → Scene) − exclusions. */
  assets: ResolvedAssetEntry[];
  aspectRatio: string;
}


export function resolveStoryboardSceneNode(
  project: FilmProject,
  node: VersionNode,
): VersionNode | undefined {
  const seen = new Set<string>();
  let current: VersionNode | undefined = node;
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
  /** The place of the shot being described, when it is not the scene's own. */
  locationId?: string,
): StoryboardSceneContext {
  const sceneNode = resolveStoryboardSceneNode(project, node);
  const artifacts = (sceneNode?.artifacts ?? {}) as Record<string, unknown>;
  const facts = sceneNode ? sceneSettingFacts(project, sceneNode.id, locationId) : undefined;
  const environment: StoryboardSceneEnvironment | undefined = facts && {
    location: facts.location,
    timeAndWeather: timeAndWeatherText(facts),
    practicals: facts.practicals.join(', ') || undefined,
    lightRig: facts.lightRig,
  };
  const continuity = artifacts.continuity as StoryboardSceneContinuity | undefined;

  const requestedRatio = storyboardAspectRatio(node.artifacts?.metadata?.aspectRatio, project.aspectRatio);

  return {
    ...(sceneNode ? { sceneNode } : {}),
    ...(environment ? { environment } : {}),
    ...(continuity ? { continuity } : {}),
    direction: effectiveTreatment(project, node),
    assets: assetsAtPlace(project, node.id, resolveNodeAssets(project, node.id), locationId),
    aspectRatio: requestedRatio,
  };
}

/** The panel-level asset subset, or the whole inherited pool when no subset is set. */
export function resolveStoryboardSubjectAssets(
  assets: ResolvedAssetEntry[],
  subjectAssetIds?: string[],
  /** Another place's Asset stays in, whoever the shot is narrowed to. */
  locationId?: string,
): ResolvedAssetEntry[] {
  if (!subjectAssetIds || subjectAssetIds.length === 0) return assets;
  const wanted = new Set([...subjectAssetIds, locationId]);
  return assets.filter((entry) => wanted.has(entry.asset.id));
}
