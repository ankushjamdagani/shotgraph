# Spec: plan a place from the script (app)

Phase 4, step 2. Move the tested planning code from `experiments/previs-places` (`planInput.mjs`, `planCheck.mjs`, `planSite.mjs`, `planBoxes.mjs`, `prompts-plan.md`, tests in `plan.test.mjs`) into the app and give locations a "Plan this place" action. Leave the experiment files as they are.

**Main idea:** an accepted plan is an ordinary version of a built place, whose detail is plain boxes. Saving, checking, versions, sharing, the picture and the viewer already work for it. Do not add a second store for plans.

## Server

1. `server/src/services/placePlan/{input,check,site,boxes,prompt}.ts`: TypeScript ports. Same rules, limits, numbers and messages; do not loosen or "improve" any check. `interpolateVec3Keys` and `makeShot` come from `server/places-runtime/shot.js` (add a `.d.ts` if needed). Types for plan and input in `server/src/domain/placePlan.ts`. The prompt text is the same except that the answer is returned as JSON only instead of written to a file, and input.json is included at the end of the prompt. `input` also refuses, in one clear message for the user: a location without scenes ("Harbour has no scenes yet."), and no planned shots ("Plan the shots of these scenes first.").
2. `views` (see `validatePlaceViews`, `PlaceViews` in `loadPlace.d.ts`) gains two optional, validated parts, both saved in the manifest and ignored by the checker page:
   - `standIns`: `{ scouts: Record<view, Array<{ name, height, position }>>, track: Array<{ name, height, keys: Array<{ t, position }> }> }`, as `planSite` makes it. This replaces the present refusal of `standIns`.
   - `about`: `Record<view, { label, why? }>`: the shot's label and the plan's `why`. Labels for `high` and `reverse` are not needed.
   Unknown view names in either are refused.
3. A place version gains `kind: 'plan' | 'detail'` (required; no migration, projects are throwaway). Its folder gains `plan.json.gz` with `{ input, plan }`, when the version came from a plan. `placeFiles` returns its path. `POST /built-places` makes `detail` versions.
4. `POST /api/projects/:id/built-places/plan` with `{ assetIds, placeId?, change?, engine?, model? }`, 202 with the job.
   - `assetIds` are locations (1 to 12). With `placeId` the locations are those linked to it plus `assetIds`, the previous plan is read from its current version, and `change` (at most 2000 characters) says what to change. `placeId` without a stored plan: 400.
   - One running place job per location or place: otherwise 409 with a plain message, not `needsDecision`.
   - Refusals from `input` come back as 400 at once, before a job starts.
   - The job: ask the model (`runModelJson`, stateless: every attempt has the full prompt, and after the first also the last plan and its problems), check, at most 4 attempts, then `planBoxes` + `buildSiteArtifacts` and `saveBuiltPlace` with `kind: 'plan'`, `note` = the change text, name = the plan's name (an existing place keeps its name). Timeout 10 minutes per attempt. Invalid JSON counts as an attempt and is told to the model.
   - Phases shown to the user: "Planning", "Fixing the plan (2 of 4)", then those of saving. Cancelling stops the model process.
   - If problems remain after 4 attempts the job fails with "The plan still has N problems: " and the first three messages. Nothing is saved.
   - Traced with `withSpan` like other generation, one parent span for the job, with attempt number and problem count as attributes. Recorded in the generation ledger like a save.
5. The place job record carries `assetIds`, and the normalized project job passes them on, so the client can show it on the right locations.
6. The model call is a parameter of the planning function, so tests need no model.

## Client

- `PlaceSection` without a place: "No 3D place yet." and an `AiActionButton` "Plan this place" (same engine choice as other AI actions). It first asks, in a small dialog, which locations belong to the same place: this one is ticked and fixed, others can be ticked, each with its number of scenes; those without scenes cannot be ticked. Text: "Tick the locations that are part of the same place, such as a street and its sidewalk. Planning takes a few minutes and you can keep working." Button "Plan".
- While it runs: phase, and Cancel, in the section of every location it is for.
- Failed: the message, and "Plan this place" stays. The message goes away when a new job starts.
- A place whose current version is a plan: under the name "Plan: plain boxes, no detail yet", and a button "Change the plan": a dialog with one text field ("What should change?") and "Change". It becomes a new version. "Earlier versions" shows Plan or Detail for each.
- Viewer: buttons for saved views keep their short names. When a view with `about` is current, one line above the buttons shows its label, and `why` below it in smaller text.
- Viewer: when the manifest has `standIns`, simple figures (one capsule body and a sphere head, total height = `height`, feet at `position`, one neutral colour per performer, name label above as a sprite) for the current view. A toggle "People" (on by default), kept while the viewer is open. After moving away from a view the figures of the last view stay. Everything disposed. Put this in `components/places/standIns.ts`, not in the loader.
- `placeJobPhaseForAsset` uses the job's `assetIds` instead of comparing names.

## Tests

- Port every test of `plan.test.mjs` to `server/test/placePlan.test.ts` (vitest).
- Service, with a fake model: accepted first time; problems are sent back and fixed; invalid JSON then good; still wrong after 4 leaves no files and no project change; cancel during a model call; change of an existing plan sends the previous plan and the text, and makes a new version of the same place linked to the same locations; refusal while another job runs for one of the locations.
- Routes: the 400s, 404 and 409 above.
- Views: `standIns` and `about` accepted, unknown view names refused, both present in the saved manifest.
- Client unit: scene counts per location, job to location, version label.

Run at the end, after the last edit: `npm run check`, `npm run lint`, `npm test`. Do not run bare `npx vitest run`; it collects other checkouts. Report real output, and anything left out or decided differently.
