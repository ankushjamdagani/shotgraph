# Phase 9: tests with real models

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** find out whether location pictures make better sets, and whether a sketch can make a better camera. Keep only what helps.

**Architecture:** both ideas are built behind a test script first. Only what wins becomes a button.

**Tech stack:** as phase 0; Codex as the text engine that takes pictures.

**Global Constraints:** those of the roadmap. **Every run costs money or quota. State the number of runs and the likely cost, and wait for the user's yes.** No video.

**Needs:** phases 4 and 5.

## Task 0: Refresh

- [ ] Check files and signatures against the code, write out the steps with code, commit the plan.

## Task 1: Pictures for a text model

**Files:** `antigravityRunner.ts` (declares `ModelPromptOptions`, which gains `images?: string[]`), `modelRunner.ts` (`runModelJson`), `codexRunner.ts` (`runCodexJsonDetailed` sends none today; only `runCodexFolder` has `images`), `placePlan/plan.ts` (`PlanModelCall`, `defaultCallModel` rebuild the options and would drop it), Create `takesPictures(engine): boolean`. Test `server/test/modelRunner.test.ts`.

- Paths go through `containedPath` with the project's root. The default engine is resolved before `takesPictures` is asked. An engine that takes none throws before the call, it never drops them in silence; callers ask `takesPictures` first.
- The trace records which pictures were sent.
- [ ] Tests: Codex gets `--image` once per picture; another engine with pictures throws; a path outside the project is refused.

## Task 2: The location's picture for the set

**Files:** `placePlan/plan.ts`, `prompt.ts`, `placeBuild/buildDetail.ts` (first round only), behind an option `useLocationPicture`.

- The prompt says what the picture is for: materials, period, layout where it shows it; the shots' needs win where they differ.
- [ ] `scripts/compare-sets.ts`: for four locations (small room, street, car interior, open land), two sets with and two without the picture. It saves contact sheets, attempts, minutes and check results in a folder, side by side and with the names hidden.
- [ ] The user judges without knowing which is which: which set looks more like the picture, which has the better cameras. **Keep it** if it is preferred in at least three of the four locations and does not need more attempts on average.
- [ ] Kept: the option becomes the way it works, and the location says "Made from the words and the picture", or why it could not use the picture. Not kept: delete the option and note why in the spec.

## Task 3: "Use this framing"

**Files:** `shotCamera/plan.ts` gains `framing?: { path: string }`, behind the test script.

- [ ] `scripts/compare-framings.ts`: ten shots of one film with a drawn, imported or AI sketch. Cameras with and without the sketch, next to the sketch.
- [ ] The user marks for each: closer to the sketch, same, or worse. **Keep it** if at least seven of ten are closer and none adds a blocking problem.
- [ ] Kept: a button on a sketch, "Use this framing", which makes a new camera, never by itself and never replacing one. A sketch still outdates nothing. It gets an e2e test with a fake model. Not kept: delete it and note why in the spec.

## Task 4: Close the work

- [ ] The spec gets its final state: what was built, what was dropped and why. Outdated parts of `docs/flow-redesign.md` and `docs/linear-direction-and-shot-room.md` point to it.
- [ ] AGENTS.md: remove notes on things that no longer exist (staging, set suggestions).

## Risks

| Risk | Answer |
|---|---|
| Two runs per case prove little | They only decide between keeping and dropping; when it is close, drop it |
| The judge knows which is which | Names are hidden until all are judged |
