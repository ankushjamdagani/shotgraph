import * as THREE from 'three';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';

type Proxy = PrevisLayout['objects'][number];

/**
 * Subject callouts. A 15 cm sparrow in a wide shot of a street is a few pixels, and in the 336 px viewfinder it
 * disappears. The shot must stay wide (the street and the canopies are the point), so instead of distorting the
 * framing or the bird, a screen-space ring marks each moving subject while it is too small to read. The ring fades
 * out as the subject grows, so close framings are untouched. Everything is derived from the camera and the
 * subject's current pose, so a frame at time t always draws the same way.
 */

const MARKER_KINDS = new Set<Proxy['kind']>(['bird', 'actor', 'vehicle']);
// Projected subject size, as a fraction of frame height: fully marked below SHOW_BELOW, gone above HIDE_ABOVE.
const SHOW_BELOW = 0.035;
const HIDE_ABOVE = 0.06;
// The ring never draws smaller than this fraction of frame height, so it stays visible in a thumbnail.
const MIN_RADIUS = 0.024;

let ringGeometry: THREE.RingGeometry | undefined;
function sharedRing() {
  if (!ringGeometry) {
    ringGeometry = new THREE.RingGeometry(0.78, 1, 40);
    ringGeometry.userData.sharedPrevisPrimitive = true;
  }
  return ringGeometry;
}

interface MarkerData {
  target: THREE.Object3D;
  size: number;
}

/**
 * Adds a hidden callout ring for each moving subject the camera plan names, and for a named nest with chicks in it:
 * the lead in amber, the others (a hawk, the nest) in red. Skips the POV wearer, birds tucked in a nest, and set pieces. Call after the subjects are in the scene.
 */
export function addPrevisSubjectMarkers(scene: THREE.Scene, subjects: readonly Proxy[], skip: ReadonlySet<Proxy>, nests: ReadonlySet<Proxy> = new Set()) {
  const markers: THREE.Mesh[] = [];
  subjects.forEach((proxy, index) => {
    // A nest holding chicks is marked once, in place of three rings piled on the chicks inside it.
    if (!(MARKER_KINDS.has(proxy.kind) || nests.has(proxy)) || skip.has(proxy)) return;
    const target = scene.children.find(object => object.userData.previsProxy === proxy);
    if (!target) return;
    const material = new THREE.MeshBasicMaterial({
      color: index === 0 ? 0xffc24a : 0xff5f57,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const marker = new THREE.Mesh(sharedRing(), material);
    marker.name = `${proxy.name} callout`;
    marker.renderOrder = 10;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.raycast = () => {};
    marker.userData.previsMarker = { target, size: Math.max(...proxy.size) } satisfies MarkerData;
    scene.add(marker);
    markers.push(marker);
  });
  scene.userData.previsMarkers = markers;
}

/** Sizes, faces and fades each callout for this camera. Call after the subjects are posed for the frame. */
export function updatePrevisSubjectMarkers(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const markers = scene.userData.previsMarkers as THREE.Mesh[] | undefined;
  if (!markers?.length) return;
  camera.updateMatrixWorld();
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const toTarget = new THREE.Vector3();
  for (const marker of markers) {
    const { target, size } = marker.userData.previsMarker as MarkerData;
    const depth = toTarget.copy(target.position).sub(camera.position).dot(forward);
    if (!target.visible || depth <= camera.near) {
      marker.visible = false;
      continue;
    }
    const frameHeight = 2 * depth * tanHalf;
    const strength = 1 - THREE.MathUtils.smoothstep(size / frameHeight, SHOW_BELOW, HIDE_ABOVE);
    marker.visible = strength > 0.01;
    if (!marker.visible) continue;
    (marker.material as THREE.MeshBasicMaterial).opacity = 0.9 * strength;
    marker.position.copy(target.position);
    marker.quaternion.copy(camera.quaternion);
    marker.scale.setScalar(Math.max(size * 0.9, frameHeight * MIN_RADIUS));
  }
}
