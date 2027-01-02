# Slice 4: the Take step

Repo: this folder. Read AGENTS.md first (the Take step, words for a take, refused and lost video jobs, what counts as a save, warnings in the shot room, one thing sounds at a time, `data-room-overlay`, phone). Design: docs/superpowers/specs/2027-01-02-shot-editor-design.md, sections 2, 6, 8, 9. Approved look: docs/prototypes/shot-editor/app.js from `// ==== TAKE` to `tkSelect`, its `.tk-*` and `.fr-*` classes in style.css, and "Take step" in its NOTES.md. Copy how Frame was built (`client/src/components/writing/room/frame/`, `layout/`), in layout, components and wording.

Rules: never call a real image or video model; fake providers only. No compatibility code. Delete what is replaced. Do not commit, stash, reset or reformat. `assets/` at the root is not ours.

It is built in three parts, one after the other: A server, B the step and its panel, C playing and comparing. Do only the part you were asked for.

## A. Server

**A1. What a take is asked.** The review and generate input of `/shot-video/:providerId/:action` (`shotVideoInput`, `ShotVideoRequest`, `MediaJobInput`) gets three optional fields beside `note`:
- `notes`: at most 8 of `{ atSec: number >= 0, text: 1..300 }`, sorted by time;
- `leaveOut`: string, max 500;
- `after`: id of the take it is asked from. It must be a take of this shot, else 422. Not part of the prompt.

and for generate only: `group`: string, max 64, the same for all takes asked with one press.

- The prompt gets the notes as one part after `this`: "At 0.8 s: she lifts it slower." each on a line, in front of them "What was wrong in the take before, and what it should be:". New key `notes` in `TAKE_ROWS` after `this`.
- `leaveOut` is added to the negative prompt, after what the look leaves out, without doubles. With a workflow that has no input for it, `takeCannot` already says so; it must also say it when only `leaveOut` is there. It counts for the review id like everything else that is sent.
- The job keeps `asked: { note?, notes?, leaveOut?, after? }` and `group`, and the saved take has `artifacts.metadata.asked`.

**A2. Jobs of a shot.** `GET /api/projects/:id/shot-video/:providerId/nodes/:nodeId/jobs` answers `{ jobs }`, oldest first: every job of this shot without a take that is on its way, and every `complete` one asked from the room (it has a `group`) that was never saved (`saved`). A lost one (`submitting` with an error) is left out when a job of a newer group was started for this shot after it: somebody decided about it then. A job the server died on comes back as failed (nothing was sent) or lost. The filter is `domain/shotVideoJobs.ts`. `latest` stays for the Nodes workspace.

**A3. Notes on a take.** `VersionNode.takeNotes?: { id, atSec, text }[]` (max 8, text 0..300), only on a `footage` node with media; through the existing `PATCH /nodes/:nodeId`, undoable ("Changed the notes on a take", `editLabels.ts`). `atSec` may not be later than the take. They are not part of any signature or freshness, and do not make anything stale. Copies of a take (`reuse-take`) leave them out.

**A4. Pictures for the track.** `GET /api/projects/:id/nodes/:nodeId/strip`: one JPEG with 10 pictures side by side, each 160 px wide in the clip's own ratio, taken from the middle of ten equal parts of the clip. For a take: its video. For a shot: the camera's move (`sourceRehearsal.clips.standInsUrl`). Made with ffmpeg the first time and kept in `.studio/cache/strips/` under a name made from path, size and change time; written to a temporary name and renamed; two requests at once make it once. 404 with a sentence when there is no video, ffmpeg is missing or the file cannot be read. It saves nothing in the project. Paths go through `containedPath`. It must load from an `<img>`: see how media is served and do the same about the token.

**A5. Lines spoken in a take.** Today a shot with nothing chosen (`shotPerformanceBeatIds` undefined) sends no lines, although the plan gives it some (`beatIds` of the plan). From now on undefined means: the spoken lines (dialogue) among the plan's `beatIds`; a list, also an empty one, is the user's choice. Do it in one place (`shotGenerationBrief.ts`), used by the prompt, by the bundle and by the brief route, and have the brief route say for each line whether it is in this shot (`inShot`) and whether it is on. Check every reader of `shotPerformanceBeatIds`. An existing take must not turn stale by this. `PATCH …/shot-brief` without `performanceBeatIds` leaves the lines as they are.

**A6. Sorting.** New routes go into `client/src/services/saveRoutes.test.ts` / `api.ts` as needed (the GETs save nothing).

Tests for all of it next to the existing ones (`server/test`): prompt and rows with notes and leaveOut, with and without a negative input; `after` refused; filter of jobs (running, lost, lost and decided, two groups); notes validation and that nothing turns stale; strip made once, and 404; default lines, empty list, chosen list.

Checks: `npm run check`, `npm run lint`, `npm --workspace=server test`.

## B. The step and its panel

**B1. What is selected.** As in Frame (`frameSelection.ts`): a take, or **New take**. New take is only a state of the screen, per shot, while the room is open; without takes it is selected by itself. Leaving for Frame and coming back shows the take. The rule is a small pure module with tests.

**B2. Several takes at once.** A new hook for the room, `room/take/useTakeJobs.ts`, takes the place of `useTakeGeneration` there (the Nodes workspace keeps that one). Models and workflow as there. One press makes 1, 2 or 4: one review, then that many `generate` with `fresh`, the same `group`, in turn. It follows all of them, goes on after a reload through the new list (A2), and saves the finished ones with `attach`, one after the other. Nobody may pay twice: the button is off from the press until the jobs are known. Words are saved first (`saveOpenEdits`), as today.
- **Failed** ones (refused, so nothing was charged): "1 of 2 takes was not made: …", Try again makes only the missing ones, with the same words.
- **Lost** ones (`submitting` with an error): "It is not clear whether the take was started", the sentence as today, and "It is not there, make it". **Never Try again.** While one is lost no other take can be made in another way.
- **Made but not saved**: Try again only saves.
- Which one shows: the first to arrive, and only if the user still looks at where it was asked from (New take, or the take it was asked from). `onView('take')` as today only when it was asked from Take and the user did not go on to another shot.

**B3. Panel, a take selected** (sections like Frame's panel, in this order):
1. Name, a mark "In the film", and at the right icon buttons Download and Archive. Under it one quiet line with what was asked ("After take 1. She hesitates longer"), from `metadata.asked`.
   Archived: "This take is archived." with Restore and Delete for good (asks first, as today).
2. "What should be different?": the notes, each with its time as a button that goes there, a growing text field and a remove button; a row "+ Note at 0.8 s" with the time of the playhead and the key N; the text "For the whole take"; the sentence "A take cannot be changed. This makes a new one from the frame, so other things will differ too."; the button **Make another take** (`ModelAction`), off while nothing is written or the frame is not approved. Notes are saved on the take (A3) as they are typed, through `useHudDraft` with `rebases`. The text for the whole take is a draft outside React, kept per take, dropped when the take it was sent with arrives unless changed meanwhile. Notes stay on the take.
3. "How it was made": tiles (frame, how it ends, the camera's move "in words" or "as a clip"), one line with model and length, "Seed 7" with "Use it again" (selects New take with that seed), **Words sent along** in the bordered box as in Frame, and quiet links Report for support and Technical details.
Code animations keep what they have today (Open the code animation, Make a take with a model instead).

**B4. Panel, New take selected:**
1. Heading "The first take" or "New take". "Anything special?" / "What should be different?" with one tick, shown once something is written: **Keep these words for later takes**. Ticked, the words are the shot's `extraDirection`; not ticked, they are the note of the next take (`useTakeNote`). Ticking and unticking moves the text from one to the other, so it is never sent twice. Words that were kept stand in the field, ticked. "Leave out" below it (draft outside React, like the note).
2. "Made from": tiles as above, what cannot be sent, and the link Choose another frame, which opens Frame.
3. "Spoken in it": only this shot's lines and others that are already on, each with a tick. Nothing when there are none.
   **Saving words must not choose lines**: `useLastingWords` and `saveShotBrief` send `performanceBeatIds` only when a line was ticked or unticked; otherwise the shot would lose the lines its plan gives it. `inShot` and `on` of each line come from the brief.
4. Length ("2.8 s", and that the model uses its own length when it does), How many 1, 2, 4, the seed with Clear when one is set.
5. Words sent along; links Import a take and Code animation.

**B5. Under the picture**: the slot `lists` holds "Takes": a tile for each with a picture, its number, a tick and "In the film", "Old frame" or "Old camera" when it is older; waiting tiles with a spinner; **+ New take** at the end, always in view; "2 archived" / "Hide archived" beside the heading. Thumbs (`OutputRating`) and Compare in the row under the picture as in Frame. Gone: `TakeList`, `AskForTake`, `CompareTakes`, the "…" menu, `SeedChoice`, rename, "Put it in the cut", "Does not start on the frame", the overlay "What the model gets" if nobody else uses it.

**B6. Making.** In place of the picture, when New take or the take it was asked from is selected: as Frame does it, "Making 2 takes with <model>", time so far, "You can leave. They wait here when they are done.", Cancel for all that are left.

**B7. Main button.** Only from `takeState.ts` (extend it and its test). New take: **Make the take** / "Make 2 takes" with model, cost for all, time. Nothing while making. A take: **Use take 1, go to shot 1.3**; when it is in the film already "Go to shot 1.3". Without a next shot as today. Using a take also puts it in the cut when the shot has no clip there (`onPlaceTake`); a clip somebody already edited follows today's rules for `prefer-video-take` and is not overwritten.

**B8. Notices** all go into `status` as `News`, most urgent first, in today's words; nothing in `warnings`.

**B9. No video model connected**: New take says "No video model is connected, so no take can be made." with a button that opens the settings for it (find how the app opens them elsewhere), in place of model list and Make. The board of Shots says it once, quietly, beside its title, while shots without a take are left. Not while models are still loading.

## C. Playing and comparing

**C1. Under the picture**, one row: Play, one picture back, one on, "0.8 s of 2.8 s", sound, full screen; at the right Compare and **Play with 1.1 and 1.3**. Below it the track, full width, all on the same seconds: an axis with numbers at full seconds (halves while there is room), the moments as flags, the ten pictures (A4; a plain bar while they load or when there are none), pins for notes on them, the spoken lines, and the playhead over everything. Click or drag on axis and pictures goes there. It is a slider for the keyboard ("Time"): arrows one picture, Home, End. Times to positions is a pure function with tests. The playhead moves without React state on each frame.
- New take: the picture is the approved frame, labelled "The take starts here". With a camera clip, Play plays it, labelled "What the camera does", with its own track.

**C2. Moments.** A flag can be dragged to where it happens in this take, also with the arrow keys; it saves `actionAlignment` once, when it is let go (or 600 ms after the last key), with today's message when the take is too short to move that far. Tooltip: "Drag it to where it happens in this take. Edit lines the take up by it." In New take the flags cannot be moved.

**C3. Compare** uses `CompareLine`; extend it to take videos. Left the other (another take, the frame, the camera; the chosen other take first), right this take. Both play in step, keep together within 0.1 s, and one sounds: a quiet button "Hear take 2". Choosing and Done as in Frame.

**C4. Play with the shots around it**: 1.5 s of the shot before, this take, 1.5 s of the next one, again and again until pressed again. Neighbours in the order of the cut in use (as `otherWays` and the frame's `shot_before` find them). From each its take in use, at the part its clip in the cut plays (its last or first 1.5 s), else its approved or working frame as a still; a neighbour with neither is left out, also from the button's words, and without any there is no button. A label on the picture says which shot is playing. The next piece is loaded ahead, so there is no black between them. One thing sounds.

**C5. Keys**, while nobody writes and no dialog is open: Space plays, `,` and `.` one picture, N a note at the playhead (its field gets the focus), 1 to 9 choose a take. None of them may reach the keys of the room behind it, and the arrows of slider, flags and compare line must not change the shot.

**C6. Phone** (360 to 430 px): one column: picture, its row, track, takes, panel, main button at the bottom. 44 px targets, 16 px letters in fields, no sideways overflow of the page, the track can be dragged without scrolling it.

**C7. Browser tests.** Rewrite `e2e/take-step.spec.ts` and adapt `phone-room`, `shoot-and-previs`, `linear-flow`, `edit-step`, `plan-and-frame` and others that use Take. Cover: words, lines and Leave out reach the fake provider; keeping words; two at once with one refused, and Try again making only that one; a lost one that is not paid for again; a note at a moment that reaches the provider and is there after a reload; a second take arriving while the first is looked at; Compare by keyboard and sound; playing with the shots around it; moving a moment; using a take puts it in the cut; no model connected.

Report at the end: files changed, files to delete, decisions where this was silent, what you could not check.
