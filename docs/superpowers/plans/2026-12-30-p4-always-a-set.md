# Phase 4: every location shot gets a set

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** cameras at a location are always made in its 3D set. The app makes that set after a button that names it, and nothing invents scenery any more.

**Architecture:** the camera batch groups its shots by location and waits for one set job per location before their
cameras. Sets and cameras stay separate jobs. Then the old scenery planner is deleted.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap. Making a set may take an hour: never by surprise, always with Cancel.

**Needs:** phase 3. Screens: PlMaking, PlFailed, CpFailed and the new Camera states from the corrected canvas.

## Task 0: Refresh

- [x] Checked against the code after phase 3. What came out different:
  - One module, `setForShots.ts`, starts, joins and waits for set jobs. Its cases are tested in `previsBatch.test.ts` and `builtPlacesService.test.ts`.
  - The server decides which sets are missing: the batch route answers 409 `sets_missing` with their names, and `missingSets.ts` in the client asks.
  - "Set it up myself" makes a camera at once (`cameraByHand.ts`), so there is no draft without a camera any more.
  - "Start again from the plan" stays. It makes a new camera in the set; only the canvas' "Suggest from plan" and "Suggest set" are gone.
  - The list of all sets (SetList) belongs to phase 5.

## Task 1: Make a set as part of setting up cameras

**Files:** Create `server/src/services/setForShots.ts`; Modify `previsBatch.ts`, `server/src/routes/builtPlaceRoutes.ts` (its start of a plan job moves into the service), `projectJobs.ts`. Test `server/test/setForShots.test.ts`, `previsBatch.test.ts`.

```ts
/** The set job of a location: the one already running, or a new one. */
export function makeSet(project: FilmProject, locationIds: string[], options: { engine?: string; model?: string }): PlaceJobRecord;
export function waitForSet(projectId: string, jobId: string, signal?: AbortSignal): Promise<{ placeId: string } | { failed: string } | { cancelled: true }>;
// startPrevisBatchJob
makeSets?: boolean;              // only true when the button named the sets
// PrevisBatchPanelState
status: 'queued' | 'waiting_for_set' | 'running' | 'done' | 'skipped' | 'failed';
```

- `needsNoCamera` shots leave first, then shots are grouped by `shotPlaceId`. A group of only such shots makes no set.
- Without `makeSets`, a group without a set is refused with 409 `needsDecision` and the names of the sets it would make.
- Locations are independent: their sets are made one after another, but shots at a location that has a set do not wait for them.
- A failed set fails only its own shots, with the reason. Retry on one of them retries the set once for all of them.
- A set job knows who waits for it: `waiters: Set<string>` of camera jobs, plus `asked: true` when someone started it from the location. Cancelling a camera job takes it off the list; the set job stops when nobody is left and nobody asked for it directly.
- Jobs live in memory today (`builtPlaces.ts:1038`, `previsBatch.ts:84`). A small file per project, `.studio/set-jobs.json`, holds id, locations, base version, waiting camera jobs with their shots, and state. After a restart, what was running shows as stopped, with Retry for the set and the cameras.
- `saveBuiltPlace` switches the version and links the locations without looking (`builtPlaces.ts:970-1001`). Its last write now gets `expected: { versionId?: string; assets: Record<string, string | undefined> }`. If the place has another version now, or a location another set, the new version is kept but not used, and the job says so. No set is half saved, as today.
- [x] Tests: two locations, one failing; two scenes asking for the same set make one job; cancel the job that started the set while another waits; restart in the middle; a version switched and a location given another set while the job runs; an Insert alone makes no set.

## Task 2: A set for a location whose plan is missing

A place without `plan.json.gz` answers `set.no_plan`. "Make the 3D set" on it plans a new version of the same place. `POST /built-places` without `planData` is still allowed, but its place cannot hold cameras and the location says so.

- [x] Test: the location page offers Make on such a place, and its cameras work afterwards.

## Task 3: Plain floor

**Files:** `shotCamera/plan.ts`, `shotCameras.ts`, `cameraState.ts`, camera and frame notes.

- "Set it up myself" adds a camera with `floor: true` and no `stagedIn`: people from the cast in a row, camera from `seedPrevisShot`. No model is called.
- It can be approved and used. Camera and Frame say "No set yet".
- Once the location has a set, a floor camera no longer counts as current: `rehearsalChange` answers `scene` with the reason `made_without_set`, and Keep is refused by the server too. `keepCamera` accepts every `scene` change today: it gets `mayKeep(project, previs, planId, cameraId): { ok: true } | { ok: false; reason }`, which every Keep route and both workspaces use. It refuses floor cameras now and blocked ones from phase 6 on. "Place it in the set" plans a new camera, with the floor camera's size, side, height and move as wishes.
- A shot without a location works the same, with a link to choose a place.
- [x] Tests: approve on the floor, then add a set: not current, no Keep, frames still there.

## Task 4: Screens

- [x] **Location** (`client/src/components/places/PlaceSection.tsx`, `PlaceViewer.tsx`): picture first, then "3D set": none, being made (attempt, time so far, Cancel, "You can leave this page"), failed (reason, Retry), Rough, Detailed; Look around, Add detail, Change. Change says before it starts how many approved cameras it affects, over all scenes, Previs variants and locations that share the set. "3D place" goes from every text, aria-label and spec.
- [x] **Scene:** the button's line says "Makes the 3D set of Harbour Street, then 6 cameras" (`sceneJobs.ts`, `jobLabel`); the running state names the part it is in.
- [x] **Camera:** `no-set` with "Make the 3D set of Ferry cabin" and "Set it up myself"; `making-set`; `set-failed` with the reason, Retry and "Set it up myself".
- [x] `nextUp` in `stepChecks.ts` names the same work as the scene's button.

## Task 5: Four trial sets

Before anything is deleted. A fixture script with a small room, a street with a moving car, a car interior and open land, three to five shots each. This calls real text models, so **ask the user first**. For each: attempts and minutes, contact sheet, each shot's camera picture, and what `checkShotCamera` reports.

- [x] Car interior: a camera mounted inside sits a fixed 0.75 m from the passenger, so "How close" and the lens advice do not match the picture. Make the distance follow the shot size, or say that the dial does nothing there.
- [x] Put the pictures and the numbers in front of the user. Continue only when they say the sets are good enough. If one kind fails, fix the planner's prompt or checks first; the old way stays until then.

## Task 6: Remove the old way

- [x] Delete `generatePrevisLayout`, `set/suggest`, `previs-layout`, "Suggest set" and "Suggest from plan" (now "Start again from the plan"), `stage-in-place`, `stageSeeds`, their prompts, provenance entries and tests. Keep the spec corrections, creature kinds and solver that `shotCamera/` uses.
- [x] The scene branch of `applyPrevisBlocking` stays, under a new name: it saves where people and movable props start, for "Change for: every shot". It refuses fixed things.
- [x] `previsBlocking` holds only where people and movable props start. The set editor no longer offers walls, buildings, roads.
- [x] `npm run analyze:unused` shows nothing new. `grep -rn "3D place\|Stage in\|Suggest set" client/src e2e` finds nothing.
- [x] Commit the deletion alone, so it can be read and undone.

## Phase check

- `npm run check`, `npm run lint`, `npm test`
- New `e2e/make-set.spec.ts` with a fake planner: a location without a set asks first; a failed one holds back only its own shots; leaving and returning shows progress; the plain-floor story of Task 3. Then `places`, `camera-step`, `shoot-and-previs`, `write-continuous-pipeline`, `linear-flow`, `connector-growth`.

## Risks to check by hand

| Risk | Check |
|---|---|
| The user waits an hour without knowing | Leave the page, come back, look at activity and the board |
| The plan moved on while the set was being made | Delete a shot, add one, change Where; the set still saves, each shot gets the right answer |
| The project conflicts when the set lands while a draft is open | Type in a shot's plan as it lands |
| Something else used the deleted planner | Code animations (`motionPrevisSeed.ts`) and the Blender export of a film |
