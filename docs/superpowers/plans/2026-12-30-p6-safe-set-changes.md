# Phase 6: safe set changes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** a set can grow or change, and the user sees which approved cameras still fit before relying on them.

**Architecture:** a pure function rechecks each approved camera against the version it was approved or last kept in. Extending is a new kind of
version: code proves that nothing existing moved. For a detailed set only the new parts are built.

**Tech stack:** as phase 0, plus the headless checker that already draws sets.

**Global Constraints:** those of the roadmap.

**Needs:** phase 4.

## Task 0: Refresh

- [x] Checked against the code after phase 5. Decided while refreshing:
  - Only cameras whose approval no longer counts are listed. Whether something besides the set changed is asked by putting the set's version back in a copy of the project: if the approval then counts, only the set changed. Otherwise the answer is a sixth one, `also_changed`.
  - "In view" is tested against the box of the thing before and after the change. Something hidden behind a wall counts as in view: better one look too many. A new description or a smaller area counts as a change too.
  - Any problem that was not there before makes a camera `blocked`, warnings included ("Tomas now stands in the wall").
  - `keptIn` is saved in the snapshot beside `keptFor`, so a new approval starts without it. `setVersionSeen(camera)` answers which version a camera was last looked at in; the Camera step's note uses it too.
  - The server answers with the list (`GET …/built-places/:placeId/cameras`), since old plans and geometry are files there. `check-cameras` of a scene opens the list when a set changed: it is what knows which cameras do not fit.
  - Answers about real geometry are a file beside the version (`cameras.json`), not part of the project. The check runs at the end of every set job that saves a detailed version, and from the list.
  - An extension puts back what the model changed before the next attempt, so that one mistake does not have to be undone by the model. Test cameras that pass stay as they are; one that no longer suits its shot may be changed.
  - A new part of a detailed set first stands in the description as its plan boxes. It is then rebuilt by the same loop as any other part (`buildZone.ts`), so the same rules hold for its ids, names, bounds and budget.

## Task 1: Recheck cameras

**Files:** Create `server/src/services/recheckCameras.ts`; Modify `shotRehearsal.ts`, `rehearsalContext.ts`. Test `server/test/recheckCameras.test.ts`.

```ts
export type CameraFit =
  | { fit: 'fits' }
  | { fit: 'blocked'; problems: CameraProblem[] }
  | { fit: 'changed'; seen: string[] }        // things near the shot that moved, came or went
  | { fit: 'unchecked' }                       // detailed version, geometry not looked at yet
  | { fit: 'made_without_set' };
export interface CameraRecheck { sceneId: string; previsId: string; planId: string; cameraId: string; number: number; fit: CameraFit }
export function recheckCameras(project: FilmProject, placeId: string, versionId: string,
  plans: Record<string, PlacePlan>,                // by version: cameras can stem from different ones
  geometry?: Record<string, CameraProblem[]>       // by approval id, for a detailed version (Task 2)
): CameraRecheck[];
```

- `fits`: no new problem, and no object in the camera's view changed between the plans. An object is in view when its box meets the view of any of 24 sampled frames.
- Each camera is compared from its own version: the one in its snapshot, or the one it was last kept in (`keptIn: versionId`, saved by Keep).
- Every scene and every Previs that uses the set is included, not only the open one.
- "Keep all 5": `POST …/built-places/:placeId/keep-cameras { versionId, cameras: [ids] }`. The server rechecks through `mayKeep` of phase 4 and keeps only those that `fit`. The single Keep uses the same rule, so a blocked, changed or unchecked camera can only be opened. Keep here accepts the new set and nothing else. A camera whose plan, light or people changed as well is left out of "Keep all" and opens with that reason. Test a set change together with a changed action. One undo step.
- A version change still outdates every approval, as today. Only Keep restores it.
- [x] Tests: a moved wall behind the camera fits; the same wall in front is `changed`; one across the view is `blocked`; a floor camera is `made_without_set`; both Keep routes refuse a blocked and an unchecked one; three versions in a row with cameras from each.

## Task 2: Real geometry of a detailed set

**Files:** Create `server/src/services/placeBuild/checkViews.ts`; Modify `buildDetail.ts`; page side in `server/places-runtime/bakePage.js`.

- After a detailed version is baked, the headless page checks each approved camera against the drawn meshes: is the main person visible (rays from 24 samples), does the camera pass through a surface (rays between neighbours of the time sequence of phase 3, path keys included, both sides of a face), is it inside something (a ray through the closed mesh counts its crossings; an odd number is inside, in three directions, two must agree), and do people's feet and paths still hold. Result: the same `CameraProblem[]`.
- Answers are saved under set version and approval id. A camera approved while the build ran, edited since, or met on return to an older detailed version has none: it is `unchecked` until "Check the cameras" (or opening the list) runs the check in the background.
- [x] Test with a small baked place where a detail (an awning) hides a person whom the planned boxes did not hide, a camera deep inside a thick mesh, and one that goes into a wall and back between two samples.

## Task 3: The list

- [x] On the location and, after a change, in Shots: "The set changed. 5 cameras still fit, 2 do not." Keep all 5; each of the others opens its camera with the reason. Built from `recheckCameras`. Next leads to the first that does not fit (`check-cameras` in `sceneJobs.ts`). Shots that already have a take are in the list as well, though `outdatedCamera` leaves them out of Next.

## Task 4: Extend a rough set

**Files:** Create `server/src/services/placePlan/extend.ts`; Modify the plan route (`mode: 'extend'`, `needs: MissingThing[]`), Camera notes. Test `server/test/placePlanExtend.test.ts`.

```ts
/** What an extension did to things that were already there. Empty means it only added. */
export function brokenByExtension(before: PlacePlan, after: PlacePlan): Array<{ id: string; how: 'moved' | 'resized' | 'turned' | 'removed' | 'made_solid' }>;
```

- The model gets the plan and what is needed, and answers with new objects and test cameras for shots the set does not know yet (`applyRepair`'s format). The stored input is first brought up to the present shots, since `checkPlan` wants a test camera for each and refuses unknown ones; old test cameras of deleted shots go (`withoutOldShots`), others stay as they are. An existing id in the answer, an area that shrinks, or a new solid object inside an approved camera or across its view of the main person is a problem for the next attempt.
- Compare to 1 mm and 0.1°. Descriptions may not change either.
- Before it starts: "This may affect 3 approved cameras", with their names. After it: Task 3's list.
- "Extend the set" replaces "Change the set" in the missing-thing note.
- [x] Tests: each kind of change is refused with the id; a new pier for a shot added after the set is accepted, and the detailed build gets that shot's view; six refusals in a row fail and leave the old version in use.

## Task 5: Extend a detailed set

**Files:** Create `server/src/services/placeBuild/addParts.ts`; Modify `rebuildPart.ts` (`keepOtherParts` takes a list of new ids), `proposal.ts`.

- From the latest saved version: extend its plan (Task 4), group the new objects into new parts, build only these in a work folder, bake, and join them with the saved files of all other parts.
- The plan and the parts are saved in one version, or not at all. A locked part stays byte for byte.
- `keepOtherParts` today refuses a changed list of parts. It then accepts exactly the new ids and still refuses a missing or extra one.
- The budget of the whole place still holds; without room it fails before building, and says so.
- [x] Tests: old parts keep their `sha256`; a failure in the second new part saves nothing; rebuilding an extended part afterwards works.

## Decided while building

- The request has `needs` and no `mode`: things to add mean an extension.
- Answers that touch an existing thing are refused with its id, and the thing is put back before the next attempt. Name, period, summary, light and test cameras that still pass are put back without a word.
- Only problems an approved camera did not have before count against an extension. Otherwise one bad camera would block every extension.
- An extended set may hold 12 things more than before, also above 40.
- The dialog names the approved cameras. It opens from the Camera step ("Needs a ladder") and from the location.
- The list is a dialog over the page, not a page of its own. It opens from the notice beside "Shots", from a scene's "Check" button and from the location.

- A camera inside something drawn is refused on approval, also where the plan's box leaves room. If the browser that looks is not available, the boxes alone decide.
- Going from a rough set to its detailed version is no change by itself: a camera fits when nothing drawn is in its way. Between two detailed versions, a part in its picture that was built anew asks for a look.

## Phase check

- `npm run check`, `npm run lint`, `npm test`
- New `e2e/set-changes.spec.ts` with fake planner and builder: extend, the list, Keep all, open a blocked one; undo Keep. Then `places`, `camera-step`, `make-set`, `shoot-and-previs`.
- By eye, with Codex: a step ladder and a wall shelf with jars were added to the rough trial kitchen (27 s), a bench and a pillar box to
  the trial street (4 min). All old things and saved parts stayed the same, byte for byte, and all eight cameras were listed for a look.
  The street was a detailed version made of plain boxes, so how well new parts match a finished set's style is not known yet.
  The bench came out as a closed chest: the plan gave it one solid box, and the builder filled it.
