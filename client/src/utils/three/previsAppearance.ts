import * as THREE from 'three';
import type { PrevisDetailLevel } from '../../../../server/src/domain/previsDetail';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';

import { samplePrevisObject } from './previsMotion.js';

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
  if (/\b(table|desk)\b/i.test(proxy.name)) return 'table';
  if (/\b(chair|stool)\b/i.test(proxy.name)) return 'chair';
  if (/\bdoor\b/i.test(proxy.name)) return 'door';
  if (/\bwall\b/i.test(proxy.name)) return 'wall';
  return 'prop';
}

// Unit primitives shared by every proxy part; parts only differ by transform and material.
// Flagged so scene disposal leaves them alone.
const sharedPrimitives = new Map<Proxy['shape'], THREE.BufferGeometry>();

export function isSharedPrevisGeometry(geometry: THREE.BufferGeometry) {
  return geometry.userData.sharedPrevisPrimitive === true;
}

function createPrimitive(shape: Proxy['shape']): THREE.BufferGeometry {
  let geometry = sharedPrimitives.get(shape);
  if (!geometry) {
    geometry = shape === 'sphere' ? new THREE.SphereGeometry(0.5, 16, 12)
      : shape === 'cylinder' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 16)
        : new THREE.BoxGeometry(1, 1, 1);
    geometry.userData.sharedPrevisPrimitive = true;
    sharedPrimitives.set(shape, geometry);
  }
  return geometry;
}

function addPart(
  parent: THREE.Object3D,
  shape: Proxy['shape'],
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

function rotationTrack(name: string, times: number[], angles: number[]) {
  const axis = new THREE.Vector3(1, 0, 0);
  const rotation = new THREE.Quaternion();
  return new THREE.QuaternionKeyframeTrack(
    `${name}.quaternion`, times, angles.flatMap(angle => rotation.setFromAxisAngle(axis, angle).toArray()),
  );
}

const idleClip = new THREE.AnimationClip('idle', 2.4, [
  rotationTrack('spine', [0, 1.2, 2.4], [0, 0.035, 0]),
  rotationTrack('head', [0, 1.2, 2.4], [0, -0.02, 0]),
]);

const walkTimes = [0, 0.25, 0.5, 0.75, 1];
const walkClip = new THREE.AnimationClip('walk', 1, [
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

export type PrevisActorRig = ReturnType<typeof addActor>;

function addActor(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
) {
  const hips = actorBone(parent, 'hips', [0, -0.11, 0]);
  const spine = actorBone(hips, 'spine', [0, 0, 0]);
  const head = actorBone(spine, 'head', [0, 0.45, 0]);
  addPart(hips, 'cylinder', [0.50, 0.10, 0.55], [0, 0, 0], base);
  addPart(spine, 'cylinder', [0.59, 0.35, 0.74], [0, 0.195, 0], base);
  addPart(spine, 'cylinder', [0.18, 0.1, 0.24], [0, 0.39, 0], trim);
  addPart(head, 'sphere', [0.4, 0.2, 0.56], [0, 0.06, 0], trim);
  addPart(head, 'sphere', [0.08, 0.035, 0.15], [0, 0.05, 0.265], trim);
  for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
    const upperArm = actorBone(spine, `${side}UpperArm`, [sign * 0.36, 0.34, 0]);
    const lowerArm = actorBone(upperArm, `${side}LowerArm`, [0, -0.20, 0]);
    addPart(upperArm, 'sphere', [0.21, 0.23, 0.32], [0, -0.08, 0], base);
    addPart(lowerArm, 'sphere', [0.17, 0.22, 0.26], [0, -0.095, 0], base);
    const upperLeg = actorBone(hips, `${side}UpperLeg`, [sign * 0.15, 0, 0]);
    const lowerLeg = actorBone(upperLeg, `${side}LowerLeg`, [0, -0.17, 0]);
    addPart(upperLeg, 'cylinder', [0.25, 0.18, 0.38], [0, -0.085, 0], trim);
    addPart(lowerLeg, 'cylinder', [0.21, 0.17, 0.32], [0, -0.08, 0], trim);
    addPart(lowerLeg, 'box', [0.27, 0.06, 0.55], [0, -0.19, 0.08], trim);
  }

  const mixer = new THREE.AnimationMixer(parent);
  return { mixer, idle: mixer.clipAction(idleClip).play(), walk: mixer.clipAction(walkClip).play() };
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

export function createPrevisProxy(proxy: Proxy, detailLevel: PrevisDetailLevel): THREE.Group {
  const root = new THREE.Group();
  root.name = proxy.name;
  root.userData.previsProxy = proxy;
  const initial = samplePrevisObject(proxy, 0);
  root.position.copy(initial.position);
  root.rotation.y = initial.yaw;
  if (proxy.endPosition || proxy.motion) root.userData.rehearsalMotion = proxy;

  const kind = proxyKind(proxy);
  const model = new THREE.Group();
  model.scale.set(...proxy.size);
  root.add(model);

  const look = detailLevel === 'look';
  const color = new THREE.Color(proxy.color);
  const base = new THREE.MeshStandardMaterial({
    color,
    ...(look ? surfaceParameters[proxy.material ?? 'matte'] : {}),
  });
  if ((detailLevel === 'blocking' && kind !== 'vehicle') || kind === 'wall' || kind === 'prop') {
    addPart(model, proxy.shape, [1, 1, 1], [0, 0, 0], base);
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
    case 'actor':
      root.userData.previsActorRig = addActor(model, base, trim);
      root.userData.rehearsalMotion = proxy;
      break;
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
