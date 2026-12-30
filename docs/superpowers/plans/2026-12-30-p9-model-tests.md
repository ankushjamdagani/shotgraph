# Phase 9: tests with real models

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** find out whether location pictures make better sets, and whether a sketch can make a better camera. Keep only what helps.

**Architecture:** both ideas are built behind a test script first. Only what wins becomes a button.

**Tech stack:** as phase 0; Codex as the text engine that takes pictures.

**Global Constraints:** those of the roadmap. **Every run costs money or quota. State the number of runs and the likely cost, and wait for the user's yes.** No video.

**Needs:** phases 4 and 5.

## Refreshed 2026-12-30: what the code showed

- No trial film had a picture of its location or a sketch, so both have to be made first (14 pictures).
- A rough set is drawn as plain boxes. It shows layout and cameras, never materials. Whether a set *looks* like the picture shows only in a detailed one. So the comparison has two steps, and the dear one runs only if the first does not already say no.
- The pictures that sets are saved with leave people out. The sheets for the judge put them in (`withPeople`).
- A sketch cannot steer a camera through side and height alone. With one, the model returns the camera itself (`sketchedCamera`), held against the set like a tested one.

**Measured in earlier trials (Codex, `gpt-6.3-astra`):** a call for a set about 14,500 tokens and 25 to 136 s, 1.75 calls a set; a camera about 11,000 tokens and 11 to 26 s. Pictures and detailed builds were not measured.

## Task 1: Pictures for a text model

- [x] `ModelPromptOptions.images`, relative to `cwd`; `takesPictures(engine)` in `modelRunner.ts` (Codex only). Another engine is refused before the call, also when it is the default. The trace names the pictures. Tests: `server/test/modelRunner.test.ts`.

## Task 2: The location's picture for the set

- [x] Built for the test and removed after it: `useLocationPicture` in `designPlan` (new designs only, not repairs) and in `buildPlaceDetail` (first round). Off everywhere in the app.
- [x] `scripts/model-tests/make-pictures.ts` and `compare-sets.ts` (removed after the test; both are in commit `903cfe8`): four locations, two pairs each. Dry without `--go`; `--max-calls` is a hard stop; a finished answer is never paid for twice.
- [x] **Ask the user** for the pictures and the rough sets, with number and cost. Run on 2026-12-30: 100 of 101 allowed calls for both comparisons.
- [x] The user judges the rough pairs (layout, cameras), names hidden. A location counts for the picture when it wins more pairs than it loses. Lost in two or more locations, or more attempts on average: stop here and drop it.
- Not run: otherwise **ask again** for `--detail`: one pair per location, two rounds each. The user judges the looks.
- Not reached: **keep it** if it is preferred in at least three of the four locations and does not need more attempts on average. Kept: the option becomes the way it works, and the location says "Made from the words and the picture", or why it could not use the picture. Not kept: delete the option and note why in the spec.

- [x] **Result: dropped, by the user's choice on 2026-12-31.** With the picture against without it: kitchen 2 to 0, street 1 to 1, moor 1 to 1, taxi 0 to 2. Four pairs each, judged blind, "mostly similar". Only the kitchen counts for the picture and only the taxi was lost, so the rule above neither stopped it nor spoke for it. Attempts per finished set: 2.25 with the picture, 2.6 without. Detailed sets were not tried, so nothing is known about materials and looks.

## Task 3: "Use this framing"

- [x] `framing?: { path }` in `planShotCamera`. The lens is fixed, so the prompt says what it sees (`lensSees`), and the tested camera is left out of the suggestion.
- [x] `scripts/model-tests/compare-framings.ts`: ten shots of the trial films (kitchen 4, taxi 4, street, moor), in the sets they have.
- [x] Asked and run on 2026-12-30.
- [x] **Result: kept, exactly at the bar.** Seven of ten closer with the sketch, and no camera with a blocking problem. The first round, judged blind, gave four of ten. Three sheets (Mara looks up, the sugar, Omar) were judged again after the key had been opened for them and after Claude had said how it saw them; drawn larger and shuffled again, all three went to the sketch. So the result is weaker than a blind seven. Cameras with a sketch took 21 calls, those without 13; five of the 21 were two cameras that failed at first, on answers in which somebody looked at a part of the set (fixed in `turnToSet`).
- [x] "Use this framing" on a sketch: an AI action of its own (`camera.framing`), so that the scene's model may stay one that takes no pictures. It makes a new camera and never replaces one. When the camera cannot follow the sketch, the job fails and says so. E2E: `camera-step.spec.ts`, with `e2e/bin/codex` in place of the real Codex.

## Task 4: Close the work

- [x] The spec gets its final state: what was built, what was dropped and why. Outdated parts of `docs/flow-redesign.md` and `docs/linear-direction-and-shot-room.md` point to it.
- [x] AGENTS.md: notes on things that no longer exist were removed as the phases went; every name in it was looked up in the code once more.
- [x] The test phase 3 still owed: the view from inside a car in a set is not black (`camera-step.spec.ts`).

## Risks

| Risk | Answer |
|---|---|
| Two pairs per location prove little | They only decide between keeping and dropping; when it is close, drop it |
| The judge knows which is which | Names are hidden until all are judged |
