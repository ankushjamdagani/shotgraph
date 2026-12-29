# Phase 7: the Take screens and the Shots page

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** Take works like the other three steps, and the Shots page is as close to the canvas as is worth it.

**Architecture:** Take moves onto the shared layout of phase 3. The Shots page was rebuilt on `feature/linear-polish`
a day before this plan, so the first task is a comparison, not a rebuild.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap. Takes are tested with the fake video provider of `e2e/editFilm.ts` only.

**Needs:** phase 5; Part B needs phase 6. Screens: TkNoFrame, TkFirst, TkMaking, TkFailed, TkPick, TkList, TkCompare, TkMore, TkSent, TkCode, TkDone, TkOlder, TkAll; Main, MapBoard2, MapJump2, MapFilter, MapLong, MapShort, BOne.

## Task 0: Refresh

- [ ] Check files and signatures against the code after phase 5, write out the steps with code, commit the plan.

## Part A: Take

**Files:** Create under `client/src/components/writing/room/take/`: `TakeStep.tsx`, `takeState.ts` (pure, a test per state: `no-frame`, `first`, `making`, `failed`, `pick`, `code`, `older`, `done`), `MadeFrom.tsx`, `TakePicture.tsx`, `TakeList.tsx`, `CompareTakes.tsx`, `TakeSent.tsx`. What is left of `RoomShoot.tsx` and `room/shoot/` goes.

- [ ] **1. Asking for a take.** One box: "What happens?" before the first, "What should be different?" after, "Only for the next take", with the lasting line under it and Change. Text typed before there is a frame is kept.
- [ ] **2. Made from.** Frame, camera, its move ("in words" only when nothing carries it: a workflow may take the clip as `cleanMotionReference` instead, so ask the rules in `server/src/domain/takeInputs.ts` and what was really sent), people, sounds timed into the take. A workflow's own picture is one more entry. Model, seed and cost are shown before the button.
- [ ] **3. The picture.** Play, one frame back and on, time, sound, full screen (`useSoleSound`, `data-sound-part`). "Starts on the frame", "Does not start on the frame" or, when the check could not run, nothing; from `firstFrameCheck.ts`, for the frame this take was made from. Action marks: "She steps closer is here" sets one at the present time.
- [ ] **4. Choosing.** One list with rename, delete, archive, show archived, and Use. The main button uses this take and goes on. `activeTake` stays the only source of which is in the film. Compare with another take, the frame or the camera, in step with one another.
- [ ] **5. What the model gets.** One readable page; "New since take 1" compares the saved requests; what the model cannot use is named. Gone: tabs for other providers, "Remove missing cues" (the app drops them and says so). Raw request, trace, bundle and debug file become one "Report for support" file, saved to disk and never sent.
- [ ] **6. Older and code.** "Take 2 still shows the old camera": Make it again, Keep take 2. A code animation shows its own panel.
- [ ] **7.** TkAll line by line against the result. `needsTake` and the board agree with the step for each state.

**Tests:** unit for `takeState` and "new since"; `e2e/take-step.spec.ts` for ask, make, choose, compare, older, code; then `shoot-and-previs`, `comfy-generation`, `comfy-move-clip`, `edit-step`, `linear-flow`.

## Part B: the Shots page

- [ ] **8. Compare.** Put the canvas and the running board side by side at 5, 14 and 194 shots: counts and filters ("Waiting for you", needs camera, frame, take), the scene's row, jumping to a scene, long films, what a card says. Write a table: same, better on the canvas, better today, with the reason.
- [ ] **9. Ask.** Show the user the table and pictures. They choose which rows to build. My expectation, to be checked: the "Waiting for you" filter, "Needs frame" and the jump map are new; the layout stays.
- [ ] **10. Build what they chose.** Rules only in `sceneSteps.ts`, `sceneJobs.ts` and `shotFilter.ts`. "Waiting for you" is work a person decides: approve, pick, check. It leaves out what only needs making. The flight of frames into Edit, the folding of scenes by filters and `showShot` keep working.

**Tests:** `shotFilter.test.ts`, `sceneSteps.test.ts`; `edit-step`, `linear-flow` and the board's specs; 194 shots scroll without dropped frames in both themes.

## Risks to check by hand

| Risk | Check |
|---|---|
| Two players sound at once in Compare | Only the left one sounds, with a switch |
| A take is paid for twice by a double click | The button is off from the first press until the job is known |
| The board's scroll into Edit breaks | `edit-step.spec.ts` with and without a filter |
