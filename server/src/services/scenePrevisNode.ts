import { nanoid } from 'nanoid';
import { activePrevis } from '../domain/activeChoices.js';
import { seedPrevisShot } from '../domain/rehearsalIntent.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { initializeVariantIdentity } from '../domain/variantFamilies.js';
import { placeDirectorChild } from './directorSequence.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { addCamera, cameraInUse, isUntouched, planChanges, planFacts } from '../domain/shotCameras.js';
import { shotPlaceId } from '../domain/assets.js';
import type { FilmProject, PrevisShot, ShotCamera, VersionNode } from './projectService.js';
import { bindPlanChild } from './shotCreation.js';

/** Cameras nobody has touched follow the plan. The others are asked about, never changed. */
export function followPlans(project: FilmProject, scene: VersionNode): void {
  for (const previs of Object.values(project.nodes)) {
    if (previs.stage !== 'previs' || previs.parentId !== scene.id) continue;
    for (const plan of scene.shotList ?? []) {
      for (const camera of previs.previsShots?.[plan.id]?.cameras ?? []) {
        if (!planChanges(camera, plan).length || !isUntouched(camera, plan)) continue;
        const seed = seedPrevisShot(plan, camera.camera?.aspectRatio, project.aspectRatio);
        Object.assign(camera, seed, { camera: { ...seed.camera, aspectRatio: camera.camera?.aspectRatio ?? seed.camera.aspectRatio },
          locationId: shotPlaceId(project, scene, plan) ?? '', madeFor: planFacts(plan) });
      }
    }
  }
}

const nowIso = () => new Date().toISOString();

/** The Scene's Previs (its selected variant), created when the Scene has none. */
export function ensureScenePrevis(
  project: FilmProject,
  scene: VersionNode,
  options: { id?: string; position?: { x: number; y: number }; modelEngine?: string; modelName?: string } = {},
): { node: VersionNode; created: boolean } {
  const existing = activePrevis(project, scene.id);
  if (existing) return { node: existing, created: false };
  const nodeId = options.id || `node_previs_${nanoid(6)}`;
  project.nodes[nodeId] = {
    id: nodeId,
    parentId: scene.id,
    sceneId: scene.sceneId,
    stage: 'previs',
    type: 'previs.threejs',
    ...getDefaultPortsForType('previs.threejs'),
    versionLabel: 'v1.0',
    title: 'Previs',
    modelEngine: (options.modelEngine || 'antigravity-cli') as VersionNode['modelEngine'],
    modelName: options.modelName,
    prompt: '',
    position: options.position ?? placeDirectorChild(project, 'previs', scene),
    previsShots: {},
    artifacts: {},
    metadata: { createdAt: nowIso(), status: 'idle' },
  };
  initializeVariantIdentity(project.nodes, nodeId);
  bindPlanChild(project, nodeId, scene.id);
  return { node: project.nodes[nodeId], created: true };
}

/** A shot's cameras in the Previs and the one in use, seeded from its shot plan when it has none where it plays now. */
export function ensurePrevisShot(
  project: FilmProject,
  previs: VersionNode,
  scene: VersionNode,
  panel: ShotPlan,
  options: { aspectRatio?: string } = {},
): { shot: PrevisShot; camera: ShotCamera } {
  previs.previsShots ??= {};
  const shot = previs.previsShots[panel.id] ??= { cameras: [], lastNumber: 0 };
  const locationId = shotPlaceId(project, scene, panel) ?? '';
  const seed = seedPrevisShot(panel, options.aspectRatio ?? scene.artifacts?.metadata?.aspectRatio, project.aspectRatio);
  const camera = cameraInUse(shot, locationId) ?? addCamera(shot, { ...seed, locationId, madeFor: planFacts(panel) });
  return { shot, camera };
}
