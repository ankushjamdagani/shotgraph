import { test, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { defaultMotionComposition } from '../../src/domain/motionComposition.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { validateGeneratedMotion, VENDORED_THREE_PREFIX } from '../../src/services/motionRuntime.js';

function threeHtml(scriptBody: string) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{display:block;width:100%;height:100%}</style>
<script type="importmap">
{
  "imports": {
    "three": "${VENDORED_THREE_PREFIX}build/three.module.js",
    "three/addons/": "${VENDORED_THREE_PREFIX}examples/jsm/"
  }
}
</script>
</head>
<body>
<canvas id="stage" data-shotgraph-root></canvas>
<script type="module">
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
${scriptBody}
</script>
</body>
</html>`;
}

test('checks later generated frames without attaching invalid source or changing existing output', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'generated-motion-validation-')));
  try {
    const project = await ProjectService.initProject(root, 'Validation', { initGit: false, basePresetId: 'naturalist_doc' });
    project.nodes.motion = { id: 'motion', type: 'source.motion', stage: 'motion_take', parentId: 'node_shot_01', shotId: 'node_shot_01', sceneId: project.nodes.node_shot_01.sceneId, title: 'Motion', prompt: '', versionLabel: 'Variant A', modelEngine: 'external', ...getDefaultPortsForType('motion_take'), artifacts: { mediaUrl: 'assets/previous.mp4' }, metadata: { createdAt: '', status: 'ready' } };
    const before = structuredClone(project.nodes.motion), composition = { ...defaultMotionComposition(2, 4), width: 160, height: 90 };
    const job = { id: 'test', nodeId: 'motion', action: 'generate', status: 'running', progress: 0, message: '' } as const;
    await expect(validateGeneratedMotion(project, 'motion', composition, { 'index.html': '<html><body style="margin:0"><div data-shotgraph-root style="width:160px;height:90px"></div><script>window.render=t=>{if(t>0)document.createElement("canvas").getContext("2d").lineTo(1)}</script></body></html>' }, { ...job }, new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_INVALID' });
    expect(project.nodes.motion).toEqual(before);
    const html = (transform: string) => `<html><body style="margin:0;width:100vw;height:100vh;display:flex;align-items:center;justify-content:center"><div data-shotgraph-root style="position:relative;width:160px;height:90px;transform:${transform}"><div style="position:absolute;left:-999px">Intentional offscreen animation</div></div><script>window.render=t=>{document.body.dataset.time=String(t)}</script></body></html>`;
    await expect(validateGeneratedMotion(project, 'motion', composition, { 'index.html': html('translate(-50%,-50%)') }, { ...job }, new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_INVALID' });
    await validateGeneratedMotion(project, 'motion', composition, { 'index.html': html('none') }, { ...job }, new AbortController().signal);
    expect(await fs.readdir(path.join(root, 'compositions/motion'))).toEqual([]);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}, 40000);

test('validates vendored three.js compositions for non-blank frames and deterministic pixel hashes', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'generated-threejs-validation-')));
  try {
    const project = await ProjectService.initProject(root, 'ThreeValidation', { initGit: false, basePresetId: 'naturalist_doc' });
    project.nodes.motion = { id: 'motion', type: 'source.motion', stage: 'motion_take', parentId: 'node_shot_01', shotId: 'node_shot_01', sceneId: project.nodes.node_shot_01.sceneId, title: 'Motion 3D', prompt: '', versionLabel: 'Variant A', modelEngine: 'external', ...getDefaultPortsForType('motion_take'), artifacts: {}, metadata: { createdAt: '', status: 'ready' } };
    const composition = { ...defaultMotionComposition(2, 4), width: 160, height: 90 };
    const job = { id: 'test-3d', nodeId: 'motion', action: 'generate', status: 'running', progress: 0, message: '' } as const;

    const validThree = threeHtml(`
      const canvas = document.getElementById('stage');
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(160, 90, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0f172a);
      scene.environment = pmrem.fromScene(new RoomEnvironment()).texture;
      const camera = new THREE.PerspectiveCamera(45, 160 / 90, 0.1, 100);
      camera.position.set(0, 1.2, 3.2);
      camera.lookAt(0, 0, 0);
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.5 })
      );
      scene.add(cube);
      const sun = new THREE.DirectionalLight(0xffffff, 2.5);
      sun.position.set(2, 4, 3);
      scene.add(sun);
      window.render = (t) => {
        cube.rotation.y = t * Math.PI;
        cube.position.y = Math.sin(t * 2) * 0.25;
        renderer.render(scene, camera);
      };
    `);
    await validateGeneratedMotion(project, 'motion', composition, { 'index.html': validThree }, { ...job }, new AbortController().signal);

    const blankThree = threeHtml(`
      const canvas = document.getElementById('stage');
      const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(160, 90, false);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x111318);
      const camera = new THREE.PerspectiveCamera(45, 160 / 90, 0.1, 100);
      window.render = () => { renderer.render(scene, camera); };
    `);
    await expect(
      validateGeneratedMotion(project, 'motion', composition, { 'index.html': blankThree }, { ...job }, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SOURCE_INVALID', message: expect.stringMatching(/blank/i) });

    const nonDeterministicThree = threeHtml(`
      const canvas = document.getElementById('stage');
      const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(160, 90, false);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0f172a);
      const camera = new THREE.PerspectiveCamera(45, 160 / 90, 0.1, 100);
      camera.position.set(0, 0.8, 3);
      camera.lookAt(0, 0, 0);
      const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshNormalMaterial());
      scene.add(cube);
      window.render = () => {
        cube.rotation.y += 0.35;
        renderer.render(scene, camera);
      };
    `);
    await expect(
      validateGeneratedMotion(project, 'motion', composition, { 'index.html': nonDeterministicThree }, { ...job }, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SOURCE_INVALID', message: expect.stringMatching(/non-deterministic/i) });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}, 40000);
