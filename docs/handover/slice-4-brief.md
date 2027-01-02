# Slice 4: the Take step (brief, not started)

Draft of 2 January 2027. Before building, compare it with the code as it is, and settle the questions at the end.

Read first: AGENTS.md (the Take step, words for a take, refused and lost video jobs, what counts as a save, `data-room-overlay`, phone); the design, sections 2, 6, 8 and 9; the prototype: `docs/prototypes/shot-editor/app.js` from `asksTake` to `tkSelect` (functions `tk…`, `takePage`), classes `.tk-*`, and "Take step" in its NOTES.md. Look at how Frame was built (`room/frame/`) and reuse its parts.

**Never start a real video.** Fake providers only.

## 1. Layout

Left: one take, large. Under it: play, one picture back or on, time, sound, full screen, Compare, "Play with 1.1 and 1.3". Below that, all on the same seconds: time axis, moments, the take's pictures as one track, notes, spoken lines. Then the takes as small pictures, closed by the tile **New take**; archived ones behind "2 archived". Right: the panel of what is selected. Bottom right: the main button. Use the slot `lists` and the other slots of `RoomLayout`; put nothing over the picture by hand.

## 2. A take is selected

- **Note at 0.8 s**: made at the playhead (button, or key N), shown on the track, can be changed and removed.
- For the whole take: a text. **Make another take** makes a new one from the approved frame, and says so: no model here can change a finished take. Notes go along as words, "At 0.8 s: …".
- How it was made: frame, camera's move, model, length, Use the seed again, Words sent along, Report for support.
- Download and Archive beside the take's name. Thumbs stay (decision 3 in the design, although the prototype has none).

## 3. New take is selected

What should be different; Keep these words for later takes (a tick, in place of two fields); Leave out; Made from, and Choose another frame, which goes to Frame; Spoken in it: only this shot's lines, ticked; Length, which also says how long the model films and how much is used; How many; Words sent along; links Import and Code animation.

## 4. Playing and comparing

- Axis and track: click or drag to go there. `,` and `.` step one picture.
- A moment is dragged to where it happens in this take. The camera's own moment stays. This replaces "The moment is here".
- Compare uses `CompareLine`, with another take, the frame or the camera, and "Hear the other". Both play in step.
- Play with the shots around it: 1.5 s of the shot before, the take, 1.5 s of the next, on repeat, from their chosen takes, else their frames. One thing sounds at a time (`useSoleSound`).

## 5. Main button

`takeState.ts` stays the only place that decides it. **Make the take** with model, cost for all of them, and time. **Use take 1, go to shot 1.3** also puts it in the cut, which is a button of its own today.

No video model connected: say so and link to the settings, in place of an empty list. Say it on the board too (7.1 of the walkthrough).

A take that got lost while it was sent stays as today: Look again, or It is not there, make it. It may have been charged, so **never offer a plain Try again**.

## 6. Server

- `TakeRequest` gets notes and Leave out, with rows in `TAKE_ROWS` and in the prompt. Higgsfield has no field for Leave out: say that it is not sent.
- How many: that many ordinary jobs, each with its own request id. Follow how `useShotFrames.ts` handles several. One may fail alone; a refused one and a lost one are different things.
- Small pictures of a take for the track: made once when it arrives. An older take without them gets them when it is first shown.
- Put every new route into `saveRoutes.test.ts`, and into the revision list in `index.ts` if it compares the revision itself.

## 7. What goes

CompareTakes, AskForTake, the "…" menu of Take, "Put it in the cut" as a button, rename, "Does not start on the frame". `CompareView` stays: Plan and Camera still use it. The Nodes workspace must go on working.

## 8. Tests

Unit: main button for every state, words with notes and Leave out per provider, cost for several, time to position on the axis. Browser: rewrite `e2e/take-step.spec.ts`, adapt `phone-room`, `shoot-and-previs`, `linear-flow`, `edit-step`. Cover: two at once with one failing; a lost one; a note reaching the fake provider; Compare by keyboard; playing with the shots around it; no model connected.

Phone: one column, 44 px targets, 16 px letters in fields, no sideways overflow.

## To settle first

1. Are notes saved with the take, so they are there after a reload? Suggested: yes, they belong to the take. Words for a *new* take stay a draft, as today.
2. What does "Keep these words for later takes" do with words that were kept before? Suggested: it shows the kept words in the field, and unticking keeps them for this take only.
3. Does "Use take" replace a clip somebody already trimmed in Edit? Look at what "Put it in the cut" does today and keep that rule.
