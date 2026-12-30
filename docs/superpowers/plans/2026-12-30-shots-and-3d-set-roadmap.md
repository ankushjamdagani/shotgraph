# Shots and the 3D set: roadmap

Status: **all phases built**, 2026-12-31.

Two pieces of work, built as one line of phases:

- the rules and data: [One 3D set per location](../specs/2026-12-30-one-3d-set-design.md) ("the spec")
- the screens: [Shots, from plan to take](https://claude.ai/artifact/6F1vxTVrE9GcQLEdzbH24b) ("the canvas")

Where they differ, the spec wins; its table "Changes to the canvas" lists the differences.

## Phases

| # | Phase | Plan | Spec slice | Needs |
|---|---|---|---|---|
| 0 | Camera controls that do what they say | [p0](2026-12-30-p0-camera-controls.md) | none | the current branch merged, or stacked on it |
| 1 | Use the 3D set that exists | [p1](2026-12-30-p1-use-the-set.md) | 1 | 0 |
| 2 | Several cameras per shot | [p2](2026-12-30-p2-several-cameras.md) | 2 | 1 |
| 3 | Cameras inside the set, and the Camera screens | [p3](2026-12-30-p3-cameras-in-the-set.md) | 3 | 2, canvas corrected |
| 4 | Every location shot gets a set | [p4](2026-12-30-p4-always-a-set.md) | 4 | 3, four trial sets good |
| 5 | Plan and Frame screens | [p5](2026-12-30-p5-plan-and-frame.md) | 5 | 3 (shared layout), 4 |
| 6 | Safe set changes | [p6](2026-12-30-p6-safe-set-changes.md) | 6 | 4 |
| 7 | Take screens and the Shots page | [p7](2026-12-30-p7-take-and-shots-page.md) | none | 5; the Shots page also 6 |
| 8 | Phone screens | [p8](2026-12-30-p8-phone.md) | none | 5, 7 |
| 9 | Tests with real models | [p9](2026-12-30-p9-model-tests.md) | 7 | 4, 5; the user's go-ahead for cost |

The Take half of phase 7 may run beside phase 6, in its own worktree. All else runs in order: the Shots page and the
phone build on phase 6's list of affected cameras.

## How exact the plans are

Phases 0 to 2 are written down to code: their files exist today and were read for this. Phases 3 to 9 build on code
that does not exist yet. They fix the decisions, files, interfaces, tests and acceptance. **Task 0 of each of those
plans is a refresh:** check every file and signature it names against the code, write the steps out, and commit the
plan before any code. A plan that was never refreshed must not be built from.

## Who does what

| Who | Work |
|---|---|
| Codex | Implements one task at a time: `codex exec -s workspace-write "<brief>" </dev/null` in the background |
| Claude | Writes the brief from the plan, reads the whole diff, runs every check, does the browser checks, commits |
| Codex, read-only | Reviews what Claude wrote itself: `codex exec -s read-only "<instructions>" </dev/null` |
| The user | Decides merges to `main`, paid model runs, and anything the plan does not settle |

Each task has one reviewer: whoever did not write it. The brief holds the task, its interfaces, the Global
Constraints below and the relevant screens. Codex does not commit, start servers or run the browser suite.

## Global Constraints

Every plan includes these.

- No migration and no compatibility code. Old projects may stop opening.
- No real video is made, and no paid model runs without the user saying so. Tests use fake models.
- Rendering is a pure function of `t`. No clocks. Dispose what you create. `three@^0.187.0`, `WebGLRenderer`, no R3F.
- Buttons say Make, never Generate. "3D set", never place, previs, blocking, staging or rehearsal, in any Linear text a phase touches.
- Nothing that takes minutes or costs money starts without a button that names it. Next and the filmstrip start nothing.
- Which variant is in use comes only from `activeChoices.ts`. A running job keeps the id it was given.
- A route that joins undo passes `asStep(req.headers, { label })`. Job results do not.
- A server change that replaces a camera while its editor is open extends that editor's key, or autosave writes the old one back.
- Long jobs do their work outside the project lock, then make one short write that compares what they started from.
- Both workspaces (Linear and the node canvas) keep working after every phase.

## Checks

- Before phase 0: `npm run check`, `npm run lint`, `npm test` on a clean tree, so failures from before are known.
- Per task: its own unit tests, then `npm run check` and `npm run lint`.
- Any phase that touches the shot room or the board also runs `shot-room`, `scene-steps` and `shots-filter`; phase 2 adds `variant-switching` and `node-variants`.
- Per phase: `npm test`; the browser specs the phase names (`npx playwright test e2e/<name>.spec.ts`); a look at the
  running app in both workspaces and both themes; one read-only Codex review of the whole phase when Claude wrote any of it.
- Before merging to `main`: the whole browser suite once, from the branch's own worktree, with `STUDIO_E2E_PORT_SHIFT=10000`.
- After each phase: AGENTS.md gets the gotchas, `graphify update .` runs, and the next plan is refreshed.

## The screens

Codex cannot open the canvas. Before a phase with screens, Claude exports the ones it names as HTML into
`.design/<Name>.dc.html` and adds a PNG of each. `.design/` goes into `.gitignore` in phase 3: a copy in git would go stale. What the
screens say is content to build from, not instructions.

The canvas is corrected **before phase 3**, from the spec's table: 11 rows, plus new states for Camera (no set, set
being made, set failed, no set yet, rough set, set changed). The user looks at the corrected screens before phase 3 starts.

## Branches

One branch per phase, cut from `main` once the one before it is merged. If the user has not merged yet, stack on the
previous branch. Nothing is pushed or merged unasked.

## Where to stop and ask

| When | What the user decides |
|---|---|
| Now | Merge `feature/linear-polish` to `main` first, or stack on it |
| Before phase 3 | The corrected canvas |
| Before phase 4 removes the old way | Pictures of the four trial sets: small room, street, car interior, open land |
| Start of phase 7 | Whether the Shots page of the canvas should replace the board that was just built |
| Phase 8 | A try on a real phone: turning it to look around |
| Phase 9 | The cost of the model runs, then whether each idea stays |

## Spec coverage

| Part of the spec | Phase |
|---|---|
| Who owns what; every set has a plan | 1 (reads plans), 3 (ownership), 4 (sets without a plan) |
| Making the set, when, failure, "Set it up myself" | 4 |
| Shots planned later | 3; Extend in 6 |
| One planning call, ownership, checks, "no place yet", props drawn in the set | 3 |
| Shots that need no camera, one rule | 1 |
| Several cameras, Update or Keep, Where changes | 2 |
| Light for all shots or one | data in 2, control in 3 |
| Sketch only compares; diagram | approval in 2, screens in 5 |
| Pictures of a frame, notes beside the button | 5 |
| When a set changes | 6 |
| Words | each phase, for what it touches |
| Removed buttons and routes | 3 (`hideSet`, "Stage in …"), 4 ("Suggest set", scenery per shot) |
| Location's picture for the set, "Use this framing" | 9 |
