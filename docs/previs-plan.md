# Previs plan: places first, shots second

**Status:** agreed by Claude and Codex. The owner approved starting Phases 0 and 1 on 2026-12-24. Background: [Claude's analysis](previs-analysis-claude.md), [Codex's original plan](world-first-previs.md). Where they differ, this document wins.

## What changes

Today a model describes each set as up to 40 simple shapes, never sees the result, and the exact camera path is dropped before the video model: only the move, direction, intensity and lock survive.

Instead, a model **builds each location once, in detail, and corrects it by looking at renders**. The director then explores that place, finds shots and sets the light. People stay simple stand-ins. A video model adds the photorealism, guided by a clip of the move.

Box blocking stays for fast early planning and for people.

## What we agree on

- **Test the hard part first.** Can our own pipeline build a detailed place from a script? Nothing else is worth building until that is answered.
- **A place belongs to its location Asset**, shared by every scene set there. Scenes and shots store only their own changes.
- **The generated source (code or description) is the original. The model file (GLB) is a copy made from it.** Zones can be rebuilt without touching the rest.
- **New geometry plus a shared kit.** The kit covers signs, glazing, shelf stock, cables, kerbs, trees and cars. The model creates the rest.
- **Generated code never runs in the app page.** It runs in a separate, limited process with no network, no credentials and only approved imports.
- **Every object gets an ID that we assign**, so locked edits and shot references survive a rebuild.
- **Aim for the lower picture in the reference, not the upper one.** We need correct layout, depth, readable signs, glass, grounded shadows and believable dusk. Film finish comes later.
- **No migration or legacy support.** Projects are throwaway before release.

## Phases

Each phase ends with a pass or fail. A fail stops the work and we rethink.

### 0. Fixed test shot

An original petrol station brief (not a copy of the reference), an eight-second tracking move that passes behind a pump, five scouting cameras and a script that renders them all. Include today's previs of the same brief as the "before" picture.

**Pass:** 192 frames at 24 fps, and any frame rendered alone matches the same frame in sequence.

### 1. Can a model build it?

A throwaway experiment outside the app. Build the forecourt and shop front in two ways, from the same brief and the same budget:

- **A.** Free three.js code plus the kit.
- **B.** A structured scene description with no arbitrary JavaScript. It has the same kit, plus adjustable basic shapes, extrusions, curves, transforms, repetition and composition, so it can also describe new geometry.

Both get the same loop: render the fixed views, compare them with the brief and reference images, fix the worst faults, keep the best round. The first pass is one attempt each. Repeat before relying on a close result, so that luck does not decide it. Choose on visual quality, repeatability, ease of editing and measured cost across all attempts. Then extend the winner to the opposite street. If the winner fails Phase 2, reconsider the other before committing.

**Pass:** the owner judges the moving shot comparable to the lower picture in the reference. Signs are readable, the shop is stocked, the reverse view holds up, nothing floats and the pump wipe is clean. No one repaired it by hand. Rounds, time and cost are recorded.

**First pass, 2026-12-24:** both approaches built the whole place, opposite street included, in four rounds and about 17 minutes each. Nobody repaired either by hand. Results and numbers: [experiments/previs-places](../experiments/previs-places/README.md). The owner chose approach B.

### 2. Can we store and reload it?

Bake the winner to GLB plus a manifest (IDs, bounds, light fixtures, bookmarks). Compare the original with the reloaded file. Rebuild one zone while an edit in another is locked. Export the tracking move as a clean clip.

**Pass:** geometry, IDs, signs, glass, repeated objects and lights survive, and the locked edit is untouched. Anything GLB cannot carry is rebuilt from the manifest or source, not dropped.

**Done, 2026-12-24, with approach B (owner's choice):** passed. The reloaded place matches, and Codex rebuilt the trees and background while an edited cinema sign stayed locked and byte-identical. The rebuild first doubled the frame time. Saving now merges repeated pieces, which brought it back to 31 to 35 ms, and a rebuild over a set budget is refused. Details: [experiments/previs-places](../experiments/previs-places/README.md).

### 3. Does it work for a second place?

A contrasting interior, such as a diner, from a new script brief.

**Pass:** same standard, with no location-specific work by a developer and no repair by hand. Code written by the model is fine. This is the point where we commit to building the feature.

**Built, 2026-12-24:** Codex built a 1962 diner interior in four rounds with no errors, no diner-specific code and no repair by hand. It saves, reloads, and one part was rebuilt with another locked. Waiting for the owner's verdict on the moving shot. Not tested: writing the detailed brief (positions, ids, cameras) from a script. Phase 4 should start with that. Details: [experiments/previs-places](../experiments/previs-places/README.md).

### 4. Bring it into the app

- Saved versions of a place on the location Asset, with zone rebuild and lock, and per-scene changes.
- Scouting in the Previs viewport: walk, fly, lens, height, frame guides and bookmarks. "Use as shot camera" writes to the existing camera path.
- Time of day and working light fixtures, stored with the scene's light rig.
- The camera may pass behind a named object on purpose, without triggering automatic reframing or wall hiding.

**Pass:** two scenes share one place, and changing one leaves the other alone. Saved cameras and light look the same after reopening.

**Passed, 2026-12-24:** a browser test stages two scenes in one place, sets one to night, and checks that the other's data is untouched and that the camera and light are the same after a reload. Not yet used by the owner on a real film.

**First part proven outside the app, 2026-12-24:** a real script and shot list, with empty location descriptions, became a checked plan with nine cameras and then a detailed street, without hints or repairs by hand. The saved street was 107 MB, over the 40 MB limit; compressed in the app it is 33 MB. Details: [experiments/previs-places](../experiments/previs-places/README.md).

**Proposed order in the app:**

1. Store a place on the location Asset: versions, zones, locks, compressed files. Several locations may share one place. **Done, 2026-12-24:** the street from the script saves in 42 s at 33 MB, shows as the location's picture, and opens in 1.5 s to look around and jump to its saved views. Locks and rebuilding one part come with step 3.
2. "Plan this place": script and shots to a checked plan, shown as boxes with stand-ins. The owner adjusts and approves before any detail is built. **Done, 2026-12-24:** three locations and nine shots became one checked plan in 290 s. Repairs send only what changes.
3. "Build detail": rounds with measured cost returned to the model, then rebuild or lock one part. **Done, 2026-12-24:** the plan became a detailed street in four rounds and 17.6 minutes, 35.6 MB and 2.42 million triangles. Rebuilding the road took 3.4 minutes and changed only the road.
4. Show the saved place in the Previs viewport, with scouting and "Use as shot camera". **Done, 2026-12-24:** a shot takes its camera and positions from the plan, and Previs and approved stills show the real place. Orbit, walk and fly, with lens, height, frame guide and saved views; a view can replace the shot's camera or become one key of its move. Plans made before this read lenses as full frame, so on a Super 35 film their shots are wider than asked until planned again.
5. Light and time of day per scene; cameras that pass behind objects on purpose; stand-ins that kneel, jump or have four legs. **Light done, 2026-12-24:** a staged shot is lit by its scene's light rig, so two scenes can use one place at different times of day. Dark moods are kept brighter than life so a shot can still be judged. A "day" rig starts from the light the place was built with, so a place built at night stays dark by day. **Stand-ins done, 2026-12-24:** people stand, crouch, kneel, sit, lie and jump, animals have four legs, and the planner can ask for each. A staged camera keeps its exact path behind objects, and nothing is hidden for it.

### 5. Hand the move to a video model

- Approving a shot captures start and end stills, a clean clip without people, and a clip with stand-ins.
- `ShotBundle` gains a motion reference clip. Each provider states whether it can use one, and the app says so when it cannot.
- For detailed places, the keyframe prompt keeps the buildings and signs. Today it tells the model to replace the shapes.

**Pass:** capture survives retries and edits made meanwhile. The request sent to a mock provider contains the right clip and stills. Later, when the owner runs real takes, they keep the path, the pump wipe and the layout better than today's stills do.

**Built, 2026-12-24:** approving a shot saves both clips behind the stills, in 4 to 7 seconds a shot on the detailed street. A browser test makes the save fail and changes the project meanwhile; the clip and the change both survive. Another sends the start frame, end frame and both clips to a mock ComfyUI and checks each input got its own file. Only ComfyUI can follow a clip, and only through a workflow that maps the new inputs (see the README). The Kling, Higgsfield and Veo requests are previews with no field for a video, and say so. **Open:** the owner's real takes.

**Only the owner starts video generation**, because it is expensive. Agents may connect a provider (Codex is approved) and test it with mock responses, but never make a real call. Phases 0 to 4 need no video model. When the owner chooses to try it, compare the Phase 0 clip with the detailed clip to see what the extra detail buys.

## Cut from the original plans

A hand-built town, a catalogue as the main method, a stock model library, licence tracking, migration, walking animated characters as a requirement, film-finish effects and speed targets as a gate. We still measure speed.

## Still open

| Question | Settled by |
| --- | --- |
| Free code or structured description | Phase 1, both ways on the same brief, confirmed by Phase 2 |
| GLB for everything, or rebuild some parts from source | Phase 2 comparison |
| How much detail the video model needs | Real takes, when the owner chooses to run them |

## Budget for Phase 1

The budget covers language model usage for building the 3D place, not video. One round means the model writes or fixes the scene, we render it on this machine, and the model looks at the pictures.

**Cap for the first pass: 8 rounds in total** (2 approaches × 1 attempt × 4 rounds). An attempt stops early when it passes or stops improving. Report the measured usage with the results. One attempt each cannot rule out luck, so the owner decides after this pass whether to pay for repeats.

## Who does what

| Who | Work |
| --- | --- |
| **Claude** | Writes specs and briefs, checks every result, keeps this plan current |
| **agy** | Implements from those specs: capture scripts, the shared kit, the scene-description reader, app code in Phases 4 and 5, wide code searches. Run it as described in `AGENTS.md` |
| **Codex** | Builds the 3D places in the render-and-fix loop, because it runs the model credited in the reference. Reviews app code it did not write |
| **Owner** | Judges the pictures at each phase and starts any real video generation |

Each piece of delegated work gets one reviewer, and never the one who made it.
