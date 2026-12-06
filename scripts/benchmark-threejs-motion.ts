import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { defaultMotionComposition } from '../server/src/domain/motionComposition.js';
import { getDefaultPortsForType } from '../server/src/services/graphEngine.js';
import { VENDORED_THREE_PREFIX, prepareMotion, shutdownMotionRuntime } from '../server/src/services/motionRuntime.js';
import { updateMotionSource, writeMotionSource } from '../server/src/services/motionSources.js';
import { ProjectService } from '../server/src/services/projectService.js';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const FRAMES = 30;
const BOX_COUNT = 40;

const html = `<!doctype html>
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

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(${WIDTH}, ${HEIGHT}, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 10, 8);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(45, ${WIDTH} / ${HEIGHT}, 0.1, 200);
camera.position.set(0, 6, 16);
camera.lookAt(0, 0, 0);

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const materials = [
  new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.3 }),
  new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.2 }),
  new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5, metalness: 0.1 }),
];

const boxes = [];
for (let i = 0; i < ${BOX_COUNT}; i++) {
  const col = i % 8;
  const row = Math.floor(i / 8);
  const mesh = new THREE.Mesh(unitBox, materials[i % materials.length]);
  const baseX = (col - 3.5) * 1.6;
  const baseZ = (row - 2) * 1.8;
  mesh.position.set(baseX, 0, baseZ);
  scene.add(mesh);
  boxes.push({ mesh, baseX, baseZ, phase: i * 0.35 });
}

window.render = (t) => {
  for (const item of boxes) {
    item.mesh.position.y = Math.sin(t * Math.PI * 2 + item.phase) * 0.8;
    item.mesh.rotation.y = t * Math.PI + item.phase;
    item.mesh.rotation.x = Math.cos(t * Math.PI + item.phase) * 0.3;
  }
  camera.position.x = Math.sin(t * Math.PI * 0.5) * 3;
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
};
</script>
</body>
</html>`;

async function main() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bench-threejs-motion-')));
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const project = await ProjectService.initProject(root, 'ThreeJS Benchmark', { initGit: false });
    const composition = { ...defaultMotionComposition(FRAMES / FPS, FPS), width: WIDTH, height: HEIGHT };
    const relative = await writeMotionSource(project, { 'index.html': html }, composition);
    project.nodes.bench_motion = {
      id: 'bench_motion',
      type: 'source.motion',
      stage: 'motion_take',
      parentId: 'node_shot_01',
      shotId: 'node_shot_01',
      sceneId: project.nodes.node_shot_01.sceneId,
      title: 'Benchmark 3D',
      prompt: '40 boxes 3D benchmark',
      versionLabel: 'v1',
      modelEngine: 'external',
      ...getDefaultPortsForType('motion_take'),
      artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    updateMotionSource(project.nodes.bench_motion, composition, relative);

    const job = { id: 'bench', nodeId: 'bench_motion', action: 'render', status: 'running', progress: 0, message: '' } as const;
    const signal = new AbortController().signal;
    const ready = await prepareMotion(project, 'bench_motion', { ...job }, signal);

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    await page.goto(ready.url, { timeout: 15000 });
    await page.waitForFunction(
      () => typeof (window as any).SIM?.render === 'function' || typeof (window as any).renderFrame === 'function' || typeof (window as any).render === 'function',
      undefined,
      { timeout: 15000 },
    );

    // Warm up frame 0 outside timed window
    await page.evaluate(async (t) => {
      await (window as any).__SHOTGRAPH_RENDER(t);
    }, 0);

    const startMs = performance.now();
    let totalBytes = 0;
    for (let frame = 0; frame < FRAMES; frame++) {
      const t = frame / FPS;
      await page.evaluate(async (time) => {
        await (window as any).__SHOTGRAPH_RENDER(time);
      }, t);
      const png = await page.screenshot({ type: 'png' });
      totalBytes += png.length;
    }
    const elapsedMs = performance.now() - startMs;
    const msPerFrame = elapsedMs / FRAMES;
    console.log(
      `Captured ${FRAMES} frames (${WIDTH}x${HEIGHT}, ${BOX_COUNT} boxes) in ${elapsedMs.toFixed(1)} ms -> ${msPerFrame.toFixed(2)} ms/frame (avg PNG ${(totalBytes / FRAMES / 1024).toFixed(1)} KB)`,
    );
  } finally {
    await browser?.close();
    shutdownMotionRuntime();
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
