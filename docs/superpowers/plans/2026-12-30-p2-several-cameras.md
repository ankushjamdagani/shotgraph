# Phase 2: several cameras per shot

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** a shot can hold several cameras, at most one of them approved, and nothing about its plan, place or sketch throws a camera away.

**Architecture:** `PrevisShot` becomes a list of cameras with two pointers: the one in use and the approved one. All
other code asks one small module which camera counts. "At most one approved" is then a fact of the data, not a rule to keep.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap. No migration: projects with the old shape may stop opening.

## Decisions

```ts
// server/src/services/projectService.ts
export interface ShotCamera {
  id: string;
  /** "Camera 2". Never reused in a shot, so a deleted camera leaves a gap. */
  number: number;
  /** The location it was made for (`shotPlaceId`), '' for none. It can only be used while the shot is there. */
  locationId: string;
  /** The set and the version it was made in. The location may have a newer one. */
  stagedIn?: { placeId: string; versionId: string };
  changes?: ShotSetChanges;
  camera?: VersionNode['shotContextOverrides'];
  plannedDurationSec?: number;
  actionMarks?: ActionMark[];
  /** Its own light, for this shot only. Without it the scene's light at this location applies. */
  lightRig?: LightRig;
  /** Set while a job fills it. Such a camera cannot be used, approved or counted. */
  making?: string;
  /** The plan it was made from, or was last kept against. */
  madeFor: PlanFacts;
  /** What was approved. Kept when another camera is approved, so that going back costs nothing. */
  approvedRehearsal?: RehearsalSnapshot;
}
export interface PrevisShot { cameras: ShotCamera[]; inUse?: string; approved?: string; lastNumber: number }
```

1. **In use** is the one on screen. **Approved** is the one frames and takes are made from.
2. **The camera that counts** for everything outside the camera panel (board, next shot's starting positions, readiness, exports) is the approved one, else the one in use. Looking at camera 3 while camera 2 is approved changes nothing elsewhere.
3. **A camera counts only at its own location.** After Where changes, `approved` may still point at a camera of the old place. It is not cleared. It counts again when the shot returns and `rehearsalChange` says it still fits.
4. **A camera never writes into the plan.** All Previs variants share one plan, so an approval in one would outdate another. The writes of shot type and length that exist today go. Whoever needs the shot as filmed (shot list, diagram, prompts, cut length) reads `effectivePlan` of phase 0 with the camera that counts, which gains the length. A camera's own length is used to edit, check and approve it; the plan's length only seeds a new camera. An approval is compared with the plan it was made for, so 1 → 2 → 1 with different lenses and lengths finds camera 1 still current. `planFacts` is always taken from the plan as written, never from `effectivePlan`; test a changed lens, size, move and length after approval: each is noticed, and Keep settles it.
5. **Approving an unchanged camera again** reuses its `approvedRehearsal`, id included, so its frames and takes are current again. **An old snapshot is not an approval:** only `approved` is. Every place that tests `approvedRehearsal` for "is it approved" asks `approvedCamera` instead (`pipelineFlowModel.ts:181`, `useStageActions.ts:233`, `PrevisFloatingHud.tsx:477,757`, `placeStaging.ts:260`).
6. **`elsewhere` goes.** Set edits stay with their camera.
7. **Approving hands over at once.** The same write brings the existing Shot up to the approved snapshot (`adoptRehearsal`; `createShot` returns an existing Shot unchanged). `adoptRehearsal` merges today, so a speed set on camera 1 would survive in camera 2: it now replaces every field a camera owns and keeps the Shot's own. Test going from a set speed to none. Taking the approval back, or moving the shot away, leaves the Shot's snapshot, frames and takes but nothing new can be made from them until a camera counts as approved again.
8. **Undo of an approval moves the pointer and what the Shot adopted.** Pictures and clips that arrive after the approval are added to the snapshot; they are derived and must not make the undo refuse. A Shot node that the approval created stays if anything hangs on it.
9. **A camera made by a job is added by the click.** The route adds it, empty and marked `making: jobId`, as one undoable step; the job fills it, and removes it if it fails or is cancelled. It becomes the one in use when it is filled, unless the user picked another meanwhile. Undo refuses today to remove something that changed since (`projectChanges.ts:118`), so an added camera gets its own rule there: while it is still `making`, or changed only by its job, undo removes it whole, puts `inUse` back if it points at it, and stops the job. Once the user has edited it, undo asks for those edits to be undone first. Test undo during and after the job, and after a cancel.
10. A deleted camera's number stays known: frames and takes record the number too.
11. A frame and a take record `cameraId` and `number` beside the `rehearsalId` they already record. Freshness still compares `rehearsalId`; the two are for the words "Made from camera 1".

## Task 1: The module every reader asks

**Files:** Create `server/src/domain/shotCameras.ts`; Test `server/test/domain/shotCameras.test.ts`.

**Interfaces — produces:**

```ts
export function camerasHere(shot: PrevisShot | undefined, locationId: string): ShotCamera[];
export function cameraInUse(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined;
export function approvedCamera(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined;
/** The approved camera, else the one in use. */
export function countingCamera(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined;
export function addCamera(shot: PrevisShot, camera: Omit<ShotCamera, 'id' | 'number'>): ShotCamera; // becomes the one in use, unless `making`
/** Ends a reservation. It becomes the one in use only if `inUse` is still what it was at the click. */
export function fillCamera(shot: PrevisShot, cameraId: string, made: Partial<ShotCamera>, inUseAtClick: string | undefined): void;
export function planFacts(plan: ShotPlan): PlanFacts; // action, shotType, lens, movement, look, lookTarget, travel, duration, notes, cast ids, locationId
/** Names of what differs, for "The action and the length changed." */
export function planChanges(camera: ShotCamera, plan: ShotPlan): Array<keyof PlanFacts>;
```

- [ ] **Step 1: Failing tests**

```ts
const facts = planFacts({ id: 'p', action: 'She waits', notes: '', duration: 4 } as ShotPlan);
const shotWith = (...places: string[]) => {
  const shot: PrevisShot = { cameras: [], lastNumber: 0 };
  for (const locationId of places) addCamera(shot, { locationId, madeFor: facts });
  return shot;
};
it('numbers cameras and never reuses a number', () => {
  const shot = shotWith('a', 'a');
  shot.cameras.splice(1, 1);
  expect(addCamera(shot, { locationId: 'a', madeFor: facts }).number).toBe(3);
});
it('counts the approved camera while another is in use', () => {
  const shot = shotWith('a', 'a');
  shot.approved = shot.cameras[0]!.id;
  expect(cameraInUse(shot, 'a')!.number).toBe(2);
  expect(countingCamera(shot, 'a')!.number).toBe(1);
});
it('ignores a camera of another place, and finds it again on return', () => {
  const shot = shotWith('a');
  shot.approved = shot.cameras[0]!.id;
  expect(countingCamera(shot, 'b')).toBeUndefined();
  expect(countingCamera(shot, 'a')!.number).toBe(1);
});
it('names what changed in the plan', () => {
  const [camera] = shotWith('a').cameras;
  expect(planChanges(camera!, { id: 'p', action: 'She runs', notes: '', duration: 5 } as ShotPlan)).toEqual(['action', 'duration']);
});
```

`projectValidation.ts` checks that ids are unique and that `inUse` and `approved` name a camera of the shot. Deleting the one in use picks the approved one, else the newest here.

- [ ] **Step 2:** Run, fail. **Step 3:** Write it. `cameraInUse` falls back to the newest camera at that location. Cameras with `making` are left out of `camerasHere`; `camerasBeingMade(shot, locationId)` lists them. Test both. Run, pass. Commit "Describe several cameras of a shot".

## Task 2: Move the data

**Files:** `projectService.ts`, `client/src/types.ts`, `projectValidation.ts`, and every user of `previsShots`. As of today that is 38 files; the list is `grep -rln previsShots server/src client/src | grep -v test`. Most used: `previsBatch.ts` (11), `PrevisFloatingHud.tsx` (10), `scenePrevisNode.ts`, `shotRoutes.ts`, `shotRehearsal.ts` (5 each).

**Interfaces — produces:** `ensurePrevisShot(...)` returns `{ shot: PrevisShot; camera: ShotCamera }` and seeds camera 1. `shotCameraOf(project, previs, planId)` in `shotCameras.ts` resolves plan and location and returns the counting camera; readers use it. `shotLayout(previs, plans, planId, { cameraId?, project })`: the shot itself uses the given camera, shots before it use the one that counts. `rehearsalChange(project, previs, planId, cameraId?)`: without an id, the camera that counts.

- [ ] **Step 1:** Change the types. `npm run check` now lists every place to visit.
- [ ] **Step 2:** Fix them by group, a check after each: domain; services; routes; client model (`pipelineFlowModel`, `draftRehearsal`, `levels`, `variantLooks`, `nodeStatus`, `CustomVersionNode`); panels. Readers take the camera that counts, the camera panel takes the one in use, nobody indexes `cameras[0]`.
- [ ] **Step 3:** Branching a Previs copies the cameras and clears `approved` and every `approvedRehearsal`, as it drops approvals today.
- [ ] **Step 4:** Adapt fixtures: one helper `oneCamera(partial): PrevisShot` in `server/test/helpers/cameras.ts` for unit tests, and `cameraOf(shot)` in both `server/test/helpers/cameras.ts` and `e2e/cameras.ts` for reading. A camera with an empty `locationId` was made before its scene had a location: it belongs to no place and counts at any. No behaviour changes yet, so assertions stay.
- [ ] **Step 5:** All unit tests, check, lint. Commit "Keep a shot's camera in a list". This is the largest diff of the phase and gets its own review.

## Task 3: Adding, choosing, approving

**Files:** `server/src/index.ts` camera routes (move them to a new `server/src/routes/shotCameraRoutes.ts` while touching them), `shotCreation.ts` (`adoptRehearsal`), `client/src/services/rehearsalApproval.ts`. Test `server/test/routes/shotCameras.test.ts`.

**Interfaces — produces** (all under `/api/projects/:id/nodes/:previsId/shots/:planId`, all with `revision` and `asStep`):

| Route | Does |
|---|---|
| `POST /cameras` `{ copyOf: cameraId }` | Adds a copy without approval and uses it: "Try another camera" |
| `POST /cameras/:cameraId/use` | Makes it the one in use. 422 with the reason when it belongs to another location (a plain 409 would mark the project as in conflict) |
| `PUT /cameras/:cameraId/blocking` | What `PUT /previs-blocking` with a `planId` does today, compared with this camera's own base. Without a camera, `PUT /previs-blocking` stays for the scene's set |
| `PATCH /cameras/:cameraId` | What `PATCH /shots/:planId` does today, for one camera, marks and length included |
| `DELETE /cameras/:cameraId` | Refused for the approved one, with "Take back approval first" |
| `POST /cameras/:cameraId/approve` | Sets `approved`; reuses the snapshot when it is still current; adopts it in the Shot, in the same write |
| `POST /unapprove` | Clears `approved`. The snapshot, frames and takes stay |

- [x] **Step 1: Failing route tests:** approve 1, add and approve 2 → `approved` is 2, one approved in all, the frame made from 1 is outdated; approve 1 again → same rehearsal id as before and its frame is current; after each approval the Shot's `sourceRehearsal`, a single frame and a batch frame all use that camera; in a test of its own: approve 2, add 3, edit 3's lens, and 2 stays `current` and the plan untouched; approving another lens and length in a second Previs variant leaves the first variant's approval current; each action is one undo step, undo restores both pointers, and undo and redo of a first approval work after its pictures and clips have arrived.
- [x] **Step 2:** Write the routes. `RehearsalSnapshot` gains `cameraId`; `generatedAgainst`, frame `compositionSource` and keyframe approval carry it.
- [x] **Step 3:** Previs batch with `overwrite` adds a camera and never replaces one. Making a camera again anywhere does the same.
- [x] **Step 4:** Commit "Add, choose and approve cameras of a shot".

> **As built.** The routes live in `server/src/routes/shotCameraRoutes.ts`, approval in `services/cameraApproval.ts`. `in-use` stands for the camera in use, or for the first one, made from the plan. Hiding the set and Keep moved under the camera too. An untouched camera follows its plan (`followPlans`); one somebody worked on does not. `filmedPlan` gives a plan as its counting camera films it. Both blocking saves now wait in the client's save queue: sent beside a camera save, they were refused and the edit was lost. A reservation (`making`) is only used by `fromPlan` (Task 4); a batch adds its camera when it is ready.

## Task 4: When the plan or a sketch changes

**Files:** `shotRehearsal.ts`, `rehearsalIntent.ts`, `keep-camera` route, `client/src/components/writing/shotStatus.ts`. Test `server/test/domain/shotRehearsal.test.ts` (new), `previsShotSync.test.ts`.

- [x] **Step 1: Failing tests:** picking, making or removing a sketch, or changing `plan.reference`, leaves an approved camera `current`; changing the action gives `scene` and `planChanges` names `action`; Keep makes it `current` with the same approval; changing the plan again asks again.
- [x] **Step 2:** Leave `referenceUrl` and `staleFrame` out of the compared context. `rehearsalPanelIntent.signature` also hashes `reference`, `referenceAssetId` and `referenceVariantId` through `shotPlanSignature`: give cameras a signature of their own from `planFacts`, used in the context, in `keptFor` and in `PrevisFloatingHud.tsx:497,936`; frames keep `shotPlanSignature`. Drop the old comparison `panel.frame.mediaUrl !== approved.referenceUrl`. The snapshot may still record the address.
- [x] **Step 3:** Keep works on drafts too: it sets `madeFor` to the present plan, and `keptFor` when approved.
- [x] **Step 4:** `POST /cameras` also takes `{ fromPlan: true }`: starts a job for exactly this Previs, shot and empty camera, and answers with it. It does not go through the batch's rules for what to skip or which angles are in the cut. This is "Update the camera". Commit "Ask before a changed plan replaces a camera, and leave sketches out of it".

> **As built.** `domain/planFacts.ts` holds what a camera depends on. `startCameraJob` fills the camera the click added; a failed or cancelled job takes it out. Undoing the click stops the job. Doing it again is refused while the camera was never finished, because its job is gone. A camera whose job ended with the server is dropped at the next change to the shot.

## Task 5: When Where changes

**Files:** `server/src/services/shotPlace.ts`, the shot list `PATCH` route, `client/src/components/writing/room/WhereField.tsx`, `useShotListController.ts`. Test `server/test/routes/where.test.ts`, `e2e/where.spec.ts`.

- [x] **Step 1: Failing tests:** moving a shot with cameras without `moveCameras: true` answers 409 with `needsDecision` and the numbers of its cameras; with it, cameras keep their old `locationId` and approval, none counts, takes are flagged as today; moving back makes camera 1 count again, `current` when nothing else changed.
- [x] **Step 2:** `moveShotPlaces` only flags takes. Delete `elsewhere` everywhere.
- [x] **Step 3:** The client reads the answer with `decisionRequired` and asks: "Camera 1 was made for Ferry cabin. It stays in the list, but cannot be used in Harbour." Buttons: Move the shot, Leave it. All angles of a shot go in one save.
- [x] **Step 4:** A scene's own location comes from the script (`sceneLocationId`), so changing it saves through the script, not the shot list. Compare `shotPlaceId` before and after in that save too (`index.ts:2906`) and answer with a decision of its own type, `cameras_change_place`, naming every shot and Previs affected. `ScriptEditor.tsx:416,514,612` treats every decision as a removed scene today: tell them apart.
- [x] **Step 5:** Commit "Keep a shot's cameras when it moves to another place".

> **As built.** `domain/cameraMoves.ts` (`camerasLeftBehind`) compares the project before and after a save. The node route answers 409 `cameras_change_place` for a shot list and for a script alike. On the client every editor sends such a save through `withCameraMoves`, which asks in one dialog (`CameraMoveDialog`, mounted once) and throws `CamerasStay` when the user leaves the shots where they are; the editor then puts the old place back. Untouched cameras never ask.

## Task 6: The smallest screens that make it usable

The canvas's Camera screens come in phase 3. Until then, in `PrevisFloatingHud.tsx` (both workspaces):

- [ ] Above the picture: "Camera 2 of 3", previous and next, "Try another". Cameras of another place stand in the list, greyed, with the place's name.
- [ ] When `planChanges` is not empty: "The action changed after camera 2 was made", with Update the camera and Keep camera 2.
- [ ] The editor's key gains the camera id: `PrevisShotWorkspace` is keyed on shot, camera, `stagedIn.placeId` and `stagedIn.versionId` (the object itself would read `[object Object]`). Saving goes to the camera the draft was opened from, never "the one in use now". Both drafts, camera (`useHudDraft`) and people (`useShotSet`), are saved before switching.
- [ ] A frame or take made from another camera says "Made from camera 1". Frame and Take keep today's Make again and Keep.
- [ ] e2e in `shoot-and-previs.spec.ts`: two cameras, approve the second, the frame of the first is marked and still there, approve the first again and it is current; switch cameras within a second of an edit and neither is overwritten.
- [ ] AGENTS.md: which function to ask; a snapshot is not an approval; cameras never write the plan; the editor key.
- [ ] Commit "Choose between a shot's cameras".

## Phase check

`npm run check`, `npm run lint`, `npm test`, then
`npx playwright test e2e/shoot-and-previs.spec.ts e2e/places.spec.ts e2e/where.spec.ts e2e/previs-handoff.spec.ts e2e/undo-film.spec.ts e2e/move-clips.spec.ts e2e/comfy-generation.spec.ts e2e/linear-flow.spec.ts`.

## Risks to check by hand

| Risk | Check |
|---|---|
| A reader takes the camera in use where the approved one counts | Approve 2, look at 3, then compare board, export map, next shot's starting positions |
| Autosave writes one camera's draft into another | Edit, switch at once, wait 4 s, reload |
| Undo of an approval leaves `approved` on a missing camera | Add, approve, undo twice |
| Job finishes after the user switched cameras | A batch adds its camera but the user's pick in the meantime stays in use |
| Previs variants and cameras confuse | Branch a Previs with three cameras: all three copied, none approved |
