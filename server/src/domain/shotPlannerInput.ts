import { canonicalAspectRatio } from './aspectRatio.js';
import { resolveNodeAssets } from './assets.js';
import { compileScriptAction, compileScriptDialogue, type ScreenplayScene } from './screenplay.js';
import type { ShotPlan } from './storyboard.js';
import { effectiveTreatment, filmCameraApproach, type TreatmentFields } from './treatment.js';
import { describeTreatment } from './treatmentPrompt.js';

type Project = Parameters<typeof effectiveTreatment>[0] & Parameters<typeof filmCameraApproach>[0]
  & Parameters<typeof resolveNodeAssets>[0] & { fps: number; aspectRatio?: string };

interface SceneNode {
  id: string;
  title?: string;
  prompt?: string;
  parentId?: string | null;
  plannedDurationSec?: number;
  artifacts?: {
    scriptSceneId?: string;
    continuity?: { enteringState?: unknown; exitingState?: unknown };
    metadata?: Record<string, unknown>;
  };
}

/** The Script scene a Scene was made from. */
export function scriptSceneOf(
  project: { nodes: Record<string, { artifacts?: { scenes?: ScreenplayScene[] } } | undefined> },
  scene: SceneNode,
): ScreenplayScene | undefined {
  const scenes = project.nodes[scene.parentId ?? '']?.artifacts?.scenes;
  return Array.isArray(scenes) ? scenes.find((item) => item.id === scene.artifacts?.scriptSceneId) : undefined;
}

/** The shot planner's input for one Scene. The scene panel and the batch over the whole film both plan from this. */
export function shotPlannerInput(
  project: Project,
  scene: SceneNode,
  options: { scriptScene?: ScreenplayScene; lookShift?: Partial<TreatmentFields>; aspectRatio?: string; targetDurationSec?: number } = {},
) {
  const scriptScene = options.scriptScene ?? scriptSceneOf(project as Parameters<typeof scriptSceneOf>[0], scene);
  const continuity = scene.artifacts?.continuity;
  const cameraApproach = filmCameraApproach(project);
  const looked = options.lookShift ? { ...scene, lookShift: options.lookShift } : scene;
  const direction = [
    describeTreatment(effectiveTreatment(project, looked as Parameters<typeof effectiveTreatment>[1])),
    cameraApproach && `Film camera approach: ${cameraApproach}`,
  ].filter(Boolean).join(' · ').slice(0, 2000);
  const assets = resolveNodeAssets(project, scene.id).map(({ asset, variant }) => ({
    id: asset.id,
    name: asset.name.slice(0, 120),
    category: asset.category,
    role: [asset.coreDescription, variant?.promptDelta].filter(Boolean).join(' · ').slice(0, 240),
  }));
  const sceneRatio = scene.artifacts?.metadata?.aspectRatio;
  return {
    scene: {
      slugline: scriptScene?.slugline || scene.title || '',
      objective: (scriptScene?.objective || scene.prompt || '').slice(0, 1000),
      targetDurationSec: options.targetDurationSec ?? scene.plannedDurationSec ?? 15,
      ...(continuity
        ? {
            continuity: {
              enteringState: String(continuity.enteringState ?? ''),
              exitingState: String(continuity.exitingState ?? ''),
            },
          }
        : {}),
      ...(scriptScene
        ? {
            elements: scriptScene.elements,
            scriptDialogue: compileScriptDialogue([scriptScene]).slice(0, 4000),
            scriptAction: compileScriptAction([scriptScene]).slice(0, 4000),
          }
        : {}),
    },
    ...(direction ? { direction } : {}),
    ...(assets.length ? { assets } : {}),
    fps: project.fps,
    aspectRatio: options.aspectRatio
      ?? canonicalAspectRatio(typeof sceneRatio === 'string' ? sceneRatio : undefined)
      ?? canonicalAspectRatio(project.aspectRatio)
      ?? '16:9',
  };
}

/** The planner numbers every scene's shots from 1. These keep their order and coverage under ids no other scene has. */
export function withFreshPlanIds(plans: ShotPlan[], prefix: string): ShotPlan[] {
  return plans.map((plan) => ({
    ...plan,
    id: `${prefix}-${plan.id}`,
    ...(plan.coverageGroupId ? { coverageGroupId: `${prefix}-${plan.coverageGroupId}` } : {}),
  }));
}
