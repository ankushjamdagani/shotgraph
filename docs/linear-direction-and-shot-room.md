# Linear: brief, treatment and shot room

Status: **approved** 2026-12-22. All six slices are built. Plans: `docs/superpowers/plans/2026-12-22-brief-and-treatment-fields.md`, `2026-12-22-writing-brief-story-treatment.md`, `2026-12-22-shot-room-plan-scene-strip.md`, `2026-12-22-shoot-and-previs.md` and `2026-12-22-where.md`. Extends `flow-redesign.md`; where they differ, this document wins (see [What this replaces](#what-this-replaces)).

> **Partly replaced.** The shot room now has the steps Plan, Camera, Frame and Take. [One 3D set per location](superpowers/specs/2026-12-30-one-3d-set-design.md) decides how they work, and its [roadmap](superpowers/plans/2026-12-30-shots-and-3d-set-roadmap.md) links the plan of each screen. The sections [Plan](#plan), [Previs](#previs), [Where](#where) and [Shoot](#shoot) below are history where they differ, as is "Steps open in order" on Scenes, Previs and Takes, which are now one step, [Shots](superpowers/plans/2026-12-29-shots-board.md).

Mockups (throwaway, behaviour reference only), in `prototypes/linear-direction/`: `treatment.html` and `shot-room-agreed.html`. The other files there are rejected variants.

Out of scope: the Edit step, timeline and preview. They get their own revamp.

## Rules

1. **No modals** for writing or directing. Everything edits in place and autosaves.
2. **One home per field.** Brief says what the film is. Treatment says how it looks, feels and moves.
3. **Lower levels follow live** until they change something. The page then says so in a sentence, with Reset: "Same brief as the idea, except it is 60-second. Reset to 30-second".
4. **Not set means silent.** A field without a value adds nothing to any prompt.
5. **Upstream changes flag work, never rewrite it.** The user picks Keep or Redo.

## Fields

### Brief (on the Idea)

| Field | Stored as | Note |
|---|---|---|
| Format | `mode` | |
| Runtime | `durationSec` | The film's one target duration |
| Genre | `genre` | |
| Language | `language` | |
| Rules (optional) | `rules` | Replaces Constraints and Audience |

A Story stores only the brief fields it changes. One resolver, `effectiveBrief(project, node)`, returns Idea values with the Story's changes on top. Everything that needs format, runtime, genre or language reads it for the active Story, including the timeline's target duration and the visual prompts. `readBrief`'s fallback to project settings is removed.

When the Idea's brief changes, Stories that already have text and use the changed field get the existing "idea changed" flag.

**Structure** is a Story field, beside Synopsis, Creative angle and Ending payoff. The Story brief is removed.

### Treatment (one per Story)

| Field | Stored as | Replaces |
|---|---|---|
| Feel | `feel` | Mood, Tone |
| Look | `lookPresetId`, `lookWords` | Look preset, Look description |
| Grain | `grain`: none, subtle, moderate, heavy | Grain slider |
| Haze | `haze`: none, subtle, light beams, heavy | Haze menu |
| Light | `lighting` | |
| Palette | `palette`: up to 3 colours, or black and white | Accent colour, B&W switch |
| Pace | `pace` | Shot length, Cut rhythm, Holds |
| Avoid (optional) | `avoid` | Avoid list |
| Images | `images[]`: uploaded or generated, each may be a guide | Moodboard, Style frames |

- **Up to 2 images guide the shots.** The shot bundle already sends only the first 2 approved style frames, and video models accept only 3 or 4 references, shared with people, places and props. They are labelled **Main guide** (chosen first; sent to assets, keyframes and video) and **Second guide** (video only, when there is room). Choosing a third asks which one to replace.
- A Scene's **Look changes** stay a delta over the Story's treatment and cover every field except Images. As today, a Scene that changes the look does not send the Story's guide images.

### Prompt rules

These fix today's mismatches:

| Today | Change |
|---|---|
| Unset grain can say "clean grain-free image" | Say nothing |
| Unset palette can fall back to the interface's navy and sky blue | Say nothing |
| Keyframes ignore grain, haze and palette, and say "full colour" unless the B&W switch is on | Keyframes get the whole treatment |
| Style frames ignore the preset, grain, haze, palette and B&W | Generated treatment images get the whole treatment |
| The brief's runtime does not reach the project target | One value, through `effectiveBrief` |

One function turns a treatment into prompt text. Images, keyframes, previs and video all use it, so they cannot drift apart again. Storyboard sketches keep their drawn style.

## Brief and treatment on the page

**Idea:** the brief is one sentence under the title: "A **30-second mystery narrative film** in **English**. *Add a rule*". Clicking a value makes it editable and shows common choices below it. Enter or clicking away saves; Escape cancels.

**Story:** the "Same brief as the idea" line sits under the title, then Structure and the text fields.

**Treatment** is a new section between Story and Script, with its own entry in the left navigation. Treatment variants are listed there the way Stories are. From top to bottom:

1. The first guide image, large, with Feel as its title. With no guide image, it shows the look's example picture labelled "Example".
2. Look thumbnails, using the existing previews for the film's genre.
3. Look in your words, Grain, Haze.
4. Light, Palette, Pace, Avoid. "Take from image" fills the palette from the large picture.
5. The image wall, with Add and Generate.

**Scene look changes** are edited in the scene strip.

## Steps open in order

Every step is listed in the navigation from the start, faded until it has content. A step that has not been reached is not on the
page. Each one ends with the action that opens the next, so nothing is ever empty. Asking for a later step goes to the first thing
missing. The full design is in `superpowers/specs/2026-12-23-linear-steps-design.md`.

- **Idea to Scenes** move as a whole film. **Previs and Takes** move scene by scene: a scene appears there once it has cameras, or
  frames (`sceneReach` in `sceneSteps.ts`).
- **Edit** opens with the first planned scene and plays placeholders for what is not made.
- On the film page a scene's card holds its actions, and a shot's frame holds its own (`scene/SceneActions.tsx`,
  `scene/ShotActions.tsx`). **Make takes** shows the shots, model, cost and time first. Nothing paid runs without that press.

The rules live in `stepChecks.ts`. They check length, not quality, and AI drafting follows them too. A step that already holds
work stays open, so shortening a premise never hides a story. Opening or scrolling to a step saves nothing: the edit timeline is
mounted only once Edit is open, because mounting it creates a cut. A new scene's gaps are pointed out once its fields are left.

## Shot room

A fixed layout. Switching steps changes only the tools; the picture does not move.

| Area | Content |
|---|---|
| Top | Back to film, scene name (opens the scene strip), shot title and its menu, Plan / Previs / Shoot, each with one status dot |
| Centre | The picture |
| Under it | A tray: sketches, or the time slider, or frames and takes |
| Right | The step's fields, with one main button at the bottom |
| Moving between shots | The arrow keys run through the whole film; the title menu lists the scene's shots |

Previs and Shoot are listed once the shot has reached them. The dot is empty (not done), green (done) or amber (needs a look). It replaces the Approved and Stale badges.

**The shot title menu** holds: rename, add a shot after, add an alternate angle, duplicate, delete. Alternates are listed there with "Use in film".

### Plan
- What we see, Shot type, Seconds, Where, In this shot, Notes. Covered script lines are shown under What we see, as text instead of ids.
- Tray: sketch versions, Draw, Import, Generate sketch.
- Main button: **Set up the camera**. **No camera needed** shoots from the plan alone, until a camera is set up after all.
- Planning or refining the whole shot list and batch generation move to the scene on the film page, because they are not about one shot.

### Previs
- Opens on the shot type, lens, height and move as named choices. The rest is under **Fine-tune**, closed.
- Tabs in Fine-tune: **Camera, Set and people, Light**.
- **What you move decides how far it reaches.** People move in this shot. Set pieces, props and light change every shot at that place. Selecting an item says which: "Moves in this shot" or "Moves in all 6 shots", with **Only this shot**.
- **Hide the set in this shot** is for shots that show no set.
- A person starts where the previous shot at the same place left them.
- Before a scene-wide change is applied, it says how many approved shots it affects. Those shots turn amber and keep their pictures until the user picks Keep camera or approves again.
- Recording a move, drawing a path, keys, beats and optics stay, grouped with the time slider or under "More camera".
- Main button: **Approve camera**.

**Storage:** a shot stores only its differences from the set (moved, added or hidden items, by id). Today, saving a shot's blocking copies the whole set into the shot, so later set changes never reach it. One resolver returns the set plus the shot's differences, and replaces every `shot.blocking ?? previs.previsBlocking`.

### Where
- A shot can use a different place from its scene. It defaults to "same as scene" and lists the project's locations.
- The scene's Previs holds one set and one light rig **per place**. Shots at the same place share them.
- Changing Where after camera approval clears the approval and flags frames and takes.
- When more than half of a scene's shots use one other place, offer "Make this its own scene?".

### Shoot
- Make it with: AI video, Code animation, Import a file. Only AI video uses the frame steps.
- The main button walks through **Generate frame, Approve frame, Generate take**, then **Generate another take**.
- Tray: start frame, optional end frame, then takes. The chosen take is marked "In the film". Earlier frame versions open from the frame.
- **Guided by** lists what is sent: the approved camera, people, treatment images. "What the model receives" opens from there.
- **Extra direction** is added to the plan's text and never replaces it.
- The model picker stays on the generate button. Seed and workflow stay under Advanced.
- When the camera changes, the frame is flagged first and its takes with it. Each offers **Keep** or **Redo**.

### Scene strip
One editor, opened from the scene's name on the film page or in the shot room. It folds down in place.

- Place and time (from the script, with "Edit in script"), Weather and lamps, Starts with, Ends with, Sound, Look changes, Target length, Notes.
- Weather and lamps is one row over two stored values, because each lamp is also a light in the Previs rig.
- It states how many approved shots a change will flag. Only weather, lamps, and how the scene starts or ends are part of an approval, so only those do.

## States and failures

- **Generating:** the main button shows progress and the shot stays usable. Leaving the shot does not cancel the job.
- **Failed:** the reason and Retry appear above the main button. Existing frames and takes stay.
- **Model unavailable:** stated on the button, with no silent fallback.
- **Save failed:** the text stays on screen as unsaved, with Retry.
- **Empty scene:** "Plan the shots" on the film page.
- **Narrow windows:** the shot room's fields move under the picture; the treatment's columns stack.

## Nodes workspace

It reads the same data, so its Idea, Story, Treatment, Scene, Previs and Shot panels must save the new fields. They reuse the new field components. Their layout is not redesigned here.

## Build order

Each slice removes what it replaces, works on its own and is verified before the next. No migration: old projects may stop opening.

| # | Slice | Main areas |
|---|---|---|
| 1 ✅ | Brief and treatment fields, resolvers, prompt rules | `server/src/domain/creativeBrief.ts`, `treatment.ts`, `creativePlan.ts`, prompt builders |
| 2 ✅ | Brief sentence, Story line, Treatment section | `client/src/components/writing/` |
| 3 ✅ | Shot room layout, Plan, scene strip | `ShotRoom.tsx`, `SceneSectionEditor.tsx`, `FilmStage.tsx` |
| 4 ✅ | Shoot | Parts of `ShotFloatingHud.tsx` |
| 5 ✅ | Previs tabs, reach by item, per-shot differences | `PrevisFloatingHud.tsx`, previs domain and routes |
| 6 ✅ | Where, with a set and rig per place | Shot plan schema, previs domain, Plan and film stage |

## Testing

- **Unit:** `effectiveBrief` (follow, change, reset); treatment to prompt text, with one test that an unset field adds no words; set plus shot differences (a set change reaches a shot that moved something else); flagging rules.
- **E2E, one spec per slice:** edit the brief and see a Story follow; change and reset a Story value; walk a shot through Plan, Previs and Shoot with the mock provider; edit the scene strip from both places; use a second place in one scene.
- **By eye:** both workspaces after each slice, in light and dark, wide and narrow.
- No real video model is available, so takes are checked with the mock provider only.

## What this replaces

In `flow-redesign.md`, updated in the slice that lands each change:

- Treatment's fields, and Moodboard and Style frames as separate lists.
- "One blocking for the scene": people are now per shot.
- "One Previs per Scene" stays, but holds a set and rig per place.
- Scene settings inside the shot room's Plan step: now the scene strip.
- Previs section names Set, Blocking, Cameras and Lighting: now Camera, Set and people, Light.
