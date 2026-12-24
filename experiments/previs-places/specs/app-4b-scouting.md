# Step 4b: scout a built 3D place and use the view as the shot's camera

The place viewer (`client/src/components/places/PlaceViewer.tsx`) becomes the scouting screen. Opened from a location, it lets people walk, fly, change lens and height, show a frame guide and save bookmarks. Opened from a staged shot ("Look around" in `PrevisFloatingHud.tsx`), it also starts at that shot's camera, shows that shot's people, and can write the view back to the shot.

Read `PlaceViewer.tsx`, `standIns.ts`, `placeModel.ts`, `PrevisFloatingHud.tsx` (search `placeViewerDialog`, `changePath`, `optics`), `VirtualCamera.tsx` (`write`, `move`) and `server/src/domain/previs/camera.ts` first. Do not change `VirtualCamera.tsx`, the camera path format or `places-runtime/`.

## 1. Pure scouting maths: `client/src/components/places/scoutCamera.ts`

No React and no DOM. Unit tested in `scoutCamera.test.ts`.

- `interface ScoutPose { position: Vec3; target: Vec3; fov: number }`. `fov` is the vertical field of view of the **frame**, in degrees.
- `lookBy(pose, dxPx, dyPx)`: turns the view about its own position, keeping the distance to the target. Pitch is limited to ±85°. Dragging right turns the view as `move` in `VirtualCamera.tsx` does.
- `stepBy(pose, held: ReadonlySet<string>, dtSec, mode: 'walk' | 'fly')`: W/S/A/D plus E/Q. Speeds in m/s: walk 1.6, fly 4, times 3 with Shift. Clamp `dtSec` to 0.1. Diagonals are not faster. In `walk`, movement is horizontal only (looking down must not slow it) and E/Q do nothing. In `fly`, W follows the view direction and E/Q move straight up and down. Position and target move together. Positions stay within ±600 m.
- `atHeight(pose, groundY, heightM)`: puts the camera `heightM` above `groundY`, moving the target by the same amount.
- `canvasFov(frameFov, frameAspect, canvasAspect, margin = 0.9)`: the vertical field of view the canvas needs so that the frame fits inside it with the margin, and `frameRect(frameAspect, canvasWidth, canvasHeight, margin = 0.9)` returning `{ left, top, width, height }`. The two must agree: a point on the frame's edge projects onto the rectangle's edge. Test this with a real `PerspectiveCamera` for 16:9, 9:16 and 2.39:1 frames in wide and tall canvases.

## 2. Viewer

New optional props:

```ts
shot?: {
  label: string;
  aspect: number;                 // of the shot's frame
  optics: CameraOptics;           // its real sensor
  start: ScoutPose;               // the shot's camera at the playhead
  people: PlaceStandInPose[];     // feet positions at the playhead
  playheadSec: number;
  onUse: (pose: ScoutPose, how: 'replace' | 'key') => void;
};
onSaveBookmarks?: (bookmarks: PlaceBookmark[]) => Promise<{ ok: boolean; message?: string }>;
```

- **Modes** "Orbit", "Walk", "Fly" (one button group, `aria-pressed`, label "Move"). Orbit is what exists today and is the default without `shot`. With `shot` the default is "Fly". Switching mode never moves the camera; when returning to Orbit set `controls.target` to the pose target. OrbitControls is disabled in Walk and Fly.
- Walk and Fly: drag to look, keys to move. The canvas gets `tabIndex=0`, focuses on pointer down and has a visible focus outline. Ignore keys while Ctrl or Cmd is held or when a text field has focus. Clear held keys on blur and when the dialog closes. Run a `requestAnimationFrame` loop only while a key is held.
- Walk keeps the height above the ground: cast a ray straight down from 0.5 m above the camera's current ground height + camera height, take the nearest upward-facing hit (`normal.y > 0.5`), and ignore stand-ins and name labels. Step up at most 0.6 m at once: a higher hit is a wall or a car, so keep the previous ground. With no hit keep the previous ground. Do not add wall collisions.
- **Lens**: 18, 24, 35, 50, 85 mm buttons and a number field (8 to 300). With `shot` use `verticalFov(mm, shot.optics)` and `verticalFovToFocalLengthMm`; without it use `placeFov`. Changing lens keeps position and target.
- **Height**: number field in metres above the ground (0.05 to 60, step 0.1) showing the current height, and it can be edited in every mode.
- **Frame guide**: with `shot` it is always the shot's aspect ratio and on by default; without it, off by default and 16:9. Drawn as four dark translucent bars plus a thin outline over the canvas (`pointer-events-none`). When on, the canvas uses `canvasFov`, so the picture inside the guide is exactly what the shot will show. Resizing keeps this true.
- Clicking a part to select it still works in Orbit only.
- **Bookmarks**: the saved views row gains the place's bookmarks after the planned views, plus "Save view" (when `onSaveBookmarks` is given). It names it "View N" and immediately shows a small text field to rename it: Enter saves, Escape keeps the default name and must not close the dialog. The active bookmark offers "Rename" and "Delete". Failures show in an alert and keep the typed text.
- **With `shot`**: start at `shot.start`, show `shot.people`, and show two buttons at the right of the bottom bar: "Use as shot camera" (primary; replaces the shot's camera with this still view) and "Add key at 1.47 s". Both call `onUse` with the current pose and close the dialog. Choosing a planned view or bookmark changes the camera only; the people stay the shot's own.
- The camera, mode and lens survive a new place version while the dialog is open, as the camera does today.
- Keep the picture uncovered: controls live in the bar below it and wrap on narrow screens. Use the shared `Button` and existing colour tokens. No new colours.
- Everything created is disposed. Do not add another WebGL context.

## 3. Storage

- `server/src/domain/builtPlace.ts`: `placeBookmarkSchema` = `{ id, name (1 to 80, trimmed), position, target, mm (8 to 300) }`, coordinates finite within ±600; `BuiltPlace.bookmarks?: PlaceBookmark[]`, at most 40, unique ids. `mm` is always for the 36 mm sensor of `placeFov`, so a bookmark means the same view in every shot; convert through the field of view when the shot has another sensor.
- `PATCH /api/projects/:id/built-places/:placeId` accepts `bookmarks` like `locked`. They belong to the place, not a version, so building, rebuilding and switching version keep them. Check every place that writes a `BuiltPlace` object and make sure none drops them.
- `castApi.ts` `patchPlace` accepts `bookmarks`; `PlaceSection.tsx` passes `onSaveBookmarks`.

## 4. Previs

In `PrevisFloatingHud.tsx`, only when the shot is staged:

- `start`: the camera of the current draft at the playhead (evaluate the same trajectory the viewport uses). `people`: `samplePrevisObject` for each performer at the playhead, converted from centre to feet.
- `onUse(pose, 'replace')`: `changePath({ easing: 'linear', keys: [{ at: 0, position, target, fov }] })`. `onUse(pose, 'key')`: add or replace the key at the playhead (same 0.001 s rule as `VirtualCamera.write`) and keep the others; with no path yet, start from the trajectory's keyframes as `write` does. Put this in a small pure function beside `scoutCamera.ts` and test it.
- Both go through the existing draft, so Undo and autosave work and no new route is needed. Bookmarks saved from here use the same PATCH.
- Disable both while the shot is playing, recording or approving.

## 5. Tests

- `scoutCamera.test.ts`: turning, pitch limit, walking while looking down, equal diagonal speed, Shift, height, frame fit (section 1), adding, replacing and first key.
- `server/test/builtPlaceRoutes.test.ts` or `builtPlaceDomain.test.ts`: bookmarks saved, limits refused, kept after a new version and after a version switch.
- `e2e/places.spec.ts`: extend the staging test's setup into a helper and add one test: open "Look around" from the staged shot, change the lens to 50, save a view and rename it, press "Use as shot camera", wait 4 s, check the stored path has one key with the 50 mm field of view for the project's sensor, reload, and check the bookmark is still offered. **Write it but do not run it**: Claude runs browser tests.

Checks to run and pass: `npm run check`, `npm run lint` (no new warnings: 49 today), `npx vitest run <file>` for your files, then `npm test` once. Wait for it to finish, then report: files changed, decisions the spec left open, anything not done.
