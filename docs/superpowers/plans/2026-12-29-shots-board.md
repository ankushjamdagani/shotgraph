# One Shots board (option 2C)

Scenes, Previs and Takes become one step, **Shots**. Drawing: "2C One board for all shots" on the canvas
"Linear view: review and options". Branch `feature/shots-board`, on top of `feature/linear-polish`.

Codex implements one phase at a time (`codex exec -s workspace-write`). Claude writes each brief, reviews the diff, runs
all checks and the browser tests, and commits. A phase starts only when the one before it is green.

## What the user gets

- The outline reads Idea, Look, Story, Script, **Shots**, Edit.
- One row per scene: its card, then its shots. Each frame shows the best picture the shot has, with a badge saying what
  that picture is or what the shot waits for, and three marks under it: described, camera, take.
- A card's button is the scene's own next job. Its other open jobs are in a "More" menu.
- "All / Needs a camera N / Needs a take N" beside the title. Scenes without a match fold away and shots that do not
  match are dimmed, so a shot keeps its place and number.

## Decisions

1. **Kept:** cards collecting beside the script, shots loading as it leaves, frames landing in Edit's timeline, opened
   cards, scene settings, sideways shelves, the shot room and its tabs, reduced motion.
2. **Dropped:** the scroll through Previs and Takes, their outline entries and anchors, the wipes, the line
   "N more scenes are still being planned". A camera's picture behind a finished take is seen in the shot room.
3. **`SceneStep` (`shots | previs | takes`) stays** as the kind of work a scene or shot needs. It is no longer a place on
   the page. `StageStep` becomes `shots | cut`, and `LockableStep` loses `previs` and `takes`.
4. **One rule for what is missing**, in `sceneSteps.ts`: `needsCamera` and `needsTake`. The filter, Next and "Left to
   do" all read it.
5. **A shot's present work, `shotNow`:** no description: `shots`. Best layer is a take: `takes`. Camera not settled:
   `previs`, unless it has frames or takes and never had a camera, which is `takes`. Otherwise `takes`.
6. **Jobs of a scene, in order:** plan shots; describe or cover what is missing; set up cameras; approve cameras; make
   frames; approve frames; make takes; pick takes. The first is the card's button. Running work replaces it, with Stop.
   With none left: "Review the cut".
7. **One primary button:** only the scene that Next leads to has a primary button. The rest are secondary.
8. **Long films:** when rows would fall under `STAGE.minRow`, a `walk` span after the shots have loaded moves the
   focus from the first scene to the last. Its length depends on the whole film and not on the filter, so choosing a
   filter never moves the page. Short films have no walk.
9. **On the way to Edit** the filter lets go: every scene and shot comes back before the frames leave.
10. **Nothing paid starts by itself.** Next, filters and jobs that only lead somewhere never generate. Making takes
    keeps its review with the cost.

## Phases

1. **Rules.** `needsCamera`, `needsTake`, `shotNow`, `shotMarks`, `sceneJobs` as pure functions with unit tests. No change on screen.
2. **Cards and frame tools by their own state.** `sceneActions` and `shotTools` stop taking a step. Three steps still exist.
3. **One step.** `stageLayout`, `FilmStage`, outline, navigation, `stepChecks`; pictures, badges and marks; browser tests.
4. **Filters.**
5. **Hardening.** 12-scene and portrait films; 390, 1100, 1440, 1920 px; both themes; keyboard; dead code; AGENTS.md; whole browser suite.

## Risks to check by hand

| Risk | Check |
|---|---|
| Frames miss their clips on the way to Edit | `edit-step.spec.ts` landing test, with and without a filter |
| Scenes unreachable in a long film | 12 scenes: scroll and keyboard reach each at readable size |
| An action only one of the old steps offered is lost | Table of old actions against `sceneJobs` in the phase 2 review |
| Page jumps when a job ends or a filter changes | `scrollTop` before and after |
| Room folds back into the wrong place | open and close from Shots, with a filter on, and from Edit |
