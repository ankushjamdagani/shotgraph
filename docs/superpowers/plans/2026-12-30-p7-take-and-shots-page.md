# Phase 7: the Take screens and the Shots page

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** Take works like the other three steps, and the Shots page is as close to the canvas as is worth it.

**Architecture:** Take moves onto the shared layout of phase 3. The Shots page was rebuilt on `feature/linear-polish`
a day before this plan, so the first task is a comparison, not a rebuild.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap. Takes are tested with the fake video provider of `e2e/editFilm.ts` only.

**Needs:** phase 5; Part B needs phase 6. Screens: TkNoFrame, TkFirst, TkMaking, TkFailed, TkPick, TkList, TkCompare, TkMore, TkSent, TkCode, TkDone, TkOlder, TkAll; Main, MapBoard2, MapJump2, MapFilter, MapLong, MapShort, BOne.

## Decided after phase 6

- **The full design of the canvas** (the user, 2026-12-30, after first choosing to keep the board): small cards with everything on the picture, a band in the colour of each scene, the map of the film over the board and the shot room for films of every length, and the look of the canvas in all four steps of the room. Kept although the canvas does not show it: the button of a scene for its next job, and Next.
- **The map becomes the timeline** (the user, 2026-12-30): frames no longer fly into Edit. The bars of the map move down and grow into the clips.
- **The canvas says "sent" where nothing is sent.** Our video workflows take the start frame, the end frame and the move clip; the camera and the people go in words. The tiles say what is true for the workflow chosen.
- **"Picture the workflow asks for"** is the input the frame goes into. Choosing another picture sends that *instead of* the frame, and the tile says so.
- **A seed that was typed is used.** Until now "Make another take" ignored it. Not set means a new one for each further take.
- **An older frame is settled in Frame.** Take names it, leads there and can keep it, and makes no new take until then.

## Task 0: Refresh

- [x] Files and signatures checked against the code after phase 6.

## Part A: Take

**What the server adds** (`server/src/domain/takeRequest.ts`, pure, shared with the client):

```ts
export type TakeRow = { key: 'action'|'every'|'this'|'scene'|'moves'|'heard'|'people'|'camera'|'look'|'continuity'|'negative'|'length'; text: string };
export type TakePicture = { role: 'frame'|'end'|'other'|'move'|'move_clean'; path: string };
export interface TakeRequest { rows: TakeRow[]; pictures: TakePicture[]; cannot: string[]; model: string; seed?: number }
export function newSince(before: TakeRequest, now: TakeRequest): string[];
```

`prepareMediaJob` builds it beside the prompt (`resolveNodeCreativePlan` hands over the parts it joins), `inspectMediaJob` returns it as `request`, the job stores it, and the take keeps it in `artifacts.metadata.request`. A test holds every row against the prompt that is sent.

**Client files** under `client/src/components/writing/room/`:

| File | Holds |
|---|---|
| `FrameAndTake.tsx` | What Frame and Take share: frames, takes, the job, the flag. Takes the place of `RoomShoot.tsx` |
| `shotFlag.ts` | What is older than what it was made from (was `shoot/shootStep.ts`) |
| `take/takeState.ts` | `no-frame`, `first`, `making`, `failed`, `pick`, `code`, `older`, `done`, and the main button for each |
| `take/TakeStep.tsx` | The step |
| `take/AskForTake.tsx`, `take/useTakeWords.ts` | The one box, the lasting line, the sounds; saved as a draft, kept when somebody leaves |
| `take/MadeFrom.tsx`, `take/takeWords.ts`, `take/useTakeRequest.ts` | Tiles and rows of what is sent |
| `take/CompareTakes.tsx` | Two in step (the player is `RoomPlayer.tsx`) |
| `take/TakeList.tsx` | The list behind "Take 2 of 3" |
| `layout/WhatIsSent.tsx` | The page over the picture, now for Frame and Take |

- [x] **1. The request.** Server part above, and the seed: `newSeed` is random only when `fresh` and no seed was given; `takeBatch` sends none for another take.
- [x] **2. Asking.** Before the first take "What happens?" writes `extraDirection` ("Added to the plan, and sent with every take"). After it "What should be different?" is for the next take only, with the lasting words and Change under it. Works before there is a frame. A sound that left the script is dropped with the next save, and the step says so. Making a take saves the words first.
- [x] **3. Made from**, model, seed, cost and time before the button. What the model cannot use is named.
- [x] **4. The picture.** Player with sound and full screen; "Starts on the frame" / "Does not start on the frame" from `metadata.firstFrameCheck`, nothing without one; action marks on the time line, and "“She steps closer” is here" saves `actionAlignment` at the present time.
- [x] **5. Choosing.** One list: show, Use in the film, Rename, Download, Archive or Restore, Delete, archived ones. The main button uses the take on screen and goes on; for an older take that also keeps it. Compare with a take, the frame or the camera (its move clip when there is one); one of the two sounds.
- [x] **6. What the model gets**, "New since take 1", what a take was sent, and "Report for support" (`/debug-bundle`, a download).
- [x] **7. Older and code.** "Take 2 still shows the old camera": Make it again, Keep take 2. A code animation has its own panel.
- [x] **8.** TkAll line by line. `needsTake` and the board agree with the step. `ShotBundlePanel` and `ShotGenerationReview` stay for the node workspace.

**Tests:** unit for `takeState` and "new since"; `e2e/take-step.spec.ts` for ask, make, choose, compare, older, code; then `shoot-and-previs`, `comfy-generation`, `comfy-move-clip`, `edit-step`, `linear-flow`.

## Part B: the Shots page

- [x] **9. Compare.** Put the canvas and the running board side by side at 5, 14 and 194 shots: counts and filters ("Waiting for you", needs camera, frame, take), the scene's row, jumping to a scene, long films, what a card says. Write a table: same, better on the canvas, better today, with the reason.

| What | Board today | Canvas | Better |
|---|---|---|---|
| Layout of scenes and cards | Large cards, one row or more a scene | Smaller cards, tinted scenes | Kept as it is (the user) |
| The scene's next job | One button on each scene, and one for the film | None | Today |
| Filters | Camera, Frame, Take, with counts | The same, and "Waiting for you" | Canvas: today "Frame" mixes frames to approve with frames to make |
| Shots a filter leaves out | Stay in their scene, dimmed | Hidden, "2 of 6 shots" | Canvas for long films; dimming keeps the order in view |
| Finding a scene in a long film | Scrolling (204 shots are about 35 screens) or Find | A strip of the whole film that shows what waits, with a preview | Canvas; at 5 and 14 shots it adds nothing |
| Several cameras, frames or takes | Seen only inside the shot | "3 takes" on the card | Canvas |
| Choosing a version on the card | Approve or pick a take on the card | Also steps through versions there | Canvas is quicker, the room shows them larger and can compare |

- [x] **10. Ask.** Show the user the table and pictures. They choose which rows to build. My expectation, to be checked: the "Waiting for you" filter, "Needs frame" and the jump map are new; the layout stays.
- [x] **11. Build what they chose.** Rules only in `sceneSteps.ts`, `sceneJobs.ts` and `shotFilter.ts`. "Waiting for you" is work a person decides: approve, pick, check. It leaves out what only needs making. The flight of frames into Edit, the folding of scenes by filters and `showShot` keep working.
  Built: “Waiting for you”, “Needs frame”, hidden shots with “2 of 6 shots”, the map with its preview, versions and approving on a card, playing a card or a scene, the map into Edit, and the new look of the room. With 205 shots the page works 5 ms per scrolled frame; the rest of what a test browser needs is painting without a graphics card, also with the board hidden.

**Tests:** `shotFilter.test.ts`, `sceneSteps.test.ts`; `edit-step`, `linear-flow` and the board's specs; 194 shots scroll without dropped frames in both themes.

## Risks to check by hand

| Risk | Check |
|---|---|
| Two players sound at once in Compare | Only the left one sounds, with a switch |
| A take is paid for twice by a double click | The button is off from the first press until the job is known |
| The board's scroll into Edit breaks | `edit-step.spec.ts` with and without a filter |
