import * as THREE from 'three';
import type { PrevisDetailLevel } from '../../../../server/src/domain/previsDetail';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';

import { samplePrevisObject, type PrevisStanceWeights } from './previsMotion.js';

type Proxy = PrevisLayout['objects'][number];
type PartSize = [number, number, number];

const surfaceParameters: Record<NonNullable<Proxy['material']>, THREE.MeshStandardMaterialParameters> = {
  matte: { roughness: 0.8 },
  wood: { roughness: 0.65 },
  metal: { metalness: 0.65, roughness: 0.3 },
  fabric: { roughness: 1 },
  glass: { roughness: 0.2, transparent: true, opacity: 0.38, depthWrite: false },
};

function proxyKind(proxy: Proxy): NonNullable<Proxy['kind']> {
  if (proxy.kind) return proxy.kind;
  if (/\b(actor|character|person|stand-in|mannequin)\b/i.test(proxy.name)) return 'actor';
  if (/\b(bird|sparrow|hawk|pigeon|crow|gull|chick)s?\b/i.test(proxy.name)) return 'bird';
  if (/\b(table|desk)\b/i.test(proxy.name)) return 'table';
  if (/\b(chair|stool)\b/i.test(proxy.name)) return 'chair';
  if (/\bdoor\b/i.test(proxy.name)) return 'door';
  if (/\bwall\b/i.test(proxy.name)) return 'wall';
  if (/\b(road|highway|street|freeway)\b/i.test(proxy.name)) return 'road';
  if (/\b(bridge|overpass|viaduct)\b/i.test(proxy.name)) return 'bridge';
  if (/\b(barrier|guardrail|jersey)\b/i.test(proxy.name)) return 'barrier';
  return 'prop';
}

// Unit primitives shared by every proxy part; parts only differ by transform and material.
// Flagged so scene disposal leaves them alone.
type Primitive = Proxy['shape'] | 'cone' | 'bowl';
const sharedPrimitives = new Map<Primitive, THREE.BufferGeometry>();

export function isSharedPrevisGeometry(geometry: THREE.BufferGeometry) {
  return geometry.userData.sharedPrevisPrimitive === true;
}

// An open cup in a unit box: thick walls, a rounded rim and a floor a third of the way up, so a chick in its nest shows.
const BOWL_PROFILE = [[0, -0.5], [0.4, -0.5], [0.5, -0.2], [0.5, 0.38], [0.45, 0.5], [0.38, 0.4], [0.34, 0.05], [0.22, -0.15], [0, -0.15]]
  .map(([x, y]) => new THREE.Vector2(x, y));

function createPrimitive(shape: Primitive): THREE.BufferGeometry {
  let geometry = sharedPrimitives.get(shape);
  if (!geometry) {
    geometry = shape === 'bowl' ? new THREE.LatheGeometry(BOWL_PROFILE, 20)
      : shape === 'cone' ? new THREE.ConeGeometry(0.5, 1, 10)
      : shape === 'sphere' ? new THREE.SphereGeometry(0.5, 16, 12)
      : shape === 'cylinder' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 16)
        : new THREE.BoxGeometry(1, 1, 1);
    geometry.userData.sharedPrevisPrimitive = true;
    sharedPrimitives.set(shape, geometry);
  }
  return geometry;
}

function addPart(
  parent: THREE.Object3D,
  shape: Primitive,
  size: PartSize,
  position: PartSize,
  material: THREE.MeshStandardMaterial,
) {
  const part = new THREE.Mesh(createPrimitive(shape), material);
  part.position.set(...position);
  part.scale.set(...size);
  part.castShadow = !material.transparent;
  part.receiveShadow = true;
  parent.add(part);
  return part;
}

function actorBone(parent: THREE.Object3D, name: string, position: PartSize) {
  const bone = new THREE.Bone();
  bone.name = name;
  bone.position.set(...position);
  parent.add(bone);
  return bone;
}

function rotationTrack(name: string, times: number[], angles: number[], axisVec: [number, number, number] = [1, 0, 0]) {
  const axis = new THREE.Vector3(...axisVec);
  const rotation = new THREE.Quaternion();
  return new THREE.QuaternionKeyframeTrack(
    `${name}.quaternion`, times, angles.flatMap(angle => rotation.setFromAxisAngle(axis, angle).toArray()),
  );
}

function positionTrack(name: string, times: number[], positions: PartSize[]) {
  return new THREE.VectorKeyframeTrack(
    `${name}.position`, times, positions.flat(),
  );
}

function staticPoseClip(
  name: string,
  hipsPos: PartSize,
  hipsRx: number,
  rotations: Record<string, { x?: number; z?: number }>,
) {
  const tracks: THREE.KeyframeTrack[] = [
    positionTrack('hips', [0, 1], [hipsPos, hipsPos]),
    rotationTrack('hips', [0, 1], [hipsRx, hipsRx]),
    ];
  for (const [bone, rot] of Object.entries(rotations)) {
    if (rot.z !== undefined) {
      tracks.push(rotationTrack(bone, [0, 1], [rot.z, rot.z], [0, 0, 1]));
    } else {
      const rx = rot.x ?? 0;
      tracks.push(rotationTrack(bone, [0, 1], [rx, rx]));
    }
  }
  return new THREE.AnimationClip(name, 1, tracks);
}

const PERSON_HIPS_Y = -0.11;
const idleClip = new THREE.AnimationClip('idle', 2.4, [
  positionTrack('hips', [0, 2.4], [[0, PERSON_HIPS_Y, 0], [0, PERSON_HIPS_Y, 0]]),
  rotationTrack('hips', [0, 2.4], [0, 0]),
  rotationTrack('spine', [0, 1.2, 2.4], [0, 0.035, 0]),
  rotationTrack('head', [0, 1.2, 2.4], [0, -0.02, 0]),
]);

const walkTimes = [0, 0.25, 0.5, 0.75, 1];
const walkClip = new THREE.AnimationClip('walk', 1, [
  positionTrack('hips', [0, 1], [[0, PERSON_HIPS_Y, 0], [0, PERSON_HIPS_Y, 0]]),
  rotationTrack('hips', [0, 1], [0, 0]),
  rotationTrack('spine', walkTimes, [0.06, 0.1, 0.06, 0.1, 0.06]),
  rotationTrack('head', walkTimes, [-0.04, -0.07, -0.04, -0.07, -0.04]),
  ...['left', 'right'].flatMap((side, index) => {
    const swing = index === 0 ? 1 : -1;
    const knees = index === 0 ? [0.12, 0.08, 0.2, 0.62, 0.12] : [0.2, 0.62, 0.12, 0.08, 0.2];
    return [
      rotationTrack(`${side}UpperArm`, walkTimes, [0.36 * swing, 0, -0.36 * swing, 0, 0.36 * swing]),
      rotationTrack(`${side}LowerArm`, walkTimes, [-0.19, -0.13, -0.19, -0.13, -0.19]),
      rotationTrack(`${side}UpperLeg`, walkTimes, [-0.48 * swing, 0, 0.48 * swing, 0, -0.48 * swing]),
      rotationTrack(`${side}LowerLeg`, walkTimes, knees),
    ];
  }),
]);

// Angles are radians about x: negative swings a limb forward, positive back. The hip heights put the lowest point of
// each pose on the ground.
const personCrouchClip = staticPoseClip('crouch', [0, -0.3, 0], 0, {
  spine: { x: 0.45 },
  head: { x: -0.35 },
  leftUpperArm: { x: -0.7 },
  leftLowerArm: { x: -0.6 },
  rightUpperArm: { x: -0.7 },
  rightLowerArm: { x: -0.6 },
  leftUpperLeg: { x: -1.75 },
  leftLowerLeg: { x: 1.95 },
  rightUpperLeg: { x: -1.75 },
  rightLowerLeg: { x: 1.95 },
});

const personKneelClip = staticPoseClip('kneel', [0, -0.253, 0], 0, {
  spine: { x: 0.12 },
  head: { x: 0.05 },
  leftUpperArm: { x: -0.35 },
  leftLowerArm: { x: -0.5 },
  rightUpperArm: { x: -0.35 },
  rightLowerArm: { x: -0.5 },
  leftUpperLeg: { x: -1.5 },
  leftLowerLeg: { x: 1.5 },
  rightUpperLeg: { x: 0.15 },
  rightLowerLeg: { x: 1.4 },
});

/** On the ground, knees up in front. */
const personSitClip = staticPoseClip('sit', [0, -0.402, 0], 0, {
  spine: { x: 0.12 },
  head: { x: 0 },
  leftUpperArm: { x: -0.6 },
  leftLowerArm: { x: -0.5 },
  rightUpperArm: { x: -0.6 },
  rightLowerArm: { x: -0.5 },
  leftUpperLeg: { x: -2 },
  leftLowerLeg: { x: 1.1 },
  rightUpperLeg: { x: -2 },
  rightLowerLeg: { x: 1.1 },
});

const personLieClip = staticPoseClip('lie', [0, -0.42, 0], -Math.PI / 2, {});

const personAirClip = staticPoseClip('air', [0, -0.199, 0], 0, {
  spine: { x: 0.2 },
  head: { x: -0.15 },
  leftUpperArm: { z: -0.85 },
  leftLowerArm: { x: -0.3 },
  rightUpperArm: { z: 0.85 },
  rightLowerArm: { x: -0.3 },
  leftUpperLeg: { x: -1.1 },
  leftLowerLeg: { x: 1.7 },
  rightUpperLeg: { x: -1.1 },
  rightLowerLeg: { x: 1.7 },
});

const QUAD_HIPS_Y = -0.02;
const quadIdleClip = new THREE.AnimationClip('quadIdle', 2.4, [
  positionTrack('hips', [0, 2.4], [[0, QUAD_HIPS_Y, 0], [0, QUAD_HIPS_Y, 0]]),
  rotationTrack('hips', [0, 2.4], [0, 0]),
  rotationTrack('neck', [0, 1.2, 2.4], [0, 0.04, 0]),
  rotationTrack('tail', [0, 1.2, 2.4], [0, 0.12, 0]),
]);

const quadWalkClip = new THREE.AnimationClip('quadWalk', 1, [
  positionTrack('hips', [0, 1], [[0, QUAD_HIPS_Y, 0], [0, QUAD_HIPS_Y, 0]]),
  rotationTrack('hips', [0, 1], [0, 0]),
  rotationTrack('neck', walkTimes, [0.05, 0.09, 0.05, 0.09, 0.05]),
  rotationTrack('tail', walkTimes, [0.08, -0.04, 0.08, -0.04, 0.08]),
  // Diagonal gait: frontLeft + backRight together; frontRight + backLeft opposite.
  ...([
    ['frontLeft', 1],
    ['backRight', 1],
    ['frontRight', -1],
    ['backLeft', -1],
  ] as const).flatMap(([leg, swing]) => {
    const knees = swing > 0 ? [0.1, 0.05, 0.25, 0.55, 0.1] : [0.25, 0.55, 0.1, 0.05, 0.25];
    return [
      rotationTrack(`${leg}UpperLeg`, walkTimes, [-0.42 * swing, 0, 0.42 * swing, 0, -0.42 * swing]),
      rotationTrack(`${leg}LowerLeg`, walkTimes, knees),
    ];
  }),
]);

const quadCrouchClip = staticPoseClip('quadCrouch', [0, -0.074, 0], 0, {
  neck: { x: 0.35 },
  head: { x: -0.25 },
  frontLeftUpperLeg: { x: -0.8 },
  frontLeftLowerLeg: { x: 1.5 },
  frontRightUpperLeg: { x: -0.8 },
  frontRightLowerLeg: { x: 1.5 },
  backLeftUpperLeg: { x: -0.8 },
  backLeftLowerLeg: { x: 1.5 },
  backRightUpperLeg: { x: -0.8 },
  backRightLowerLeg: { x: 1.5 },
});

const quadKneelClip = staticPoseClip('quadKneel', [0, -0.075, 0], 0.2, {
  neck: { x: 0.1 },
  head: { x: -0.2 },
  frontLeftUpperLeg: { x: -1.1 },
  frontLeftLowerLeg: { x: 2 },
  frontRightUpperLeg: { x: -1.1 },
  frontRightLowerLeg: { x: 2 },
  backLeftUpperLeg: { x: -0.6 },
  backLeftLowerLeg: { x: 0.9 },
  backRightUpperLeg: { x: -0.6 },
  backRightLowerLeg: { x: 0.9 },
});

const quadSitClip = staticPoseClip('quadSit', [0, -0.167, 0], -0.7, {
  neck: { x: 0.8 },
  head: { x: 0.25 },
  frontLeftUpperLeg: { x: 0.7 },
  frontLeftLowerLeg: { x: 0 },
  frontRightUpperLeg: { x: 0.7 },
  frontRightLowerLeg: { x: 0 },
  backLeftUpperLeg: { x: -1.6 },
  backLeftLowerLeg: { x: 2.6 },
  backRightUpperLeg: { x: -1.6 },
  backRightLowerLeg: { x: 2.6 },
});

const quadLieClip = staticPoseClip('quadLie', [0, -0.28, 0], 0, {
  neck: { x: 0.1 },
  head: { x: 0 },
  frontLeftUpperLeg: { x: -1.3 },
  frontLeftLowerLeg: { x: -0.27 },
  frontRightUpperLeg: { x: -1.3 },
  frontRightLowerLeg: { x: -0.27 },
  backLeftUpperLeg: { x: -1.9 },
  backLeftLowerLeg: { x: 2.4 },
  backRightUpperLeg: { x: -1.9 },
  backRightLowerLeg: { x: 2.4 },
});

const quadAirClip = staticPoseClip('quadAir', [0, -0.108, 0], -0.15, {
  neck: { x: 0.05 },
  head: { x: 0.05 },
  frontLeftUpperLeg: { x: -1.1 },
  frontLeftLowerLeg: { x: 0.2 },
  frontRightUpperLeg: { x: -1.1 },
  frontRightLowerLeg: { x: 0.2 },
  backLeftUpperLeg: { x: 1.1 },
  backLeftLowerLeg: { x: 0.2 },
  backRightUpperLeg: { x: 1.1 },
  backRightLowerLeg: { x: 0.2 },
});

export interface PrevisActorRig {
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction;
  walk: THREE.AnimationAction;
  crouch: THREE.AnimationAction;
  kneel: THREE.AnimationAction;
  sit: THREE.AnimationAction;
  lie: THREE.AnimationAction;
  air: THREE.AnimationAction;
  strideFactor: number;
}

export function poseActorRig(
  rig: PrevisActorRig,
  sec: number,
  speed: number,
  phase: number,
  weights: PrevisStanceWeights,
) {
  const ground = Math.max(0, 1 - weights.air);
  const standWeight = weights.stand * ground;
  const walkScale = weights.stand < 1 ? weights.stand : 1;
  const walkBlend = THREE.MathUtils.smoothstep(speed, 0.01, 0.85) * walkScale;
  const walkWeight = standWeight * walkBlend;
  const idleWeight = standWeight - walkWeight;

  rig.idle.setEffectiveWeight(idleWeight);
  rig.walk.setEffectiveWeight(walkWeight).setEffectiveTimeScale(sec > 0 ? phase / sec : 0);
  rig.crouch.setEffectiveWeight(weights.crouch * ground);
  rig.kneel.setEffectiveWeight(weights.kneel * ground);
  rig.sit.setEffectiveWeight(weights.sit * ground);
  rig.lie.setEffectiveWeight(weights.lie * ground);
  rig.air.setEffectiveWeight(weights.air);
  rig.mixer.setTime(sec);
}

/**
 * A figure is scaled evenly by its height, so a bent limb keeps its length. Its width and depth go into the parts:
 * sizes and positions are given as fractions of the actor's own box.
 */
function actorParts([width, height, depth]: PartSize) {
  const x = width / height;
  const z = depth / height;
  const fit = (value: PartSize): PartSize => [value[0] * x, value[1], value[2] * z];
  return {
    bone: (parent: THREE.Object3D, name: string, position: PartSize) => actorBone(parent, name, fit(position)),
    part: (parent: THREE.Object3D, shape: Primitive, size: PartSize, position: PartSize, material: THREE.MeshStandardMaterial) =>
      addPart(parent, shape, fit(size), fit(position), material),
  };
}

function addActor(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
  size: PartSize,
): PrevisActorRig {
  const { bone, part } = actorParts(size);
  const hips = bone(parent, 'hips', [0, PERSON_HIPS_Y, 0]);
  const spine = bone(hips, 'spine', [0, 0, 0]);
  const head = bone(spine, 'head', [0, 0.45, 0]);
  part(hips, 'cylinder', [0.50, 0.10, 0.55], [0, 0, 0], base);
  part(spine, 'cylinder', [0.59, 0.35, 0.74], [0, 0.195, 0], base);
  part(spine, 'cylinder', [0.18, 0.1, 0.24], [0, 0.39, 0], trim);
  part(head, 'sphere', [0.4, 0.2, 0.56], [0, 0.06, 0], trim);
  part(head, 'sphere', [0.08, 0.035, 0.15], [0, 0.05, 0.265], trim);
  for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
    const upperArm = bone(spine, `${side}UpperArm`, [sign * 0.36, 0.34, 0]);
    const lowerArm = bone(upperArm, `${side}LowerArm`, [0, -0.20, 0]);
    part(upperArm, 'sphere', [0.21, 0.23, 0.32], [0, -0.08, 0], base);
    part(lowerArm, 'sphere', [0.17, 0.22, 0.26], [0, -0.095, 0], base);
    const upperLeg = bone(hips, `${side}UpperLeg`, [sign * 0.15, 0, 0]);
    const lowerLeg = bone(upperLeg, `${side}LowerLeg`, [0, -0.17, 0]);
    part(upperLeg, 'cylinder', [0.25, 0.18, 0.38], [0, -0.085, 0], trim);
    part(lowerLeg, 'cylinder', [0.21, 0.17, 0.32], [0, -0.08, 0], trim);
    part(lowerLeg, 'box', [0.27, 0.06, 0.55], [0, -0.19, 0.08], trim);
  }

  const mixer = new THREE.AnimationMixer(parent);
  return {
    mixer,
    idle: mixer.clipAction(idleClip).play(),
    walk: mixer.clipAction(walkClip).play(),
    crouch: mixer.clipAction(personCrouchClip).play(),
    kneel: mixer.clipAction(personKneelClip).play(),
    sit: mixer.clipAction(personSitClip).play(),
    lie: mixer.clipAction(personLieClip).play(),
    air: mixer.clipAction(personAirClip).play(),
    strideFactor: 0.72,
  };
}

function addFourLegsActor(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
  size: PartSize,
): PrevisActorRig {
  const { bone, part } = actorParts(size);
  const hips = bone(parent, 'hips', [0, QUAD_HIPS_Y, 0]);
  part(hips, 'sphere', [0.64, 0.38, 0.62], [0, 0, -0.02], base);

  const neck = bone(hips, 'neck', [0, 0.08, 0.22]);
  const neckMesh = part(neck, 'cylinder', [0.3, 0.27, 0.14], [0, 0.1, 0.06], base);
  neckMesh.rotation.x = 0.7;

  const head = bone(neck, 'head', [0, 0.22, 0.12]);
  part(head, 'sphere', [0.4, 0.26, 0.24], [0, 0.02, 0.02], base);
  const snout = part(head, 'cylinder', [0.22, 0.2, 0.1], [0, -0.02, 0.14], trim);
  snout.rotation.x = Math.PI / 2;
  part(head, 'sphere', [0.09, 0.05, 0.05], [0, 0, 0.22], trim);
  for (const side of [-1, 1] as const) {
    part(head, 'cone', [0.13, 0.18, 0.08], [side * 0.13, 0.13, 0], trim);
  }

  const tail = bone(hips, 'tail', [0, 0.08, -0.28]);
  const tailMesh = part(tail, 'cylinder', [0.1, 0.32, 0.03], [0, 0.06, -0.1], trim);
  tailMesh.rotation.x = -1;

  for (const [prefix, zPos] of [['front', 0.18], ['back', -0.20]] as const) {
    for (const [sideName, sign] of [['Left', -1], ['Right', 1]] as const) {
      const upperLeg = bone(hips, `${prefix}${sideName}UpperLeg`, [sign * 0.2, -0.06, zPos]);
      const lowerLeg = bone(upperLeg, `${prefix}${sideName}LowerLeg`, [0, -0.21, 0]);
      part(upperLeg, 'cylinder', [0.2, 0.23, 0.08], [0, -0.105, 0], base);
      part(lowerLeg, 'cylinder', [0.15, 0.21, 0.055], [0, -0.105, 0], trim);
      part(lowerLeg, 'box', [0.18, 0.04, 0.09], [0, -0.19, 0.02], trim);
    }
  }

  const mixer = new THREE.AnimationMixer(parent);
  return {
    mixer,
    idle: mixer.clipAction(quadIdleClip).play(),
    walk: mixer.clipAction(quadWalkClip).play(),
    crouch: mixer.clipAction(quadCrouchClip).play(),
    kneel: mixer.clipAction(quadKneelClip).play(),
    sit: mixer.clipAction(quadSitClip).play(),
    lie: mixer.clipAction(quadLieClip).play(),
    air: mixer.clipAction(quadAirClip).play(),
    strideFactor: 0.65,
  };
}

function addFurniture(
  parent: THREE.Group,
  kind: 'table' | 'chair',
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
) {
  const top = kind === 'chair' ? -0.02 : 0.44;
  addPart(parent, 'box', [1, 0.12, 1], [0, top, 0], base);
  const height = top + 0.44;
  for (const x of [-0.39, 0.39]) {
    for (const z of [-0.39, 0.39]) {
      addPart(parent, 'box', [0.12, height, 0.12], [x, -0.5 + height / 2, z], trim);
    }
    if (kind === 'chair') {
      addPart(parent, 'box', [0.1, 0.5, 0.12], [x, 0.22, -0.4], trim);
    }
  }
  if (kind === 'chair') {
    addPart(parent, 'box', [0.9, 0.22, 0.14], [0, 0.39, -0.4], base);
  }
}

function addDoor(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
) {
  addPart(parent, 'box', [0.87, 0.94, 0.55], [0, -0.03, -0.05], base);
  for (const side of [-1, 1]) {
    addPart(parent, 'box', [0.07, 1, 1], [side * 0.465, 0, 0], trim);
  }
  addPart(parent, 'box', [0.86, 0.07, 1], [0, 0.465, 0], trim);
  addPart(parent, 'sphere', [0.05, 0.025, 0.32], [0.29, -0.03, 0.39], trim);
}

function addVehicle(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
) {
  addPart(parent, 'box', [0.93, 0.36, 0.98], [0, -0.13, 0], base);
  addPart(parent, 'box', [0.79, 0.28, 0.49], [0, 0.2, -0.045], trim);
  addPart(parent, 'box', [0.76, 0.09, 0.43], [0, 0.385, -0.04], base);
  const tire = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 1 });
  const tail = new THREE.MeshStandardMaterial({ color: 0xff342f, emissive: 0x972016, emissiveIntensity: 0.55 });
  const head = new THREE.MeshStandardMaterial({ color: 0xf4eee3 });
  for (const side of [-1, 1]) {
    for (const z of [-0.32, 0.32]) {
      const wheel = addPart(parent, 'cylinder', [0.38, 0.14, 0.16], [side * 0.43, -0.31, z], tire);
      wheel.rotation.z = Math.PI / 2;
    }
    addPart(parent, 'box', [0.19, 0.085, 0.035], [side * 0.31, -0.06, -0.49], tail);
    addPart(parent, 'box', [0.19, 0.085, 0.035], [side * 0.31, -0.06, 0.49], head);
  }
}

export interface PrevisBirdRig {
  wings: { pivot: THREE.Object3D; side: 1 | -1 }[];
  /** Everything but the legs' stance: pitched nose-up when the bird perches. */
  posture: THREE.Object3D;
  legs: THREE.Object3D[];
  span: number;
  /** Sitting inside a nest or box: no legs, body level. */
  nestled?: boolean;
}

/**
 * A bird built in metres from [wingspan, body height, body length]: body, head, beak, tail, legs and two hinged wings.
 * The model is not scaled as a whole, so folding a wing back along the body keeps its shape.
 */
function addBird(parent: THREE.Group, size: PartSize, base: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial): PrevisBirdRig {
  const [span, height, length] = size;
  const posture = new THREE.Group();
  posture.name = 'birdPosture';
  parent.add(posture);
  const bodyWidth = Math.min(span * 0.3, length * 0.55, height * 1.2);
  addPart(posture, 'sphere', [bodyWidth, height * 0.82, length * 0.62], [0, 0, -length * 0.02], base);
  const head = height * 0.62;
  addPart(posture, 'sphere', [head * 0.95, head, head * 1.05], [0, height * 0.22, length * 0.3], trim);
  const horn = new THREE.MeshStandardMaterial({ color: 0xc89048, roughness: 0.7 });
  const beak = addPart(posture, 'cone', [height * 0.2, length * 0.14, height * 0.2], [0, height * 0.17, length * 0.3 + head * 0.5 + length * 0.05], horn);
  beak.rotation.x = Math.PI / 2;
  // Tail fans slightly up from the rump; with the perched posture it angles down and back like a sparrow's.
  const tail = addPart(posture, 'box', [bodyWidth * 0.75, height * 0.09, length * 0.34], [0, height * 0.02, -length * 0.42], trim);
  tail.rotation.x = 0.12;
  const halfSpan = Math.max(bodyWidth * 0.5, (span - bodyWidth * 0.84) / 2);
  const wings = ([1, -1] as const).map(side => {
    const pivot = new THREE.Object3D();
    pivot.name = side > 0 ? 'leftWing' : 'rightWing';
    pivot.position.set(side * bodyWidth * 0.42, height * 0.18, length * 0.04);
    pivot.rotation.order = 'YXZ';
    posture.add(pivot);
    // Flattened ellipsoids read as feathered wings; the darker primaries sweep back toward the tip.
    addPart(pivot, 'sphere', [halfSpan * 1.15, height * 0.09, length * 0.5], [side * halfSpan * 0.5, 0, -length * 0.05], base);
    const tip = addPart(pivot, 'sphere', [halfSpan * 0.7, height * 0.06, length * 0.3], [side * halfSpan * 0.92, 0, -length * 0.14], trim);
    tip.rotation.y = side * 0.35;
    return { pivot, side };
  });
  // Legs hang from the belly and stay vertical whatever the body's pitch; they tuck away in flight.
  const legs = ([1, -1] as const).map(side => {
    const hip = new THREE.Object3D();
    hip.position.set(side * bodyWidth * 0.18, -height * 0.3, length * 0.02);
    parent.add(hip);
    addPart(hip, 'box', [height * 0.06, height * 0.42, height * 0.06], [0, -height * 0.21, 0], horn);
    return hip;
  });
  const rig = { wings, posture, legs, span };
  poseBirdWings(rig, 0, 1);
  return rig;
}

/**
 * flap: wing lift in radians (positive up); fold: 0 spread, 1 folded back along the body.
 * perch (defaults to fold): 1 stands the bird on its legs with the body tilted nose-up.
 */
export function poseBirdWings(rig: PrevisBirdRig, flap: number, fold: number, perch = fold) {
  for (const { pivot, side } of rig.wings) {
    pivot.rotation.set(0, side * 1.45 * fold, side * (flap * (1 - fold) + 0.08 * (1 - fold) - 0.12 * fold));
    // A folded wing lies against the flank, thicker and shorter, tucking its primaries under the tail.
    pivot.scale.set(1 - 0.45 * fold, 1 + 1.4 * fold, 1);
  }
  rig.posture.rotation.x = -0.4 * perch;
  for (const leg of rig.legs) leg.scale.y = Math.max(0.001, perch);
}

/**
 * Wingbeat for a bird's pose at time sec. Small birds flap in bursts with short folded glides (bounding flight),
 * large birds glide on level or falling paths, any bird tucks its wings in a steep dive and folds them when perched.
 */
export function birdWingPose(span: number, speed: number, pitch: number, sec: number) {
  // Hops, walks and settling into a nest keep the wings folded; flight starts around 2 m/s.
  const perched = 1 - THREE.MathUtils.smoothstep(speed, 1.2, 2.6);
  const tuck = THREE.MathUtils.smoothstep(-pitch, 0.35, 0.85);
  const hz = THREE.MathUtils.clamp(3.2 / Math.sqrt(Math.max(0.05, span)), 2.5, 9);
  const climb = THREE.MathUtils.clamp(pitch / 0.6, 0, 1);
  const burst = span < 0.4 ? 1 - THREE.MathUtils.smoothstep((sec / 0.55) % 1, 0.68, 0.78) * (1 - climb) : 1;
  const glide = span >= 0.6 && pitch < 0.05 ? 0.25 : 1;
  const beat = (1 - tuck) * burst * glide;
  const flap = beat * (0.75 + 0.25 * climb) * Math.sin(sec * hz * Math.PI * 2);
  const fold = Math.max(perched, tuck * 0.65, span < 0.4 ? (1 - burst) * 0.7 : 0);
  return { flap, fold, perched };
}

/**
 * A city building in metres: body, window grid on every face and a roof parapet. A roof the layout already
 * dresses (its own parapet, ledge, nest or vent) gets no invented parapet in the way of the staged action.
 */
function addBuilding(parent: THREE.Group, size: PartSize, base: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial, detailLevel: PrevisDetailLevel, bareRoof = false) {
  const [width, height, depth] = size;
  addPart(parent, 'box', [width, height, depth], [0, 0, 0], base);
  if (detailLevel === 'blocking') return;
  const parapet = 0.9;
  if (!bareRoof) {
    for (const [sx, sz, px, pz] of [[width, 0.3, 0, depth / 2 - 0.15], [width, 0.3, 0, -depth / 2 + 0.15],
      [0.3, depth, width / 2 - 0.15, 0], [0.3, depth, -width / 2 + 0.15, 0]] as const) {
      addPart(parent, 'box', [sx, parapet, sz], [px, height / 2 + parapet / 2, pz], trim);
    }
  }
  const floors = Math.floor((height - 1.5) / 3.2);
  if (floors < 1) return;
  const faces = [
    { length: width, normal: [0, 0, 1] }, { length: width, normal: [0, 0, -1] },
    { length: depth, normal: [1, 0, 0] }, { length: depth, normal: [-1, 0, 0] },
  ] as const;
  const columns = faces.map(face => Math.max(1, Math.floor(face.length / 3.2)));
  const total = columns.reduce((sum, count) => sum + count * floors, 0);
  const floorStep = Math.max(1, Math.ceil(total / 2400));
  const count = columns.reduce((sum, columnCount) => sum + columnCount * Math.ceil(floors / floorStep), 0);
  const glass = new THREE.MeshStandardMaterial({ color: 0x1e2733, roughness: 0.35, metalness: 0.3 });
  const windows = new THREE.InstancedMesh(createPrimitive('box'), glass, count);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  let index = 0;
  faces.forEach((face, faceIndex) => {
    const pitch = face.length / columns[faceIndex];
    const windowWidth = Math.min(1.6, pitch * 0.55);
    for (let floor = 0; floor < floors; floor += floorStep) {
      for (let column = 0; column < columns[faceIndex]; column++) {
        const along = -face.length / 2 + pitch * (column + 0.5);
        const y = -height / 2 + 1.5 + floor * 3.2 + 1.1;
        if (face.normal[2]) {
          position.set(along, y, face.normal[2] * (depth / 2 + 0.02));
          scale.set(windowWidth, 1.5, 0.06);
        } else {
          position.set(face.normal[0] * (width / 2 + 0.02), y, along);
          scale.set(0.06, 1.5, windowWidth);
        }
        windows.setMatrixAt(index++, matrix.compose(position, rotation, scale));
      }
    }
  });
  windows.count = index;
  windows.instanceMatrix.needsUpdate = true;
  windows.computeBoundingSphere();
  registerInstancedDisposal(windows, glass);
  parent.add(windows);
}

function registerInstancedDisposal(instanced: THREE.InstancedMesh, material: THREE.Material) {
  // disposePrevisScene disposes each unique material; hook that event so InstancedMesh.dispose() also runs.
  const onDispose = () => {
    material.removeEventListener('dispose', onDispose);
    instanced.dispose();
  };
  material.addEventListener('dispose', onDispose);
}

function addRoad(
  parent: THREE.Group,
  size: PartSize,
  detailLevel: PrevisDetailLevel,
) {
  const [width, height, length] = size;
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x1f2226, roughness: 0.95 });
  addPart(parent, 'box', [width, height, length], [0, 0, 0], asphalt);
  if (detailLevel === 'blocking') return;

  const lineMaterial = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.85 });
  const lineWidth = Math.min(0.15, width * 0.04);
  const lineThickness = 0.02;
  const lineY = height / 2 + lineThickness / 2;
  const edgeOffset = Math.max(0, width / 2 - Math.min(0.25, width * 0.05));
  for (const side of [-1, 1]) {
    addPart(parent, 'box', [lineWidth, lineThickness, length], [side * edgeOffset, lineY, 0], lineMaterial);
  }

  const lanes = Math.min(8, Math.max(1, Math.round(width / 3.6)));
  const dashLength = Math.min(3, length * 0.5);
  const dashPitch = 9;
  const dashCountPerLine = length >= 2 ? Math.max(1, Math.floor((length - 1) / dashPitch)) : 0;
  const totalDashes = (lanes - 1) * dashCountPerLine;
  if (totalDashes <= 0) return;

  const dashes = new THREE.InstancedMesh(createPrimitive('box'), lineMaterial, totalDashes);
  dashes.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(lineWidth, lineThickness, dashLength);
  const startZ = -((dashCountPerLine - 1) * dashPitch) / 2;
  let index = 0;
  for (let lane = 1; lane < lanes; lane++) {
    const x = -width / 2 + (lane / lanes) * width;
    for (let d = 0; d < dashCountPerLine; d++) {
      pos.set(x, lineY, startZ + d * dashPitch);
      matrix.compose(pos, quat, scale);
      dashes.setMatrixAt(index++, matrix);
    }
  }
  dashes.instanceMatrix.needsUpdate = true;
  dashes.computeBoundingSphere();
  registerInstancedDisposal(dashes, lineMaterial);
  parent.add(dashes);
}

function addBridge(
  parent: THREE.Group,
  proxy: Proxy,
  detailLevel: PrevisDetailLevel,
) {
  const [width, height, length] = proxy.size;
  addRoad(parent, proxy.size, detailLevel);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 });
  const deckBottomY = proxy.position[1] - height / 2;
  if (deckBottomY > 0.05) {
    const pillarHeight = deckBottomY;
    const pillarY = -height / 2 - pillarHeight / 2;
    const pillarCount = Math.max(2, Math.min(6, Math.round(length / 40) + 1));
    const pillarWidth = Math.min(width * 0.45, 3);
    const pillarDepth = Math.min(1.4, length * 0.08);
    for (let i = 0; i < pillarCount; i++) {
      const t = pillarCount === 1 ? 0 : i / (pillarCount - 1) - 0.5;
      addPart(parent, 'box', [pillarWidth, pillarHeight, pillarDepth], [0, pillarY, t * length * 0.8], concrete);
    }
  }

  if (detailLevel === 'blocking') return;
  const railWidth = Math.min(0.25, width * 0.05);
  const railHeight = 1.0;
  const railY = height / 2 + railHeight / 2;
  const railX = Math.max(0, width / 2 - railWidth / 2);
  for (const side of [-1, 1]) {
    addPart(parent, 'box', [railWidth, railHeight, length], [side * railX, railY, 0], concrete);
  }
}

function addBarrier(parent: THREE.Group, detailLevel: PrevisDetailLevel) {
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.9 });
  if (detailLevel === 'blocking') {
    addPart(parent, 'box', [1, 1, 1], [0, 0, 0], concrete);
    return;
  }
  addPart(parent, 'box', [1, 0.25, 1], [0, -0.375, 0], concrete);
  addPart(parent, 'box', [0.72, 0.35, 1], [0, -0.075, 0], concrete);
  addPart(parent, 'box', [0.45, 0.4, 1], [0, 0.3, 0], concrete);
}

export function createPrevisProxy(proxy: Proxy, detailLevel: PrevisDetailLevel, options: { bareRoof?: boolean } = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = proxy.name;
  root.userData.previsProxy = proxy;
  const initial = samplePrevisObject(proxy, 0);
  root.position.copy(initial.position);
  root.rotation.y = initial.yaw;
  if (proxy.endPosition || proxy.motion) root.userData.rehearsalMotion = proxy;

  const kind = proxyKind(proxy);
  const model = new THREE.Group();
  if (kind !== 'road' && kind !== 'bridge' && kind !== 'bird' && kind !== 'building') {
    model.scale.set(...proxy.size);
  }
  root.add(model);

  if (kind === 'road') {
    addRoad(model, proxy.size, detailLevel);
    return root;
  }
  if (kind === 'bridge') {
    addBridge(model, proxy, detailLevel);
    return root;
  }
  if (kind === 'barrier') {
    addBarrier(model, detailLevel);
    return root;
  }

  const look = detailLevel === 'look';
  const color = new THREE.Color(proxy.color);
  const base = new THREE.MeshStandardMaterial({
    color,
    ...(look ? surfaceParameters[proxy.material ?? 'matte'] : {}),
  });
  const builtTrim = () => new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.56), roughness: look ? 0.62 : 1 });
  if (kind === 'bird') {
    // Birds keep their silhouette at every detail level: a ball reads as a ball, not a sparrow.
    root.userData.previsBirdRig = addBird(model, proxy.size, base, builtTrim());
    root.userData.rehearsalMotion = proxy.motion || proxy.endPosition ? proxy : undefined;
    return root;
  }
  if (kind === 'building') {
    addBuilding(model, proxy.size, base, builtTrim(), detailLevel, options.bareRoof);
    return root;
  }
  if ((detailLevel === 'blocking' && kind !== 'vehicle') || kind === 'wall' || kind === 'prop') {
    const nest = kind === 'prop' && /(^|[^a-z])nests?($|[^a-z])/i.test(proxy.name);
    if (nest) base.side = THREE.DoubleSide;
    addPart(model, nest ? 'bowl' : proxy.shape, [1, 1, 1], [0, 0, 0], base);
    return root;
  }

  const trim = new THREE.MeshStandardMaterial({
    color: color.clone().multiplyScalar(0.56),
    roughness: look ? 0.62 : 1,
  });
  switch (kind) {
    case 'vehicle':
      addVehicle(model, base, trim);
      break;
    case 'actor': {
      model.scale.setScalar(proxy.size[1]);
      const rig = proxy.body === 'four_legs'
        ? addFourLegsActor(model, base, trim, proxy.size)
        : addActor(model, base, trim, proxy.size);
      root.userData.previsActorRig = rig;
      root.userData.rehearsalMotion = proxy;
      break;
    }
    case 'table':
    case 'chair':
      addFurniture(model, kind, base, trim);
      break;
    case 'door':
      addDoor(model, base, trim);
      break;
  }
  return root;
}

/** Whether layout objects stand on this building's roof (within its footprint, from just below the roof to 1.5 m above). */
export function previsRoofInhabited(building: Proxy, objects: readonly Proxy[]) {
  const [width, height, depth] = building.size;
  const top = building.position[1] + height / 2;
  const yaw = THREE.MathUtils.degToRad(building.facingDeg ?? 0);
  return objects.some(object => {
    if (object === building || object.kind === 'building' || object.kind === 'road') return false;
    const bottom = object.position[1] - object.size[1] / 2;
    if (bottom < top - 0.3 || bottom > top + 1.5) return false;
    const dx = object.position[0] - building.position[0];
    const dz = object.position[2] - building.position[2];
    const localX = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
    const localZ = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    return Math.abs(localX) <= width / 2 + 0.5 && Math.abs(localZ) <= depth / 2 + 0.5;
  });
}

/** Whether a bird sits inside a container (a chick in its nest): its centre inside another prop's box. */
export function previsBirdNestled(bird: Proxy, objects: readonly Proxy[]) {
  const [x, y, z] = bird.position;
  return objects.some(object => {
    if (object === bird || object.kind === 'bird' || (object.kind && object.kind !== 'prop')) return false;
    const [width, height, depth] = object.size;
    if (Math.max(width, depth) > 3) return false;
    const yaw = THREE.MathUtils.degToRad(object.facingDeg ?? 0);
    const dx = x - object.position[0];
    const dz = z - object.position[2];
    const localX = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
    const localZ = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    return Math.abs(localX) <= width / 2 && Math.abs(localZ) <= depth / 2
      && y >= object.position[1] - height / 2 && y <= object.position[1] + height / 2 + bird.size[1] * 0.5;
  });
}
