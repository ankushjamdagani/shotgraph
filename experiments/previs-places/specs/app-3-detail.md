# Spec: build the detail of a planned place, rebuild or lock one part (app)

Phase 4, step 3. The proven version is in `experiments/previs-places`: `build.sh`, `rebuild.sh`, `prompts-first.md`, `prompts-next.md`, `prompts-zone.md`, `KIT.md`, `capture.mjs` (stills, sheet, report) and `placeStore.mjs` (`validateAndPrepareProposal`, `expandNodeIds`, `collectReachableRefs`, bounds and share of the budget in `place.mjs`). Move it into the app; leave the experiment files as they are. Steps 1 and 2 are in `server/src/services/{builtPlaces,placePlan/*}.ts`, `server/src/routes/builtPlaceRoutes.ts` and `client/src/components/places/`.

## Model with a work folder

`runCodexFolder(prompt, { cwd, images, sessionId, model, signal, timeoutMs })` in `runners/codexRunner.ts`: `codex exec` with `workspace-write`, `--cd`, `--skip-git-repo-check`, not ephemeral, stdin closed; with `sessionId` it uses `exec resume <id>`. Returns the last message, session id (from the "session id:" line) and token use. Errors carry the CLI's own reason, as `runCodexImage` does (a usage limit must reach the user in those words). Traced like the other calls. Only Codex can do this today: the routes refuse other engines with "Building detail needs Codex." and check access with `requireProviderAccess`.

The work folder is a new directory under the project's `.studio/place-work/<jobId>/` and is removed when the job ends, however it ends. Old ones are removed when the server starts a new job for that project. Files the model reads are copies; the server reads back only the one expected file, by name, as a regular file (not a link), at most 16 MB.

## Build detail

`POST /api/projects/:id/built-places/:placeId/build` `{ rounds?: 1..4 (default 4), engine?, model? }`, 202 with the job. The place's current version must have a plan (400 otherwise). Same one-job-per-place rule as planning.

1. Folder: `brief.md` and `site.json` (without `standIns` and `about`) from `buildSiteArtifacts`, `KIT.md`, `kit.js`, `describe.js`, `environment.js`. `KIT.md` moves to `server/places-runtime/`.
2. Round 1 with the first prompt. After every round: validate `world.json` with `validatePlaceSource`, then bake it once, asking `bakePlace` in `bakePage.js` for pictures of all views in the same page (JPEG, 1280×720, from the source, before merging). Build the contact sheet with ffmpeg the way `capture.mjs` does (3 columns; use the app's ffmpeg helper). Report: errors, missing and duplicate ids against `site.ids`, and **measured cost next to each limit** (draws, triangles, compressed MB, lights), plus the ten most expensive zones.
3. Next rounds: `prompts-next.md`, the sheet and the large frames as images, `report.json` in the folder. Add to the prompt: the measured cost with limits; when over a limit, getting under it comes first, with the ten most expensive zones named.
4. A round is good when it has no errors, no missing or duplicate ids, and is within the limits. The last good round is saved with `saveBuiltPlace` as a `detail` version, with the plan data and the full `views` (including `standIns` and `about`). If the last round is not good, up to 2 more rounds, told only to fix that. If still not: save the last good round if there is one, otherwise fail with the numbers or first errors.
5. If the model fails after a good round (usage limit, timeout), save that round, with note "Stopped after round N: <reason>", and finish as complete. With no good round: fail with the reason. Cancelling saves nothing.
6. A model that leaves `world.json` missing or unreadable gets that as the round's error; it counts as a round.
7. Phases: "Building, round 1 of 4", "Looking at the pictures, round 1 of 4", then those of saving. 20 minutes at most per round.

## Rebuild and lock a part

- `BuiltPlace.locked: string[]` (zone ids; optional, default none). PATCH accepts `locked`; ids must exist in the current version. Locks stay when the version changes; ids that no longer exist are ignored.
- `POST /built-places/:placeId/parts/:zoneId/rebuild` `{ ask (1..2000), engine?, model? }`, 202. Refused: locked part (409, plain message), unknown part (404), empty ask (400), current version is a plan (400).
- Folder and prompt as in `rebuild.sh`/`prompts-zone.md`, with pictures of the place as it is (all views, plus the sheet). The model writes `proposal.json`. Apply **all** checks of `validateAndPrepareProposal`, the 0.5 m bounds check and the budget check with the same limits; at most 3 attempts, each told the exact reason of the refusal.
- Saved as a new `detail` version with note = the ask. Every other zone must keep its sha256; if one differs, fail and save nothing.
- Building all detail again while parts are locked: refuse with 409 "Unlock N parts first." (a new build replaces everything).

## Client

- Under a plan: button "Build detail" (primary), next to "Change the plan". Confirmation: "Codex builds the place in up to 4 rounds. It takes about 20 minutes and uses your Codex plan. You can keep working." On a detail version: menu item "Build again from the plan".
- Changing the plan of a place with detail makes a new plan version; the detail stays under "Earlier versions". Show "Change the plan" in the menu for detail versions too, when the version has a plan.
- Viewer, for detail versions: a click (not a drag) on something selects its part: outline box around it, and a small panel with the part's name (`wall.low` → "Wall low"), "Rebuild this part" (a field "What should change?" and "Rebuild"), and a "Lock" switch with "Locked parts cannot be rebuilt." Escape or clicking the sky clears the selection before it closes the viewer. Picking uses the zones' roots; the selected object must not be a stand-in.
- While a job runs for this place, the viewer shows its phase and the buttons are off. When a new version arrives, the viewer loads it and keeps the camera where it was.

## Tests

Fake Codex runner that writes files into the folder; real headless bakes with the small sources used in `builtPlacesService.test.ts`.

- Four good rounds: prompts of rounds 2 to 4 have the measured cost, images exist when the model runs, one version is saved, the folder is gone.
- Over a limit, then fixed; never fixed with an earlier good round; never fixed without one; model failure after a good round and in round 1; missing file; a link instead of a file; cancel mid-round.
- Every refusal of the proposal check, ported from `placeStore.test.mjs`; a good rebuild changes only that zone's sha256; a refused proposal is retried with its reason.
- Locks: rebuild refused, build-all refused, survive a new version.
- Runner: argument list for a first call and a resume; usage-limit text reaches the error.
- Client unit: part names, selection rules, which buttons show for plan, detail and running job.

Do not change `server/src/services/placePlan/{prompt,plan,repair,check}.ts`; a real run of them is in progress.

Run at the end, after the last edit: `npm run check`, `npm run lint`, `npm test` (not bare `npx vitest run`). Never run the real Codex. Report real output and anything left out or decided differently.
