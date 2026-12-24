# Spec: fixes to merging and the budget

A review found these problems. All rules and limits of `specs/merge.md` and `specs/merge-2.md` still hold. Edit `mergeZone.js`, `placePage.js`, `placeStore.mjs`, `place.mjs`, `placeStore.test.mjs`, and add `mergeZone.test.mjs`. Write each test first and see it fail.

**Merging**
1. Placements of one repeated assembly must not contain each other. Accept them one at a time in first-appearance order, skipping any that is inside or around one already accepted, and work out the saving from the accepted ones.
2. Never merge a mesh that has children; still visit its children.
3. Texture signatures for grouping hash the real RGBA values. If the exporter needs normalised pixels, keep that apart.
4. Run `assertSupportedMaterial` on every material before merging. Two materials are equal only with the same exact `type` and the same value of every property that affects rendering, `vertexColors` and `flatShading` included, unrounded. Build this from the material's own properties, so a property nobody listed makes them different, not equal. Leave out `uuid`, `id`, `name`, `version` and `userData` keys this tool adds.
5. Geometry and attribute-set keys include array type, item size, `normalized` and index type. Leave alone meshes with interleaved attributes, a partial `drawRange`, geometry groups or tangents.

**Check**
6. The owner and material key includes texture content and effective `noShadow`. Textures are compared as sets of content per slot, not counts. The saved PNG round trip must still match; if transparent pixels lose colour in the canvas, normalise on both sides here only.
7. Normals: use the plain average of the three vertex normals, and also compare, per owner and material, the total area whose dot product is negative: tolerance 1 cm² or 1e-5 of the area, whichever is larger. A flipped small mesh must fail.
8. Merged results carry a marker in `userData` that is saved. `--break normals` and `--break piece` pick the **smallest** marked, non-instanced mesh; `piece` really removes one triangle from its index. If nothing is marked, they report an error.

**Budget**
9. A partial bake or `apply` fails, asking for a full bake, when any kept zone lacks a complete, finite `cost`. Totals are always added up from the zones, never read from a stored total. `cost` does the same.
10. `import` prints that the cost is known after `bake`, and no numbers.

**Tests** in `mergeZone.test.mjs`, with real three.js in Node and `DataTexture` for textures: nested identity groups; a mesh with an id-bearing child; half-transparent red and blue textures; `flatShading` and Physical against Standard; normalised against plain colours; mirrored and sheared pieces keeping area and outward normals; repeated trees become one instanced mesh per material; same input twice gives equal output; and a test that fails if `mergeZone` does nothing. In `placeStore.test.mjs`: a manifest without costs, and totals added up from zones.

## Prove it

Both test files; then on `worlds/place`: `bake` twice with equal hashes, `check`, `cost`, `--break normals`, `--break piece`, `--break id`, and `capture.mjs --place` as before. Expect about 477 draws and 32 MB; explain any clear change. Report real output and anything you could not do.
