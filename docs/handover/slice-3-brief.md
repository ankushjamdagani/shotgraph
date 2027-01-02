# Slice 3: the Frame step

> Done. Kept as an example of how detailed a brief is. Slice 3 was built from this text.

Repo: this folder. Read AGENTS.md first (most important: the pictures of a frame, which camera a frame is made with, warnings in the shot room, what counts as a save, `data-room-overlay`, phone and sheets, fields 16 px on a phone). Design: docs/superpowers/specs/2027-01-02-shot-editor-design.md, sections 2, 6, 7. The approved look is the prototype: docs/prototypes/shot-editor/app.js lines 1206-1300 (`framePage`, `frPanel`, `frThumbs`, `bigPic`, POPS.from) and its style.css classes `.fr-*`. Use the app's own components, colours and sizes.

The working tree holds a lot of uncommitted work of others. Do not commit, stash, reset, checkout or reformat anything. Touch only what this slice needs. The project is not released: no compatibility code; delete what is replaced (StartAndEnd.tsx, the "…" menu and See all overlay of Frame, and so on).

## 1. Layout

Left, top to bottom: the picture in the film's ratio, as large as the space allows, no black bars beside it; a row with the name on the left and the thumbs (`OutputRating`), Compare and Download on the right; below that two lists. Right: the panel, which belongs to what is selected. Bottom right: the floating main button. Give `RoomLayout` a slot `lists` (wide and phone); place nothing over the picture by hand. Camera and Take keep their look.

Name row: "**Frame 2** Warmer light" (the words it was made with; "Changed from frame 1: <words>"; "Imported"; "From the camera" when there were none), one line, cut off with an ellipsis and the full text in `title`. With New frame selected: "**New frame**" only.

Lists: **How it starts**, each frame a button with its picture and number, a tick on the approved one, "Old camera" / "Old plan" when it is older; closed by the tile **+ New frame**, which stays in view when the list scrolls sideways. Beside it **How it ends**: one tile "+ Set how it ends" until it is wanted, then the same kind of list, with a quiet "Leave out" beside its heading. Frames of the end are called "End 1". Exactly one tile is pressed (`aria-pressed`) over both lists. The selected tile scrolls into view inside its list, never the page. While frames are being made, each has a waiting tile with a spinner.

Selecting: a frame tile chooses it as today (`handleSelectTake`, skipped when it is already the working one) and shows it. New frame is only a state of the screen, kept per shot while the room is open, not saved. A list without frames shows New frame by itself. Put the rule "what is selected" into a small pure module with unit tests. Leaving for Take and coming back shows the working frame.

## 2. Panel when a frame is selected

1. Heading "Change frame 2", one sentence: "Click the picture where something is wrong. What you do not mention stays."
2. Notes: click a spot on the picture, a numbered pin appears there and its text field in the panel gets the focus ("What should change here?"). Each note: number, one-line field (300 characters), remove. At most 8. A new click drops a pin left empty. Pins can be dragged, and moved with the arrow keys when focused (stop the key there: the room uses the arrows for the shot before and after). A quiet button "Add a note" puts one in the middle, for the keyboard. Positions are 0..1 of the picture itself.
3. "For the whole picture" (textarea, 1000), placeholder "She looks more tired".
4. Button **Change it**, with model and cost on it, and the arrow that opens the list of models. Disabled until something is written. Only models that take pictures can do it (`requireReference`); with another model chosen the button says so in the way AiActionButton does ("choose a model").
5. "How it was made": tiles of its pictures (`madeFrom`), or the tile "Frame 1" for a changed one; one line: model, and seconds if known; a bordered box **Words sent along** (closed `details`) with the words, Leave out, and Copy; quiet links: Report for support, and the trace (today "How it was made" in the "…" menu) as "Technical details". An imported one only says "Imported".

Words and notes live outside React like `changeWords` in useShotFrames.ts, by frame id. They are dropped when the changed frame arrives unless changed meanwhile, and kept after a failure or cancel.

## 3. Panel when New frame is selected

1. Heading: "The first frame", "How it ends" (no end yet) or "New frame"; for the last also "The same camera, people and place. The frames you have stay."
2. The direction field with today's labels: "What should it look like?" (none yet), "What should be different?", "How is the end different?". Then "Leave out".
3. Made from: as today (tiles with what each is for, not sent, Add a picture / Change the pictures), plus a toggle "The shot before" when the cut has one with a frame. The note about the rough set stands here and gets a button "Detail the set" which leads to where the set is detailed today (find how other places open an asset's 3D set; do not start a run from here). Without a set: the sentence as today, no button.
4. How many: 1, 2, 4 (radio group), back to 1 when the shot is left.
5. Words sent along: the bordered box, rows from `sentRows`; each row with `from` gets a link there (Plan, Camera, Look: what opens the look today). Copy.
6. Import a picture (today's import). Importing goes to the list whose New frame is selected.

The picture shows what the camera sees, with a small label "What the camera sees"; without a camera as today.

Words for the next frame: one set per end now (key `start` / `end`, no longer by take), falling back to the words, Leave out and pictures of the working frame. Once the frames are there the kept edits are dropped unless they were changed meanwhile. Change the Nodes workspace (`ShotFramesPanel`) along; it must go on working.

## 4. Main button

- New frame selected: **Make the frame** / "Make 2 frames" / "Make the end frame", second line model and cost for all of them, arrow opens the models. Nothing while one is being made.
- A frame selected: "Approve frame 2, go to the take" / "Approve both, go to the take" / "Go to the take" when approved / "Go to how it ends" when the end is wanted and has none (selects its New frame) / "Approve anyway" as today. Disabled while frames are being made.
- "Take back approval" is gone from this screen.

One shared component for "what it does + model and cost + arrow" (room/layout), used by Make and Change; Take will use it later. Cost for n: multiply where the cost is a number, otherwise the words stay as they are ("your subscription"). Add "about 20 s" only when known: the median `madeInSec` of this film's frames by the same model (new optional number on a frame, measured around the provider call).

## 5. Making, several at once

- n frames are n ordinary jobs, each with its own `requestId`, sent in parallel; a newer approved camera is taken over once, before the first. One may fail or be cancelled alone.
- Which arriving frame becomes the working one (server, `updateShotFrame`): only if the selection of that end is still what it was when its job was asked for. So the first of several shows itself, and a frame chosen meanwhile is not taken away. When the first arrives, the screen goes from New frame to it. If somebody is looking at the other end or another frame, the screen stays.
- The hook has to follow several jobs (polling, resuming after a reload, errors). `localErrors` of one job must survive the success of the others.
- In place of the picture (only while New frame of that end, or the frame being changed, is selected): what is made, the model's name, the time so far, "You can leave. It waits here when it is done.", Cancel (cancels all that are left of this request). Other frames can be looked at meanwhile.
- Failed: in place of the picture or, when a frame is shown, as the first of `News`: a sentence ("1 of 4 frames was not made: …"), Try again (only the missing ones), and "Your words are safe".

## 6. Compare

A line to drag over the picture (new component in room/layout; Take will use it). Left of the line: the other picture, right of it: this frame, both labelled. "Compare with [Camera 1 ⌄]" and Done stand in the name row; choices as today: camera first, other frames of this end, sketch, the other end, plus the shot before. Slider role with arrows, Home and End, which must not reach the room's keys. Both pictures lie exactly over each other, also when their ratios differ a little (fit both into the same box, contain). Works on a phone with a finger without scrolling the page. Escape ends comparing first, not the room (see `data-room-cancel`). No notes can be put while comparing. Plan, Camera and Take keep `CompareView` for now.

## 7. Notices

Everything now in `warnings` becomes `News` in `status`, most urgent first, same words and buttons. The sentence "Both frames are approved together." goes away.

## 8. Server

**Changing a frame.** `POST …/keyframes/change`: `{ which, frameId, direction?, notes: [{x,y,text}], marked?: base64 JPEG/PNG, providerId, modelId, workflowId, style?, requestId }`. At least a direction or a note. Its own body limit, like import; decoded at most 6 MB and really an image. 422 for an unknown frame of that end, a model that takes no pictures, or a picture that is missing on disk. It is a job like the others (kind `keyframe`, with `changeOf: frameId`, listed, cancellable, slots per provider, ledger, lineage, trace). It needs no approved camera and no end view, because the frame exists.
- Pictures: 1. the frame itself, 2. the marked copy, only when there are notes and the model takes more than one.
- Words, in a module of its own with unit tests: change picture 1 only as asked and keep everything else exactly: framing, people, faces, clothes, place, light, colours, style. Each note with its number (when the copy is sent) and always also its place in words ("upper left, 22% from the left, 31% from the top"). Picture 2 only shows where the numbers are; none of the numbers or circles may be in the result. Leave out: as for frames, plus the frame's own.
- The client draws the marked copy on a canvas (longest side at most 1600, `toDataURL`, never `toBlob`), numbers as on the screen. The server writes it into a temporary file inside the project that is removed in every case (done, failed, cancelled), and never lists it as media.
- Saved on the new frame: `changedFrom: { frameId, direction?, notes }`. Everything freshness depends on is taken over from the frame it was made from (`promptHash`, `panelSignature`, `styleHash`, `style`, `refinement`, `madeFrom`, `compositionSource`, ratios), so a changed frame is fresh, older or "imported" exactly when its parent is. `prompt`, `negativePrompt`, model, `madeInSec`, trace are its own. A frame changed from an imported one counts as imported for freshness and approval, but is `generated`. Check every reader of `source`, `refinement`, `madeFrom` and `promptHash` (evalDataset, shotVersions, pipelineFlowModel, film map, shotKeyframeRoutes batch) for a wrong answer about changed frames.

**Pictures of a frame** (`framePictures`, the only place that decides):
- New role `other_end`: a frame for the end gets the working start frame, right after the camera: "is how this shot starts: keep the same faces, clothes, place and light. Take the framing and action from the first picture and this prompt."
- New role `shot_before`, only if `refinement.shotBefore` is true: after the picked ones. The approved, else working, end or start frame of the shot before in the cut (only default angles; how slice 2's otherWays finds neighbours).
- As with `earlierFrame`, neither path may enter the `promptHash`: another start frame or a redrawn neighbour must not make a frame look old. The flag itself may count.
- They appear in `/inputs`, in "Made from" ("How it starts", "so both match"; "The shot before", "so both match") and in "Words sent along". `pickEffects` must cope.

**Save rules:** the change route starts a job: sort it into `JOB_STARTS`, in saveRoutes.test.ts, and into the revision list in index.ts as the generate route is treated.

## 9. Phone (360 to 430 px)

One column: picture, name row, the two lists side by side in one row that scrolls sideways, panel, main button at the bottom. Targets 44 px. A tap on the picture adds a note when a frame is selected; the picture stays in view while the note is written. No sideways overflow of the page.

## 10. Tests

- Unit (server): change prompt, pictures sent by limit 1 and 4, `framePictures` with the two new roles, hash unaffected by them, freshness of a changed frame (parent fresh, old, imported), selection rule for several jobs, temporary file gone after success, failure and cancel, validation.
- Unit (client): what is selected, cost for n, notes store, marked copy size, words of the name row.
- Playwright: rewrite the Frame test in e2e/plan-and-frame.spec.ts for the new screen and add: 2 frames at once with one failing and Try again making only the missing one; Change it with one note (what the fake provider got: picture and words) and the old frame still there; the end getting the start frame; Compare by keyboard; notices. Look at the other specs that use Frame (shoot-and-previs, camera-step, take-step, linear-flow, phone-room, shots-filter, edit-step) and adapt what the new screen changes.

Run: `npm run check`, `npm run lint`, `npm run test:client`, `npm --workspace=server test`, then only the browser specs you touched plus e2e/plan-and-frame.spec.ts, e2e/shot-room.spec.ts, e2e/phone-room.spec.ts, e2e/take-step.spec.ts (`STUDIO_E2E_WORKERS=3`). One Playwright command at a time, and no edits in client/ during a run. Servers on 5700, 5731 and 5760 are mine: do not stop them. Never call a real image or video model.

AGENTS.md: update the sentences this slice makes wrong and add at most three, only what a later reader could not guess.

Report: files changed, files to delete, decisions you took where this was silent, what you could not verify.
