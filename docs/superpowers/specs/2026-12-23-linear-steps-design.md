# Linear: steps that finish and hand over

Status: **approved** 2026-12-23. Extends `docs/linear-direction-and-shot-room.md` and `docs/flow-redesign.md`. Where they differ, this document wins (see [What this replaces](#what-this-replaces)).

## Problem

- One planned shot puts Previs, Takes and Edit on the page together (`shotsOnly={!steps.edit}`), so their frames say "No previs yet" and "No take yet" with nothing to press.
- Work on many shots is hidden in Scene settings or missing. Everything else is done one shot at a time in the shot room.
- Labels mislead: a shot with no description and no approved camera says "Ready to shoot", and a saved draft camera shows as "No previs yet".

## Rules

1. **A step is on the page only once it has content.** You cannot scroll into a later step.
2. **Each step ends in one closing action.** It creates the next step's first content and moves there.
3. **The closing action always answers.** If the step is unfinished, pressing it says what is left and goes to the first gap.
4. **Idea to Scenes move as a whole film. Previs and Takes move scene by scene.**
5. **Edit opens early** and is beside the line, not at the end of it.
6. **Going back is safe.** A step holding work stays open. A change upstream marks work "Needs a look"; it never hides or deletes it.

## Steps

| Step | Finished when | Closing action | Arrives with |
|---|---|---|---|
| Idea | Premise has 8 words | **Set the treatment**. Second: Skip to the story | A look suggested from the brief, applied and changeable |
| Treatment (optional) | Always | **Generate the story**. Second: Write it myself, Pick a suggested story | A drafted story, or the cursor in the opening |
| Story | Opening, middle and ending are written, 25 words in all | **Generate the script**. Second: Write it myself | Drafted scenes, or a first scene ready to type in |
| Script | Every scene has a real location and a written line | **Plan the shots** | Shots drafted for every scene |
| Scenes, per scene | Every shot is described; every dialogue line and cue is covered | **Set up the cameras** | A draft camera in each of that scene's frames |
| Previs, per scene | Every shot's camera is approved or marked "No camera needed" | **Make the frames** | Frames, each showing progress until it is ready |
| Takes, per scene | Every shot has a preferred take | None per scene. When all scenes are finished: **Review the cut** | Edit |
| Edit | No end state | **Export** | The export popover |

- The closing action sits at the end of the step's content, in the same style everywhere. For Scenes, Previs and Takes it sits on the scene's card, beside the frames it acts on.
- Skipping the Treatment leaves it faded in the navigation. It can be opened later.
- "Write it myself" is the one case that arrives without generated content. It lands on a focused field, never on a blank section.

## Scene by scene

- **Planning a scene opens the rest of the line for it** (changed 2026-12-24). Once every shot is described and every line covered, the scene is in Previs, Takes and Edit. A scene that already has cameras or frames stays in those steps if a gap opens later.
- Opening a step makes nothing. In Previs an unprepared scene offers **Set up the cameras**; in Takes it offers **Go to Previs**. Model calls and paid work still wait for a press.
- Scenes that have not arrived are left out of those steps. One quiet line under the last scene counts them, for example "3 more scenes are still being planned", and goes to the first one.
- A scene added to the script later appears in Scenes with **Plan the shots** on its own card. It does not close anything.
- A shot added to a scene already in Previs or Takes appears there as "Describe this shot" or "Set up camera", as a button.

## Edit opens early

Edit opens as soon as **one scene is finished in Scenes**, and it always holds the whole film:

- Every shot plays at its planned length with the best picture it has: take, frame, camera, sketch, schematic.
- A scene without shots plays as a title card with its heading, for its target length. `populateFilmTimeline` already does this.
- Dialogue, sound and music play where they exist.
- Pictures replace their stand-ins as they are made. Edited clips keep their edits, as today.
- The heading says what is standing in, for example "42 s · 3 of 12 shots have takes".
- **Watch the film** on the Scenes step goes to Edit and plays from the start.
- On the page Edit always comes last. While no scene has reached Previs, it follows Scenes directly.
- Opening the project never creates a cut. It is created when Edit is first reached, as today.
- Export stays available. A final export still requires real takes; stand-ins need **Allow stand-in pictures**.

## Left navigation

- All eight steps are always listed, in page order.
- Steps not reached yet are **faded**. The lock icons and the "Needs…" text beside them are removed.
- Faded text still meets the contrast check. The reason stays as a tooltip and for screen readers.
- Pressing a faded step goes to the closing action of the step you are on, which says what is left.
- The navigation is hidden while the shot room is open. Today it shows through and does not respond.

## Working on the stage

| Step | Actions on the scene card | On each frame |
|---|---|---|
| Scenes | Refine the shot list, Add a shot; "1 script line has no shot" becomes **Add a shot for it** | Describe the shot in place |
| Previs | **Approve all** | Approve, or open to adjust |
| Takes | **Approve frames**, then **Make takes** | Pick a frame, pick a take |

- The closing action drops to a second button while a scene still has one of these to do.
- **Make takes** shows the number of shots, the model, the cost and the time where known before it runs. Nothing paid runs without that press.
- Batches run in the background, appear in Activity and can be stopped. Finished shots are kept.
- A failed shot says why in its own frame, with **Try again**. It never stops the others.
- Refine and Set up all cameras leave Scene settings, which keeps place, continuity, sound, length, look changes and notes.

## One status per shot

One function gives each shot its status and the action that follows. The stage, the shot room and the film strip all use it.

| Status and button | When |
|---|---|
| Describe | No action text |
| Set up camera | Described, no camera. Opens on Plan, whose main button is Set up the camera |
| Check camera | Draft camera |
| Make a frame | Camera approved, or "No camera needed" |
| Pick a frame | Frames exist, none approved |
| Make a take | Frame approved |
| Pick a take | Takes exist, none preferred |
| Done | A preferred take |
| Needs a look | An approved camera, frame or take is out of date |
| Working / Failed | A job is running, or the last one failed |

"Ready to shoot" is removed. Having a Shot node says nothing about progress.

**Draft cameras get a picture.** The browser draws a still of each saved camera that is not approved, from the same scene the shot room shows. The Previs step shows it marked "Draft". It is never stored or sent to a model, so it cannot go out of date. Edit keeps showing the shot's sketch or schematic until the camera is approved.

## Shot room

- Plan is always there. The Previs and Shoot tabs appear when the shot reaches them.
- **Previs opens simple:** the picture, shot type, lens, camera height and move as named choices, then Approve camera. Keys, coordinates, path drawing, recording, beats and optics move under **Fine-tune**, closed at first.
- "Shoot without previs" becomes **No camera needed** in Previs, for imported or code-made shots and for shots generated from the plan alone. It can be undone.

## Storage

- No stored "step opened" flags. Every closing action creates content, and a step is open when its content exists or a job is creating it.
- New per shot: `noCamera` on the shot plan.
- `openSteps` keeps the film-wide gates. A new pure function gives each scene its furthest step. The stage draws from it, so the page and the navigation cannot disagree.

## Failure cases

| Case | Result |
|---|---|
| Generating a story, script or shots fails | Stay on the step. The closing action shows the reason, Try again and Write it myself |
| Some scenes fail to plan | Move on. Those scenes show Plan the shots on their card |
| A step's content is all deleted | The step closes again and the page returns to the step before |
| No image or video model is set up | The action says so and offers Import |

## Build order

Each slice works on its own.

1. **Honest page:** one status per shot, draft camera stills, navigation hidden in the room, faded steps without locks.
2. **Writing steps:** closing actions for Idea, Treatment, Story and Script, replacing the start cards.
3. **Scenes and Edit:** plan every scene at once, finish rule per scene, Edit opens early, Watch the film.
4. **Previs:** scenes arrive one by one, set up and approve on the stage, simple Previs in the room.
5. **Takes:** make and approve frames and takes per scene, with cost shown first.

**Check first in slice 4:** approving a camera captures frames in the browser. Confirm that Approve all can do this for a whole scene without opening each shot. If it is too slow, it runs as a visible queue with progress.

## Testing

- Unit: status for every row of the table; each scene's furthest step; `openSteps`; faded and open steps for a new, half-made and finished film.
- E2E, one per slice. The main one checks that at every point from Idea to Takes, no frame or section is on the page without content or a button.
- E2E: a film with one planned scene and two unplanned ones plays from start to end in Edit.
- E2E uses mock providers. No real video model is needed.

## What this replaces

- "A closed one says what it waits for" beside each navigation entry becomes a faded entry.
- **Previs and Takes:** one planned scene (see "Scene by scene"). **Edit:** "one planned shot" becomes one finished scene.
- "A shot without a previs or take says so" on the film stage. Such a shot now shows its next action, and its scene is not in that step until it arrives.
- The start cards for Story, Script and Treatment.

Out of scope: redesigning the timeline editor itself, and the Nodes workspace.
