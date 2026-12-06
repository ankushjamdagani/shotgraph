# three.js skills integration plan

Source: [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) (MIT). Analysed 2026-12-07.

## 1. What the repo is

- 13 Markdown `SKILL.md` files, ~6.2k lines total. No code, no runtime dependency.
- Topics: fundamentals, geometry, materials, lighting, textures, animation, loaders, shaders, postprocessing, interaction, performance, react-three-fiber, asset-pipeline (gltf-transform).
- Targets **three r186** (`three@0.186`), R3F 9.8 / drei 10.7, gltf-transform 4.5. Each skill has Quick Start, API sections, a WebGPU/TSL section and a **Common Mistakes** list (outdated pre-r160 patterns → current fix).
- Value is *version-correct API knowledge*, not features. It stops an LLM from writing `RGBELoader`, `Clock`, `PostProcessing`, WebGL1-era code, wrong color spaces, etc.

Fit with us: client uses `three@^0.187.0`, one minor ahead of the skills. Close enough; check the r187 migration notes when installing.

## 2. Where three.js lives in ShotGraph today

There are two different consumers of three.js knowledge, and the skills help each differently.

| Consumer | Where | Writes three.js code? |
| --- | --- | --- |
| **Us, building the app** (Claude Code) | `client/src/utils/three/*`, `PrevisViewport3D.tsx`, `webCodecsExporter.ts` | Yes, by hand / with Claude Code |
| **Previs layout LLM** | `server/src/index.ts` (`previs-layout-v3` prompt) → `previsLayoutSchema` | No. Emits JSON (objects, motion marks, camera plan). Client turns it into meshes. |
| **Motion source LLM** | `server/src/index.ts` (`motion-source-v4`) → `services/motionRuntime.ts` | Yes. Emits a self-contained HTML composition with deterministic `window.render(t)`, captured frame-by-frame in headless Playwright Chromium. |

Consequences:

- Previs layout generation does **not** benefit from the skills directly. The LLM never touches three.js; quality there is about the JSON contract and prompt.
- Previs *rendering* (client) benefits a lot, at dev time.
- **3D video output** is the big runtime win. The motion pipeline already has the right shape (LLM writes HTML + `window.render(t)`, we capture deterministically). Letting it write three.js scenes is the natural path to "3D video as output". That LLM is exactly the case the skills target: models mixing three.js releases.

## 3. Current previs code, read through the skills

Concrete things the skills would flag or unlock. Not yet verified by profiling.

1. **Geometry per part, no sharing** — `previsAppearance.ts` `addPart` → `createPrimitive` builds a fresh `BoxGeometry`/`SphereGeometry`/`CylinderGeometry` for every part. An actor is ~13 meshes; 40 objects at `staging`/`look` means hundreds of geometries and draw calls. Fix per *geometry*/*performance*: cache unit primitives (they're already unit-sized and scaled), optionally `InstancedMesh`/`BatchedMesh` per material.
2. **React state drives the frame loop** — `PrevisViewport3D.tsx` calls `setCurrentSec` every rAF, so React re-renders each frame and rendering happens in an effect. Per *performance*/*fundamentals*: keep playhead in a ref, render inside the rAF callback (`renderer.setAnimationLoop` / `Timer`), throttle HUD updates.
3. **`look` tier has no image-based lighting** — `cameraSpline.ts` uses ambient + 3 directional lights and `ACESFilmicToneMapping`. Per *lighting*: `RoomEnvironment` + `PMREMGenerator` gives cheap, believable PBR response for metal/glass materials; consider `AgXToneMapping`/`NeutralToneMapping`; confirm `outputColorSpace` and light intensities in physical units.
4. **Lens/aperture labels are cosmetic** — HUD shows `35mm Prime f/1.8`, but no depth of field. *postprocessing* covers DOF (`BokehPass` / WebGPU node DOF) for the `look` tier.
5. **Exporter** — `webCodecsExporter.ts` builds a new `WebGLRenderer` per export and its "fallback" returns a text blob. Not a skills topic directly, but *fundamentals* (renderer reuse, disposal) and *textures* (render targets) help; `VideoFrame` can take the canvas directly instead of `createImageBitmap`.
6. **Proxies are primitive stacks** — actors/vehicles built from boxes/spheres. *loaders* + *animation* + *asset-pipeline* unlock a small GLB mannequin/vehicle library with skeletal walk/idle clips driven by motion-mark speed.
7. **God view is a fixed orbit** — *interaction* covers `OrbitControls` and `TransformControls`; dragging marks in god view could write back via the existing `PUT` blocking endpoint (`index.ts` ~L1428).

## 4. Plan

### Phase 0 — Install for dev-time use (small, now)

- Install into the project, not globally, so it's versioned with the repo and tracked in `skills-lock.json` (already used for `design-taste-frontend`):
  ```bash
  npx skills add cloudai-x/threejs-skills
  ```
- Keep: fundamentals, geometry, materials, lighting, textures, animation, loaders, postprocessing, interaction, performance, asset-pipeline. Drop `react-three-fiber` for now (we use vanilla three; re-add if we adopt R3F). `shaders` optional.
- Add a short project note (e.g. in `STYLE.md` or a new `CLAUDE.md`) pinning context the skills can't know: three 0.187, `WebGLRenderer`, vanilla (no R3F), deterministic time-driven rendering (no wall-clock), capture runs in headless Chromium.
- Read the r186→r187 migration notes and patch anything in the skills that changed.

### Phase 1 — Previs hardening (uses skills at dev time)

Items 1, 2, 3, 5 above. Each is small and testable with existing `previsAppearance.test.ts` / `previsCamera.test.ts` and `e2e/previs-handoff.spec.ts`.
Success: same visuals at `blocking`; measured drop in draw calls/geometries (`renderer.info`); no React re-render per frame; `look` tier reads as lit PBR.

### Phase 2 — Previs fidelity

- GLB proxy library (mannequin, car, chair, table, door) optimized with gltf-transform (`scripts/`), loaded with meshopt/KTX2 per *loaders*. Fallback to current primitives if load fails.
- Skeletal walk/idle clips, blended by speed derived from `motion` marks (`AnimationMixer` sampled with `mixer.setTime(t)` for determinism, not `update(dt)`).
- DOF in `look` tier from `lensLabel` / `apertureLabel`.
- God-view mark editing with `TransformControls`, persisted through the blocking endpoint.

### Phase 3 — 3D video output (runtime)

Goal: the motion stage can produce a three.js-rendered shot that matches the approved previs.

1. **Knowledge pack, not raw skills.** Distill the skills into a ~1–2k-token server-side prompt fragment: r186/187 import paths, renderer + color-space setup, the Common Mistakes tables, and *our* rules (deterministic `window.render(t)`, no `requestAnimationFrame`-driven state, no `Clock`/`Timer` wall time, `mixer.setTime`, fixed seed, dispose nothing mid-render). Keep MIT attribution. Version it like other skills (`server/src/skills/`), cache-friendly (static prefix).
2. **Vendor three for compositions.** Serve a pinned `three` module + addons from the motion runtime via import map so generated HTML never hits a CDN and always matches the knowledge pack's version.
3. **Seed from previs.** Pass the approved `previsBlocking` + resolved camera trajectory into the motion planning payload so the generated scene starts from the same blocking, lens and timing. Option: ship a small helper module (reuse `samplePrevisObject` / `CameraSplineTrajectory`) so the LLM composes on top of proven code instead of re-deriving it.
4. **Validation.** Extend `validateGeneratedMotion` with 3D checks: WebGL context created, `renderer.info.render.calls > 0`, non-blank frames at t=0/mid/end, deterministic (same t → same pixels hash).
5. **Renderer choice: WebGL now.** Capture runs in headless Chromium (`motionRuntime.ts`); WebGL there is software (SwiftShader) unless GPU flags are set, and WebGPU headless is less reliable. The skills' WebGPU/TSL sections keep the door open later.

### Out of scope for now

R3F adoption, TSL/WebGPU, Gaussian splats / neural scene formats.

## 5. Risks / open questions

- **Version drift**: skills pinned to r186; we're on r187. Re-check on every three upgrade; `skills-lock.json` hash makes updates explicit.
- **Context cost**: skills load by description match, so cost only hits when a three.js task triggers them. Runtime pack must stay small.
- **Headless WebGL speed**: software rendering may be slow for heavy scenes at 1280×720. Needs a quick benchmark before Phase 3 (try `--use-angle=swiftshader` vs GPU flags).
- **Trust**: third-party Markdown fed to an LLM. Reviewed, MIT, no code; pin the hash and review diffs on update.

## 6. Status (2026-12-07)

- **Phase 0** done. Skills installed per machine (`.agents/`, `.claude/`, `skills-lock.json` are gitignored here). Repo facts pinned in `AGENTS.md` (`CLAUDE.md` imports it).
- **Phase 1** done. Shared unit geometries, Look-tier `RoomEnvironment` IBL, ref-driven render loop via `setAnimationLoop`, exporter encodes frames straight from the canvas and throws instead of returning a fake blob.
- **Phase 2** done. Bone-rigged actor at Staging/Look with code-authored idle/walk clips, time-pure gait (`mixer.setTime`), Look-tier DOF (`previsPost.ts`), god-view `OrbitControls` + `TransformControls` drag that saves blocking.
- **Phase 3** done. `server/src/skills/motion/threejsKnowledge.ts` knowledge pack, gated on previs blocking or a 3D request (`motion-source-v5`); motion runtime serves vendored three at `/__vendor/three/`; approved previs seeds the plan; three.js compositions are checked for blank and non-deterministic frames.
- Pure previs math (`motion`, `camera`, `trajectory`) now lives in `server/src/domain/previs/` and is shared by client and server.
- Headless benchmark: 40 boxes, 1280×720, 30 frames → **~70 ms/frame** (`scripts/benchmark-threejs-motion.ts`).
- Checked in the running app: Look-tier lighting, shadows and DOF; articulated walk; god-view orbit; click-select + drag saves blocking. Fixed: a drop now moves the nearest mark by the drag distance (it used to write the playhead-interpolated position into the mark).
