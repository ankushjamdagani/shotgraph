# Spec: save 3D places in a project (server)

Phase 4, step 1. The code in `experiments/previs-places/` proved the method; this brings saving and checking into the app's server. Read first: `placeStore.mjs`, `placePage.js`, `page.js`, `host.mjs`, `place.mjs`, `mergeZone.js`, `shot.js`, `environment.js` there, and in the app `server/src/services/fileSafety.ts`, `jobEvents.ts`, `projectJobs.ts`, `generationLedger.ts`, `projectStorage.ts`, `server/src/routes/assetRoutes.ts` and `server/src/domain/assets.ts`. Follow the app's patterns for jobs, errors (`statusCode`), project mutation (`ProjectService.mutateProject`) and tests. No backward compatibility, no migrations. Do not touch `client/`, `e2e/` or `experiments/`.

Words: a **built place** is the saved 3D place; a **zone** is one top-level part of it; a **version** never changes after it is written.

## Browser code: `server/places-runtime/`

Plain JavaScript that runs in a browser, outside `src` so `tsc` leaves it alone. Copy `kit.js`, `describe.js`, `environment.js`, `mergeZone.js`, `shot.js` unchanged except import paths. Split `placePage.js` and `page.js`:

- `loadPlace.js`: everything needed to show a saved place, and nothing else, because the app's client will import it too. Exports `loadPlace({ manifest, fetchZone, signal })` returning `{ root, dispose }`, and `applyPlaceEnvironment(scene, renderer, environment)` returning `dispose`. `fetchZone(zone)` returns the uncompressed GLB as an ArrayBuffer; hashes are checked. `dispose` frees every geometry, material, texture, render target and light it made. Imports only `three` and `three/addons/*` by those names, and files in this folder by relative path. No globals, no `window`, no `/absolute` imports. Load zones in parallel, at most 6 at a time, but add them in manifest order.
- `loadPlace.d.ts`: types for it.
- `bakePage.js`: bake, compare and take pictures, used only by the server's headless browser, built on `loadPlace.js`.

Leave out previs, stand-ins, clips, `--break` as a user feature and anything specific to the command line. The checks keep their limits: structure within 1 mm, pictures mean at most 1.0 and share at most 0.5%. Keep a test-only way to break a loaded place (drop a light, a zone, a piece; shift a colour) so tests can show that the check fails.

## Domain: `server/src/domain/builtPlace.ts`

Browser safe, zod.

- `builtPlaceSchema`: `{ id, name, versionId, versions: [{ id, createdAt, note?, cost: { draws, triangles, bytes, lights } }], createdAt, updatedAt }`, strict; `versionId` must be one of `versions`; at least one version.
- `PLACE_BUDGET`: draws 1500, triangles 2,500,000, bytes 40,000,000 (**compressed** bytes on disk), lights 32.
- `placeFiles(placeId, versionId)`: project-relative POSIX paths: `assets/places/<placeId>/versions/<versionId>/manifest.json`, `source.json.gz`, `still.jpg`; and `zoneFile(placeId, sha256)`: `assets/places/<placeId>/zones/<sha256>.glb.gz`. Ids match `^[A-Za-z0-9_-]{1,64}$`.
- `FilmProject` gains `builtPlaces?: Record<string, BuiltPlace>`; `ProjectAsset` gains `builtPlaceId?: string`, allowed only on environment assets. Project validation reports a link to a missing place, or from another category, as an error like the ones around it. Changing the category of an asset away from environment removes the link.

## Service: `server/src/services/builtPlaces.ts`

- `bakePlaceVersion({ source, views, signal })`: validates `source` (data only, as `describe.js` does, at most 16 MB as JSON) and `views` (the experiment's site data without `standIns`), runs headless Chromium with all network blocked, returns zones (GLB bytes, sha256, cost), manifest and a 1280×720 JPEG still from the first scout. Zones are gzipped deterministically (fixed level, no timestamp or name in the header).
- `saveBuiltPlace(project, ...)`: writes zone files that do not exist yet, then the version folder (to a temporary folder first, then rename), then checks the saved files against the source by loading them back through `loadPlace.js`. Over budget or a failed check: nothing is added to the project, new files are removed, and the error says which limit or what differs, with numbers. A crash midway leaves the project unchanged and only unreferenced files behind.
- A new version of an existing place reuses zone files with the same hash.
- One bake at a time per process; others wait. Cancelling closes the browser.
- The headless page serves only `places-runtime/`, three from `node_modules` and the version being checked. Find `places-runtime/` in both `tsx src/index.ts` and `node dist/src/index.js`.

## Routes: `server/src/routes/builtPlaceRoutes.ts`

- `POST /api/projects/:id/built-places` `{ name, assetIds, source, views, placeId?, note? }` answers 202 with a job; `placeId` adds a version to that place, otherwise a new one is made. `assetIds` (environment assets, may be empty) are linked when the job succeeds, all in one project change. Assets or places removed meanwhile: the place is still saved, missing assets are skipped.
- `PATCH /api/projects/:id/assets/:assetId` accepts `builtPlaceId: string | null`.
- `PATCH /api/projects/:id/built-places/:placeId` `{ name?, versionId? }`: rename, or go back to an earlier version.
- `DELETE /api/projects/:id/built-places/:placeId`: refused with 409 and `needsDecision` while a location links to it; otherwise removes it from the project and moves its folder to the trash.
- Jobs are listed and cancellable through the project jobs registry as `kind: 'place'`, with phases in plain words. Record finished and failed bakes in the generation ledger and count `assets/places/` as generated storage, as other generations are.
- Deleting an asset leaves its place; duplicating an asset keeps the link.

## Tests (vitest, server)

- Domain: schema, paths, validation errors, category change.
- Service with a small invented place (a few boxes, a repeated piece, a light, a text sign), in the real headless browser: bakes, saves, loads back equal; the same source gives the same zone hashes; a second version with one zone changed adds exactly one zone file; over budget and failed check leave the project and folder clean; each way of breaking fails the check; cancelling.
- Routes with the bake replaced by a stub: link, unlink, two assets sharing one place, version switch, refused delete, asset deleted while the job runs.
- `loadPlace.js` and `builtPlace.ts` stay browser safe: extend `client/src/serverImportsBrowserSafe.test.ts` only if its rule already covers such files; otherwise test it on the server side.

Run at the end, after the last edit: `npm run check`, `npm run lint`, and the new test files with `npx vitest run`. Report real output. List anything you left out.
