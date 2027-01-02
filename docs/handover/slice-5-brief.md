# Slice 5: the Camera step

Repo: this folder. Read AGENTS.md first (three.js, a shot has several cameras, one camera draft, what the Camera step shows, warnings, steps of a person, cameras in a 3D set, phone, `data-room-overlay`, panel drafts). Design: docs/superpowers/specs/2027-01-02-shot-editor-design.md, sections 2, 4 (not 4f and 4g), 9, 10. Approved look: docs/prototypes/shot-editor/app.js (`fieldsOf`, the toolbar, the list, `#vcam`), style.css, and "Camera step" in NOTES.md (the later "looks" win over the earlier ones). Copy the components and the wording of Frame and Take (`client/src/components/writing/room/frame/`, `take/`, `layout/`).

Rules: never call a real image or video model; fake providers only. No compatibility code. Delete what is replaced. Do not commit, stash, reset or reformat. `assets/` at the root is not ours. Words on the page are plain and short, without dashes as punctuation.

Not in this slice: rows of the timeline, easing curves, Update the plan, corrected words for the models (6); the new recording view (7); hiding, moving or adding parts of the set for one shot (8); single lamps (9). What the app can do today in those areas must still be possible.

Built in four parts: A data and sums, B the 3D stage, C the step on a wide page, D phone, states, clearing away and tests. Do only the part you were asked for.

## What was measured

Apple M2 Pro, Chrome, three real detailed sets, set 1700 × 1120 and picture 680 × 382, milliseconds per frame:

| Set | draws / triangles / lamps | today, one picture 1920 × 1080 | both, shadows drawn twice | both, shadows drawn once | only the set | both at half size |
|---|---|---|---|---|---|---|
| diner | 922 / 1.66 M / 14 | 34 | 33 | 30 | 17 | 19 |
| kitten | 1301 / 2.3 M / 0 | 13 | 19 | 10 | 6 | 9 |
| gas station | 523 / 1.4 M / 24 | 62 | 56 | 53 | 36 | 27 |

Lamps cost the most, not triangles. Picking by a ray takes under 8 ms. Copying the small picture to a canvas of its own takes about 2 ms. So two areas from one renderer cost no more than today's one picture, if B2 is kept to.

## A. Data and sums

Server (`server/src`), with what reads it:

**A1. Corner sides.** `front_three_quarter` and `rear_three_quarter` are the corners on the same side as `right`. Add `front_three_quarter_left` and `rear_three_quarter_left` (mirrored angles) to the camera's `side`, `PREVIS_SIDE_ANGLES`, `PrevisSideName` and the screen-direction rules in `shotSpec.ts`, the prompt and schema for a planned camera, and every other reader (grep `three_quarter`; the ones in `assets.ts` and `skills/asset` are something else).

**A2. Where in the picture.** `camera.inFrame?: 'left' | 'right'` (absent is the middle). `planPrevisCamera` turns the camera on the spot, so that what it is framed on stands a third from that edge: by `atan(tan(hfov / 2) / 3)`, hfov from the frame's own fov. Not for a mount, an over-the-shoulder view or an overhead. The same for every moment of a move.

**A3. Everyone.** `camera.everyone?: true`. Then all `groupSubjects` are framed instead of the first, for every size, without `anchor`; the first subject still gives the side. Choosing one person removes it.

**A4. Shake is a field of its own.** `camera.shake` exists (0 to 1). `handheld` is no longer a move of a camera: wherever a movement in words becomes a `RehearsalMove` for a camera, "handheld" gives `static`, and the camera gets `shake: 0.3` if it has none of its own. Remove `handheld` from `RehearsalMove` and the special case in `planPrevisCamera`. In the plan, Handheld stays something one can choose (`PLAN_MOVES`), a word in the plan. The video model must still be told "handheld" when the camera shakes, and no longer when shake was set to none. `reframe` must not lose a shake somebody chose when size or lens changes.

**A5.** All new fields travel with the camera everywhere it is saved, compared, copied and approved (`cameraChanges`, `rebaseFraming`, the approval's fingerprint). The Nodes workspace keeps and shows them, even where it has no control.

Client, pure modules in `room/camera/` with unit tests:

**A6. `measured.ts`**: what a pose is, seen from what it is framed on: `size` (one of `SIZES` or `{ near }`), `side` (one of eight, or degrees), `height` (one of `HEIGHTS`, or degrees above or below), `turn`, `tilt`, `position`. A name counts within a tolerance (side 12°, height 9°, size 12 % of the distance). The planned camera for a name must measure as that name: test every size, side and height with a person who stands, one who sits, and a small thing.

**A7. `handMoves.ts`**: poses out of poses, no React: `goAround(pose, centre, dx, dy)`, `lookAround`, `slide`, `closer(pose, centre, factor)`, and `withOne(pose, centre, { size | side | height })`, which changes one of the three and keeps the others. Plus `toShifts`, a thin use of `shiftsTo`, and `movePath(path, atKey | 'all', from, to)`: the same change for one point of a path or for all.
How a named choice is applied: nothing was moved by hand (offsets are zero): only the stored field changes, as today. Otherwise: store the field and keep the rest through `withOne` and `toShifts`.

**A8. `dials.ts`** gets what the panel needs in place of stops: the eight sides with names (In front, Front left, Left, Back left, Behind, Back right, Right, Front right; left is the left of the picture's subject as in `PREVIS_SIDE_ANGLES`, check it and test it), seven sizes (`macro_detail` "Detail", only for a thing), viewpoints (free, over each person's shoulder, through each person's eyes; with one person too, looking at the nearest thing), moves in groups with `HAS_AMOUNT` (Camera moves: Push in, Pull back, Rise, Sink, Go around, Follow. Camera turns: Turn left, Turn right, Look up, Look down, Whip turn. Lens: Quick zoom, Dolly zoom. And Still), background (Soft, A little soft, Sharp as an aperture), shake (None, A little 0.3, A lot 0.7).
Lens: any whole millimetre from 8 to 300; check that `lens` takes "42mm" everywhere. "Keep the size" is what a lens change does today. "Zoom" keeps the camera's place: new lens plus the shifts that hold the pose.

Checks: `npm run check`, `npm run lint`, `npx vitest run client/src`, `npm --workspace=server test`.

## B. The 3D stage

New folder `client/src/components/writing/room/camera/stage/`. The Nodes canvas keeps `PrevisViewport3D`; nothing there changes except what is said in B6.

**B1. `SetStage`**, a plain class without React (`setStage.ts`), and `SetStage.tsx`, a thin component that owns it.
- One `WebGLRenderer` and one scene, built as `PrevisViewport3D` does (`setupPrevisScene`, `configurePrevisRenderer`, `acquirePlace`, `stagePlaceWithLight`, `updatePrevisPlaceLight`, `applyRehearsalBlocking`, `applyPrevisCutaways`, `updatePrevisSubjectMarkers`). Two cameras: the viewer's, and the shot's (`trajectory.evaluate`, with its near plane).
- Two places on the page: `main`, the renderer's own canvas, and `small`, a 2D canvas the component hands out through a callback ref or portal, so that it can stand in another column or in a sheet. `swapped` says which of the two shows the set. The renderer's canvas never moves in the DOM and is never mounted again.
- A frame: draw what belongs in `small` into the lower left corner of the renderer's canvas with viewport and scissor, `drawImage` it over, then draw `main`. In `main` the camera's picture keeps its shape, with black around it.

**B2. When it draws.** Only when something changed, at most once per animation frame (`requestAnimationFrame`, no loop while nothing moves).
- The viewer only looked around: only the set, unless the set is in `small`.
- Everything else: both.
- `shadowMap.autoUpdate = false`; `needsUpdate` only when a person, a thing, the light or the scene changed or time moved, and then once for both pictures.
- While something is dragged or playing: pixel ratio 1. 150 ms after the last change: once more, sharp (`min(devicePixelRatio, 2)`, on a phone 1.5).
- What is drawn is a function of the time in the shot. The clock is only used to advance the playhead while playing, as today.

**B3. Only in the set, never in the camera's picture** (put it on a layer, or switch it around each draw): the camera itself as a small body, its cone with the frame's shape, what it looks at (a point with a thin line), its path as a line with its points, a thin outline around the selected thing, handles, names.
**Walls between the viewer and the scene fade**: the parts of the set (plan `objects`, by their box) that the line from the viewer to the scene's middle or to the selected thing crosses, and that are taller than 1.2 m or a roof, are drawn at 12 %. Materials are shared with the cache and other viewers: never change one, use copies kept per material, and put the originals back before the camera's picture is drawn and on disposal. In a detailed set find the meshes by `userData.id` up the chain of parents.

**B4. Selecting.** `select(id)` and `onSelect(id)`; ids: `camera`, `target`, `mood`, `sun`, `object:<id or name>`, `part:<id>`. A click (moved less than 4 px) takes the first hit among camera body, people, things and parts; a faded part is not hit; a click into nothing selects `camera`. Two clicks: `goTo(id)`. Hidden people and things are not hit.

**B5. Handles.** One `TransformControls`, for Move or Turn:
- camera and target: Move on three axes, Turn around two (turn and tilt);
- people: Move on the floor, Turn around the upright axis; things: Move on three axes, Turn upright;
- parts of the set: selectable, no handles in this slice.
While dragging, the stage shows the result at once and calls `onDrag(change)`; on release `onDrop(change)`, as sums in metres and degrees: the step saves. Escape or a lost pointer puts it back.
Orbit, pan and zoom with `OrbitControls` on whichever canvas shows the set. `viewFrom('corner' | 'above' | 'side')`: framed on the people and things, from a corner, straight from above, from the side; the walls in between fade. `goTo(id)`. `viewerPose()` for "Put the camera where I look from".
Drag on the camera's picture: pointer events go out as `onPictureDrag({ dx, dy, phase })` and the wheel as `onPictureWheel`, only when it has the focus or is large; the step decides what they do.

**B6. Large picture, recording, flying.** `VirtualCamera` keeps the recorder and the keys. Give it a prop `surface` in `bare`: when set, it draws no `PrevisViewport3D` and tells `onPreview(path | undefined)` instead, which the stage shows as the shot's path. So recording, the phone as the camera, and W A S D Q E work as today over the stage.

**B7. `snap(variants, size)`**: pictures of this very shot with one thing changed: `{ trajectory }`, `{ object }` (one person or thing replaced; the rest of the scene stays) or `{ light }`. Drawn at 320 wide, one per turn of the event loop (`MessageChannel`, AGENTS.md), only while nothing is dragged or playing, each given to the caller as a data URL when it is ready; can be aborted; afterwards everything is as before, the light included. Kept by a key of everything the picture depends on, for this shot, at most 60.

**B8.** Loading a set, a set that could not be loaded (Try again), no WebGL (`onUnavailable`), a lost context (built again once it is restored), size changes by `ResizeObserver`, and everything disposed on unmount. In development effects run twice.

Tests: what can be told without WebGL (which pictures to draw, shadows, pixel ratio, cache of `snap`, which walls fade, ids up the chain) as pure functions with unit tests.

## C. The step on a wide page

**C1. Layout.** `RoomLayout` gets a form for this step with slots: `scene` (the list), `stage`, `tools` (over the stage), `corner` (the camera's picture with what stands at its foot), `playBar`, `fields`, `status`, `action`. Columns at 1440: list 200 px, stage, right column 346 px with the picture in it. Under 1100 px the list starts hidden. The stage fills the height above the play bar. Nothing scrolls but the list and the panel.

**C2. List "In the scene"** (`SceneList.tsx`): as 4a and the prototype. Camera; People, Things, Light (Mood, Sun) and the parts of the set grouped by `part`, closed at first. Names of parts from their ids (`wall.right` is "Right wall", `phone.handset` is "Phone handset"): a small pure function with tests. Parts can be selected and gone to; the panel then shows name, size and "Belongs to the set. It is changed there, for every shot", with Open the 3D set. Eye: people and things, by what exists today for leaving somebody out and bringing them back; if only leaving out exists, a person who was taken out stays in the list with the eye closed while they belong to the shot's plan. Plus menu: what `BlockingEditor` can add today, and Add something to the set (`ExtendSetDialog`). Find, hide the list, arrow keys between rows, Enter goes there.

**C3. Tools** (`StageTools.tsx`), signs with names and keys as in 4b: Move W, Turn E | From the corner 1, From above 2, From the side 3, Go to … F | Put the camera where I look from | Names | Thirds in the picture | Open the 3D set. Keys work when no text field, menu or dialog has them; C swaps, Space plays. Show a key in the tooltip only.

**C4. The camera's picture**: drag by the chosen sign (goes around, looks around, slides), wheel goes closer or back; Enlarge swaps; Compare (what can be compared today, in `CompareView`) and Full screen; "…" as 4c, with what today's menu has, and Delete this camera (route exists; asks first; not for the only one). Below: "Camera 1, approved".

**C5. Panel** (`CameraPanel.tsx`, `SubjectPanel.tsx`, `LightFields.tsx`, shared `Field.tsx`): 4d and 4e, one line per field, one open at a time, in place, thin border. Choices are pictures from `snap`, with a quiet placeholder of the same size until they arrive, and a name under each. Everything can be reached with the keyboard.
- "Custom, near medium": from `measured.ts`. Diamond where a field changes during the shot (only a path or the steps of a person do that); a click goes to the next mark.
- Movement: pointing at a sign or focusing it for 200 ms plays that move in the camera's picture, without saving; leaving it puts the picture back. A path of its own is "Custom path", with Even or Smooth speed, Make it smoother, and Use a simple move.
- Lens: ruler 14 to 135 on a logarithmic scale with the usual lenses marked, a number field 8 to 300, a drawing of what it takes in, Zoom or Keep Mara's size.
- Place and Turn: numbers, in metres and degrees, saved on Enter or leaving the field.
- With the playhead on a point of the path, the head says "Mark 2 of 3, only this moment changes". Otherwise a change counts for the whole path.
- Moments (action marks) are a field at the end, as today in Fine control, until slice 6.
- What the models are told, folded.
- Plan differs: one quiet word under the field ("Plan: chest up") that takes the plan's value.
- Person: steps are chosen on the play bar; what is changed counts for the step nearest to the playhead. Walks, and looks at, as in `PeoplePanel`. Mood and sun through `useCameraLight`; its question what a light counts for stays.
- Reset in the head, when something changed.
**C6. Play bar**: To the start, mark before, play, next mark, time, scrub with the marks of what is selected, Add or Remove mark, and with the camera selected Draw (a path on the floor, seen from above) and Record. A person: Add a step.
**C7. Warnings**: in `status`, one sentence with its buttons, then "2 more" (`News`, as in Frame and Take). All of today's notes stay, except "partly out of the picture", which is gone with `outOfPicture`. Order: what stops the approval first. The main button is off with the reason beside it.
**C8. Draft.** Everything through `useCameraDraft`, `useCameraActions`, `useShotSet`, `useCameraLight`. A drag saves once, when it ends. Undo of a drag is one step.

## D. Phone, states, clearing away, tests

**D1. Phone** (`usePhone`): the camera's picture is `main` and large; The set and In the scene are sheets (`data-sheet`), the set seen from above with Move for people and things; the panel's fields below; choices as a row that scrolls sideways. Recording by turning the phone or with fingers stays as it is. Parts of the set are not listed. Dragging the picture goes around.
**D2. States** 4h: `CameraWaiting` in the new layout. "Start from the sketch" also when there is a set and no camera yet, if the shot has a sketch.
**D3. Delete** `Dial`, `CameraMap`, `FineControl`, `PeoplePanel`, `LightPanel` (keep `useCameraLight` in a file of its own), `OtherCamera` and `OtherStill` if nothing needs them, the dial parts of `dials.ts`, `outOfPicture`, `addPoint` and drawing in `bare` if unused, and CSS and tests of these.
**D4. Tests**: `e2e/camera-step.spec.ts` rewritten for the new step; helpers in `e2e/steps.ts` (`cameraControls`, `cameraDial`, `cameraMore`, `openWarnings`, `expectWarning`) become what the new step needs, and every spec that uses them is moved over: places, undo-film, phone-room, shoot-and-previs, make-set, set-changes, write-continuous-pipeline, plan-and-frame, where. Do not run Playwright; say which specs you changed.
