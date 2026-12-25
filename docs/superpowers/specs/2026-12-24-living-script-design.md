# Living script and side tools: design

Status: design agreed 2026-12-24 (option A, side tools). Plans are written; nothing is built.
Boards: https://claude.ai/artifact/6hp23j7ut6VGxfAmPpXxiy (private to the owner). The boards still show the film strip and
"Watch the film", which `40b02c5` removed on purpose. They stay removed.

Linear only. Nodes keeps its own controls, but both use the same data and server routes.

## Plans

| Plan | Covers |
|---|---|
| `plans/2026-12-24-places-and-asset-links.md` | Place preview on scene cards, asset hover card, link suggestions |
| `plans/2026-12-24-script-sound-and-tools.md` | Voices and sounds in the script, Play, the side tools without undo |
| `plans/2026-12-24-project-undo.md` | Session undo and redo, then their two buttons |

## 1. Place preview on scene cards

- The scene's place shows as a 16:9 picture under the faces, with its name on it. It leaves the row of faces.
- A short card shows a thumbnail at its right. A thin row shows a smaller one. Text always wins over the picture.
- A place with a 3D build opens it from the picture. No picture: "Make a picture". No place linked: "Choose a place".
- "Make a picture" is paid work: it follows the existing asset generation flow and never starts by itself.

## 2. Asset hover card

- One component for names in the script, the faces on scene cards, the place picture and the cast column.
- Shows picture, name, the look in this scene, other names, and "Hear voice" where a sample already exists.
- Actions: "Open card" (the existing cast card), and "Change look" or "Change place".
- Opens after a short hover or on keyboard focus, stays open while the pointer is in it, closes on Escape. Clicking a name
  still opens the cast card. Touch keeps the click.
- Script text is a textarea over a drawn copy (`MentionTextarea`), so hover must be worked out from the pointer position
  without breaking typing, selection or the caret.

## 3. Link suggestions

- Today a name links only when it equals an asset's name or alias. A name two assets share links to neither, silently.
- New: strong possible matches get a **blue** wavy underline. Amber wavy already means a script error.
- Strong matches, by plain text rules, no AI: part of an asset's name ("the kitten" for "The Tiny Kitten"), a small typo, or
  a name two assets share. Common words alone must not match. When unsure, show nothing.
- The popover asks "Is “the kitten” The Tiny Kitten?" with "Link all N", "Someone else" and "Not a name".
- "Link all N" adds the words to the asset's aliases, so existing matching does the rest. No link is stored per occurrence.
- "Not a name" is saved in the project and never asked again.
- A name two assets share cannot become an alias of one. Choosing there needs its own answer in the plan.
- Unknown speakers and places in headings: offer a likely existing asset before "Create & save".
- After a script is written or generated, one notice beside the Script title counts names to check and steps through them.
- "Only here" is left out for ordinary suggestions. A name two assets share is answered for the scene or for one line.

## 4. Sound in the script

- A dialogue line shows its state (Play beside its label; Make voice and its cost under the text): Make voice, Making, play with its length, playing, or "the voice still
  says the old words" with Make again.
- A sound or music cue shows: add a sound (make from these words, library, file), or play. Title and vfx cues show nothing.
- Uses what exists: voice takes, the table read, and scene sound items linked by `cueId`.
- Play reads a scene in order, marks the current line, and leaves a short pause for action and silence.
- **Play never generates or pays.** The existing table read generates missing lines, so Play needs a way that does not.
  Lines without sound are held for a readable pause.
- One thing sounds at a time in the whole app.

## 5. Side tools

- Order: Undo, Redo | Play | Next | Ask AI. Same corner and size as today. All generations moves to the header, beside History.
- Play follows the step: scene voices and sounds on Script, then previs, takes and the cut. No Play on Idea, Look or Story.
  Where the step already has a player, the button drives that player instead of adding one.
- Next and Ask AI stay as they are. None of the tools starts paid work.
- The bar ships without Undo and Redo first. No dead buttons.

## 6. Undo and redo

- Extends Increment 3 of `docs/project-saving-history.md`. First version covers script text and structure, asset links and
  cast changes. Shot plans, picks, variants and the cut follow in later phases of the same plan.
- The tooltip names what will be undone ("Undo: linked “the kitten”").
- Undo inside a focused text field stays the browser's own. The buttons undo the last whole action.
- Undo never deletes generated files, reruns a job or repeats paid work.
- An undo that would overwrite something changed later (a job, another tab) says so and changes nothing.

## Contracts between the plans

`FloatingTools` gets these optional props; each plan adds only its own:

```ts
export interface ToolPlay { label: string; playing: boolean; run: () => void }
export interface ToolHistory { undo?: { label: string; run: () => void }; redo?: { label: string; run: () => void } }
```

- Script sound adds `play?: ToolPlay`. Undo adds `history?: ToolHistory`.
- Every write goes through a normal project mutation with a `historyLabel`, which is what undo names.
- `client/src/components/cast/AssetHoverCard.tsx` belongs to the places and links plan. Others only use it.

## Rules for all three

- Pre-release: remove old paths instead of keeping them compatible.
- Autosave, conflicts and revisions as described in `AGENTS.md`. Short writes pass `rebases` and retry on 409.
- Keyboard and reduced motion work everywhere. Both themes. Nothing new needs hover to be reached.
- Tests use mock providers. No paid run.

## Found while planning

- Linking changes a scene's cast. Approved frames of its shots then ask to be kept or redone before a take is made; approved
  cameras stay. The question says so before the link is made.
- Previs and Takes have no player outside the shot room, where the bar is hidden. Play is on Script and Edit only for now.
- Music cannot be made from words. A music cue offers the library and a file; a sound cue also offers a rough effect.
- The app knows no voice prices. The script shows the model and "Hosted, may cost" or "Local, free".
- The cut keeps its own undo, so the pair is hidden in Edit until a later phase.

## Decided by the owner

- Undo is global: one stack for the whole film, built in the plan's phases 1-5. Typing keeps the field's own undo.
- History and undo stay two lists with the same names. History is every saved state; undo is this tab's recent actions.
- Two assets may share a name. A shared name in an action line is settled per scene, or per line when both are there.
- The cost note stands beside each action that makes a voice or a sound.

## Build order

One plan at a time: all three change `ScriptEditor.tsx` and `WritingWorkspace.tsx`. Start once the work now open in
`WritingWorkspace.tsx`, `FilmStage.tsx` and the Edit step is on `main`, and find quoted code by its text, not its line number.

1. **Places and asset links**, Tasks 1-10. Tasks 1-2 (place preview) can ship alone, then 3-4 (hover card), then 5-10.
2. **Script sound and tools**, Tasks 1-10.
3. **Project undo**, phase 1. Later phases are planned in full when phase 1 is in use.

When the plans meet:

- `POST /asset-names` (links) is written before undo exists. Undo Task 3 must pass `asStep(req.headers, { label })` to its save,
  with `nameChoiceLabel(choice)` as the label, and cover it in a test. `nameAnswers` (on the Script node) and `ignoredNames`
  must come back too. Answers have no `id`, so undo compares that list as a whole; test two answers undone one after the other.
- A link's toast takes it back with `unlink`, `ask` or `restore` (`nameChoices.ts`), which put back only what that answer replaced.
- The toast's own Undo keeps sending the opposite choice. The project undo takes back the newest step, which may be another one by the time the toast is pressed.
- Sound Task 2 rewrites how the script is saved. Undo Task 4 adds its step id to that new call, not to the `apiFetch` it quotes.
- Sound Task 9 (one sound at a time) must include "Hear voice" on the hover card.
- `TOOLS_SPACE` is 164 after sound and grows when undo adds its pair; measure it again with Play present.
