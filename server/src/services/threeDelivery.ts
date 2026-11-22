import { activeCutLayers } from './directorSequence.js';
import { activeCutScenes } from './directorSequence.js';
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { FilmProject } from './projectService.js';

const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
export const threeTakeSchema = z.object({
  scene: z.object({ object: z.object({ type: z.literal('Scene') }).passthrough() }).passthrough(),
  durationSec: z.number().finite().positive(),
  camera: z.array(z.object({
    timeSec: z.number().finite().nonnegative(),
    position: vector,
    target: vector,
    fov: z.number().min(1).max(179),
  })).min(1).max(1000),
});

const player = `import * as THREE from './three/three.module.js';

const response = await fetch('./sequence.json');
const sequence = await response.json();
const loader = new THREE.ObjectLoader();
const shots = await Promise.all(sequence.shots.map(async shot => {
  const scene = await loader.parseAsync(shot.scene);
  const mixer = new THREE.AnimationMixer(scene);
  for (const clip of scene.animations) mixer.clipAction(clip).play();
  return { ...shot, scene, mixer };
}));
const camera = new THREE.PerspectiveCamera(45, sequence.aspect, 0.01, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
const stage = document.querySelector('main');
stage.append(renderer.domElement);
const resize = () => {
  const width = Math.min(stage.clientWidth, stage.clientHeight * sequence.aspect);
  renderer.setSize(width, width / sequence.aspect);
};
addEventListener('resize', resize);
resize();
const total = shots.reduce((sum, shot) => sum + shot.durationSec, 0);
const playhead = document.querySelector('input');
playhead.max = total;
const toggle = document.querySelector('button');
const label = document.querySelector('#shot');
const timecode = document.querySelector('#time');
const format = seconds => {
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, '0') + ':' + (seconds % 60).toFixed(1).padStart(4, '0');
};
let playing = false;
let time = 0;
let previous = performance.now();
toggle.onclick = () => { playing = !playing; toggle.textContent = playing ? 'Pause' : 'Play'; };
playhead.oninput = () => { time = Number(playhead.value); };
renderer.setAnimationLoop(now => {
  if (playing) time = (time + (now - previous) / 1000) % total;
  previous = now;
  playhead.value = time;
  let local = Math.min(time, Math.max(0, total - 0.00001));
  const shot = shots.find(candidate => {
    if (local < candidate.durationSec) return true;
    local -= candidate.durationSec;
    return false;
  }) ?? shots.at(-1);
  label.textContent = shot.title;
  timecode.textContent = format(time) + ' / ' + format(total);
  local += shot.trimStartSec;
  const frames = shot.camera;
  const index = frames.findIndex(frame => frame.timeSec >= local);
  const right = index < 0 ? frames.at(-1) : frames[index];
  const left = index <= 0 ? right : frames[index - 1];
  const alpha = left === right ? 0 : (local - left.timeSec) / (right.timeSec - left.timeSec);
  const t = alpha * alpha * (3 - 2 * alpha);
  const mix = (a, b) => a + (b - a) * t;
  camera.position.set(...left.position.map((value, i) => mix(value, right.position[i])));
  camera.lookAt(...left.target.map((value, i) => mix(value, right.target[i])));
  camera.fov = mix(left.fov, right.fov);
  camera.updateProjectionMatrix();
  shot.mixer.setTime(local);
  renderer.render(shot.scene, camera);
});
`;

const playerPage = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shotgraph sequence</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: 100dvh; background: #111110; color: #f1efea; font: 14px system-ui, sans-serif; }
  header, footer { display: flex; gap: 16px; align-items: center; padding: 12px 20px; background: #1a1918; }
  header { border-bottom: 1px solid #353330; }
  header span, output { color: #bdb8af; }
  main { min-width: 0; display: grid; place-items: center; overflow: hidden; }
  footer { border-top: 1px solid #353330; }
  canvas { display: block; }
  button { min-width: 68px; border: 1px solid #5b5750; background: #f1efea; color: #171614; padding: 7px 12px; border-radius: 6px; cursor: pointer; font: inherit; }
  button:focus-visible, input:focus-visible { outline: 2px solid #96c8f7; outline-offset: 4px; }
  input { min-width: 0; flex: 1; accent-color: #f1efea; }
  output { min-width: 13ch; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
<body>
<header><strong>Shotgraph</strong><span id="shot">Loading sequence…</span></header>
<main aria-label="Sequence preview"></main>
<footer><button type="button">Play</button><input aria-label="Timeline" type="range" min="0" step="0.01" value="0"><output id="time">00:00.0</output></footer>
<script type="module" src="./player.js"></script>
</body>
</html>`;

export async function exportThreeSequence(project: FilmProject, allowStale: boolean) {
  const problems: string[] = [];
  if (activeCutLayers(project).length || activeCutScenes(project).some(scene => scene.shots?.some(shot => shot.layers?.length))) problems.push('Editable 3D delivery does not support text, audio, or overlay lanes. Use video delivery or remove these layers from a separate cut.');
  const shots = [];
  for (const scene of activeCutScenes(project)) {
    if (!scene.shots?.length) problems.push(`${scene.name}: add at least one shot.`);
    for (const shot of scene.shots ?? []) {
      const title = project.nodes[shot.shotId]?.title ?? scene.name;
      const take = shot.threeDTakeId ? project.nodes[shot.threeDTakeId] : undefined;
      const parsed = threeTakeSchema.safeParse(take?.artifacts.metadata?.three);
      if (!parsed.success || (take?.isStale && !allowStale)) {
        problems.push(`${title}: ${take?.isStale ? 'confirm the stale 3D take' : 'choose an editable 3D take'}.`);
        continue;
      }
      if (shot.trimStartSec + shot.durationSec > parsed.data.durationSec + 0.00001) {
        problems.push(`${title}: the 3D take does not cover the selected trim.`);
        continue;
      }
      shots.push({
        title, durationSec: shot.durationSec, trimStartSec: shot.trimStartSec,
        scene: parsed.data.scene, camera: [...parsed.data.camera].sort((a, b) => a.timeSec - b.timeSec),
      });
    }
  }
  if (!shots.length || problems.length) {
    throw Object.assign(new Error(problems.join('\n') || 'Add a scene and an editable 3D take.'), { statusCode: 422 });
  }

  const exports = join(project.projectRoot, 'exports');
  await mkdir(exports, { recursive: true });
  const staging = await mkdtemp(join(exports, '.three-'));
  const folder = join(exports, 'three-' + staging.slice(-6));
  try {
    const threeBuild = dirname(createRequire(import.meta.url).resolve('three'));
    const dimensions = project.aspectRatio.split(':').map(Number);
    await mkdir(join(staging, 'three'));
    await Promise.all([
      cp(join(threeBuild, 'three.module.js'), join(staging, 'three', 'three.module.js')),
      cp(join(threeBuild, 'three.core.js'), join(staging, 'three', 'three.core.js')),
      cp(join(threeBuild, '..', 'LICENSE'), join(staging, 'three', 'LICENSE')),
      writeFile(join(staging, 'sequence.json'), JSON.stringify({ aspect: dimensions[0] / dimensions[1], shots }, null, 2)),
      writeFile(join(staging, 'player.js'), player),
      writeFile(join(staging, 'index.html'), playerPage),
      writeFile(join(staging, 'README.txt'), 'Run python3 -m http.server 8080 -b 127.0.0.1 in this folder, then open http://127.0.0.1:8080. Edit sequence.json to change camera keyframes or scene data.\n'),
    ]);
    await rename(staging, folder);
    return { folder, durationSec: shots.reduce((sum, shot) => sum + shot.durationSec, 0) };
  } catch (error) {
    await rm(staging, { force: true, recursive: true });
    throw error;
  }
}
