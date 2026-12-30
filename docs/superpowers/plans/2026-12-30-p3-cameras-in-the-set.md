# Phase 3: cameras inside the set, and the Camera screens

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** a camera is planned for the real set, checked against it, and worked on in the screens of the canvas.

**Architecture:** a new service, `shotCamera/`, asks for people, movable props and a camera, never for scenery. Pure
functions decide whose each thing is and check the solved move against the set's boxes. The Camera step gets its own
components in the shot room on a layout that Plan, Frame and Take will share; the node canvas keeps its card and uses the same service.

**Tech stack:** as phase 0, plus three.js on the client.

**Global Constraints:** those of the roadmap.

**Needs:** phase 2, the corrected canvas, and these screens in `.design/`: CpS1, CpFailed, PlFail, CpB1, CpB2, CpBHigh, CpB3, CpBRec, CpBAft, CpB4, CpB5, CpBSk, CpBMore, CpBFine, CpDone, CpNone, CpBPlan, CpBAll and the new states.

## Task 0: Refresh

- [x] Correct the canvas (roadmap, "The screens"). The corrected screens are a page of their own, "With one 3D set per place" (`Set*.dc.html`); the first two pages are unchanged. Where a screen exists on both, the new page wins.
- [x] The user looks at the page. No code before that.
- [x] Export the screens to `.design/` (HTML and PNG).
- [x] Check Part A against the code after phase 2: "What the code says" below. It wins over the task texts.
- [ ] Before each task, write out its steps with code. Check Part B the same way once Part A is reviewed.

### What the code says (checked 2026-12-30 at `cbf2a88`)

| Task | The plan assumed | The code | So |
|---|---|---|---|
| 1 | A prop has a kind | `kind` is optional on an object, and `normalizeGeneratedPrevis` turns some kinds into others | `shotThings` runs after `normalizeGeneratedPrevis`; an object without a kind counts as a prop |
| 1 | `attachedTo` on an object | The object schema is strict | Add it to `layoutFields`; `parts()` in `shotSet.ts` then carries it by itself |
| 1b | Targets are never saved | The client and the approved snapshot solve the camera again from the saved layout (`planPrevisCamera`, `rehearsalCameraFrames`), without the set | Code saves the things the camera aims at in the camera: `camera.targets?: { name, position, size, facingDeg }[]`, at most 4. `resolvePrevisCameraSubjects` and the lookups by name in `previsLayout.ts` read them. They stay out of `objects`, so they are not drawn, listed or inherited |
| 1b | | `applyChanges` drops a subject that is not among the objects and puts people in its place | It must also accept a name in `camera.targets`, or a close-up of a door becomes one of a person after the first save |
| 2 | Five functions to move | All five are private in `placePlan/check.ts` (lines 151-215). `isStandingOn` allows 3 cm and the shot check 5 cm | Move them unchanged, with the tolerance as an argument that defaults to 0.03 |
| 2 | One frame of reference | A set's marks are feet; a stand-in's `position` is its centre (`feetToCenter`) | The check takes the feet from `position[1] - size[1] / 2`, and from the pose for sitting and lying |
| 4 | `planShotCamera` replaces the copy | `startCameraJob` and `runPrevisBatchJob` each call `stageShotInPlace`, and phase 2 fills a camera made for the job | Both call `planShotCamera` outside the project write, and fill the camera inside it, as today's generated path does |
| 4 | "No camera here" | A click adds the camera first, marked `making` | `ifNone` counts a camera that is being made as one, inside the same project write that would add it |
| 5 | People and movable props are inherited | `inheritedLayout` starts from the scene's old stage, whose chairs and tables are also in the set | For a camera with `stagedIn`, only performers are inherited. Props of earlier shots go to the model as continuity, not into the layout |
| 5 | `hideSet` is a user's choice | `stageShotInPlace` also writes `hideSet: true` on every placed camera | Whether the old scenery shows follows from `stagedIn` alone; the field goes |
| 6 | The frame takes light from the scene | `storyboardFramePrompt.ts:423` describes the scene's rig, seen from the approved camera | Both must come from the approved snapshot, or the direction is right and the light is another shot's |

## Part A: the camera and its rules (server)

### Task 1: Whose is it

**Files:** Create `server/src/services/shotCamera/ownership.ts`; Modify `previsLayout.ts` (`attachedTo?: string` on an object: the name of the vehicle or person it belongs to). Test `server/test/shotCamera/ownership.test.ts`.

```ts
export interface MissingThing { name: string; kind?: PrevisObject['kind'] }
/** Takes the set's things out of a shot's answer, and says which of them the set does not have. */
export interface ShotAnswer { layout: PrevisLayout; needsFromSet: string[] }   // the model's answer, as a strict schema
export function shotThings(answer: ShotAnswer, set: PlacePlan): { layout: PrevisLayout; missing: MissingThing[] };
```

| Kind | Rule |
|---|---|
| actor, bird, vehicle | the shot's |
| building, road, bridge, barrier | always the set's |
| wall, door | the set's, unless `attachedTo` names a vehicle in the shot |
| table, chair, prop, anything else | the shot's, unless the set has the same thing within 1 m |

"The same thing" compares the words of the name with the set object's `id` and `what`, singular, ignoring colours and articles. A dropped thing is missing unless the set has such a thing anywhere. The plan's own words decide nothing here.

A model told not to return fixed things will leave a missing pier out, not name it. So its answer also has a list of its
own, `needsFromSet: string[]`, apart from the drawn objects. `missing` is that list plus what was dropped, less what the
set has. A `prop` over 3 m on two sides, or one that a person stands on, is treated as fixed whatever its kind says.

- [x] Tests: street, house and road are dropped and not missing when the set has them; a pier is dropped and missing; a pier named only in `needsFromSet` is missing too; a train carriage's walls survive; a wall attached to nothing does not; a chair 0.5 m from the set's chair goes, one 4 m away stays.

### Task 1b: Filming a thing of the set

An empty street, a door or a pier can be the subject, but the solver looks for subjects only among the shot's own objects
(`resolvePrevisCameraSubjects`, `planPrevisCamera`), and approval refuses a subject that is not there.

- [x] `PrevisLayout` for solving gains read-only `targets: PrevisObject[]`, made from the set's objects by `setTargets(set: PlacePlan)`. Everything that looks up a subject gets them: `completePrevisCamera`, `pickKeySubject`, `constrainPrevisToSpec`, the solver, `validatePrevisAgainstSpec` and the markers. Otherwise a close-up of a door becomes one of the person beside it. They are never saved with the shot, drawn, listed under People or passed to the next shot.
- [x] Tests: an establishing shot without people, and a close-up of a door of the set: both solve and can be approved, the door also with a person standing next to it.

### Task 2: Checks against the set

**Files:** Create `server/src/domain/placeGeometry.ts` (moved out of `placePlan/check.ts`: `toLocalBox`, `pointInTurnedBox`, `segmentIntersectsTurnedBox`, `isStandingOn`, `isFeetInsideSolid`), `server/src/services/shotCamera/check.ts`. Test `server/test/shotCamera/check.test.ts`; `placePlan.test.ts` stays green unchanged.

```ts
export type CameraProblemCode = 'camera.in_solid' | 'feet.in_air' | 'path.through_wall' | 'lead.hidden' | 'person.unplaced';
export interface CameraProblem { severity: 'block' | 'warn'; code: CameraProblemCode; who?: string; what?: string; atSec?: number }
export function checkShotCamera(input: { layout: PrevisLayout; trajectory: CameraSplineTrajectory; set: PlacePlan; plan: ShotPlan; durationSec: number }): CameraProblem[];
```

It reads the move from the same trajectory that is drawn, easing included, never from keyframes alone. `camera.in_solid`
blocks: it takes every path key and 24 times, and tests the line between neighbours too (`segmentIntersectsTurnedBox`),
or a fast camera would jump through a thin wall. The rest warn and use the samples. Feet allow 5 cm. `lead.hidden` needs the main person hidden for more than half the shot, and is left out for a plan with a reveal or a POV. A mounted camera is not checked against its own vehicle.

- [x] Tests, one per code, both sides of each limit; a camera that only passes through a wall mid-move blocks and names the time. The approve route answers 422 with the blocking ones; warnings come back with 200.

### Task 3: The planning call

**Files:** Create `server/src/services/shotCamera/prompt.ts`, `server/src/services/shotCamera/plan.ts`. Test `server/test/shotCamera/plan.test.ts`.

```ts
export interface ShotCameraResult { layout: PrevisLayout; path?: CameraPath; missing: MissingThing[]; unplaced: Array<{ name: string; suggest: Vec3 }>; problems: CameraProblem[]; traceId?: string }
export function planShotCamera(options: {
  project: FilmProject; projectRoot: string; previsId: string; planId: string;
  set?: PlacePlan;            // undefined: plain floor
  signal?: AbortSignal; callModel?: typeof runModelJson;
}): Promise<ShotCameraResult>;
```

- Input: set objects (`id, what, center, size, turn, solid`), the shot's spec, cast with heights, people's end positions from the shot before at this location (camera that counts), the set's test camera as "a suggestion, not an order". No sketch, no reference picture, no other shot's scenery.
- Output schema: `ShotAnswer`, with `attachedTo` on objects; the prompt forbids fixed things and lists those the set has.
- Order: `shotThings` → spec corrections as `generatePrevisLayout` does today → camera solver → `checkShotCamera` → one retry with the list of problems → return with what is left.
- People the plan names but the model left out are `unplaced`, each with a free spot near the main person.
- [x] Tests with a fake model: scenery in the answer never reaches the layout; one retry only, and it holds the problems; still blocked after it, the camera is saved with its problem and cannot be approved; a cancelled job saves nothing; nothing in the input holds a sketch's address.

### Task 4: One way to set a camera up

**Files:** Modify `previsBatch.ts`, `placeShot.ts`, `placeStaging.ts`; `POST …/shots/:planId/cameras`.

- With a set: `planShotCamera`. Phase 1's copy of the plan's camera ends here, and so does its reason `set.shot_missing`: later shots work. `buildCameraPath` went too: the suggestion is the set's own keys, as they are (`suggestionInput`). Without a set: the old path until phase 4.
- The saved camera holds `missing`, `unplaced`, and the set's version it was planned for (`stagedIn` of phase 2).
- `POST /cameras { ifNone: true }` starts nothing when the shot has a camera here, a job for it is active, `needsNoCamera(plan)`, or there is no set. The check and the registration of the job happen together, so two calls make one camera.
- [x] Tests: twice at once gives one job; a shot added after the set gets a camera in it.

### Task 5: Draw props in the set, and end `hideSet`

**Files:** `client/src/utils/three/cameraSpline.ts` (`setupPrevisScene`), `previsFrames.ts`, `PrevisViewport3D.tsx`, `shotSet.ts`, `placeStaging.ts`, `BlockingEditor.tsx`, the `set-visibility` route.

- In a set, draw everything in the shot's own layout. The scene's old scenery is not part of it: with a set, `inheritedLayout` returns performers and movable props only.
- Hiding the vehicle or head that carries the camera works in a set (`applyPrevisCutaways` gets the drawn proxies). The set's own walls are never cut away.
- `hideSet`, its route and its checkbox go.
- [x] Client tests: a prop and a person are drawn in a set; the car a camera sits in is hidden and its seat is not.
- [ ] A capture test proves that the inside view of a car in a set is not black (in `camera-step.spec.ts`).

### Task 6: Light for one shot

`resolveRehearsalContext` uses `camera.lightRig ?? previsAt(...).lightRig`. Route: `PUT …/cameras/:cameraId/light { lightRig | null }`, where null goes back to the scene's light. The light of all shots here is saved as before (`PATCH` of the Previs, with `locationId`), and the page counts the approved cameras it affects itself, with `sceneChangeReach`; neither needs a route.

The frame prompt takes its light from the scene (`storyboardFramePrompt.ts:264,348,418`, `sceneSetting.ts:41`): with an approved camera it takes it from the adopted snapshot, for the words and for freshness.

- [x] Tests: two shots with different light: prompt and picture agree for each; a change of the scene's light leaves the frame of a camera with its own light current; one shot's light leaves the others `current`; all shots' light skips a camera with its own.

## Part B: the Camera screens (client)

**File structure,** under `client/src/components/writing/room/`:

| File | Holds |
|---|---|
| `RoomLayout.tsx` (exists) | Gains a bar over the picture and a play bar under it. Shared by the four steps |
| `layout/VersionBar.tsx` | "Camera 2 of 3", previous, next, "…"; the same for sketches, frames, takes |
| `layout/CompareView.tsx` | Two pictures side by side, with what to compare with |
| `layout/PlayBar.tsx` | Play, time, scrub |
| `camera/CameraStep.tsx` | Which state is shown, and nothing else |
| `camera/cameraState.ts` | Pure: `cameraStepState(project, shot, jobs)` → `no-camera-needed`, `no-set`, `making-set`, `set-failed`, `setting-up`, `failed`, `ready`, `plan-changed`, `set-changed`, `done` |
| `camera/useCameraDraft.ts` | The draft, its autosave (`signature`), undo key |
| `camera/HowClose.tsx`, `WhichSide.tsx`, `HowHigh.tsx`, `Movement.tsx`, `People.tsx`, `Light.tsx` | One dial each |
| `camera/RecordMove.tsx` | Record, after recording: smoother, points, words |
| `camera/FineControl.tsx` | Numbers, film camera, blur, points, names |
| `camera/CameraNotes.tsx` | Missing thing, no place yet, checks, rough set |

`PrevisViewport3D` stays the only 3D view. The node canvas keeps `PrevisFloatingHud`; it loses what the spec removes.

### What the code says about Part B (checked 2026-12-30 at `3798c27`)

| Task | The plan assumed | The code | So |
|---|---|---|---|
| 7 | The four steps need a new shared layout | Plan, Camera, Frame and Take already share `RoomLayout` (picture, tray, fields, action) | Extend `RoomLayout` with a bar over the picture and a play bar. No `StepRoom` beside it |
| 7 | `VersionBar` replaces every picker | `CameraBar` holds the camera picker; Frame and Take have their own, with ratings and deletion | Only Camera moves to `VersionBar` now. Frame and Take follow when their own screens are built |
| 7 | The editor can be split by screen | `PrevisShotWorkspace` holds draft, save, approval, capture and three layouts (panel, workspace, room) in one function | First move draft, save, approval and capture to `useCameraDraft.ts`, used by both the node canvas and the room. The `room` layout then leaves `PrevisFloatingHud` |
| 8 | Opening is one event | `go()` is the only way in from inside the room, but `openShot` keeps the Camera tab while passing, and `handleInitializePrevis` creates the Previs first | `RoomTarget.opened` is set by `go`'s caller and is never kept: a second render or a reload counts as passing. `ifNone` is sent once per shot and opening |
| 8 | `making` says it all | A camera left by a server that stopped still says `making`; `useMaking` in `CameraBar` asks the job | `cameraStepState` takes the job's answer as input and never reads `making` alone |
| 9 | Dials slide freely | Size, side and angle are fixed names (`side` has six, `angle` four) | A dial has named stops and snaps to them. In between is what dragging the picture is for |
| 9 | "Over his shoulder" and "his eyes" exist | `shoulder: true` films the first subject over the second; `mount: 'pov'` is someone's eyes | Which side sets `subjects` order, `shoulder` or `mount`, and clears the other two. With one person those stops are absent |
| 9 | "How far" exists | Every move has one fixed amount in `planPrevisCamera` (push 1.15 to 0.85, turn 26°, rise 0.55 rad) | New `camera.amount?: 'little' \| 'lot'`; left out is "Some", which is today's move exactly |
| 9 | People and dials save together | People go through `useShotSet` (blocking), dials through the camera's settings; both open at once is what `rebaseFraming` is for | Side, height and amount stay framing edits (`forceShot`). Size, lens and move stay settings |
| 10 | The words must be stored | `cameraMoveWords` works them out from the path, and the server does so again for the take | Shown, not edited and not saved, so they can never differ from the move |
| 10 | Arrow keys and scrolling | The recorder knows W A S D, Q and E, and dragging | Add arrows and the wheel to `move()` in `VirtualCamera` |
| 11 | "Move it out" is there | Nothing moves a camera out of a wall | The button pulls the solved camera toward its subject until `checkShotCamera` is content, and saves it as a path. It is not shown if no such point exists |
| 12 | Dropped moves can go | `REHEARSAL_MOVES` also reads the words of a script | Only the choices go. `parseRehearsalMove` and the solver stay as they are |

### Tasks 7–12, one commit each

- [x] **7. Shared layout** with today's Camera content inside it: no behaviour changes, screenshots at 1100, 1440 and 1920 px in both themes.
- [x] **8. States:** `cameraState.ts` with a unit test per state, then the screens. Opening Camera on purpose posts `{ ifNone: true }`: from the tab, a shot's own Camera button, or "Go to the camera". `onTargetChange` carries `opened: 'asked' | 'passing'`; Next and the filmstrip pass `passing`.
- [x] **9. Dials.** How close moves size and lens together; Which side also "goes around" the subject; How high shows the side view; Movement has the twelve moves, how far (a little, some, a lot) and seconds; People: stand, sit, crouch, kneel, lie, walk to, look at, "Change for: only this shot / every shot", add a person or thing; Light: presets, warmth, strength, "All shots here / Only this shot" with the count. Every value goes through `reframe` or `shotChanges`.
- [x] **10. Record a move.** Press, move with mouse and keys while the shot plays, it stops by itself. The path is stored; `cameraMoveWords` gives the words shown and sent.
- [x] **11. Notes and checks beside the button.** Blocked says why and disables Approve; warnings leave it on. "Needs a pier, which this set does not have": **Change the set** (opens the location, until phase 6 adds Extend) and Change the shot. "Tomas has no place yet": Put him here, Leave him out.
- [x] **12. "…" and what goes.** Take back approval, Open the 3D set, Fine control, Undo, Start again from the plan. Gone: "Stage in …", "Stage all", "Leave the 3D place", preview quality, chase, dolly zoom, whip pan, crash zoom and drone dive as choices, copy to and from the plan, the 180° line, stand-in colours. A plan that names a dropped move still works and shows its name.

Built differently from the plan:

- The node canvas keeps "Set up in <place>", because opening a shot there sets nothing up by itself. "Leave the 3D set" is gone.
- The steps of a 3D set being made wait for phase 4, which rebuilds how sets are made.
- On a phone the buttons at the foot take much of the screen. Phase 8 tightens that.

## Phase check

- `npm run check`, `npm run lint`, `npm test`
- New `e2e/camera-step.spec.ts`: a film with a set gets a camera inside it; opening Camera sets up once, Next and the filmstrip start nothing; light for one shot; two cameras compared; a camera in a wall cannot be approved. Then `shoot-and-previs`, `places`, `previs-handoff`, `where`, `move-clips`, `comfy-move-clip`, `linear-flow`, `undo-film`.
- By eye in both workspaces: an interior, a street with a moving car, a held prop, a camera inside a car. Keyboard only, once through.
- A Codex review of Part A before Part B starts. Done 2026-12-30: 12 findings, all fixed. A plan edited while its camera is made does not throw the camera away: it is saved and marked as older than the plan.
- A Codex review of Part B. Done 2026-12-30: 17 findings, all fixed. It also asked for a still camera to step back until somebody who crosses stays in the picture. Tried and dropped: an upright close-up of a 2 m walk became a wide shot. The size stays as asked, and the step says who leaves the picture, when, and offers to follow them.
- A camera inside a car and graphics memory, looked at in rendered pictures on 2026-12-30. Two faults found and fixed: cameras that aim at a head looked over people who sit, and each closed 3D view kept its graphics context.

## Risks to check by hand

| Risk | Check |
|---|---|
| "The same thing" drops a prop the shot needs | Read `missing` and dropped names for ten shots of a real script with a cheap text model |
| Two places write the draft (dial and drag in 3D) | Drag, then dial, then undo, twice |
| Graphics memory: the place is loaded again on each camera switch | `renderer.info.memory` after 20 switches |
| Old controls that only existed in the big panel are lost | Table CpBAll against the finished step, line by line |
