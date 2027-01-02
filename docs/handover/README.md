# Handover: shot editor and the "Floor 9" walkthrough

Written on 2 January 2027, for whoever continues, person or AI model. It needs no knowledge of the earlier conversation.

**In one minute**

- Shotgraph is being used to make one test film, "Floor 9", step by step, and every pain point is written down: [walkthrough](../walkthrough-floor-9.md).
- Steps 1 to 7 are reviewed. Steps 8 (Edit) and 9 (Export) are on hold.
- The points are sorted into packages A to J. **A (Saving) is built** and waits for the user's review. **B (Shot editor) is in the middle**: slices 1 to 5 of 9 are built.
- **Next: the user looks at slices 3 (Frame), 4 (Take) and 5 (Camera). Then slice 6**, which has no brief yet. Start a slice only when the user says so, and stop after it.
- Branch: `fix/review-findings`, not merged. The whole browser suite has **not** been run on it.

## Read in this order

1. [AGENTS.md](../../AGENTS.md): rules of the code base. Long, but each rule is there because something broke.
2. [Shot editor design](../superpowers/specs/2027-01-02-shot-editor-design.md): approved. Section 9 lists where the prototype is overruled, section 10 the slices, section 12 the user's decisions.
3. The [prototype](../prototypes/shot-editor/NOTES.md): how it should look and behave, and why each field is there or gone. Run it and click through it; it settles most questions.
4. [Walkthrough](../walkthrough-floor-9.md): all pain points and the work list.
5. [Inventory](../shot-view-inventory.md): every control of the old shot view. No control may be dropped without a reason; section 11 of the design gives each its new place.

## Where the shot editor stands

| # | Slice | State |
|---|---|---|
| 1 | Shared frame, and Plan | Built, shown |
| 2 | Plan: Other ways to film it | Built, shown |
| 3 | Frame: panel by selection, lists, Compare, How many, Change it | Built, **waiting for the user's review** |
| 4 | Take: panel by selection, notes at a moment, several at once, track with moments, Compare, play with the shots around it ([brief](slice-4-brief.md)) | Built, **waiting for the user's review** |
| 5 | Camera: set, picture, list, tools and panel ([brief](slice-5-brief.md)) | Built, **waiting for the user's review** |
| 6 | Camera: timeline, easing, Update the plan, corrected words for the models | Open |
| 7 | Camera: recording | Open |
| 8 | Camera: parts of the set, for this shot and for all shots here | Open, large. First try moving and resizing parts of a real detailed set |
| 9 | Camera: separate lamps, from the planning of the set to the panel | Open, large |

The old dial, modes, map and "Fine control" are gone. Easing, "Update the plan", hiding parts of the set and lamps are not there yet: slices 6 to 9.

### Where the code is

| What | Files |
|---|---|
| The room and its slots | `client/src/components/writing/ShotRoom.tsx`, `room/RoomLayout.tsx`, `room/layout/` |
| Shared parts to reuse | `layout/ModelAction.tsx` (button with model, cost, time), `layout/CompareLine.tsx` (line to drag), `layout/MakingPicture.tsx`, `layout/News.tsx` (notices, most urgent first) |
| Plan | `room/plan/`: `LinedScript`, `PlanFacts`, `OtherWays`; server `domain/planMoves.ts`, `skills/storyboard/otherWays.ts` |
| Frame | `room/frame/`: `FrameStep`, `FrameLists`, `FramePins`, `frameSelection.ts` (`WordsSent` is in `room/layout/`); hook `canvas/hud/shot/useShotFrames.ts`, `frameDrafts.ts`; server `services/frameChange.ts`, `domain/framePictures.ts`, `routes/shotKeyframeRoutes.ts` |
| Take | `room/take/`: `TakeStep`, `TakePanel`, `NewTakePanel`, `TakePlayer`, `TakeLists`, `takeNews`, rules in `takeState.ts`, `takeSelection.ts`, `takeJobs.ts`, `aroundShot.ts`, `takeTrack.ts`; `room/FrameAndTake.tsx`; server `domain/takeRequest.ts`, `domain/shotVideoJobs.ts`, `services/videoStrip.ts` |
| Camera | `room/camera/`: `useCameraEditor.ts` (state), `CameraEditor.tsx`, `CameraStageView`, `CameraCorner`, `CameraBar`, `StageTools`, `SceneList`, `cameraNews`, `panel/`, `stage/` (drawing); rules in `measured.ts`, `handMoves.ts`, `cameraPoses.ts`; shared draft `canvas/hud/previs/useCameraDraft.ts` |
| Saving (package A) | `client/src/services/api.ts` (`isAuthoringWrite`), `calmSaveState.ts`, `saveRoutes.test.ts` |

### What was checked, and what was not

After slice 5 (3 January 2027): `npm run check` and `npm run lint` without errors, 796 client tests and 1634 server tests pass. Browser specs `camera-step`, `phone-room`, `shoot-and-previs`, `places`, `where`, `undo-film`, `make-set`, `set-changes`, `linear-flow`, `plan-and-frame` and `write-continuous-pipeline`: all 60 tests passed, the last ones after fixes. `take-step`, `edit-step` and `shot-room` were last run after slice 4.

- The Camera drag test checks that Height previews refresh after a move. In browser tests, wait for the missing-set or missing-place heading before choosing manual setup. A shot with a set also shows the manual button briefly while automatic setup starts.
- One real "Change it" run with Antigravity worked: 64 seconds, only the named thing changed.
- **Not checked by hand:** "Detail the set" in Frame, making several frames with a real model, the end frame with a real model, and the Frame panel in Nodes after the change. Tests with fake providers cover several frames and the end frame.
- **Take, not checked with a real video model:** how well a model follows notes at a moment and "Leave out". Everything was tried with a fake provider, and by eye with two stand-in clips made from the frame.
- **Camera, tried by hand on Floor 9 and its plain set:** moving with the arrows and by the picture, lens, marks, recording, light, Undo, the phone's width. **Not tried:** "Start from the sketch" with a real model, a real phone as the camera, and a detailed (heavy) set.
- **Not run:** the whole browser suite.

## Open problems found on the way

| Problem | Where to start |
|---|---|
| Two browser tests failed once while their test project was set up: `POST …/film-timeline` gave an empty answer, or one without a project. They were the first tests of their workers. Cause unknown. | `e2e/fixtures.ts`, `project`; `.tmp-e2e/worker-N/server.log` right after it happens |
| In a small place (the lift of Floor 9) some choices put the camera behind a wall, and its picture is then grey. That is true: a camera *in* a wall blocks the approval, one *behind* a wall only warns. Hiding a wall for a shot comes with slice 8. | `checkShotCamera`, `cameraStepState` |
| `AGENTS.md` is longer than the 32 KB Codex reads, so Codex misses its end (tests, token use). Put what it must know in the brief, or shorten the file. | `AGENTS.md` |
| Cancel marks a ComfyUI take as "Stopping", but the video server still finishes it. It was like that before. | `services/comfyWorkflows.ts` |
| Starting pictures and cameras still counts as a save (left over from package A). | Walkthrough, "Audit of the queue, left over" |
| The size in the words for the models is the planned one, even when the camera was moved closer by hand. Height follows two different rules. | Design, section 6. Slice 6 |
| The limits of Kling, Higgsfield and Veo are marked UNVERIFIED. | `server/src/services/videoAdapters/capabilities.ts`. Before the first paid take |
| The "Layouts on trial" panel covers the top of the page (development only). It is from other work; the user has not chosen a layout yet. | `IdeaLayoutPanel.tsx`, `useIdeaLayout.ts`; points 2.7 and 2.12. Set `VITE_LAYOUT_PANEL=off` to hide it |

## Everything else the user raised

The walkthrough has each point with its weight, cause and idea, and the user's own words under "Your points". This is the overview, so nothing is forgotten.

| Package | The user's main wishes | Before building |
|---|---|---|
| A. Saving | No false errors, no flicker, a press for every question | Built. Ask for the review |
| B. Shot editor | See above | Slices 6 to 9 |
| C. One way to start AI | The model is asked for wherever AI is used. One way of waiting: same place, model, time so far, Cancel. Frame's button and waiting card are the pattern | Design first |
| D. Story | Structure and model are chosen on the Story page before anything is written. The structure shapes the story. Changing it later offers to retell the story as a new variant. Your own text is one entry in the list of alternatives | Mostly agreed, short design |
| E. Floating bar | Redundant; remove it. Play, Ask AI and the useful warnings of "Left to do" need new places | Short proposal. **The user still expects a final verdict** |
| F. Cast | The same backdrop and light for every person. Looks (how somebody appears in the story) and versions (another try at the same look) are two things; drop the word "variant" there | Design first, except 6.1 and 5.1 |
| G. Shots and frames | Time divided by content; a missing video model is said early; the detailed 3D set is offered at the right moment. "Change this frame" (part of G) is done with slice 3 | Short proposal |
| H. Scene AI | Rethink it: say what the button does, choose a model, use one's own words. The speaker of a line becomes a link to the actor | Design first |
| I. New project | One screen that always lands in Linear | Needs the list below |
| J. Look and small things | Polish, listed by number in the walkthrough | Build |

**Still owed to the user**

1. Steps 8 (Edit) and 9 (Export) of the walkthrough, when they say so. Do a step, write down what you met, let them add points, then go on.
2. A list of **all ways to start a project**. Known from the screen: Blank Canvas, Guided setup, Start Writing, Open Folder. The code has to be searched for more.
3. The verdict on the floating bar.
4. An offer without an answer: default 3D sets with real colours and lamps. The user asked why the app's set looks plainer than the prototype's. Lamps come with slice 9.

## How the user wants to work

- **One step at a time.** Do the step that was asked for, show it, stop.
- **Correct comes before fast.** Never trade the quality of what is generated for speed.
- **Design questions: show two or three variants** that differ clearly, as something to click. Refine one section at a time. Remove what was not chosen.
- **Calm screens.** Show only what belongs to the selection. No lists that repeat, no warnings about what the picture already shows. But no control disappears without a word: say where it went, or why it is gone.
- Labels on fields, pictures for visual choices, main actions in a floating panel at the bottom right. "Make", never "Generate".
- **Plain language** in documents, screens and reports.
- **No real video generation, ever, by an agent.** It costs money; only the user starts it. Test with the fake providers. Single real pictures through a subscription (ChatGPT, Antigravity) have been fine; paid API models have not been used.
- Existing projects do not matter and the app is not released: convert old values or drop them, and leave no code for old formats.
- Commit and push only when the user asks. The repository is **public**: no keys, no personal details, no files of unknown origin. The untracked folder `assets/` with `reference.mp4` was left out on purpose.
- Already decided, do not bring up again: the location's picture stays out of making 3D sets; no trace viewer inside the app; no list of shots in the shot view; the dial and six modes of Camera go.

## How a slice is made

1. Read the section in the design, the same step in the prototype and its notes, and the code as it is now.
2. Write a brief: what is on the screen, in which state, what is saved, rules, tests. [Slice 3's brief](slice-3-brief.md) shows how detailed.
3. One tool builds, **another one** reviews, never both on the same job. Slice 3: Codex built, agy reviewed with [these instructions](review-instructions.md). Slice 4: agy built it in three parts (server, panel, player), Claude reviewed each; that caught a dozen faults, some of which could have paid twice for a take.
   ```bash
   codex exec -s workspace-write "$(cat docs/handover/slice-6-brief.md)" </dev/null
   ```
   ```bash
   agy -p "$(cat docs/handover/review-instructions.md)" --settings scripts/agy-settings.json
   ```
   Both can hit a quota in the middle and leave half the work in the folder. Check `git status` and go on from there. Without these tools, do the same steps yourself and review the diff with fresh eyes.
4. Read the whole diff yourself. Compare the screen with the prototype at 1440 × 900 and at 390 × 844. The first build usually works but looks looser than the prototype.
5. Run the checks, then only the browser specs the slice touches:
   ```bash
   npm run check
   ```
   ```bash
   npm run lint
   ```
   ```bash
   npm run test:client
   ```
   ```bash
   npm --workspace=server test
   ```
   ```bash
   STUDIO_E2E_WORKERS=3 npx playwright test e2e/take-step.spec.ts --reporter=line
   ```
   One Playwright run at a time, and no edits in `client/` meanwhile. Before the merge to main, once: `npm run test:e2e:full`.
6. Update AGENTS.md where a rule changed, and the state in this file and in the walkthrough. Show it, and stop.

## Running it

Needs Node 24, or 22.13 and later on the 22 line. Run `npm install` once. `server/.env` holds keys and is not in git.

The prototype, then open `http://127.0.0.1:5760/` (`?frame=a` and `?take=a` open those steps with examples):

```bash
python3 -m http.server 5760 --directory docs/prototypes/shot-editor
```

The app on its own ports, with its own list of projects, so the user's servers on 3000 and 3030 stay alone. Server first, then the client in a second terminal, then `http://127.0.0.1:5700`:

```bash
PORT=5731 STUDIO_HOME="$HOME/.shotgraph-handover" STUDIO_ORIGINS=http://127.0.0.1:5700 node --env-file-if-exists=server/.env --import tsx server/src/index.ts
```

```bash
STUDIO_CLIENT_PORT=5700 STUDIO_API_URL=http://127.0.0.1:5731 npm --workspace=client run dev
```

Work on a copy of the film: copy `~/Movies/VS_Projects/floor_9` to a scratch folder and open it with Open Folder. The film exists only on the user's machine. This server does not reload: restart it after every change in `server/`.

## The commits of this work

One commit per step, in this order: design and walkthrough documents; fixes from an earlier review together with package A (they were mixed in one folder and could not be told apart safely); slice 1; slice 2; slice 3; this handover, then slice 4 (Take) and slice 5 (Camera). Checks for the first three slices were run together.
