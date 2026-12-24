# Spec: make the tools work for any place

The tools still assume the petrol station: cameras in `shot.js`, `REQUIRED_IDS` and the dusk light in `page.js`. Make all three data. Nothing in the code may mention a particular place, and nothing may be added for diners. Do not edit `kit.js`, `sites/`, `*.md`, or `worlds/` by hand. No backward-compatible code paths.

## 1. Site files

`sites/<name>/site.json`: `name`, `ids` (required ids), `scouts`, `track` (camera keys with `t`, `position`, `target`, `mm`), `trackTimes`, `large` (picture names, not used by the code).

- `shot.js` keeps the constants and `fovFor`, and gets `makeShot(site)` returning `{ scouts, trackTimes, trackCamera(t) }`. `trackCamera` holds before the first and after the last key, and uses `p * p * (3 - 2 * p)` between two neighbouring keys for position, target and mm. Validate the site with clear messages.
- `capture.mjs --world <file> --site <dir>`: `--site` is required with `--world` and `--previs`.
- `place.mjs import <world.json> <place> --site <dir>` copies `site.json` and `brief.md` into the place. All commands on a place, and `capture.mjs --place`, read the place's own `site.json`. A partial bake fails if `site.json` changed since the manifest was made (store its hash).
- Remove `REQUIRED_IDS`; use the site's ids.

## 2. Environment

The world JSON gets an optional top-level `environment`, validated in one place and used by both the source build and the saved place:

```json
{ "sky": [[0, "#26344f"], [0.5, "#b0846f"], [1, "#2b2d33"]],
  "skyLight": 1.0,
  "ambient": { "sky": "#9aa8cc", "ground": "#5a4c44", "intensity": 1.7 },
  "sun": { "color": "#9fb0d8", "intensity": 0.35, "from": [-27.5, 30, 17.5], "center": [7.5, 0, -2.5], "size": 90 },
  "fog": { "color": "#6d6a74", "near": 60, "far": 220 },
  "exposure": 1.35 }
```

- The values above are today's, except that `sky` must keep all five of today's stops. They are the default for missing keys. `from` is the direction towards the sun, measured from `center`; `size` is the width of the square area that gets sun shadows. The shadow camera's near and far follow from both, and it must hold everything within `size` around `center`. Light bleeding and stripes on flat walls must not appear with `size` 20; scale `normalBias` with the size of one shadow pixel.
- Limits: 2 to 8 sky stops, rising from 0 to 1; colours valid; `skyLight` 0 to 3; ambient 0 to 5; sun 0 to 12; exposure 0.2 to 4; `size` 5 to 200; fog near < far. Unknown keys fail with their path.
- `describe.js` accepts and ignores the key; the page applies it. The manifest stores it; a saved place loads it from there, never from `source.json`. A partial bake or `apply` fails if it changed, since it affects every zone.
- `place.mjs environment <place> <file.json>` validates it and does a full bake.

## 3. `collectMetrics`

Rename nothing in the report. `boundsBelowGround` stays.

## Tests

`shot.test.mjs`: petrol's `trackCamera` equals `x = 1.7 + 12.8 * p * p * (3 - 2 * p)`, `p = clamp((t - 0.5) / 7.2)` at 50 times to 1e-9; three keys; bad sites. In `placeStore.test.mjs`: environment defaults, limits, unknown keys, changed environment or site in a partial bake.

## Prove it

1. All test files.
2. `capture.mjs --world experiments/previs-places/worlds/b/round-4/world.json --site experiments/previs-places/sites/petrol --out experiments/previs-places/worlds/b/check-sites --stills --check`. The pictures must equal those in `worlds/b/round-4/` byte for byte; compare with `place.mjs same <dirA> <dirB>`, a small new command that compares the PNG files of two folders and prints the ones that differ. If shadow changes make that impossible, stop and say so.
3. Import `worlds/b/round-4/world.json` to `worlds/place-test` with `--site`, `bake` twice (equal hashes), `check`, and `--break light`.

Finish all edits before the last run of these commands, and report output only from after the last edit.
