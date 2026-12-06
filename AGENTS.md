# Agent notes

## three.js

Project skills `threejs-*` (from CloudAI-X/threejs-skills, installed via `npx skills add cloudai-x/threejs-skills`) target three r186. Facts they cannot know about this repo:

- Client uses `three@^0.187.0` with `WebGLRenderer`, vanilla three (no React Three Fiber). Do not add R3F/drei.
- Previs code: `client/src/utils/three/*` and `client/src/components/canvas/graph/PrevisViewport3D.tsx`. Layout contract: `server/src/services/previsLayout.ts` (`previsLayoutSchema`).
- Rendering must be a pure function of time `t` (seconds). No wall-clock state (`Date.now`, `Timer` deltas, `mixer.update(dt)`) driving what is drawn; use `mixer.setTime(t)` and sample motion from `t`. Exports and motion captures render frame-by-frame.
- Motion compositions are captured in headless Playwright Chromium (`server/src/services/motionRuntime.ts`), where WebGL is usually software-rendered. Stay on WebGL; no WebGPU/TSL for now.
- Dispose geometries, materials, textures and renderers you create. Share unit geometries rather than allocating per mesh.
