# Spec: save, reload and partly rebuild a place

Work only in `experiments/previs-places/`. Do not edit `kit.js`, `describe.js`, `shot.js`, `brief.md`, `KIT.md`, anything in `worlds/`, or any file outside this folder. Plain ES modules, no new dependencies. Read `capture.mjs`, `page.js` and `describe.js` first. In print mode run one simple command per call: no pipes, `&&` or `;`.

## Goal

Today a place is a JSON description (`worlds/b/round-4/world.json`) that is rebuilt from code every time. We need a saved place that reloads looking the same, and one zone must be replaceable without touching the others.

A **zone** is one top-level entry of `nodes`. The saved place is a folder:

```
<place>/source.json      the full description; every top-level node has a unique id
<place>/locks.json       {"locked": ["cinema"]}, zone ids sorted
<place>/manifest.json    everything the GLB files cannot carry
<place>/zones/<id>.glb   one file per zone, no lights inside
```

## Files

1. `host.mjs`: move the browser hosting out of `capture.mjs` (launch, request map with all other network blocked, console and page error collection, overall timeout). Both commands use it; do not copy it. `capture.mjs` must behave exactly as before for `--world` and `--previs`.
2. `placePage.js`: browser code for baking, loading and comparing. Export the shared environment, shadow setup and render functions from `page.js` as needed; do not duplicate them. Serve it and the zone files through the same request map (`/place/manifest.json`, `/place/zones/<id>.glb`).
3. `placeStore.mjs`: pure Node functions with no browser, so they can be tested: import, validate and apply a proposal, lock, unlock, hash.
4. `place.mjs`: the command line.
5. `placeStore.test.mjs`: `node --test` tests for item 3.
6. `capture.mjs` gains `--place <dir>`: loads the GLBs and manifest (never `source.json`) and supports `--stills --clip --check` as for worlds.

## Commands

`node experiments/previs-places/place.mjs <command> ...`, exit code 1 and one clear line on any failure.

- `import <world.json> <place>`: copy into `source.json`. Give a top-level node without an id one built from its component or type (`oilRack.1`), avoiding clashes. Fail if the place exists.
- `bake <place> [--zone <id>]...`: build the zones from `source.json` and write GLBs and manifest. With `--zone`, write only those GLB files and only their manifest entries. Leave every other file untouched, including its modification time. If another zone's source hash no longer matches its manifest entry, fail and name it. Write to a temporary file, then rename.
- `lock <place> <zone>` / `unlock <place> <zone>`.
- `apply <place> <proposal.json>`: replace one zone in `source.json`, then bake that zone. If baking fails, restore `source.json`.
- `check <place>`: compare the place built from `source.json` with the one loaded from the saved files. Write `<place>/check/report.json` and images.

### Proposal rules

`{"zone": "surroundings", "node": {...}, "materials": {...}, "components": {...}}`; the last two are optional. Reject with a specific message when:
- the zone is locked or unknown, or `node.id` differs from the zone id;
- a material or component name does not start with `<zone>.` or would replace one used by another zone. Existing shared entries can be used but never changed. On apply, remove that zone's old prefixed entries that are no longer used;
- an id that existed inside the zone is missing, or an id is used twice in the whole place (expand components and repeats the way `describe.js` does);
- there is any other top-level key, or the file is over 1 MB;
- after building, the zone's bounds extend more than 0.5 m beyond its old bounds on any side. This one needs the browser, so it belongs to the bake step of `apply`.

## Manifest

Stable key order and number rounding, no timestamps: baking twice must give byte-identical GLBs and manifest.

- `version: 1`, `seed`.
- `zones[]`: `id`, `file`, `sha256` of the GLB, `sourceHash` (the zone node plus every material and component it reaches), `bytes`, `triangles`, `meshes`, `instances`, world `bounds`, and `objects[]` with each id inside, its parent id, world matrix and world bounds.
- `lights[]`: `zone`, type, colour, intensity, distance, decay, angle, penumbra, width, height, castShadow, world matrix, and world target. **All** lights go here and none into the GLB. Rebuild them from here, in the original order.
- `materials[]`, per zone: only what GLB loses. Check `node_modules/three/examples/jsm/exporters/GLTFExporter.js` and `loaders/GLTFLoader.js` instead of assuming. Likely: texture anisotropy, filters, `envMapIntensity`, `depthWrite`, `alphaTest`, `side`. Match saved materials to loaded ones by a stable key kept in the material's `userData`, not by order or name.
- `bookmarks`: the scout cameras and the tracking move sampled at `TRACK_TIMES`, from `shot.js`.

Notes: `GLTFLoader` removes dots from names, so ids must come from `userData.id`. Keep `userData.noShadow`. Repeated objects must reload as `InstancedMesh`, with instance colours. If the exporter cannot carry something, put it in the manifest; never drop it silently. Fail the bake on any exporter warning you have not handled on purpose, and list the handled ones in a comment.

## `check`

In one page, build A from source and B from files, then compare:
- **Structure**, by zone: ids, parent ids, triangle, mesh and instance counts, world matrix and bounds of every id (tolerance 1 mm), number of textures by use (map, roughness, bump and so on), transparent mesh count, and lights with all their values.
- **Pictures**: all scout views and `TRACK_TIMES`. For each, the mean absolute channel difference (0 to 255) and the share of pixels where any channel differs by more than 16. Write `a-<view>.png`, `b-<view>.png` and an amplified `diff-<view>.png`.
- Pass: every structure check equal, mean at most 1.0 and share at most 0.5% in every view. **Do not loosen these limits.** If a view fails, find the cause; if it is a real limit of the format, report it and leave the check failing.
- Also report load time and total bytes.

Add `check <place> --break light|zone|id`: damage the loaded copy in memory (drop one light, one zone, one id). It must make the check fail; it proves the check works.

## Prove it

Use `experiments/previs-places/worlds/place` as the place, imported from `worlds/b/round-4/world.json`. Run and report the output of:
1. `import`, `bake`, `check`.
2. The three `--break` runs, each failing.
3. `bake` again: all hashes unchanged.
4. `node --test experiments/previs-places/placeStore.test.mjs`.
5. `node experiments/previs-places/capture.mjs --place experiments/previs-places/worlds/place --out experiments/previs-places/worlds/place/render --stills --check`.
6. `node experiments/previs-places/capture.mjs --world experiments/previs-places/worlds/b/round-4/world.json --out experiments/previs-places/worlds/place/source-render --stills --check`: still ok.

Leave the place unlocked and unedited. Report what you built, real command output, what GLB lost and how you restored it, and anything that does not pass.
