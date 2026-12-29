import { shotPlaceId, type AssetNodeLike, type AssetProjectLike, type ProjectAsset } from './assets.js';
import { PLACE_SENSOR_WIDTH_MM, type BuiltPlace } from './builtPlace.js';
import type { PlacePlan, PlacePlanMark, PlacePlanShot } from './placePlan.js';
import type { CameraPath, CameraPathKey } from './previs/camera.js';
import { rehearsalPanelAspectRatio } from './rehearsalIntent.js';
import { applyChanges, inheritedLayout, isPerformer, shotChanges, shotLayout, withItemIds, type ShotSetChanges } from './shotSet.js';
import { approvedCameraOf, cameraInUseOf, shotCameraOf, type CameraProject } from './shotCameras.js';
import { inCut, type ShotPlan } from './storyboard.js';
import { previsLayoutSchema, previsSubjectKey, standInSize, type PrevisActorBody, type PrevisLayout, type PrevisObject } from '../services/previsLayout.js';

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

function parseAspectRatio(aspectRatio: string): number {
  const [w, h] = aspectRatio.split(':').map(Number);
  return Number.isFinite(w / h) && w / h > 0 ? w / h : 16 / 9;
}

function yawDegBetween(from: readonly [number, number, number], to: readonly [number, number, number]): number | undefined {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  if (Math.hypot(dx, dz) < 1e-6) return undefined;
  return (Math.atan2(dx, dz) * 180) / Math.PI;
}

function downsampleKeys<T>(keys: readonly T[], maxCount = 12): T[] {
  if (keys.length <= maxCount) return [...keys];
  const out: T[] = [];
  for (let i = 0; i < maxCount; i += 1) {
    const idx = i === maxCount - 1 ? keys.length - 1 : Math.round((i * (keys.length - 1)) / (maxCount - 1));
    out.push(keys[idx]);
  }
  return out;
}

function clampCoord(value: number): number {
  return Math.max(-600, Math.min(600, value));
}

function feetToCenter(point: readonly [number, number, number], height: number): [number, number, number] {
  return [clampCoord(point[0]), clampCoord(point[1] + height / 2), clampCoord(point[2])];
}

function findCharacterAsset(assets: Record<string, ProjectAsset> | undefined, name: string): ProjectAsset | undefined {
  const key = previsSubjectKey(name);
  if (!key || !assets) return undefined;
  return Object.values(assets).find(
    (asset) =>
      asset.category === 'character' &&
      (previsSubjectKey(asset.name) === key || (asset.aliases ?? []).some((alias) => previsSubjectKey(alias) === key)),
  );
}

const FOUR_LEGS_NAME_RE =
  /\b(cats?|kittens?|dogs?|pupp(?:y|ies)|fox(?:es)?|horses?|cows?|goats?|sheep|pigs?|wol(?:f|ves)|bears?|lions?|tigers?|rabbits?|mouse|mice|rats?|deer|squirrels?)\b/i;

export function inferPerformerBody(name: string): PrevisActorBody {
  return FOUR_LEGS_NAME_RE.test(name) ? 'four_legs' : 'person';
}

function performerEntry(placePlan: PlacePlan, name: string) {
  const key = previsSubjectKey(name);
  return (
    placePlan.performers.find((p) => p.name === name) ??
    placePlan.performers.find((p) => previsSubjectKey(p.name) === key)
  );
}

function performerHeight(placePlan: PlacePlan, name: string, fallback = 1.7): number {
  const found = performerEntry(placePlan, name);
  return found && Number.isFinite(found.height) && found.height > 0 ? found.height : fallback;
}

function buildCameraPath(plannedShot: PlacePlanShot, aspectRatio: string): CameraPath | undefined {
  if (!plannedShot.camera.length) return undefined;
  const aspect = parseAspectRatio(aspectRatio);
  const firstT = plannedShot.camera[0].t;
  const lastT = plannedShot.camera[plannedShot.camera.length - 1].t;
  const span = lastT - firstT;
  const keys: CameraPathKey[] = plannedShot.camera.map((key, index) => {
    const at =
      plannedShot.camera.length === 1 || span <= 0
        ? index === 0
          ? 0
          : index / (plannedShot.camera.length - 1)
        : Math.max(0, Math.min(1, (key.t - firstT) / span));
    return {
      at,
      position: [...key.position],
      target: [...key.target],
      // The plan was checked with the full 36 mm across the frame, whatever its shape.
      fov: (2 * Math.atan(PLACE_SENSOR_WIDTH_MM / 2 / (aspect * key.mm)) * 180) / Math.PI,
    };
  });
  return {
    easing: keys.length === 2 ? 'smooth' : 'linear',
    keys,
  };
}

function buildStagedPerformer(
  mark: PlacePlanMark,
  placePlan: PlacePlan,
  existing: PrevisObject | undefined,
  assets: Record<string, ProjectAsset> | undefined,
  cameraFirstPos: readonly [number, number, number],
): PrevisObject | undefined {
  if (!mark.keys.length) return undefined;
  const entry = performerEntry(placePlan, mark.name);
  const height = performerHeight(placePlan, mark.name, existing?.size[1] ?? 1.7);
  const explicitBody = entry?.body;
  const inferredBody = inferPerformerBody(mark.name);
  const resolvedBody = explicitBody ?? existing?.body ?? (inferredBody === 'four_legs' ? 'four_legs' : undefined);
  const isFourLegs = resolvedBody === 'four_legs';
  const characterAsset = findCharacterAsset(assets, mark.name);
  // A stand-in that only now becomes an animal still has a person's proportions.
  const size: [number, number, number] = existing && (!isFourLegs || existing.body === 'four_legs')
    ? [existing.size[0], height, existing.size[2]]
    : standInSize(resolvedBody, height);

  const base: Omit<PrevisObject, 'position' | 'endPosition' | 'motion' | 'facingDeg' | 'lookAt'> = existing
    ? {
        ...(existing.id ? { id: existing.id } : {}),
        name: existing.name,
        ...(existing.subjectId ? { subjectId: existing.subjectId } : characterAsset ? { subjectId: characterAsset.id } : {}),
        ...(existing.marks ? { marks: existing.marks } : {}),
        shape: existing.shape,
        ...(existing.kind ? { kind: existing.kind } : {}),
        ...(resolvedBody ? { body: resolvedBody } : {}),
        ...(existing.material ? { material: existing.material } : {}),
        color: existing.color,
        size,
      }
    : {
        name: mark.name,
        ...(characterAsset ? { subjectId: characterAsset.id } : {}),
        shape: 'cylinder',
        kind: 'actor',
        ...(resolvedBody ? { body: resolvedBody } : {}),
        color: '#75869b',
        size,
      };

  const sampledKeys = downsampleKeys(mark.keys, 12);
  if (sampledKeys.length === 1) {
    const position = feetToCenter(sampledKeys[0].position, height);
    const facingDeg = yawDegBetween(position, cameraFirstPos) ?? 0;
    return {
      ...base,
      ...(sampledKeys[0].stance ? { stance: sampledKeys[0].stance } : {}),
      position,
      facingDeg,
    };
  }

  const firstT = sampledKeys[0].t;
  const lastT = sampledKeys[sampledKeys.length - 1].t;
  const span = lastT - firstT;
  const positions = sampledKeys.map((k) => feetToCenter(k.position, height));
  const fallbackFacing = yawDegBetween(positions[0], cameraFirstPos) ?? 0;
  const motion = sampledKeys.map((k, index) => {
    const at = span <= 0 ? index / (sampledKeys.length - 1) : Math.max(0, Math.min(1, (k.t - firstT) / span));
    const nextPos = positions[Math.min(positions.length - 1, index + 1)];
    const prevPos = positions[Math.max(0, index - 1)];
    const travelYaw =
      index < positions.length - 1
        ? yawDegBetween(positions[index], nextPos)
        : yawDegBetween(prevPos, positions[index]);
    return {
      at: index === 0 ? 0 : index === sampledKeys.length - 1 ? 1 : at,
      position: positions[index],
      facingDeg: travelYaw ?? fallbackFacing,
      ...(k.stance ? { stance: k.stance } : {}),
    };
  });
  return {
    ...base,
    ...(sampledKeys[0].stance ? { stance: sampledKeys[0].stance } : {}),
    position: motion[0].position,
    facingDeg: motion[0].facingDeg,
    motion,
  };
}

export interface StageShotInPlaceInput {
  project: StagingProjectLike;
  scene: AssetNodeLike;
  previs: StagingPrevisLike;
  plan: ShotPlan;
  placeId: string;
  placePlan?: PlacePlan;
  replace?: boolean;
}

export type PlaceShotReason =
  | 'already.has_changes' | 'set.no_plan' | 'set.shot_missing' | 'set.no_camera_keys'
  | 'camera.approved' | 'camera.custom' | 'camera.placed';

export type StageShotInPlaceResult =
  | {
      status: 'staged';
      stagedIn: string;
      path: CameraPath;
      changes: ShotSetChanges;
      layout: PrevisLayout;
    }
  | {
      status: 'skipped';
      reason: PlaceShotReason;
    };

export function stageShotInPlace({
  project,
  scene,
  previs,
  plan,
  placeId,
  placePlan,
  replace = false,
}: StageShotInPlaceInput): StageShotInPlaceResult {
  const existingShot = cameraInUseOf(project as CameraProject, previs, plan.id);
  if (!replace) {
    if (approvedCameraOf(project as CameraProject, previs, plan.id)) return { status: 'skipped', reason: 'camera.approved' };
    if (existingShot?.stagedIn) return { status: 'skipped', reason: 'camera.placed' };
    if (existingShot?.changes) return { status: 'skipped', reason: 'already.has_changes' };
    if (existingShot?.camera?.path) return { status: 'skipped', reason: 'camera.custom' };
  }

  if (!placePlan) return { status: 'skipped', reason: 'set.no_plan' };
  const plannedShot = placePlan.shots.find((s) => s.id === plan.id);
  if (!plannedShot) return { status: 'skipped', reason: 'set.shot_missing' };

  const aspectRatio = rehearsalPanelAspectRatio(
    plan,
    existingShot?.camera?.aspectRatio ?? scene.artifacts?.metadata?.aspectRatio,
    project.aspectRatio,
  );
  const path = buildCameraPath(plannedShot, aspectRatio);
  if (!path) return { status: 'skipped', reason: 'set.no_camera_keys' };

  const plans = scene.shotList ?? [];
  const inherited = inheritedLayout(project as CameraProject, previs, plans, plan.id);
  const current = shotLayout(project as CameraProject, previs, plans, plan.id, existingShot?.id);
  const currentPerformers = (current?.objects ?? []).filter(isPerformer);
  const inheritedNonPerformers = (inherited ? withItemIds(inherited).objects : []).filter((o) => !isPerformer(o));

  const matchedIds = new Set<string>();
  const stagedPerformers: PrevisObject[] = [];
  const cameraFirstPos = plannedShot.camera[0].position;

  for (const mark of plannedShot.marks) {
    const characterAsset = findCharacterAsset(project.assets, mark.name);
    const markKey = previsSubjectKey(mark.name);
    const found = currentPerformers.find((candidate) => {
      const key = candidate.id ?? candidate.name;
      if (matchedIds.has(key)) return false;
      if (characterAsset && candidate.subjectId === characterAsset.id) return true;
      if (candidate.subjectId && previsSubjectKey(candidate.subjectId) === markKey) return true;
      return previsSubjectKey(candidate.name) === markKey;
    });
    if (found) matchedIds.add(found.id ?? found.name);
    const built = buildStagedPerformer(mark, placePlan, found, project.assets, cameraFirstPos);
    if (built) stagedPerformers.push(built);
  }

  const nextLayoutUnchecked: PrevisLayout = {
    ...(current?.axis ? { axis: current.axis } : {}),
    ...(current?.camera ? { camera: current.camera } : {}),
    objects: [...inheritedNonPerformers, ...stagedPerformers],
  };
  const changes: ShotSetChanges = {
    ...(shotChanges(inherited, nextLayoutUnchecked) ?? {}),
    hideSet: true,
  };
  const applied = applyChanges(inherited, changes) ?? { objects: stagedPerformers };
  const layout = previsLayoutSchema.parse(applied);

  return {
    status: 'staged',
    stagedIn: placeId,
    path,
    changes,
    layout,
  };
}

export function shotsInCut(scene: AssetNodeLike): ShotPlan[] {
  return (scene.shotList ?? []).filter(inCut);
}
