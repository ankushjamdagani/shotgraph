# Previs strategy: Claude's analysis and review of Codex's plan

Written independently of [world-first-previs.md](world-first-previs.md), then compared with it. Corrected after Codex's review. The agreed plan is [previs-plan.md](previs-plan.md).

## What the video shows

| Time | On screen | What it tells us |
| --- | --- | --- |
| 0–9 s | Finished shot above, 3D world below, similar camera move | The two shots share layout, parallax and occlusion. How one was made from the other is not confirmed. The finished shot has a walking man and a moving car. **The 3D world has neither.** |
| 9–15 s | Fly-over of a bank, petrol station, car park and shops, down to the forecourt | One continuous world with convincing coverage from many viewpoints, not a set built for one frame. |
| 15–20 s | Lens (17–35 mm), camera height, Camera/Handheld, time-of-day slider, aspect guides, bookmarks (Wide, God, Forecourt), Capture 4K | A location scout: the director walks a finished place and finds the shot. |
| 24–28 s | Wipe from the 3D frame to "Photorealistic Previs" | The photorealism (neon glow, blur, night sky, film look) appears in a separate pass, most likely a video or image model. The clip does not say which, or what it was given. |

Three details matter most.

1. **It is probably three.js, our own engine.** The project label reads `TEXAS_3JS_MASTER`. That is strong evidence, not proof.
2. **The 3D is not photoreal.** Cars are simple, trees are rough, materials are mostly flat colour and the sky stays grey at dusk. It looks rich because of *how many correct, specific things are in the right place*: shelf stock, door handles, ICE decal, price panels, hoses, power lines, kerbs, readable signs.
3. **The label credits a language model.** Public write-ups of similar work describe procedural geometry written as code, refined over many render, look and fix rounds, often with no imported models. We cannot confirm this clip was made that way.

## Why ours looks the way it does

The renderer is not the main problem. We ask for very little and have no way to express more.

| Cause | Evidence |
| --- | --- |
| The model can describe three basic shapes but cannot build new geometry | `previsLayoutSchema` allows 40 objects, each a `box`, `sphere` or `cylinder` with one colour, a kind and one of five materials |
| We ask for little | Every shot prompt in `previsBatch.ts` says "Keep only objects essential", and at the default Blocking level also "Keep the set sparse" |
| Detail is fixed in our code | `previsAppearance.ts` draws one generic car, building and road for every film |
| It never sees its work | One JSON response. Shot layouts get one retry when validation fails, shared sets get none. No render goes back to the model |
| Sets are rebuilt | A set belongs to a scene's Previs (or `places[locationId]` inside it), so two scenes in one diner get two diners |
| The light is generic | Flat sky colour, a studio-room reflection and three directional lights. Practicals are prompt text and light nothing |
| **The camera move is lost downstream** | `shotBundleSchema.images` has `startFrame`, `endFrame` and `references`, no video. The sampled path is dropped. Only the move, optional direction and intensity, and camera lock survive |

The last row matters as much as the first. A perfect world would still reach the video model as one or two stills, a sentence and at best a camera preset.

So yes, the strategy is wrong in one specific way: **we treat previs as a diagram of a shot. It should be a place that shots are found in.** Blocking boxes remain right for people and for fast early planning.

## Review of Codex's plan

**Right, and I would keep it:** a reusable location world, revisions pinned per scene, separating world from shot motion, stable instance IDs, an occluder the camera may pass behind, one sampler for viewport and export, a clean plate without performers, reproducible capture, and a visual gate judged in motion.

**Where I disagree:**

1. **It automates last what should be tested first.** The world is hand-built in Phase 3 and a model only places catalogue items in Phase 8. A hand-built petrol station proves that three.js can show a petrol station, which the video already shows. The open question is whether *our* pipeline can produce one for any script.
2. **A catalogue limits the result.** Placing catalogue IDs is our 40-box problem with nicer boxes. A lighthouse, a 1970s bank and a spaceship galley each need their own library. Code can describe any of them.
3. **It understates the evidence.** It says the clip does not establish its production method. Strictly true, but it omits `TEXAS_3JS_MASTER` and the model credit, which should shape the plan.
4. **Handoff comes too late.** Whether a video model follows our clip decides how much 3D detail is worth building. That belongs near the start, at Phase 7 it could invalidate six phases.
5. **Too much before the first picture.** Schema, revisions, adoption, licensing and migration come before any visual result. Projects are throwaway before release, so legacy support and migration should go.
6. **The lighting target is higher than the reference.** The reference's dusk is modest. The generated pass supplies glow, blur and film look. We need correct direction, colour and visible practicals, not final-quality light.

## Proposed approach: worlds written as code, baked to a model file

1. **Brief.** From the location Asset, every scene set there, its shots and reference images: a plan with dimensions, zones, a list of hero objects, signs and era.
2. **Build.** A model writes a three.js module per zone, using a small helper kit (bevelled box, sign with text, glazing, shelf stock, cables, trees, kerbs).
3. **Look and fix.** Render fixed views in headless Chromium, give the images back to the model with the brief and references, and fix the worst faults. Keep the best round, and stop at a set budget.
4. **Bake.** Export to GLB plus a manifest: named objects, bounds, walkable areas, light fixtures, bookmarks. The app loads only the baked file. Generated code never runs in the app page.
5. **Scout and shoot.** The existing camera and blocking tools work on top. People stay simple stand-ins.
6. **Hand off.** Send a clip of the move, plus a styled first frame, to a video model that accepts a reference video.

Baking gives Codex's import pipeline a role: code-built, bought and generated models all arrive as GLB.

## What is unproven

- Whether the engines we call reach this level, in how many rounds and at what cost.
- Whether a video model preserves our geometry and move. No video model is connected here yet.
- Whether a full world exports to GLB without losing material detail, and renders fast enough in software Chromium.
