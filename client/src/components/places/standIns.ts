import * as THREE from 'three';
import type { PlaceStandInPose } from '../../../../server/places-runtime/loadPlace.js';
import { standInSize, type PrevisObject, type PrevisStance } from '../../../../server/src/services/previsLayout.js';
import { createPrevisProxy, isSharedPrevisGeometry, poseActorRig, type PrevisActorRig } from '../../utils/three/previsAppearance.js';

const NEUTRAL_PALETTE = [
  '#b8b2a6',
  '#9fa8ad',
  '#b5a49b',
  '#9aa698',
  '#aba5b2',
  '#b8ad96',
];

function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return NEUTRAL_PALETTE[Math.abs(hash) % NEUTRAL_PALETTE.length];
}

/** A name that keeps its size on screen, however near the camera is. */
export function makeNameSprite(name: string, options: { throughObjects: boolean }): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    const textWidth = Math.min(230, ctx.measureText(name).width + 24);
    const boxX = (canvas.width - textWidth) / 2;
    ctx.fillStyle = 'rgba(20, 20, 22, 0.78)';
    ctx.beginPath();
    ctx.roundRect(boxX, 12, textWidth, 40, 8);
    ctx.fill();
    ctx.fillStyle = '#f4f4f5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, canvas.width / 2, 32, 220);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: !options.throughObjects, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.2, 0.05, 1);
  // The name sits just above its point, not across it.
  sprite.center.set(0.5, 0);
  return { sprite, texture, material };
}

/** Names over the boxes of a plan. A name behind another box is hidden by it. */
export function createBoxNames(boxes: ReadonlyMap<string, THREE.Object3D>, label: (id: string) => string): { root: THREE.Group; dispose: () => void } {
  const root = new THREE.Group();
  root.name = 'box-names';
  const made = [...boxes].map(([id, object]) => {
    const bounds = new THREE.Box3().setFromObject(object);
    const item = makeNameSprite(label(id), { throughObjects: false });
    if (!bounds.isEmpty()) {
      bounds.getCenter(item.sprite.position).setY(bounds.max.y + 0.02);
      root.add(item.sprite);
    }
    return item;
  });
  return {
    root,
    dispose: () => {
      for (const item of made) {
        item.texture.dispose();
        item.material.dispose();
      }
    },
  };
}

export interface StandInManager {
  root: THREE.Group;
  update: (poses: readonly PlaceStandInPose[], visible: boolean) => void;
  dispose: () => void;
}

export function createStandInManager(): StandInManager {
  const root = new THREE.Group();
  root.name = 'stand-ins';

  const materials = new Set<THREE.Material>();
  const textures: THREE.Texture[] = [];
  const rigs: PrevisActorRig[] = [];

  const clear = () => {
    for (const rig of rigs.splice(0)) {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.mixer.getRoot());
    }
    root.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        if (!isSharedPrevisGeometry(object.geometry)) object.geometry.dispose();
        for (const m of [object.material].flat()) materials.add(m);
      }
    });
    while (root.children.length > 0) {
      root.remove(root.children[0]);
    }
    for (const m of materials) m.dispose();
    materials.clear();
    for (const t of textures.splice(0)) t.dispose();
  };

  const update = (poses: readonly PlaceStandInPose[], visible: boolean) => {
    clear();
    root.visible = visible;
    if (!visible || poses.length === 0) return;

    for (const pose of poses) {
      const h = pose.height;
      const body = pose.body ?? 'person';
      const stance: PrevisStance = pose.stance ?? 'stand';
      const size = standInSize(body, h);

      const proxy: PrevisObject = {
        name: pose.name,
        kind: 'actor',
        body,
        stance,
        shape: 'cylinder',
        color: colorForName(pose.name),
        facingDeg: pose.facingDeg ?? 0,
        position: [pose.position[0], pose.position[1] + h / 2, pose.position[2]],
        size,
      };

      const figure = createPrevisProxy(proxy, 'staging');
      const rig = figure.userData.previsActorRig as PrevisActorRig | undefined;
      if (rig) {
        rigs.push(rig);
        poseActorRig(rig, 0, 0, 0, {
          stand: stance === 'stand' ? 1 : 0,
          crouch: stance === 'crouch' ? 1 : 0,
          kneel: stance === 'kneel' ? 1 : 0,
          sit: stance === 'sit' ? 1 : 0,
          lie: stance === 'lie' ? 1 : 0,
          air: 0,
        });
      }

      const { sprite, texture, material: spriteMat } = makeNameSprite(pose.name, { throughObjects: true });
      textures.push(texture);
      materials.add(spriteMat);
      sprite.position.set(0, h / 2, 0);
      figure.add(sprite);

      root.add(figure);
    }
  };

  return {
    root,
    update,
    dispose: clear,
  };
}
