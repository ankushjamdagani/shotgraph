# World-first previs implementation plan

**Status** Proposed · **First release target** A director can scout, relight, shoot and reopen a detailed petrol station at dusk, then use the approved move to guide generation.

Build one location by hand first. Prove that the interactive viewport and exported footage hold up during a moving shot. Then automate the decisions that made that location work. Retain the fast proxy workflow for early planning and existing projects.

## What counts as matching the reference?

The source is the supplied 28-second vertical tracking-shot demonstration. Review its lower panel and interactive viewport for the 3D target. The upper panel is a separate aspiration for finished footage. The clip does not establish its production method, hardware, native render resolution or generation model. The two pump crossings occur at different times.

| Reference time | Evidence | Test in our product |
| --- | --- | --- |
| 00:00–00:02.5 | Glass, stocked shelves, freezer, pumps and a distant marquee are visible together | Pause the opening frame. Check foreground bevels, reflections, readable signs, ground contact and depth separation. |
| 00:02.9–00:04.4 | A nearby pump sweeps across the lens while the theatre drifts slowly | Play at full speed and step through the wipe. The camera passes beside solid geometry, the view closes briefly, then reopens without a steering correction. |
| 00:05–00:08 | The canopy gives way to a street with cars, signals and storefronts | Inspect the end and reverse angles for empty edges, floating props, repeated facades and missing backs. |
| 00:10–00:15 | A wide exploration leads to a street-level composition | Scout from above, cross the street and return to the saved forecourt camera in the same loaded set. |
| 00:16–00:18 | A fixed view changes from daylight to evening | Match the visible 35 mm and 1.53 m settings. Watch cool canopy lights and warm street sources become dominant without moving geometry. |
| 00:20–00:25 | The operator previews framing and plays a clean move | Compare 16:9 and 21:9 guides. Export a clean plate with the selected framing and no editor overlays. |

Use an original town, signage, props and choreography. Keep the supplied clip outside the repository. For comparison, view the active picture at matched size without the social-video black bars. Inspect our full-resolution frames separately.

## Delivery sequence

| Phase | Deliverable | Decision before proceeding |
| --- | --- | --- |
| 0 | Baseline and repeatable shot | Can we detect visual, timing and performance regressions? |
| 1 | Versioned location and scene overrides | Can two scenes safely share a set? |
| 2 | Asset import and shared renderer | Can one dressed module survive capture, reload and Save As? |
| 3 | Hand-built petrol station and street | Does it hold up from five viewpoints in neutral light? |
| 4 | Day, dusk and night | Does lighting explain the location and direct attention? |
| 5 | Scouting and tracking | Does the empty moving shot match the lower panel's quality? |
| 6 | Performance and approval | Can we reproduce the move with and without performers? |
| 7 | Generation handoff | Does a downstream take preserve the approved world and move? |
| 8 | Assisted world building | Can we repeat the process on a second location? |

**First visual milestone** is Phase 5. **Production release** requires Phases 6–7. Phase 8 scales authoring. Do not make generated assets, a new engine, Blender or a 4K pipeline prerequisites for the first milestone.

## Data ownership and editing rules

Extend the [existing Location asset model](../server/src/domain/assets.ts) and [one Previs per Scene design](flow-redesign.md). The following fields are proposed. Keep binary data out of project JSON.

| Owner | Stores | Editing behaviour |
| --- | --- | --- |
| Environment Asset | Location identity, reference images, current published world revision | Reuse the script's locationId. Publishing offers an update to linked scenes. |
| Immutable world revision | Metre-scale coordinates, stable instance IDs, model revisions, transforms, parent groups, anchors, fixture definitions, collision proxies, scout bookmarks and dressing seed | Edit a draft. Publish a new revision or fork the location. Retain referenced revisions. |
| Scene and selected Previs | Scene setting, weather and practicals, pinned world revision, local prop changes, existing light rig, time and shared marks | Show which changes apply only to this scene. Never write lighting back to the shared model on slider movement. |
| Shot plan and PrevisShot | Subjects, action, duration, moving stand-ins, camera path, lens, focus and planned occlusions | Reference shared instance IDs. A camera edit must not regenerate the street. |
| Approved rehearsal | Resolved revision IDs, overrides, rig, camera, blocking, timing, renderer version, capture profile and output references | Keep old media readable. An explicit reapproval creates a new snapshot. |

Resolve **published world → pinned scene overrides → shot motion → camera at time t**. Keep decorative meshes outside the 40-object blocking schema. Feed only relevant named anchors, bounds and collision shapes into planning. A pump may contain hundreds of parts while exposing one selectable instance, a blocking volume and a nozzle attachment.

Use the existing Three.js metre scale, Y up, and the existing camera conventions. Document import-axis conversions with a labelled calibration model. Reject missing parents, cyclic groups, nonfinite transforms and invalid references. Store a stable order for resolved data so loading assets in a different order cannot invalidate an approval.

## Phase 0 — Freeze the benchmark

- [ ] Create a small, redistributable fixture, a shot manifest and a capture command. Record the commit, browser, GPU or software renderer, viewport, pixel ratio, lens, film gate, camera transforms, lighting, seed and asset versions with each run.
- [ ] Block an eight-second lateral move at 24 fps. Start beside the shop, pass the pump, finish facing the street. Save camera samples and named frames at 0, 2, 3.5, 4.5, 6 and 191/24 seconds. Capture the exact 8-second endpoint separately for the end still.
- [ ] Record today's Blocking, Staging and Look results. Measure cold load, warm frame times, draw calls, triangles, estimated texture memory and elapsed headless export time. Keep local review media outside Git. Commit the small fixture, manifest and approved test thumbnails where permitted.
- [ ] Establish the existing check, lint and test baseline in a clean checkout. Record known failures separately. Preserve unrelated work in progress.

**Exit** Two runs produce identical camera samples and 192 output frames each. Random seeks match sequential playback on the same renderer. Save the baseline even if the images are visibly inadequate.

## Phase 1 — Persist a reusable world

- [ ] Extend [asset schemas](../server/src/domain/assets.ts), [project and rehearsal records](../server/src/services/projectService.ts) and [asset routes](../server/src/routes/assetRoutes.ts). Add optional world bindings, revision validation and optimistic concurrency for draft edits. Resolve the location from the bound script scene.
- [ ] Add a shared resolver used by [layout planning](../server/src/services/previsBatch.ts), [rehearsal context](../server/src/services/rehearsalContext.ts) and rendering. Keep existing scene marks and shot blocking functional. Map proxies to world instances explicitly to prevent double rendering.
- [ ] Provide **Use location**, **Edit shared set**, **Override for scene**, **Publish** and **Adopt revision** in the existing workflow. Show affected scenes and missing anchors before adoption. Preserve the old pin on conflict.
- [ ] Include resolved dependencies in approval comparison. A new unadopted revision leaves shots current. Adoption or relighting affects that scene. A camera edit affects only its shot. Exclude editor selection, cache state and bookmarks from comparison.
- [ ] Test old projects without bindings, variants, undo, save points, Save As, reopen, deletion protection and missing assets. Seed HUD defaults from the shared server functions. Wait through autosave before checking stored values.

**Exit** Two scenes share revision A. Move a car in one scene and adopt B there. The second scene and both old captures remain unchanged. A legacy project opens without a dirty draft or forced migration.

## Phase 2 — Import real assets and render them consistently

- [ ] Start with self-contained GLB files. Record source, creator, licence, attribution, redistribution rights, content digest, dimensions, pivot, bounds, sockets and quality variants. Keep restricted assets out of distributable fixtures. Copy allowed dependencies into project-managed storage.
- [ ] Validate sizes, decoded texture dimensions, geometry counts and extension support before activation. Reject external URLs and paths outside the project. Generate thumbnails and a lightweight collision proxy. Flag scale, reversed normals, missing UVs and misplaced ground pivots.
- [ ] Build one asynchronous scene preparation path shared by [viewport](../client/src/components/canvas/graph/PrevisViewport3D.tsx), [scene setup](../client/src/utils/three/cameraSpline.ts) and [approval stills](../client/src/utils/three/previsFrames.ts). Preload dependencies before frame zero. Cancel obsolete loads and prevent late results from replacing a new scene.
- [ ] Share geometry and textures, instance repeated static props and isolate editable materials. Reference-count cached resources. Release textures, geometries, materials, render targets and renderers on teardown. Add compressed textures and lower-detail models where measured budgets require them.
- [ ] Keep Blocking as proxies, Staging as simplified models and Look as dressed assets. Use a separate export quality profile with the same transforms and lighting. Show a labelled fallback when a model fails. Block high-quality approval until required assets resolve.

**Exit** Import a pump, glass storefront and repeated cans. Compare pivots, bounds, materials and colour in preview and captures. Switch scenes 20 times with stable resource counts after warm-up. Test corrupt, missing and oversized files, interrupted loads and offline reopen.

## Phase 3 — Art-direct the benchmark location

Build from the camera outward. Use a small placement editor with snapping, duplicate, group, hide, lock, undo and saved transforms. Hand-place hero assets before procedural dressing.

| Zone | Required work | Review angle |
| --- | --- | --- |
| Shop frontage | Door depth, glass, decals, stocked shelves, freezer, handles and threshold | Close oblique along the glass |
| Forecourt | Pump housings, meters, hose loops, island kerbs, canopy thickness, columns and tube fixtures | Lateral tracking path |
| Street | Asphalt roughness variation, painted lines, drains, sidewalks, signals and parked period vehicles | End of move |
| Opposite block | Original theatre marquee, recessed doors, varied shop windows, awnings and rooftop silhouettes | Across-street medium |
| Surroundings | Connected side streets, trees, roof backs, distant facades and sky | Elevated wide and reverse |

- [ ] Check physical scale with a human stand-in and a vehicle. Review door clearance, tyre contact, column spacing, walkable paths and camera clearance.
- [ ] Spend geometry and texture resolution on close silhouettes and readable surfaces. Use repeatable modules at middle distance and simpler distant buildings. Vary wear and placement with a saved seed. Check texture scale, seams, shimmer and repetition in motion.
- [ ] Save at least five cameras. Include a reverse view that exposes anything built solely for the opening composition.

**Exit** Review the ungraded daylight contact sheet and full move. Fix missing depth, blank surfaces, floating props and visible set edges before lighting polish.

## Phase 4 — Light the location

- [ ] Extend the [lighting rig](../server/src/domain/lightingRig.ts) and [render configuration](../client/src/utils/three/previsRenderConfigFor.ts). Keep time of day on the scene's Previs, seeded from script intent. Separate an explicit artist override from the default. Sample changes from saved values and shot time.
- [ ] Replace the generic outdoor background and room reflection with a matching sky, directional sun and environment reflections. Use consistent colour spaces, physically based materials and the project's show transform across preview and export.
- [ ] Bind fixture IDs to emissive surfaces and nearby illumination. Start with fluorescent canopy spill, warm marquee light, street lamps and cool sky fill. Limit shadow-casting lights. Bake static contributions where appropriate and version them with the lighting preset.
- [ ] Add day, dusk and night presets plus a continuous slider. Keep exposure controllable. Compare neutral, lit and graded frames before adding subtle bloom, contact shadows, local reflections or atmosphere. Check focus transitions with [existing depth of field](../client/src/utils/three/previsPost.ts).

**Exit** Save the same five cameras at three times of day. Signs retain letter detail, tubes light the surfaces below them, vehicles remain grounded and reflected light agrees with the sky. Scrubbing and reopening reproduce the same lighting. No exposure pumping or shadow popping during the move.

## Phase 5 — Scout and direct the tracking shot

- [ ] Add a scout mode in the existing Previs viewport with fly, walk, orbit, height adjustment, focal length, aspect guides and return-to-bookmark. Scouting is transient until **Save viewpoint** or **Use as shot camera**. Preview crops without changing the project aspect ratio.
- [ ] Save the camera's transform, film gate, focal length, focus distance and frame guide. Support 24, 35, 50 and 85 mm checks, explicit focus keys and independently timed position and aim. Bake recorded paths into editable keys. Use time-sampled seeded handheld offsets.
- [ ] Extend [camera scoring](../server/src/domain/previs/camera.ts) and [trajectory sampling](../server/src/domain/previs/trajectory.ts). Distinguish the camera colliding with solid geometry from an object crossing the sightline. Permit a named occluder over a bounded interval. Keep collision checks and visibility warnings elsewhere. Preserve the existing wall cutaway behaviour for legacy layouts.
- [ ] Prevent an intentional wipe from triggering automatic reframing, a wall disappearance or a focus jump. Show occlusion intervals on the scrubber. Keep the authored path fixed when performers are hidden.

| Proposed shot time | Direction | Check |
| --- | --- | --- |
| 0–1 s | Hold beside the shop | Foreground detail establishes scale |
| 1–3 s | Accelerate laterally along the canopy | Distant marquee drifts more slowly than the columns |
| 3–4.25 s | Pass behind the near pump | Brief full wipe allowed only here, with no mesh intersection |
| 4.25–6 s | Reveal the walkway | Subject mark returns to the intended region |
| 6–8 s | Ease towards the street | Clear final silhouette and a settled end frame |

**Exit** Play the empty plate, random-seek it and export it. Review the full-speed move beside the lower reference. It must pass the visual gate below before work on automated assembly. If it fails, identify the first weak layer using neutral, lit and final passes and return to Phases 2–5.

## Phase 6 — Add performance and reliable approval

- [ ] Add one rigged walker with idle, start, walk and stop clips. Sample poses using absolute time and distance travelled. Match stride to marks and avoid applying root motion twice. Add one moving vehicle with wheels driven by distance.
- [ ] Provide environment-only, performers and final-look views. Define which dynamic objects remain in the plate. Hide excluded objects' shadows and reflections too. Keep the same camera, focus and lighting across passes.
- [ ] Extend [approval orchestration](../client/src/services/rehearsalApproval.ts) and [rehearsal state](../server/src/services/shotRehearsalState.ts). The current flow approves before uploading stills. Track capture pending, ready and failed separately. Preflight dependencies, bind uploads to the exact rehearsal revision, reject late mismatches and retry without creating a second Shot.
- [ ] Preserve the last complete capture until its replacement succeeds. Keep incomplete media out of generation. Display missing dependencies and retry actions. Exercise approval during a concurrent edit and network interruption.
- [ ] Use the same sampler for interactive playback, capture and frame-by-frame WebGL export. Retain vanilla Three.js. Verify software Chromium separately from hardware playback. Avoid wall-clock deltas and frame-history-dependent effects.

**Exit** The walker disappears behind the pump and reappears on the same path without sliding or snapping. Plate and performance passes align at static landmarks. Approve, close, reopen, seek out of order and reproduce the shot. Failed capture retries restore a usable approval.

## Phase 7 — Preserve direction through generation

- [ ] Package the approved beauty clip, clean plate, start and end stills, reveal frames, camera samples, timing and lighting metadata under one rehearsal ID. Generate depth and object masks on demand. Specify depth units, near/far conventions, stable mask IDs, frame times and crop.
- [ ] Update [keyframe instructions](../server/src/services/storyboardFramePrompt.ts) and [frame generation](../server/src/services/frameGeneration.ts). Retain replacement guidance for proxies. For dressed captures, preserve architecture, signage placement, materials, light direction and occlusion order. Include approved subject references.
- [ ] Build a provider capability table from supported request fields. Show the actual submitted media and omitted controls. Fall back to supported keyframes when a provider cannot consume clips or auxiliary passes. Never imply an unsupported control was used.
- [ ] Compare proxy-guided and world-guided takes with the same action, model version, duration, aspect ratio and seed where supported. Record several paired attempts, cost, retries and observed drift. Use mocked providers in CI. Keep paid trials separate from automated tests.

**Exit** Inspect the opening, wipe, reveal and end, plus uninterrupted playback. Record building changes, subject drift, missing objects, reveal timing and camera direction per take. Require a reviewed take preserving the intended move before declaring that provider ready. Report renderer and provider results independently.

## Phase 8 — Scale beyond one handcrafted set

- [ ] Extract modules, placement rules, snap points and material variants from the approved location. Add searchable inventory with dimensions, era, style, licence and availability.
- [ ] Generate a location brief from script scenes, recurring actions, references and required camera access. Let the director approve a palette, layout and hero assets before dressing.
- [ ] Have the planner propose a validated placement list using catalogue IDs and a seed. Preview a diff, preserve locked edits and regenerate selected zones only. Report missing assets explicitly. Validate intersections, door clearance, actor paths and camera access before publishing.
- [ ] Build a second, contrasting location such as a diner interior. Reuse it in two scenes with different lighting and blocking. Compare time to first usable shot, manual fixes and visual scores against the handcrafted baseline.
- [ ] Consider generated hero models, scanned backgrounds or offline rendering only against documented failures. Apply the same import, licensing, camera and reproducibility checks.

**Exit** A new scene can reuse either location without regenerating geometry. Changing a lens or adding a shot produces zero changes to the published world. The second set meets the same review standard without petrol-station-specific code.

## Release gates and evidence

### Visual review

At Phases 3, 4, 5, 6 and 8, save a contact sheet, uninterrupted clip, capture manifest and annotated defects. Review at playback speed first, then frame-step. Score applicable rows from 0 to 3. **0** means missing, **1** visibly distracting, **2** credible with minor defects, **3** comparable to the reference at matched viewing size. Record timestamped reasons for each score.

| Criterion | Evidence for a 3 |
| --- | --- |
| Art direction | Coherent era, readable original graphics, functional props and visible lived-in detail |
| Depth and coverage | Strong foreground, middle and distant silhouettes, convincing reverse and elevated views |
| Materials and contact | Distinct glass, paint, metal and asphalt, correct scale, grounded objects |
| Lighting | Motivated colour separation, legible shadows and controlled highlights at dusk |
| Camera and reveal | Smooth independent motion, clear parallax, brief intentional wipe and precise recovery |
| Temporal stability | No distracting shimmer, texture loading, shadow jumps, clipping or detail swaps |

**Proposed Phase 5 gate** At least 16/18, no row below 2, and a 3 for depth, lighting and camera. Any geometry penetration, missing hero asset, wrong frame count or camera discontinuity blocks sign-off regardless of score. Record the director's judgement alongside the numbers. A passing automated test alone cannot establish visual parity.

### Engineering budgets

Treat these as initial targets to calibrate in Phase 0. Record the test machine and browser. Document any revision to a target and the measured trade-off.

| Check | Initial target |
| --- | --- |
| Interactive Look, 1280 × 720, pixel ratio 1 | Warm p95 frame time at most 33 ms on the designated hardware machine over three loops |
| Local load | First complete Look frame within 5 seconds from a cold application cache on that machine |
| Headless export | 192 frames at 1920 × 1080, 24 fps, no missing assets or blank frames. Establish a separate elapsed-time budget from the Phase 2 software-rendered fixture. |
| Repeatability | Identical sampled transforms and frame IDs. Compare same-backend images using calibrated tolerances. Review cross-backend differences separately. |
| Resource lifecycle | After 20 load/unload cycles, no accumulating scene-owned textures, meshes, listeners or render targets |

When over budget, profile first. Reduce distant detail, instance repetitions, compress textures and limit shadow work before compromising hero surfaces. Keep export settings explicit. Never silently substitute proxies in approved footage.

### Verification and handoff per phase

1. Run focused schema, resolver, camera or rendering tests for the changed code. Extend [previs handoff](../e2e/previs-handoff.spec.ts) and [project history and Save As](../e2e/project-history-save-as.spec.ts) where relevant. Add a dedicated world fixture using worker-local ports and mock services.
2. Run the affected browser specs serially by command during implementation. At phase completion run `npm run check`, `npm run lint`, `npm test` and the affected browser specs. The full Playwright run comes once, before merging to main. Compare its JSON report using `node scripts/e2e-diff.mjs <report>`. Keep logs in scratch storage.
3. Review the evidence on the selected hardware and headless path. Record the commit, fixture revision, scores, performance, regressions, unresolved visual gaps and the next decision. Refresh Graphify after structural changes. Commit each verified phase separately.
4. Keep world support opt-in until the production gates pass. A project without a world uses the existing path. On a failed adoption, restore the prior pin and retain its captures. Do not delete history-referenced models during cleanup.

**First implementation task** Create the Phase 0 fixture and capture harness using today's renderer. Keep its camera path fixed through the asset and lighting phases so each comparison isolates what improved.
