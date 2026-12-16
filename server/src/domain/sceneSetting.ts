import type { LightRig, SceneEnvironment } from './scene.js';

/** The minimum a project and Scene node must carry to read a Scene's Setting. */
interface SettingProjectLike {
  nodes: Record<string, {
    parentId?: string | null;
    artifacts?: {
      scenes?: Array<{ id: string; locationId?: string; timeOfDay?: string }>;
      scriptSceneId?: string;
      environment?: Partial<SceneEnvironment>;
    };
  } | undefined>;
  assets?: Record<string, { name: string; coreDescription?: string }>;
}

/**
 * Everything a prompt or planner needs about where and when a Scene happens. Location and time of day come from
 * the Script scene (the location is its environment Asset); weather, practicals and the light rig from the Scene.
 */
export interface SceneSettingFacts {
  location?: string;
  timeOfDay?: string;
  weather?: string;
  practicals: string[];
  lightRig?: LightRig;
}

export function sceneSettingFacts(project: SettingProjectLike, sceneNodeId: string): SceneSettingFacts {
  const sceneNode = project.nodes[sceneNodeId];
  const script = sceneNode?.parentId ? project.nodes[sceneNode.parentId] : undefined;
  const scriptScene = script?.artifacts?.scenes?.find((scene) => scene.id === sceneNode?.artifacts?.scriptSceneId);
  const asset = scriptScene?.locationId ? project.assets?.[scriptScene.locationId] : undefined;
  const environment = sceneNode?.artifacts?.environment;
  const text = (value?: string) => value?.trim() || undefined;
  return {
    location: asset ? [asset.name, text(asset.coreDescription)].filter(Boolean).join(' — ') : undefined,
    timeOfDay: text(scriptScene?.timeOfDay),
    weather: text(environment?.weather),
    practicals: (environment?.practicals ?? []).map((item) => item.trim()).filter(Boolean),
    ...(environment?.lightRig ? { lightRig: environment.lightRig } : {}),
  };
}

/** "NIGHT, heavy rain": time of day and weather in one prompt phrase. */
export function timeAndWeatherText(facts: SceneSettingFacts): string | undefined {
  return [facts.timeOfDay, facts.weather].filter(Boolean).join(', ') || undefined;
}
