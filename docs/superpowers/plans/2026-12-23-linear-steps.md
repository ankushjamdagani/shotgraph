# Linear steps: build plan

Spec: `docs/superpowers/specs/2026-12-23-linear-steps-design.md`. One commit per slice, each checked with its own unit and e2e tests. The full suite runs once at the end.

| Slice | Main pieces | State |
|---|---|---|
| 1. Honest page | `shotStatus.ts`, `draftRehearsal.ts`, `useDraftStills.ts`, faded navigation | Done, `feef1c6` |
| 2. Writing steps | `StepEnd.tsx`, `suggestedLook.ts`, content-based steps in `WritingWorkspace.tsx` | Done, `7fdd080` |
| 3. Scenes and Edit | See below | Done, `f172784` |
| 4. Previs | See below | Done; **Make the frames** lands with slice 5 |
| 5. Takes | See below | |

## Slice 3: Scenes and Edit

- **Server.** `domain/shotPlannerInput.ts` builds the planner's input for a scene; the scene panel and the batch both use it. `services/shotPlanBatch.ts` drafts shots for every scene that has none, three at a time, and saves each scene as it finishes. It never replaces shots someone made meanwhile. Shown in Activity and stoppable. Each scene's state goes to the page in the job's `items`.
- **Rules.** `sceneSteps.ts`: `sceneReach` (furthest step of a scene), `sceneGap` (first thing a scene still needs in a step). `openSteps` reads them.
- **Stage.** `planStage` takes the scenes in each step. An absent step takes no scroll. Scenes that are not in a step give their row to those that are, and one line counts them.
- **Card.** The step's closing action and its other actions. Shots without a description get a field in their frame.
- **Edit.** Opens with the first finished scene. Watch the film on the film strip.

## Slice 4: Previs

- `noCamera` on the shot plan. A static insert the batch leaves alone gets it.
- Approve in place and Approve all: the page captures each camera's frames one after another, with progress on the card and a way to stop.
- Room: tabs appear when the shot reaches them; Previs opens simple, with the rest under Fine-tune.

## Slice 5: Takes

- Approve frames for a scene, then Make takes with the shots, model, cost and time shown before it runs.
- Pick a frame or a take on the stage. A failed shot says why in its frame, with Try again.
- Review the cut once every scene is finished.
