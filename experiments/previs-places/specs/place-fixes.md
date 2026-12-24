# Spec: fixes to save, reload and rebuild

A review found the problems below. Fix them in `placeStore.mjs`, `place.mjs`, `placePage.js`, `placeStore.test.mjs` and, where named, `page.js`. The limits and rules of `specs/place.md` still hold. Do not edit `kit.js`, `describe.js`, `shot.js` or existing folders in `worlds/`. `worlds/place` holds a real edit and a lock: only run `check` on it.

1. **Ids.** One function `assertZoneId` used at import and at every source read: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, no `..`, not ending in a dot, not `__proto__`, `constructor` or `prototype`; ids that differ only in case are duplicates. Before any write, check that the target is directly inside `zones/`. Use `Object.create(null)` or `Map` for dictionaries keyed by input, including in `stableStringify`.
2. **Generated ids** at import avoid every id in the place, nested ones included, and the place is checked for duplicates afterwards.
3. **Nothing on disk changes until everything is baked and valid.** `apply` bakes from the proposed document in memory. Then write all temporary files, then rename GLBs, `manifest.json` and `source.json` in that order. If any step throws, put the previous files back. Loading a place compares every GLB's sha256 with the manifest and fails with the zone's name on a mismatch, so an interrupted write is noticed, not shown.
4. **Partial bake** requires the same zone ids in the same order as the manifest and the same seed; otherwise it fails. It replaces only the chosen zones' entries (zones, lights, materials) and keeps everything else, bookmarks included.
5. The zone ids returned by the browser must equal the requested ones, once each, before anything is written.
6. **Expansion limit.** Repeat counts must be finite whole numbers of at least 0. Count nodes against the same 200,000 limit as `describe.js` while expanding, before allocating.
7. **A zone that is itself a light** must not reach the GLB, and must not make the next zone get skipped. Iterate over a copy of the children. After stripping, fail if any light remains in what is exported.
8. **Shadows.** The page allows four shadow lights for the whole place. A partial bake must fail, naming the zone, if it would change the shadow setting of a light in another zone.
9. **Bounds.** `apply` fails when old or new bounds are missing or not finite.
10. **Light colours** are stored as linear RGB numbers and compared with a tolerance of 1e-5.
11. **Unsupported material features.** Bake fails, naming the material, if it uses a property that is neither carried by GLB nor saved in the manifest (`alphaMap`, `flatShading`, `lightMap`, `aoMap`, `displacementMap`, `onBeforeCompile`, `wireframe` and similar; check the exporter). Loading fails if a saved material key or texture cannot be found.
12. **`check` must not hide problems.** Do not fill in a missing root id. Report duplicate ids in either tree. Collect lights from the whole loaded tree, so one inside a GLB is reported. Compare each instanced mesh's transforms and colours (tolerance 1e-4), and `noShadow` for every mesh.
13. **`--break`** must damage exactly one thing or fail with a clear message. Add `--break color` (change one instance colour) and `--break shadow` (drop one `noShadow`).
14. In `collectMetrics` in `page.js`, for a loaded place use only `userData.id`, not generated mesh names, so the report shows the same ids as the source.

Add tests for: every bad id form, generated id against a nested id, a prefixed material used by another zone, a huge repeat count and nested repeats, a changed seed or zone order in a partial bake, and files restored after a failed write (inject the failure through a parameter).

## Prove it

Import `worlds/b/round-4/world.json` into a new place, `experiments/previs-places/worlds/place-test`, and run there: `bake`, `check`, all five `--break` runs (each must fail), and `bake` again with unchanged hashes. Then run `check` on `worlds/place`, the test file, and `capture.mjs --place experiments/previs-places/worlds/place-test --out experiments/previs-places/worlds/place-test/render --stills --check`. `worlds/place` was baked with the old colour format, so its check may fail until I bake it again; report it, do not bake it. Report real output for each item and anything you could not do.
