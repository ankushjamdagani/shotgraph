import type { LightRig, SceneEnvironment } from './scene.js';
import { scenePrevis } from './shotPlan.js';
import { previsAt, type PrevisPlace } from './shotSet.js';

/** The minimum a project and Scene node must carry to read a Scene's Setting. */
interface SettingProjectLike {
  nodes: Record<string, {
    id: string;
    stage: string;
    parentId?: string | null;
    versionOfId?: string;
    keptLocationId?: string;
    lightRig?: LightRig;
    places?: Record<string, PrevisPlace>;
    artifacts?: {
      scenes?: Array<{ id: string; locationId?: string; timeOfDay?: string }>;
      scriptSceneId?: string;
      environment?: Partial<SceneEnvironment>;
    };
  } | undefined>;
  variantChoices?: Record<string, Record<string, string>>;
  activeWorkingCutId?: string;
  activeScriptId?: string;
  assets?: Record<string, { name: string; coreDescription?: string }>;
}

/**
 * Everything a prompt or planner needs about where and when a Scene happens. Location and time of day come from
 * the Script scene (the location is its environment Asset); weather and practicals from the Scene; the light rig
 * from the Scene's Previs. A shot at another place has that place's location and rig, and none of the scene's
 * practicals.
 */
export interface SceneSettingFacts {
  location?: string;
  timeOfDay?: string;
  weather?: string;
  practicals: string[];
  lightRig?: LightRig;
}

export function sceneSettingFacts(project: SettingProjectLike, sceneNodeId: string, locationId?: string): SceneSettingFacts {
  const sceneNode = project.nodes[sceneNodeId];
  const script = sceneNode?.parentId ? project.nodes[sceneNode.parentId] : undefined;
  const scriptScene = script?.artifacts?.scenes?.find((scene) => scene.id === sceneNode?.artifacts?.scriptSceneId);
  const placeId = locationId ?? scriptScene?.locationId ?? sceneNode?.keptLocationId;
  const asset = placeId ? project.assets?.[placeId] : undefined;
  const environment = sceneNode?.artifacts?.environment;
  // The light rig lives on the Scene's Previs.
  const nodes = Object.fromEntries(Object.entries(project.nodes).filter((entry): entry is [string, NonNullable<typeof entry[1]>] => Boolean(entry[1])));
  const previs = scenePrevis(nodes, sceneNodeId, project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project']);
  const lightRig = previs && previsAt(previs, locationId).lightRig;
  const text = (value?: string) => value?.trim() || undefined;
  return {
    location: asset ? [asset.name, text(asset.coreDescription)].filter(Boolean).join(' — ') : undefined,
    timeOfDay: text(scriptScene?.timeOfDay),
    weather: text(environment?.weather),
    practicals: (locationId ? [] : environment?.practicals ?? []).map((item) => item.trim()).filter(Boolean),
    ...(lightRig ? { lightRig } : {}),
  };
}

/** "NIGHT, heavy rain": time of day and weather in one prompt phrase. */
export function timeAndWeatherText(facts: SceneSettingFacts): string | undefined {
  return [facts.timeOfDay, facts.weather].filter(Boolean).join(', ') || undefined;
}
