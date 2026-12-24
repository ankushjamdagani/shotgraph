# Spec: from a project's script to a place plan

Phase 4 begins by testing whether the app's own data can produce the brief that a person wrote by hand for the first two places. Work only in `experiments/previs-places/`. Do not edit `kit.js`, `describe.js`, `prompts-*.md`, `sites/petrol`, `sites/diner` or `worlds/`. Read `prompts-plan.md` (the format of `plan.json`), `shot.js`, `sites/diner/` and `build.sh` first. Same code rules as before. Nothing may mention a particular film or place.

## Files

- `plan.mjs`: command line. `planInput.mjs`, `planCheck.mjs`, `planSite.mjs`: pure functions, no browser, no model. `plan.test.mjs`: tests.

## `plan.mjs input <project.json> --places <assetId,assetId> --out <dir>`

Writes `<dir>/input.json` from a saved project. Read it only; never write to the project folder. Project shape: `assets` by id (`name`, `category`, `coreDescription`), `nodes` by id; a script node (`stage: "script"`) has `artifacts.scenes[]` (`id`, `locationId`, `slugline`, `timeOfDay`, `objective`, `elements[]`); a scene node (`stage: "scene"`) has `artifacts.scriptSceneId`, optional `artifacts.environment`, and `shotList[]`. Use the project's `activeScriptId`.

Contents: film look (render style, monochrome, and the lines of the style that concern the picture; no layout or typography tokens), `aspectRatio`; places (name, description); performers in those scenes (name, description); and every scene at those places in script order with slugline, time, objective, weather and practicals if any, elements as plain text with speaker names, and its shots: `id`, `label`, `action`, `shotType`, `lens`, `movement`, `travel`, `look`, `lookTarget`, `notes`, `duration`. A shot with its own `locationId` belongs to that place, not to its scene's. Leave out project names, paths, trace ids, frames and anything empty. Fail clearly on unknown assets or places without scenes.

## `plan.mjs check <dir>`

Reads `input.json` and `plan.json`, prints every problem, one per line, exit 1 if any, and writes `problems.json` as `[{shot, object, rule, message}]`. Messages carry numbers a model can act on, for example `H2O7n2-pnl-1 at 1.5 s: The Boy is at x 1.32 of the frame edge (must be within 0.95)`. Rules:

1. **Format:** every field of the format, finite numbers, unknown keys rejected, unique ids matching `^[a-z][a-z0-9.-]{0,40}$`, sizes above 0, 18 to 40 objects, objects and marks inside `area` (20 m margin for objects), every shot of `input.json` exactly once, performers known, exactly one `main` mark per shot unless the shot has no performer.
2. **Time:** keys start at 0, rise, and end at or before the shot's duration. Interpolate with the same easing as `shot.js`; reuse it, do not copy it.
3. **Lens:** every `mm` within 10% of the shot's lens.
4. **In frame:** at 9 even times inside `visible`, the middle of each performer is inside the frame (|x|, |y| at most 0.95 for the main one, 1.1 for others) and in front of the camera. Frame shape from `aspectRatio`; 36 mm sensor width, as `fovFor` does.
5. **Size:** `r` = height of the frame at the main performer's distance / performer's height, at the last camera key. Allowed: ECU up to 0.4, CU 0.15 to 0.8, MCU 0.4 to 1.1, MS 0.6 to 1.6, MWS 1.0 to 2.2, WS 1.2 to 6, EWS from 3; for performers under 0.5 m tall multiply the upper limit by 4. Unknown types are not checked.
6. **Direction:** for `travel` L->R or R->L, the main performer's total movement projected on the camera's right axis (averaged over the shot) is at least 0.3 m the right way. For `still`, the performer moves less than 1 m.
7. **Movement:** Static moves less than 0.05 m; Push-In ends at least 10% closer to its target than it began; Tracking and Chase travel at least 1 m; Handheld and others are free.
8. **Clear camera:** at 25 even times the camera is at least 0.03 m above y = 0, not inside a solid object's turned box grown by 0.1 m, and the line from camera to the main performer's upper half (75% of the height) is not blocked by a solid object in more than a third of the times.
9. **Marks:** feet are not inside a solid box; a mark at the top of a box (within 3 cm) is standing on it. A mark above y = 0.05 must stand on an object, solid or not.
10. **Continuity:** the last mark of a performer in one shot and the first in the next shot of the same scene are less than 6 m apart.

## `plan.mjs site <dir> <name>`

Only if `check` passes. Writes `sites/<name>/plan.json`, `input.json`, `brief.md` and `site.json`:

- `brief.md` in the style of `sites/diner/brief.md`: title, summary, units and axes, a table of objects with position, size, turn and description grouped by `part`, small things, light, where the cameras and performers go (one line per shot in plain words, with the space that must stay free), and the same "Judged on" list, general.
- `site.json`: `ids` = object ids. `track` = the camera of the shot whose camera travels furthest, stretched to fill 0.5 to 7.5 s, and `trackTimes` 0, 2, 3.5, 5, 6.5, 191/24. `scouts`: for every shot its camera at the time of its last key, named `shot-1`, `shot-2` and so on in script order; plus `high` (from a corner of the area, 12 m up, looking at its middle, 24 mm) and `reverse` (the track's middle position, looking the other way). `large`: `high`, the first, middle and last shot, and two track pictures.
- `standIns`: for every scout and the track, the performers' positions at that time: name, height, position, and for the track their keys, stretched the same way.

`makeShot` accepts `standIns` and validates it. `capture.mjs --stand-ins` draws them as plain grey capsules with a round head, a dark front mark is not needed, on top of the same views, into `stand-in-*.png` and `stand-ins.jpg` (a sheet), and never into any other output or the saved place.

## Tests

For every rule one plan that passes and one that fails, on a small invented input. A generated site passes `makeShot`, and its brief lists every object.

## Prove it

Run the tests. Run `capture.mjs --stand-ins` once on the diner with no `standIns` and show the clear message. Finish all edits first; report only output from after the last edit.

Do not read or run anything outside this repository. Real projects are run by the reviewer; test `input` on a small invented project written by the test itself, with two script nodes (only one active), a shot placed elsewhere, and a scene without shots.
