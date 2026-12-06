import type { PrevisDetailLevel } from '../../../../server/src/domain/previsDetail';
import type { RehearsalMove } from '../../../../server/src/domain/rehearsalIntent';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import * as THREE from 'three';
import { CameraKeyframe } from './coordinateAdapters.js';
import { planPrevisCamera } from './previsCamera.js';
import { samplePrevisObject } from './previsMotion.js';
import { createPrevisProxy } from './previsAppearance.js';

export class CameraSplineTrajectory {
  keyframes: CameraKeyframe[];
  durationSec: number;

  constructor(keyframes: CameraKeyframe[], durationSec = 3.0, private linear = false) {
    this.keyframes = keyframes.sort((a, b) => a.timeSec - b.timeSec);
    this.durationSec = durationSec;
  }

  evaluate(timeSec: number, camera: THREE.PerspectiveCamera): void {
    const clampedTime = Math.max(0, Math.min(this.durationSec, timeSec));

    if (this.keyframes.length === 0) {
      camera.position.set(0, 1.4, 3);
      camera.lookAt(0, 1.2, 0);
      return;
    }

    if (this.keyframes.length === 1) {
      const kf = this.keyframes[0];
      camera.position.set(...kf.position);
      camera.lookAt(...kf.target);
      camera.fov = kf.fov;
      camera.updateProjectionMatrix();
      return;
    }

    // Find bounding keyframes
    let prev = this.keyframes[0];
    let next = this.keyframes[this.keyframes.length - 1];

    for (let i = 0; i < this.keyframes.length - 1; i++) {
      if (clampedTime >= this.keyframes[i].timeSec && clampedTime <= this.keyframes[i + 1].timeSec) {
        prev = this.keyframes[i];
        next = this.keyframes[i + 1];
        break;
      }
    }

    const span = Math.max(0.0001, next.timeSec - prev.timeSec);
    const alpha = (clampedTime - prev.timeSec) / span;
    // Smooth cubic ease-in-out
    const t = this.linear ? alpha : alpha * alpha * (3 - 2 * alpha);

    const x = prev.position[0] + (next.position[0] - prev.position[0]) * t;
    const y = prev.position[1] + (next.position[1] - prev.position[1]) * t;
    const z = prev.position[2] + (next.position[2] - prev.position[2]) * t;

    const tx = prev.target[0] + (next.target[0] - prev.target[0]) * t;
    const ty = prev.target[1] + (next.target[1] - prev.target[1]) * t;
    const tz = prev.target[2] + (next.target[2] - prev.target[2]) * t;

    const fov = prev.fov + (next.fov - prev.fov) * t;

    camera.position.set(x, y, z);
    camera.lookAt(tx, ty, tz);
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/**
 * Creates standard camera move trajectories based on cinematic directives.
 */
export function createDefaultTrajectory(
  moveType: RehearsalMove = 'push_in',
  durationSec = 3.0
): CameraSplineTrajectory {
  switch (moveType) {
    case 'push_in':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.4, 3.2], target: [0, 1.2, 0], fov: 42.5 }, // 35mm
          { timeSec: durationSec, position: [0, 1.3, 1.6], target: [0, 1.2, 0], fov: 42.5 },
        ],
        durationSec
      );

    case 'orbit':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [-2.2, 1.4, 2.0], target: [0, 1.1, 0], fov: 40 },
          { timeSec: durationSec * 0.5, position: [0, 1.4, 2.8], target: [0, 1.1, 0], fov: 40 },
          { timeSec: durationSec, position: [2.2, 1.4, 2.0], target: [0, 1.1, 0], fov: 40 },
        ],
        durationSec
      );

    case 'crane':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 2.8, 2.5], target: [0, 0.8, 0], fov: 45 },
          { timeSec: durationSec, position: [0, 0.9, 1.8], target: [0, 1.2, 0], fov: 45 },
        ],
        durationSec
      );

    case 'dolly_zoom': // Vertigo effect (camera pulls back while zooming in)
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.3, 1.5], target: [0, 1.2, 0], fov: 55 },
          { timeSec: durationSec, position: [0, 1.3, 3.5], target: [0, 1.2, 0], fov: 24 },
        ],
        durationSec
      );

    case 'pull_out': {
      const push = createDefaultTrajectory('push_in', durationSec);
      return new CameraSplineTrajectory(push.keyframes.map(frame => ({ ...frame, timeSec: durationSec - frame.timeSec })), durationSec);
    }
    case 'pan':
    case 'tilt':
    case 'tracking':
    case 'handheld': {
      const position: CameraKeyframe['position'] = [0, 1.35, 2.8];
      const target: CameraKeyframe['target'] = [0, 1.2, 0];
      const start = { timeSec: 0, position, target, fov: 42.5 };
      const end: CameraKeyframe = { ...start, timeSec: durationSec };
      if (moveType === 'pan') {
        start.target = [-0.65, 1.2, 0];
        end.target = [0.65, 1.2, 0];
      }
      if (moveType === 'tilt') {
        start.target = [0, 0.65, 0];
        end.target = [0, 1.7, 0];
      }
      if (moveType === 'tracking') {
        start.position = [-0.75, 1.35, 2.8];
        end.position = [0.75, 1.35, 2.8];
      }
      const keyframes = moveType === 'handheld'
        ? Array.from({ length: 9 }, (_, index): CameraKeyframe => ({
            ...start, timeSec: durationSec * index / 8,
            position: [Math.sin(index * 2.4) * 0.035, 1.35 + Math.sin(index * 1.7) * 0.025, 2.8],
          }))
        : [start, end];
      return new CameraSplineTrajectory(keyframes, durationSec);
    }
    case 'static':
    default:
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.35, 2.4], target: [0, 1.2, 0], fov: 42.5 },
          { timeSec: durationSec, position: [0, 1.35, 2.4], target: [0, 1.2, 0], fov: 42.5 },
        ],
        durationSec
      );
  }
}

export function createRehearsalTrajectory(
  move: Parameters<typeof createDefaultTrajectory>[0],
  durationSec: number,
  lensLabel?: string,
  cameraOffset?: [number, number, number],
  targetOffset?: [number, number, number],
  shotType?: string,
  blocking?: PrevisLayout,
  aspect = 16 / 9,
) {
  const planned = blocking && planPrevisCamera(blocking, move ?? 'push_in', durationSec, lensLabel, aspect, shotType, cameraOffset, targetOffset);
  if (planned) return new CameraSplineTrajectory(planned, durationSec, true);
  const trajectory = createDefaultTrajectory(move, durationSec);
  const focalLength = Number(lensLabel?.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]);
  if (Number.isFinite(focalLength) && focalLength > 0) {
    for (const keyframe of trajectory.keyframes) {
      keyframe.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(keyframe.fov) / 2) * 35 / focalLength));
    }
  }
  const framing: Record<string, number> = {
    extreme_wide: 2.45, wide_establishing: 1.6, medium_close_up: 0.8,
    close_up: 0.62, extreme_close_up: 0.4, macro_detail: 0.43,
  };
  const distanceScale = framing[shotType ?? ''] ?? 1;
  for (const keyframe of trajectory.keyframes) {
    const [x, y, z] = keyframe.position;
    keyframe.position = [x * distanceScale, y, z * distanceScale];
    if (shotType === 'over_the_shoulder') keyframe.position[0] -= 0.45;
    if (shotType === 'pov') keyframe.position[1] += 0.25;
    if (cameraOffset) keyframe.position = [keyframe.position[0] + cameraOffset[0], keyframe.position[1] + cameraOffset[1], keyframe.position[2] + cameraOffset[2]];
    if (targetOffset) keyframe.target = [keyframe.target[0] + targetOffset[0], keyframe.target[1] + targetOffset[1], keyframe.target[2] + targetOffset[2]];
  }
  return trajectory;
}

/**
 * Builds procedural low-poly staging proxies for director blocking.
 */
export function setupPrevisScene(
  scene: THREE.Scene,
  blocking?: PrevisLayout,
  detailLevel: PrevisDetailLevel = 'blocking',
): void {
  disposePrevisScene(scene);
  const look = detailLevel === 'look';
  scene.userData.previsDetailLevel = detailLevel;
  scene.background = new THREE.Color(look ? 0x28313a : 0x0a0c10);

  if (look) {
    const floorSpan = blocking?.camera
      ? Math.max(30, ...blocking.objects.map(object => 2 * Math.max(Math.abs(object.position[0]), Math.abs(object.position[2])) + Math.max(...object.size)))
      : 30;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSpan, floorSpan),
      new THREE.MeshStandardMaterial({ color: 0x494c50, roughness: 0.86 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
  } else {
    const grid = new THREE.GridHelper(10, 20, detailLevel === 'staging' ? 0x52525b : 0x38bdf8, 0x27272a);
    scene.add(grid);
  }

  scene.add(new THREE.AmbientLight(0xffffff, look ? 0.5 : 0.35));

  const keyLight = new THREE.DirectionalLight(look ? 0xffe1b7 : 0xfff8ee, look ? 2.1 : 1.8);
  keyLight.position.set(3, 4, 3);
  keyLight.castShadow = look;
  if (look) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.normalBias = 0.025;
  }
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x93c5fd, look ? 0.65 : 0.8);
  fillLight.position.set(-3, 2, 2);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(look ? 0xcde0ff : 0x38bdf8, look ? 1.15 : 1.4);
  rimLight.position.set(0, 3, -3);
  scene.add(rimLight);

  if (blocking) {
    for (const proxy of blocking.objects) {
      scene.add(createPrevisProxy(proxy, detailLevel));
    }
    return;
  }

  if (detailLevel !== 'blocking') {
    scene.add(createPrevisProxy({
      name: 'Stand-in', kind: 'actor', shape: 'cylinder', color: '#75869b',
      position: [0, 0.9, 0], size: [0.52, 1.8, 0.36],
    }, detailLevel));
  } else {
    const mannequinGroup = new THREE.Group();
    mannequinGroup.position.set(0, 0, 0);

    const mannequinMat = new THREE.MeshStandardMaterial({
      color: 0x3f3f46,
      roughness: 0.4,
      metalness: 0.2,
    });

    const headGeo = new THREE.SphereGeometry(0.12, 16, 16);
    const head = new THREE.Mesh(headGeo, mannequinMat);
    head.position.y = 1.62;
    mannequinGroup.add(head);

    const torsoGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.65, 12);
    const torso = new THREE.Mesh(torsoGeo, mannequinMat);
    torso.position.y = 1.22;
    mannequinGroup.add(torso);

    const legsGeo = new THREE.CylinderGeometry(0.14, 0.1, 0.9, 12);
    const legs = new THREE.Mesh(legsGeo, mannequinMat);
    legs.position.y = 0.45;
    mannequinGroup.add(legs);

    scene.add(mannequinGroup);
  }

  // Keep the demo props at the same marks as the demo stand-in.
  const pedestalGeo = new THREE.CylinderGeometry(0.3, 0.35, 0.8, 16);
  const pedestalMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.3,
    metalness: 0.8,
  });
  const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
  pedestal.name = 'Demo pedestal';
  pedestal.castShadow = look;
  pedestal.receiveShadow = look;
  pedestal.position.set(0.65, 0.4, 0.3);
  scene.add(pedestal);

  const heroPropGeo = new THREE.TorusGeometry(0.1, 0.03, 16, 32);
  const heroPropMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.4,
    roughness: 0.1,
    metalness: 0.9,
  });
  const heroProp = new THREE.Mesh(heroPropGeo, heroPropMat);
  heroProp.name = 'Demo prop';
  heroProp.castShadow = look;
  heroProp.position.set(0.65, 0.92, 0.3);
  heroProp.rotation.x = Math.PI / 3;
  scene.add(heroProp);
}

export function configurePrevisRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const look = scene.userData.previsDetailLevel === 'look';
  renderer.shadowMap.enabled = look;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = look ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
}

export function disposePrevisScene(scene: THREE.Scene) {
  const materials = new Set<THREE.Material>();
  scene.traverse(object => {
    if (object instanceof THREE.DirectionalLight) object.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      object.geometry.dispose();
      for (const material of [object.material].flat()) materials.add(material);
    }
  });
  for (const material of materials) material.dispose();
  scene.clear();
}

export function applyRehearsalBlocking(scene: THREE.Scene, timeSec: number, durationSec: number) {
  const progress = THREE.MathUtils.clamp(timeSec / Math.max(0.01, durationSec), 0, 1);
  for (const object of scene.children) {
    const motion = object.userData.rehearsalMotion;
    if (!motion) continue;
    const pose = samplePrevisObject(motion, progress);
    object.position.copy(pose.position);
    object.rotation.y = pose.yaw;
  }
}
