# App step 4a: show the saved 3D place in Previs

Goal: a shot can be staged **in** the built place of its location. Then every Previs picture of that shot (panel, virtual camera, node card, stills captured at approval, draft stills) shows the place with the shot's stand-ins and camera, in the place's own coordinates. Read `AGENTS.md`, `server/places-runtime/loadPlace.d.ts`, `client/src/components/places/PlaceViewer.tsx`, `client/src/utils/three/{cameraSpline,previsFrames}.ts`, `server/src/domain/shotSet.ts` and `server/src/services/rehearsalContext.ts` first.

## Data

- `PrevisShot.stagedIn?: string`: the `builtPlaceId` whose coordinates this shot's camera path and performers use. Without it the shot works exactly as today, near the origin with its abstract set. Never infer it.
- `shotBuiltPlace(project, previs, plan)` in `server/src/domain/` (pure, shared with the client): returns `{ placeId, versionId } | undefined`. Defined only when `stagedIn` is set, that place still exists, and the shot's location Asset (`planLocationId`-style lookup: the plan's own `locationId`, else the scene's) has `builtPlaceId === stagedIn`. `versionId` is the place's current version.
- `resolveRehearsalContext` adds `builtPlace: { placeId, versionId }` when it is defined. That alone makes an approved rehearsal go out of date when the place gets a new version, is unlinked, or is replaced, and lets a snapshot be drawn again as it was approved. Test this with `rehearsalChange`. Omit the field when undefined so existing fingerprints do not change.
- Moving a shot to another location (`moveShotPlaces`) clears `stagedIn` and the camera `path` of a staged shot, because its coordinates belong to the old place.
- A new Previs version copies `stagedIn` like the other shot fields.

## Staging shots from the plan

`POST /api/projects/:id/nodes/:previsId/stage-in-place`, body `{ planIds?: string[], replace?: boolean }`, saved through the normal project update with its revision check.

For each given shot (default: all shots of the scene in the cut) whose location has a built place, and whose current place version has `plan.json.gz` with a planned shot of the same id:

- Skip shots that already have a camera `path`, are already staged, or have an approved rehearsal, unless `replace` is true. `replace` removes the approval, as other camera edits do.
- `camera.path`: planned camera keys. `at` = (t - first t) / (last t - first t); a still camera has one key at 0. `fov` is vertical: `placeFov(mm, aspect)` with the shot's own aspect ratio (same rule as `rehearsalPanelAspectRatio`). `easing: 'smooth'` for two keys, `'linear'` for more. Keep the shot's other camera settings.
- Performers: for every mark, find the performer in the shot's layout by `subjectId` or `previsSubjectKey(name)`. Found: change its place. Not found: add an `actor` with the plan's name, the Asset's id as `subjectId` when a character of that name exists, and a size from the planned height (width and depth 0.3 of it, at most 0.52 and 0.36 m). In both cases set the size's height to the planned height. **Layout positions are centres; planned marks are feet**: add half the height. More than one key gives `motion` (at most 12 marks: when there are more, keep the first, the last and evenly spread ones between), one key gives `position`.
- Facing: along the travel for moving performers, else toward the camera's first key.
- Performers of the shot who are not in the plan for it are hidden for this shot. Set `hideSet: true`, so the abstract walls and props of the old set are not drawn.
- `stagedIn = placeId`.

Build the result as `ShotSetChanges` with the existing helpers, validate the resulting layout with `previsLayoutSchema`, and answer `{ project, staged: string[], skipped: [{ planId, reason }] }`. Put the pure part in `server/src/domain/placeStaging.ts`.

`DELETE` of staging: `PATCH .../shots/:planId` accepts `stagedIn: null`, which removes `stagedIn`, the camera path and the place-coordinates changes of that shot.

## Drawing

- `loadPlace` results must be shared: a client module `client/src/utils/three/placeCache.ts` keeps loaded places by `projectId/placeId/versionId`, with reference counts, disposes one when its last user leaves (after 30 s, so moving between shots does not load again) and shares one download between simultaneous users. One `THREE.Object3D` can have only one parent, so each user gets `root.clone()` (geometries and materials are shared, not copied; only the cache disposes them). A failed or aborted load is not kept.
- `setupPrevisScene(..., { place })`: with a place it draws no grid, floor, backdrop, ambient, key, fill or rim light. It adds the place root, uses `applyPlaceEnvironment` and `configurePlaceRenderer`, and draws the layout's performers as today. Performers cast and receive shadows. The scene's light rig does not apply yet (step 5). `applyPrevisCutaways` does nothing for staged shots.
- `disposePrevisScene` must not dispose the geometry or materials of the place: remove its root first. The environment is disposed by the function `applyPlaceEnvironment` returns. Going back from a staged shot to an ordinary one must restore the ordinary renderer settings completely (tone mapping, exposure, shadow type, environment). Test this.
- `configurePrevisRenderer` runs after `setupPrevisScene`; make the place win for staged shots.
- `createPrevisPost` and depth of field: keep the place's tone mapping. If the post pass changes the picture of a place, skip it for staged shots and say so in your report.
- `PrevisViewport3D` gets `place?: { projectId, placeId, versionId }`. While it loads: a small `role="status"` "Loading 3D place…" over the last picture. On failure: "The 3D place could not be loaded." with "Try again"; stand-ins and camera still work. Loading must not rebuild when only the camera, playhead or selection changes.
- Rendering stays a pure function of `t`. Camera far plane: 2000 as today; near plane rules as today.
- God view of a staged shot orbits around the shot's performers, not the origin, and may see the whole place.
- `renderRehearsalStills` becomes async: when `context.builtPlace` exists it loads **that** version through the cache before drawing. If it cannot be loaded the capture fails with a clear message; never capture a picture without the place. Update its three callers (`PrevisFloatingHud`, `useStageActions`, `useDraftStills`) and keep their cancel and stale-result handling.
- Pass `place` at all five uses of `PrevisViewport3D` (`VirtualCamera`, `PrevisFloatingHud`, `ShootPicture`, `ShotFramesPanel`, `CustomVersionNode`): live shots from `shotBuiltPlace`, approved snapshots from `snapshot.context.builtPlace`.

## Controls

In the Previs panel, for a shot whose location has a built place with a plan:

- Not staged: "Stage in Copperleaf Close" (the place's name). With several shots that qualify, also "Stage all N shots".
- Staged: one line "In Copperleaf Close" with "Look around" (opens `PlaceViewer`) and "Leave the 3D place". If the shot is approved or has its own camera path, staging asks first: "This replaces the camera and stand-in positions of N shots."

Labels in plain words, sentence case. Use the existing button styles of the panel. Show the server's `skipped` reasons in a toast.

## Do not

Change `server/src/services/placeBuild/`, `placePlan/` or `places-runtime/`. Do not loosen any check. No light rig, time of day, kneeling or animal stand-ins, no new camera tools. No R3F or drei.

## Tests

- Staging: feet to centres, times to 0..1, aspect to field of view, added and hidden performers, more than 12 keys, skip rules, `replace`.
- Context: new version, unlink and other place make an approval out of date; no change for ordinary shots.
- Cache: one download for two users, disposal after the last one, failed load not kept.
- Scene: a staged scene has only the place's lights; disposing it leaves the shared geometry alive; the renderer is back to normal after an ordinary shot.
- `e2e/places.spec.ts`: a scene with a planned place (save the fixture through the existing mock), stage a shot, the viewport shows it, reload, still staged, approve, and the stored still is not blank.

Run at the end, after the last edit: `npm run check`, `npm run lint`, `npm test` (not bare `npx vitest`), `npx playwright test e2e/places.spec.ts`. Report files changed, anything you could not do, and any place where this spec was wrong.
