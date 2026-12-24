# Variant switching: one behaviour in Linear and Nodes

Status: all six phases built 2026-12-24 on `feature/variant-switching`. Extends `flow-redesign.md`; where they differ, this file wins.

## Rules

1. Switching a variant is the only action. There is no separate "use in film" step.
2. Linear and Nodes switch the same thing through the same request, in one click.
3. Later steps follow to the chosen variant's own branch. Switching back restores that branch as it was left.
4. Switching never generates, approves or deletes anything.
5. Previs and take picks belong to the open cut version. Other cuts do not move.

| Step | What a variant covers | What follows when it is switched |
|---|---|---|
| Look | A story | Restyles the same steps. No branch of its own. |
| Story | The film | Script, scenes, previs, takes, cut |
| Script | A story | Scenes, previs, takes, cut |
| Scene | One scene | That scene's previs, takes and clips |
| Previs | One scene | That scene's shots, takes and clips. The shot list stays. |
| Take | One shot | That shot's clips in the open cut |

A new previs copies the set, light and cameras but no approvals, so it starts without shots or takes. Until a
shot is approved in it, the edit shows the best earlier picture (storyboard frame, reference or sketch).

## What is wrong today

Checked 2026-12-24. "Run" means reproduced on a test project; "read" means found in the code only.

| Problem | Where | Checked |
|---|---|---|
| Pictures, timeline and shot lookup use the original previs, not the chosen one | `planPicture.ts`, `shotPlan.ts` `linkedPlan`; also `assets.ts`, `castChanges.ts`, `panelTiming.ts`, `previsBatch.ts:797`, `ownScene.ts`, `projectService.ts:1155`, `storyboardFramePrompt.ts:413` | First two run, rest read |
| A planned shot points at one shot node, so all previs variants share its camera, keyframes and takes | `ShotPlan.linkedShotId` | Read |
| The starred take is stored on the shot, so every cut plays it | `preferredVideoTakeId`, `followPreferredTakes` | Run |
| Choosing a previs in Nodes opens "Choose where to use this variant", then fails | `SpatialDirectorCanvas.tsx` `activateVariant` | Run |
| Some stories are not one family in Nodes, though Linear lists them together | `variantFamilies.ts` | Run |
| Looks have no variant badge in Nodes | `variantFamilies.ts` | Run |
| Story and script need a second click in Linear | `WritingWorkspace.tsx` `pickDraft`, `activateDraft` | Read |
| A story without a script leaves the previous story's cut open | `filmTimeline.ts` `followActiveScript` | Read |

## Design

**A shot belongs to a previs.** One shot node per planned shot *per previs*, found by its parent previs and
`metadata.planId`. `ShotPlan.linkedShotId` is removed. Camera, keyframes, approval and takes already live on the shot
or under it, so they separate without new storage, and Nodes draws the real branch.

Rejected: one shot that swaps its contents on every switch. Two cuts can use different previs at the same time, and a
take that finishes after a switch would land on the wrong camera.

**One place answers "which variant is active".** `domain/activeChoices.ts`:

- `choiceScope(project)`: the open cut, else the active script.
- `activePrevis(project, sceneId)`, `activeShot(project, sceneId, planId)`, `activeTake(project, shotId)`.

They take the project, not an optional `choices` argument, so a caller cannot forget it. `scenePrevis` becomes
private to this file. Code that works on a given previs or shot (approval, jobs, history) keeps using that id and
never the active one.

**Take picks move to the cut.** `timelines[cut].takes[shotId] = takeId` replaces `preferredVideoTakeId`. A new cut
version starts with the open cut's previs and take picks, both for a copy and for a fresh assembly.

**Clips are kept per previs.** Extend the saved scene states that scene variants already use: on a previs switch, save
that scene's clips and attached layers under the old previs, then restore those of the new one. On a first visit, keep
clip ids, order and lengths, point the clips at the new previs's shots, and reset source trims.

**No migration.** Projects made before this change may not open or may lose shots and takes; projects are throwaway
before release.

## Phases

Each phase is one commit (or a few), with its own tests passing. Work on a separate branch and worktree: another
session is changing previs and place files in the main folder.

### 1. Read the active previs everywhere
- Add `activeChoices.ts`; move every reader above to it; remove the optional `choices` argument.
- Previs in Nodes switches directly, without the "where to use" dialog.
- Tests: with previs B chosen, timeline, Linear, cast and prompts all resolve to B; two cuts with different previs
  each resolve to their own; Nodes tick on a previs that already has a shot works.
- Done when: choosing a previs shows its picture in both views. Shots and takes are still shared.

### 2. Give each previs its own shots
- Remove `linkedShotId` (about 75 uses in 35 source files, plus about 50 in tests) in favour of `activeShot` or the
  explicit previs.
- Approving a plan creates or updates the shot under *that* previs. Shots made without a rehearsal go under the scene's
  active previs instead of under the scene.
- `pull-rehearsal` only refreshes a shot from its own previs; moving a shot between previs variants goes away.
- Take batches read the active previs once, when they start. A running job keeps its shot id.
- Update validation, deletion, move-to-own-scene and shot list merge.
- Tests: approve the same plan in A and B gives two shots; a take that finishes after a switch lands under its own
  previs; deleting B leaves A complete; splitting a scene moves the shots of every previs.
- Done when: Nodes shows A and B with separate shots and takes, and Linear shows only the active ones.

### 3. Keep take picks in the cut
- Add `takes` to the timeline document; replace all uses of `preferredVideoTakeId`, including gallery, import, status
  and Nodes cards.
- Tests: different picks in two cuts survive save and reload; a new cut starts with the open cut's picks; archiving a
  picked take clears it in every cut.
- Done when: starring a take in cut 2 leaves cut 1 unchanged.

### 4. Make the edit follow a switch
- Save and restore a scene's clips per previs, as described above.
- A story without a script opens an empty film, not the previous story's cut.
- Switching is one step in history, so undo returns everything together.
- Tests: trim, split and reorder under A, switch to B and back, and compare clips, layers, sound and dialogue exactly;
  other scenes and cuts are byte-identical; no job is started by a switch.
- Done when: switching away and back changes nothing.

### 5. Make both views behave alike
- One client function switches any variant; Linear and Nodes both call it, and it saves open edits first.
- Linear: picking a story or script switches it at once. Remove the second "make active" step.
- Nodes: picking from the menu and clicking the tick do the same thing. Clicking a card still only opens it.
- One family rule for both views: all stories of the idea are one family. Looks get a badge, and switching one
  connects it to the active story.
- Scenes can be switched in Linear too.
- Tests: for each step, switch in Linear, open Nodes and see the same active branch, then the reverse.

### 6. Build the chosen switcher
- The pill beside the title from board 2C: step title for Look, Story, Script and Edit; scene title for Scenes and
  Previs; shot title for Takes. It always shows, also with one variant.
- New, duplicate, rename and delete live in the pill's box. Deleting the active variant names what goes with it and
  which variant replaces it.
- Tests: keyboard and screen reader use, long names, nine variants, narrow windows, dark and light.

The lens-ring outline and floating tools from the same board are separate work and need their own plan.

## Risks

- **Phase 2 is the large one.** A missed reader shows the wrong previs without an error. Removing the field makes the
  type checker find them; phase 1 comes first so there is one place to point them at.
- **Drafts can overwrite a switch.** An open camera form saves its old values if the previs changes underneath. Key
  those forms on the previs and flush them before switching (see the autosave notes in `AGENTS.md`).
- **Restored clips can be out of date** when the shot list or dialogue changed meanwhile. After restoring, add new
  shots, drop removed ones and refresh dialogue; keep all other edits.

## How it is checked

Per phase: `npm run check`, `npm run lint`, unit tests and the affected browser specs. The full browser suite runs once
after phase 4 and once after phase 6. Every rule above gets a browser test. All tests use mock providers; no paid video
generation. Update `flow-redesign.md` (vocabulary, Shot, cut versions) in the phase that changes each part.
