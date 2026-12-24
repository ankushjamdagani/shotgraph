# Spec: repeat whole assemblies, and a normals check that works

Follow-up to `specs/merge.md`; all its rules and limits hold. Edit only `mergeZone.js`, `placePage.js` and `placeStore.test.mjs`.

## 1. Repeat whole assemblies

Draw calls are fixed, but `worlds/place` grew to 75 MB, 53 MB of it in `surroundings`. Its 12 trees use 3 components. Inside a tree, leaf clusters are scaled unevenly and then rotated, so a single leaf's matrix has shear and cannot be a GLB instance. All leaves are therefore copied 12 times. The placement of a whole tree is plain position, rotation and scale.

Before the current per-piece pass, for each owner:

1. Give every group subtree a content signature, bottom up: for each mesh its geometry hash, material signature, `noShadow` and matrix relative to the subtree root (rounded to 1e-6), and for instanced meshes all instance matrices. The root's own matrix is not part of it. A subtree that contains an id, a transparent material, a coloured instanced mesh or anything else the merge leaves alone does not qualify.
2. From the largest subtree to the smallest, take signatures that occur at least twice under the same owner, at placements whose matrix relative to the owner passes the existing decompose test. Skip subtrees inside one already taken.
3. If repeating saves at least 64 KB of vertex data, merge the subtree once per material in its root's local space, with shear baked in, and make one `InstancedMesh` per material over all placements. Otherwise leave it for the per-piece pass.
4. Everything not taken goes through the current pass unchanged.

Order by first appearance. Two bakes stay byte-identical.

Also leave `uv` out of merged and instanced results when the material uses no texture at all. Do the same grouping key change that needs, so these pieces combine.

## 2. Normals

`--break normals` was caught only by the pictures: the mean normal of a closed shape is about zero, flipped or not. Per owner and material, compare instead the area-weighted mean of `dot(triangle face normal, average of its three vertex normals)`, tolerance 1e-3, in world space, with mirrored instances handled as the renderer does. Keep the current mean normal too. `--break normals` must now fail in the structure check, on any merged mesh, not only a visible one.

Also make `--break piece` damage the loaded geometry of a **merged** mesh (one triangle), so the triangle and area comparison is what fails, not only the manifest count.

## Prove it

On `worlds/place-test` and then on `worlds/place`: `bake` twice with equal hashes, `check`, `cost`, `--break normals`, `--break piece`, `--break light`. Then the tests, and `capture.mjs --place` on `worlds/place` as before. Report draws, triangles, bytes and frame time against the last run (456 draws, 74,862,896 bytes, 34.8 ms). If the place is still over 40,000,000 bytes, say what the bytes are made of; do not change the budget.
