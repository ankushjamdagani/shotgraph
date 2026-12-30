# Phase 5: the Plan and Frame screens

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** Plan shows a diagram until there is a sketch, and Frame shows exactly which pictures it sends.

**Architecture:** one pure function decides the pictures of a frame. The prompt, "Made from", "What the model gets"
and the picture picker all read its answer. Plan and Frame become steps on the shared layout of phase 3.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap.

**Needs:** phases 3 and 4. Screens: PlEmpty, PlWhere, PlNone, PlHome, PlLines, PlDraw, PlCompare, PlMore, PlChanged, PlUpd, PlSk, PlAll; FrFirst, FrMaking, FrFailed, FrPick, FrList, FrCompare, FrPics, FrEndNone, FrEnd, FrStyle, FrSent, FrMore, FrOlder, FrAll.

## Decided while building

- `framePictures` takes the pictures the caller found and only orders and cuts them. `POST …/keyframes/inputs` answers the list and the words for what a frame would be made from now; it saves nothing, so the picker can show what a pick pushes out before anything is saved.
- What a frame was made from is saved as `madeFrom` (`limit`, `sent`, `noRoom`). Freshness rebuilds the prompt with that limit.
- Frames have one look, the film's: the setting "sketch or cinematic" never reached the prompt of a frame, so it is gone from the node canvas too.
- "Made from" has one tile for each picture. The drawing groups people; one tile each shows exactly what is sent.
- Words for a frame that is not made yet are kept while another step or shot is open, until the page is closed.
- "No camera needed" stands only on Camera. Plan always leads on to it.
- The frame of a shot without a camera shows the diagram until there is one.
- The Take half stays in `RoomShoot.tsx` until phase 7 draws it anew. Extra direction, "Guided by" and the move clip are there only.
- The list of sets that changed (SetList) belongs to phase 6.

## Task 0: Refresh

- [x] Check files and signatures against the code after phase 4, write out the steps with code, commit the plan.

## Task 1: One list of pictures for a frame

**Files:** Create `server/src/domain/framePictures.ts`; Modify `server/src/services/storyboardFramePrompt.ts:200-335`, `storyboard.ts:385-387`. Test `server/test/domain/framePictures.test.ts`, `storyboardFramePrompt.test.ts`.

```ts
export type FramePictureRole = 'camera' | 'earlier_frame' | 'location' | 'picked' | 'person' | 'thing' | 'style';
export interface FramePicture { role: FramePictureRole; path: string; name: string; assetId?: string; variantId?: string }
export interface FramePictures { sent: FramePicture[]; noRoom: FramePicture[] }
export function framePictures(input: {
  camera?: FramePicture; earlierFrame?: FramePicture; location?: FramePicture; picked: FramePicture[];
  people: FramePicture[]; things: FramePicture[]; style?: FramePicture;
  skipsLocation: boolean;   // static Insert or extreme close-up
  limit: number;            // 4, or 1 for a model that takes one picture, or 0
}): FramePictures;
```

Order: camera, or without one the nearest earlier frame; location; up to two picked; the main person or thing; a second person; style. A picked picture whose `assetId` is the location or a person takes the place of the app's own picture of it, and is sent once.

- [x] Tests: two picks and a cast of two keep the location; a picked picture of Tomas replaces his own; no asset twice; without a camera the earlier frame is first; an Insert has no location; limit 1 sends the camera and lists the rest as `noRoom`; more people than room are named in `noRoom`.
- [x] `buildStoryboardFramePrompt` numbers its "Reference N is …" lines from `sent`. `MAX_FINAL_CAST_IMAGES` goes. Sketches keep their own path through this file and may still use earlier sketches.
- [x] Generation knows what the model can take; freshness builds the prompt again without knowing (`frameFreshness.ts:20-29`), so a one-picture model's frame would look old at once. Save the `limit` with the frame and use it there. Test: fresh right after making, with limits 0, 1 and 4.
- [x] Save `sent` and `noRoom` with each frame (`frameTakes`, `sketchSchema`'s frame fields). "Made from" of an existing frame shows what was really sent then; before making the next one it is worked out anew.
- [x] A frame made from the plan of a shot without a camera never gets its sketch.
- [x] The prompt hash changes for old frames: expected, they show as older once. Commit "Decide a frame's pictures in one place".

## Task 2: The diagram

**Files:** `server/src/domain/planPicture.ts`, `server/src/domain/shotSpec.ts` (`renderSchematicSvg`), Create `client/src/components/writing/room/plan/PlanPicture.tsx`.

- `planPicture` answers `{ kind: 'sketch' | 'diagram', … }`. The board and the room show the diagram with the label "Diagram".
- It follows the draft while typing, without a save.
- Not counted in "Sketch 1 of 2", no rating, nothing draggable, never `plan.frame`, never sent anywhere.
- [x] Tests: a shot without a sketch has `kind: 'diagram'`; the diagram follows size, move, look and people; nothing in a frame's pictures is ever a diagram.

## Task 3: Plan

**Files:** Create `client/src/components/writing/room/plan/PlanStep.tsx` with `WhoIsIn.tsx`, `SketchTools.tsx`; replace `RoomPlan.tsx`; keep `SketchPad.tsx`, `WhereField.tsx`.

- [x] What we see, In this shot, Where with pictures, Shot type, Seconds, Notes. "Lines are too long" only when one is cut off.
- [x] Under the picture: From the script, Make a sketch, Draw, Compare, Import, rating, "…" with the sketch style.
- [x] Making a sketch says "Camera 2 stays as it is. Sketches are only for comparing."
- [x] After a change to the plan: "Update the camera" or "Keep camera 2", from `planChanges` of phase 2. No question for a change that touches no camera (Notes included in `planFacts`: decide in Task 0 whether they matter to the camera call; today they reach it).
- [x] "No camera needed" moves to Camera. Commit.

## Task 4: Frame

**Files:** Create `client/src/components/writing/room/frame/FrameStep.tsx` with `MadeFrom.tsx`, `PickPictures.tsx`, `StartAndEnd.tsx`, `WhatIsSent.tsx`, `frameNotes.ts`; take the frame half out of `RoomShoot.tsx`. The route behind "See all" answers `framePictures` and the prompt's sections.

- [x] One box: "What should it look like?" before the first frame, "What should be different?" after. Leave out, model and cost shown.
- [x] "Made from" has one entry per picture sent and names what had no room. Picking a picture says what it pushes out, computed with the same function before anything is saved.
- [x] `frameNotes.ts`, pure: rough set, no set yet, one-picture model, in the spec's words, beside the button. A test per note.
- [x] How it starts and how it ends side by side; no end view of the camera says so, with a way to the camera.
- [x] Choosing, comparing (camera, another frame, sketch, how it ends), rating, "…". Older than the camera: Make it again, or Keep.
- [x] "Sketch or cinematic" goes from Frame. Commit.

## Phase check

- `npm run check`, `npm run lint`, `npm test`
- New `e2e/plan-and-frame.spec.ts`: diagram, then a sketch, the approved camera untouched; two picked pictures, "Made from" against the request the fake image provider received; an older frame kept. Then `shoot-and-previs`, `where`, `linear-flow`, `write-continuous-pipeline`, `comfy-generation`.
- By eye: PlAll and FrAll line by line, both themes, 1100, 1440 and 1920 px; the node canvas still makes sketches and frames.

## Risks to check by hand

| Risk | Check |
|---|---|
| "Made from" and the request drift apart | The e2e test compares them; both read `framePictures` |
| Frames lose the story's state (what someone holds) without an earlier frame | Three shots in a row with a held prop, with a fake model: read the words of the prompt |
| Work in `RoomShoot.tsx` for both steps breaks Take | Take's specs run in this phase too |
