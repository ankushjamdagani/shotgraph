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

function createPrimitive(shape: Proxy['shape'], segments = 16): THREE.BufferGeometry {
  if (shape === 'sphere') return new THREE.SphereGeometry(0.5, segments, 12);
  if (shape === 'cylinder') return new THREE.CylinderGeometry(0.5, 0.5, 1, segments);
  return new THREE.BoxGeometry(1, 1, 1);
}

function addPart(
  parent: THREE.Group,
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

function addActor(
  parent: THREE.Group,
  base: THREE.MeshStandardMaterial,
  trim: THREE.MeshStandardMaterial,
) {
  addPart(parent, 'sphere', [0.4, 0.2, 0.56], [0, 0.4, 0], trim);
  addPart(parent, 'sphere', [0.08, 0.035, 0.15], [0, 0.39, 0.265], trim);
  addPart(parent, 'cylinder', [0.18, 0.1, 0.24], [0, 0.28, 0], trim);
  addPart(parent, 'cylinder', [0.59, 0.39, 0.74], [0, 0.065, 0], base);
  for (const side of [-1, 1]) {
    addPart(parent, 'sphere', [0.21, 0.4, 0.32], [side * 0.36, 0.03, 0], base)
      .rotation.z = side * 0.06;
    addPart(parent, 'cylinder', [0.25, 0.34, 0.38], [side * 0.15, -0.27, 0], trim);
    addPart(parent, 'box', [0.27, 0.06, 0.55], [side * 0.15, -0.47, 0.08], trim);
  }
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
      addActor(model, base, trim);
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
