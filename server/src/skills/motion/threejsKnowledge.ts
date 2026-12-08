import { placeSections, type PromptSection } from '../../domain/promptProvenance.js';
// Distilled from CloudAI-X/threejs-skills (MIT) for ShotGraph motion generation (three@0.187.0).

export const VENDORED_THREE_BASE = '/__vendor/three';
export const VENDORED_THREE_MODULE_PATH = `${VENDORED_THREE_BASE}/build/three.module.js`;
export const VENDORED_THREE_ADDONS_PATH = `${VENDORED_THREE_BASE}/examples/jsm/`;

/**
 * Compact three@0.187.0 runtime knowledge pack (~1.3k tokens) appended to Motion
 * generation prompts only when the shot has previs blocking or asks for 3D.
 */
export const THREEJS_KNOWLEDGE_PACK = `
THREE.JS 3D RUNTIME GUIDE (three@0.187.0, WebGLRenderer):

1) VENDORED IMPORTS (NO CDN URLs):
Always load Three.js from the local preview server using an import map BEFORE any <script type="module">:
<script type="importmap">
{
  "imports": {
    "three": "${VENDORED_THREE_MODULE_PATH}",
    "three/addons/": "${VENDORED_THREE_ADDONS_PATH}"
  }
}
</script>
<script type="module">
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
</script>
Never use remote CDN URLs (jsdelivr, unpkg, esm.sh), three.min.js, or "three/examples/jsm/..." specifiers.
Stay on WebGLRenderer; do NOT use WebGPURenderer, "three/webgpu", or "three/tsl" (headless capture runs software WebGL).

2) CANVAS, ROOT & RENDERER SETUP:
- Put data-shotgraph-root on the single full-frame root element or <canvas> at (0,0) filling 1280x720 (or composition width x height).
- Construct WebGLRenderer with { canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }.
- Configure:
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // or AgXToneMapping / NeutralToneMapping
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
- Lighting & PBR: Use physically based light intensities (DirectionalLight ~1.5-3, HemisphereLight ~0.6-1.5, Point/Spot candelas). For metallic/glass MeshStandardMaterial or MeshPhysicalMaterial, generate an environment map with PMREMGenerator + RoomEnvironment and tune scene.environmentIntensity.
- Coordinates: Right-handed, +Y up, +Z toward viewer; default camera looks down -Z. In previs blocking, facingDeg rotates around +Y with 0 deg facing +Z and 90 deg facing +X (rotation.y = THREE.MathUtils.degToRad(facingDeg)).

3) DETERMINISTIC RENDERING (PURE FUNCTION OF t):
- Expose window.render = (t) => { ...; renderer.render(scene, camera); }; where t is absolute seconds (0 <= t <= durationSec).
- Rendering MUST be a pure function of t: seeking backward, out of order, or calling window.render(t) twice for the same t must yield identical pixels.
- NEVER mutate simulation state via requestAnimationFrame, renderer.setAnimationLoop, THREE.Clock, THREE.Timer, Date.now(), performance.now(), or += dt accumulation. Only render on demand when window.render(t) runs (check window.__CAPTURE before starting any preview loop, or skip rAF loops altogether).
- NEVER call Math.random() inside window.render(t); precompute deterministic seeded values at initialization.
- Keyframed AnimationMixer: configure actions with .play(), and in window.render(t) ALWAYS call mixer.setTime(t) — NEVER mixer.update(dt). If overriding bone transforms procedurally, apply them AFTER mixer.setTime(t).
- When updating camera.fov, always call camera.updateProjectionMatrix().
- When planning.previs is present, seed the 3D world from planning.previs.objects (size, position, endPosition, motion marks {at, position, facingDeg, easing}, color, material, facingDeg) and planning.previs.cameraKeyframes / cameraPlan / camera so framing, timing and motion match the approved Previs.

4) PERFORMANCE & DISPOSAL:
- Share unit BufferGeometries and Materials across meshes, or use InstancedMesh / BufferGeometryUtils.mergeGeometries ("three/addons/utils/BufferGeometryUtils.js") to minimize draw calls under software WebGL.
- Reuse pre-allocated Vector3/Quaternion/Matrix4 scratch objects outside window.render(t) to avoid GC pauses.
- Never dispose resources still referenced by the active scene. On teardown/replacement, traverse and dispose mesh.geometry.dispose(), every texture on Object.values(material) (if value?.isTexture), material.dispose(), mesh.dispose(), and renderer.dispose().

5) COMMON MISTAKES TO AVOID:
- THREE.Clock (deprecated r183) or THREE.Timer / rAF deltas -> compute poses purely from t; use mixer.setTime(t).
- THREE.PCFSoftShadowMap (deprecated r182) -> use THREE.PCFShadowMap.
- renderer.outputEncoding = THREE.sRGBEncoding -> use renderer.outputColorSpace = THREE.SRGBColorSpace.
- renderer.physicallyCorrectLights = true -> removed; delete it and size light intensities directly.
- import ... from "three/examples/jsm/..." or CDN URLs -> use "three/addons/..." with the local import map.
- material.envMapIntensity for scene.environment -> use scene.environmentIntensity.
- mesh.layers.set(1) -> use mesh.layers.enable(1) so layer 0 (camera/lights) stays active.
- mesh.dispose() / material.dispose() alone -> dispose geometry, material textures, material, and Object3D separately.
- KeyframeTrack value count mismatch or StringKeyframeTrack for morphs -> values.length === times.length * valueSize; use NumberKeyframeTrack.
- model.clone() on SkinnedMesh -> use SkeletonUtils.clone(model) from "three/addons/utils/SkeletonUtils.js".
- Toggling transparent/side/map at runtime without material.needsUpdate = true.
`.trim();

const THREEJS_DIRECTION_PATTERN =
  /\b(?:3-?d|three(?:\.js|js)|webgl|gltf|glb|3d\s+(?:scene|render|camera|model|object|world|environment|stage|space))\b/i;

export function motionDirectionRequests3D(motionDirection: string | undefined): boolean {
  if (!motionDirection) return false;
  return THREEJS_DIRECTION_PATTERN.test(motionDirection);
}

export function motionGenerationCacheKey(includeThreeJs: boolean): string {
  return includeThreeJs ? 'motion-source-v5' : 'motion-source-v4';
}

export function buildMotionGenerationPrompt(options: {
  planning: unknown;
  motionDirection: string;
  hasPrevisBlocking: boolean;
  /** Trace-only owners for the sections. */
  owners?: { motionNodeId?: string; shotId?: string };
}): { prompt: string; includeThreeJs: boolean; cacheKey: string; sections: PromptSection[] } {
  const includeThreeJs = options.hasPrevisBlocking || motionDirectionRequests3D(options.motionDirection);
  const system = (key: string, text: string, note?: string): PromptSection => ({ key, text, source: { stage: 'system', path: `buildMotionGenerationPrompt.${key}`, ...(note ? { note } : {}) } });
  const planningText = JSON.stringify(options.planning);
  const planningKeys = options.planning && typeof options.planning === 'object' ? Object.keys(options.planning as object) : [];
  const sections: PromptSection[] = [
    system('lead', 'Create a complete motion graphics composition following this production plan: '),
    { key: 'planning', text: planningText, source: { stage: 'shot', nodeId: options.owners?.shotId, path: 'motion planning payload', note: `keys: ${planningKeys.join(', ')}; see context.resolve motion-planning for per-node inputs` } },
    system('directionLabel', '\nMotion direction: '),
    { key: 'motionDirection', text: options.motionDirection, source: { stage: 'motion_take', nodeId: options.owners?.motionNodeId, path: 'prompt' } },
    system('outputContract', '\nReturn JSON only: {composition:{runtime:"web",entry:"index.html",exportName:"default",compositionId:"Main",durationSec:number,fps:number,width:1280,height:720,parameters:{}},files:{"index.html":"complete HTML source"}}. Use a self-contained HTML composition with deterministic window.render(t) where t is absolute seconds. Set window.__CAPTURE mode to disable autonomous playback. Render the whole scene, typography, effects and transitions. No placeholders. The full-frame canvas must have exactly one data-shotgraph-root attribute; keep that root aligned at (0,0) at the declared output width and height at every frame. Animate children, never translate or scale the root. Use a single centering strategy: do not combine flex centering with translate(-50%,-50%). You may use Three.js via a module import. Duration follows the Shot plan. Do not access local files, environment variables or external services.'),
  ];
  if (includeThreeJs) {
    if (options.hasPrevisBlocking) sections.push(system('previsGuidance', '\nSeed the 3D scene directly from planning.previs (objects, motion marks, cameraPlan, cameraKeyframes) while upgrading geometry, lighting, materials and atmosphere to match the Shot direction.', 'added because the Shot has approved previs blocking'));
    sections.push(system('threejsKnowledge', `\n\n${THREEJS_KNOWLEDGE_PACK}`, options.hasPrevisBlocking ? 'previs blocking present' : 'motion direction asks for 3D'));
  }
  const placed = placeSections(sections, '', Number.MAX_SAFE_INTEGER);
  return { prompt: sections.map(section => section.text).join(''), includeThreeJs, cacheKey: motionGenerationCacheKey(includeThreeJs), sections: placed };
}
