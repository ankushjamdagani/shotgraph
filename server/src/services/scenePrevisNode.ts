import { nanoid } from 'nanoid';
import { activePrevis } from '../domain/activeChoices.js';
import { seedPrevisShot } from '../domain/rehearsalIntent.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { initializeVariantIdentity } from '../domain/variantFamilies.js';
import { placeDirectorChild } from './directorSequence.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { addCamera, cameraInUse, planFacts } from '../domain/shotCameras.js';
import { shotPlaceId } from '../domain/assets.js';
import type { FilmProject, PrevisShot, ShotCamera, VersionNode } from './projectService.js';
import { bindPlanChild } from './shotCreation.js';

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
  const camera = cameraInUse(shot, locationId) ?? addCamera(shot, {
    ...seedPrevisShot(panel, options.aspectRatio ?? scene.artifacts?.metadata?.aspectRatio, project.aspectRatio),
    locationId, madeFor: planFacts(panel),
  });
  return { shot, camera };
}
