import { shotPlaceId, type AssetNodeLike, type AssetProjectLike } from './assets.js';
import type { BuiltPlace } from './builtPlace.js';
import { shotCameraOf, type CameraProject } from './shotCameras.js';
import type { ShotPlan } from './storyboard.js';
import type { PrevisActorBody, PrevisLayout } from '../services/previsLayout.js';

export interface ShotBuiltPlaceRef {
  placeId: string;
  versionId: string;
}

type StagingProjectLike = Pick<AssetProjectLike, 'assets' | 'nodes' | 'aspectRatio'> & {
  builtPlaces?: Record<string, Pick<BuiltPlace, 'id' | 'versionId'>>;
};

type StagingPrevisLike = AssetNodeLike & {
  previsBlocking?: PrevisLayout;
  places?: Record<string, { previsBlocking?: PrevisLayout }>;
};

/**
 * The built 3D place a shot is staged in, if `stagedIn` is set, the place still exists,
 * and the shot's location Asset currently links to that same `builtPlaceId`.
 */
export function shotBuiltPlace(
  project: StagingProjectLike,
  previs: StagingPrevisLike | undefined,
  plan: Pick<ShotPlan, 'id' | 'locationId'> | undefined,
  cameraId?: string,
): ShotBuiltPlaceRef | undefined {
  if (!previs || !plan) return undefined;
  const stagedIn = shotCameraOf(project as CameraProject, previs, plan.id, cameraId)?.stagedIn?.placeId;
  if (!stagedIn) return undefined;
  const place = project.builtPlaces?.[stagedIn];
  if (!place) return undefined;
  const scene = previs.parentId ? project.nodes[previs.parentId] : undefined;
  const locationId = shotPlaceId(project, scene, plan);
  const asset = locationId ? project.assets?.[locationId] : undefined;
  if (asset?.builtPlaceId !== stagedIn) return undefined;
  return { placeId: stagedIn, versionId: place.versionId };
}

const FOUR_LEGS_NAME_RE =
  /\b(cats?|kittens?|dogs?|pupp(?:y|ies)|fox(?:es)?|horses?|cows?|goats?|sheep|pigs?|wol(?:f|ves)|bears?|lions?|tigers?|rabbits?|mouse|mice|rats?|deer|squirrels?)\b/i;

export function inferPerformerBody(name: string): PrevisActorBody {
  return FOUR_LEGS_NAME_RE.test(name) ? 'four_legs' : 'person';
}
