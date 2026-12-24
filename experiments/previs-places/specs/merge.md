# Spec: merge repeated pieces when saving, and a cost budget

Read `specs/place.md` and `specs/place-fixes.md` first; their rules and limits still hold. Edit only `placePage.js`, `placeStore.mjs`, `place.mjs`, `placeStore.test.mjs`, and `page.js` if needed; new files in this folder are fine. Do not edit `kit.js`, `describe.js`, `shot.js`, `capture.mjs` or anything in `worlds/` by hand.

## Why

After a rebuild of `surroundings`, the place has 8,234 draw calls (was 1,477), 61 ms a frame (was 31) and 35 MB (was 20). Its 12 trees are thousands of separate meshes with few distinct shapes.

## 1. Merge while baking

New file `mergeZone.js`: `mergeZone(zoneRoot, { THREE })`, called in `bakePlace` after lights are stripped and before export. The source build in `check` must **not** use it: `check` keeps comparing the unmerged source with the saved files.

- **Scope.** An object with an id must keep exactly its own geometry. Give each mesh to its nearest ancestor-or-self with an id, and merge only among meshes with the same owner. The merged mesh becomes a child of the owner, in its local space. Every id, its parent, matrix and bounds stay as they are. Remove groups left empty, unless they have an id.
- **Leave alone:** transparent materials, instanced meshes with instance colours, meshes with an id of their own, material arrays, skinned or morphing meshes.
- **Same material** means the same object, or equal type, properties and textures by content, so copies made by repeated kit calls combine. Hash texture pixels and settings once per texture. `noShadow` must match too, and it is kept on the result.
- **Repeated shapes.** Within one owner and material, group geometry by a hash of its content (attributes and index). Existing uncoloured instanced meshes count as their separate instances. Use one `InstancedMesh` when that saves at least 64 KB of vertex data compared with copying; otherwise copy the pieces into the merged mesh.
- **Matrices.** GLB instances hold only position, rotation and scale. Pieces with a mirrored matrix, or one that does not survive decompose and compose within 1e-5, go to the merged mesh instead. When merging, transform normals with the normal matrix, renormalise, and flip triangle winding for mirrored matrices. Group by attribute set; never drop or invent UVs or vertex colours.
- Order everything by first appearance, never by hash or map order, so baking twice stays byte-identical. Dispose geometry that is replaced.

## 2. Keep `check` honest

Mesh and instance counts no longer equal the source, so replace only that comparison, with stronger ones. For each owner id, and within it each material (by the content signature above), compare between the unmerged source and the loaded files: triangle count, exact; total world surface area, and area-weighted centroid and area-weighted mean normal, tolerance 1e-3 relative or 1 mm. Expand instances for this. Coloured instanced meshes, transparent mesh counts, `noShadow` triangle totals, ids, bounds, lights and textures in use stay compared as now. Compare loaded mesh and instance counts with the manifest. The picture limits do not change.

Add `--break normals` (flip the normals of one merged mesh) and `--break piece` (remove one instance or one triangle from a merged result). Both must fail.

## 3. Budget

In `placeStore.mjs`, `BUDGET = { draws: 1500, triangles: 2500000, bytes: 40000000, lights: 32 }`, for the whole place. `draws` is the number of meshes in all zones after merging (each instanced mesh is one), so it does not depend on the camera or computer.

- The manifest gets `cost` per zone and in total, with the same four numbers.
- `apply` measures the whole place with the new zone, before writing anything. Over a limit, it refuses with every number that is over, for example `draws 2100 of 1500 (surroundings 1400, was 90)`, unless the place was already over on that number and the new zone does not raise it.
- `bake` and `import` print the cost and warn when over, but do not refuse.
- `node experiments/previs-places/place.mjs cost <place>` prints a table: zones by draws, then the total and limits. `cost <place> --zone <id>` prints one line of JSON: what remains of each limit for that zone if its current cost is taken away.
- The budget check is a pure function with tests: under, exactly at, over, already over and falling, already over and rising.

## Prove it

Import `worlds/b/round-4/world.json` into `worlds/place-test`. Run `bake` twice (hashes unchanged), `check`, and every `--break` mode (`shadow` may report that nothing uses it). Then on `worlds/place`: `bake`, `check`, `cost`, and `capture.mjs --place experiments/previs-places/worlds/place --out experiments/previs-places/worlds/place/render --stills --check`. Its lock on `cinema` stays. A full bake may rewrite the locked zone's GLB, because the file format of every zone changes; `cinema`'s source hash must not change. Run the tests.

Report real output for each, the draws, triangles, bytes and frame time before and after, and anything you could not do. If a check fails, find the cause. Never loosen a limit.
