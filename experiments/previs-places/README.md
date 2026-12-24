# Can a model build a detailed previs place?

Phases 0 and 1 of [docs/previs-plan.md](../../docs/previs-plan.md). Throwaway code, separate from the app.

- `sites/<name>/` one place's inputs: `brief.md`, and `site.json` with the cameras and required ids. `kit.js` shared parts, `describe.js` reads the description, `environment.js` sky, sun and exposure
- `capture.mjs` renders a world in an isolated browser: `node capture.mjs --world <file> --site <dir> --out <dir> --stills --clip --check`
- `build.sh <site> <n>` runs one build-and-render round with Codex; `rebuild.sh` rebuilds one zone
- `worlds/a` free three.js code, `worlds/b` structured JSON description, `worlds/today` the current app's previs of the same brief

## First pass, 2026-12-24 (one attempt each, 4 rounds)

| | A: free code | B: structured description | Today, Look level |
| --- | --- | --- | --- |
| Model time, all rounds | 16.6 min | 16.8 min | one call |
| New tokens (cached input extra) | 183k (3.5M cached) | 194k (5.7M cached) | 9k |
| Triangles / draw calls | 2.0M / 1,018 | 1.1M / 1,477 | 5k / 149 |
| Frame time, 1280×720, M2 Pro | 34 ms | 31 ms | 2 ms |
| Named objects | 20 | 32 | 40 |
| Missing or duplicate IDs, errors | 0 | 0 | 2 missing |
| Same frame out of order | identical | identical | identical |

What we learned:

- Most of the quality arrived in round 1. Later rounds fixed real faults that the model found in its own pictures (black marquee, trees blocking a view, red shadows), and some fixes caused new faults that the next round caught.
- Nobody edited either world by hand. Before round 1, Claude fixed two shared problems: kit colours were too dark and the shared light was too dim.
- A looks slightly richer. B is data, so it needs no isolated process to run, and named more objects. With one attempt each, the quality gap could be luck.
- A petrol station is mostly boxes. It does not show how B copes with organic or unusual shapes.
- Weak in both: trees, flat material finish, frame time (24 real lights).

## Save, reload and rebuild one part, 2026-12-24 (approach B)

`place.mjs` keeps a place as `source.json`, one GLB per zone, and `manifest.json` for what GLB cannot carry. Specs: `specs/place.md`, `specs/place-fixes.md`. `rebuild.sh` asks Codex for a new version of one zone; `place.mjs apply` checks it and bakes it.

- **Reload matches.** Structure is equal, and across 11 views at most 0.34% of pixels differ noticeably (limit 0.5%). Baking twice gives identical files.
- **GLB does not carry** area lights, light falloff, texture sharpness settings and some material flags. The manifest does. The exporter also adds a metalness texture that was not there; loading removes it.
- **Locks hold.** With an edited cinema sign locked, Codex rebuilt `surroundings` in 140 s (43k new tokens). Only that GLB, its manifest entries and the source changed. Proposals that touched a locked zone or a shared material, reused an id, left the bounds or used an unknown type were refused and changed nothing.
- **Cost, before merging.** The rebuild took the place from 1,477 to 8,234 draw calls, 31 to 61 ms a frame and 20 to 35 MB, nearly all from 12 trees made of separate leaf pieces.
- **Not proven:** the no-shadow flag, because nothing in this place uses it. Recovery after a crash in mid-write is detection only (checksum mismatch), not repair.

## Merging and the cost budget, 2026-12-24

Saving now merges pieces that share a material and stores repeated assemblies once (`mergeZone.js`; specs `specs/merge.md`, `merge-2.md`, `merge-fixes.md`). Objects with an id are never merged into each other, so they stay editable. `check` compares the saved files with the unmerged source.

| Same place, rebuilt trees | Before | After |
| --- | --- | --- |
| Draw calls in the opening frame | 8,234 | 895 |
| Frame time, 1280×720, M2 Pro | 61 ms | 31 to 35 ms |
| Saved size | 35 MB | 32 MB |

- `apply` refuses a rebuild that takes the whole place over 1,500 meshes, 2.5M triangles, 40 MB or 32 lights, and says by how much. `rebuild.sh` tells the model what its zone has left. The limits are a first guess, set from one place.
- The rest of the frame time was there before the trees changed. The 24 lights are the likely cause; not measured.
- Merging single leaves first doubled the size to 75 MB: they are stretched and then rotated, which a GLB instance cannot hold. Repeating the whole tree solved it.

## A second place: Lark Diner, 2026-12-24

A 1962 diner interior at sunrise, from `sites/diner/brief.md`. Same limit: four rounds. No code for diners, no parts added to the kit, no repair by hand. Codex set the sky, sun and exposure itself.

| | Petrol station (B) | Diner |
| --- | --- | --- |
| Model time, 4 rounds | 16.8 min | 19.5 min |
| New tokens | 194k | 162k |
| Errors, missing or duplicate ids | 0 | 0 |
| After saving: meshes, triangles, size | 523, 1.4M, 32 MB (trees rebuilt) | 922, 1.7M, 28 MB (table rebuilt) |
| Frame time, 1280×720, M2 Pro | 31 to 35 ms | 18 to 19 ms |
| Real lights | 24 | 14 |

- **Round things work** without kit parts: stools, urns, cups, jukebox, lamps, made with lathe, extrude and tube.
- **It judges its own pictures.** Without hints it found the faint sun, the blocky sign letters and the missing hills, and fixed them.
- **Save, reload, lock and rebuild work.** With an edited menu locked, Codex rebuilt the last table in 152 s (45k new tokens); only that GLB and the source changed.
- **What the second place found in our tools:** cameras, ids and light were fixed for the petrol station (now data), sun shadows could be cut off, and `check` measured tilted objects too large (now measured from the vertices).
- **Weak:** soft, thin things such as the napkin still look modelled; pines are simple; the sun bars are milder than the brief asked for; the look is illustrated, not photographic.
- **Limits of this result:** two places, one attempt each, both written as careful briefs with fixed positions. The app would have to write such a brief from a script, which is not tested.

## From a script to a place: Bellseed Close, 2026-12-24

Can the app's own data replace the hand-written brief? Input: a project made in the app, with three scenes, nine shots and three locations without descriptions. `plan.mjs input` extracts it, `plan.sh` has Codex write `plan.json` (objects, cameras, performers' marks) and returns the checker's problems until none are left, `plan.mjs site` turns the plan into a brief and cameras, and `build.sh` builds as before.

| Step | Time | New tokens | Result |
| --- | --- | --- | --- |
| Plan, 3 attempts | 5.2 min | 28k | 9 problems, then 1, then 0; 39 objects, 9 cameras |
| Build, 4 rounds | 15.6 min | 160k | 0 errors, 0 missing ids. Round 1 was cut off by a usage limit after the file was written; its time is approximate |
| Saved | 12 s | | 1,301 meshes, 2.3M triangles, **107 MB, over the 40 MB limit**; loads in 3.0 s, 9 ms per frame, matches its source |

- **It works without hints.** Three separate locations became one street, with the wall at one end and the fence at the other. All nine cameras give usable frames.
- **`plan.mjs boxes`** draws the plan as plain boxes with stand-ins, without a model: a check of every camera before paying for detail.
- **Size.** The model was told the limit but cannot measure it, and `import` and `bake` only report it. 87 MB is uncompressed positions, normals and texture coordinates; gzip alone gives 35 MB. Next: compress saved zones, and return measured cost to the model each round.
- **The plan cannot describe poses.** Stand-ins are upright capsules: no kneeling, no four-legged animal, no jump.
- **The checker works on boxes.** It cannot see whether a frame is good, only that the performer is in it, at the right size, moving the right way and not hidden.
- **Limits of this result:** one script, one attempt.
