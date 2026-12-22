# Brief Sentence, Story Line and Treatment Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit the brief, a Story's differences from it, and the Treatment in place on the Linear page, with no dialogs.

**Architecture:** A sentence component edits one brief field at a time and is used by the Idea and, expanded, by a Story. The Treatment form's state and requests move out of `TreatmentFloatingHud` into a hook and an image wall that both the Nodes panel and a new Linear section use.

**Tech Stack:** React, Tailwind, Vite, Vitest, Playwright. No new dependencies. No server changes.

Design: `docs/linear-direction-and-shot-room.md`, "Brief and treatment on the page". Mockup (behaviour reference only): `prototypes/linear-direction/treatment.html`.

## Global Constraints

- No dialogs for writing or directing. Everything edits in place and saves itself. (Viewing an image large may stay a dialog.)
- Lower levels follow live until they change something; the page says so in a sentence, with Reset.
- Not set means silent: an unset field is stored as missing, never as an empty string or a default.
- Save failed: the text stays on screen as unsaved, with Retry.
- At most 2 images guide the shots; at most 24 images per Treatment.
- Colours come from existing tokens (`text-text-primary`, `text-text-muted`, `border-subtle`, `bg-card`, `text-warning`). Both themes must work.
- Every control has an accessible name and works from the keyboard. Respect reduced motion.
- The canvas (Nodes) keeps its layout; it shares hooks and field components.
- Do not touch the Edit step, timeline or preview.
- `useHudDraft` autosaves only when given a `signature`.

---

### Task 1: Brief wording helpers

**Files:**
- Create: `client/src/components/writing/briefWords.ts`
- Test: `client/src/components/writing/briefWords.test.ts`

**Interfaces:**
- Consumes: `CreativeBrief`, `BRIEF_FIELDS` from `server/src/domain/creativeBrief`.
- Produces: `type BriefField`; `runtimeWords(sec: number): string`; `parseRuntime(text: string): number | undefined`; `briefWords(field, value): string`; `articleFor(words: string): 'A' | 'An'`; `storyDifferences(idea, storyOwn): BriefField[]`; `BRIEF_CHOICES: Record<BriefField, readonly string[]>`; `parseBriefField(field, text): { value?: CreativeBrief[BriefField]; error?: string }`.

- [ ] **Step 1: Failing test**

```ts
import { describe, expect, it } from 'vitest';
import { articleFor, briefWords, parseBriefField, parseRuntime, runtimeWords, storyDifferences } from './briefWords';

describe('brief wording', () => {
  it('reads runtimes the way people type them', () => {
    expect(['45', '45s', '45 sec', '45-second', '1 min', '1.5 minutes', '2:30', '1h'].map(parseRuntime))
      .toEqual([45, 45, 45, 45, 60, 90, 150, 3600]);
    expect(['', 'soon', '0', '-5', '90000', '1:75'].map(parseRuntime)).toEqual(Array(6).fill(undefined));
  });
  it('says runtimes in words that parse back', () => {
    expect([12.5, 30, 60, 90, 180, 7200].map(runtimeWords))
      .toEqual(['12.5-second', '30-second', '60-second', '90-second', '3-minute', '120-minute']);
    for (const sec of [12.5, 30, 60, 90, 180, 7200]) expect(parseRuntime(runtimeWords(sec))).toBe(sec);
  });
  it('writes formats and genres inside a sentence', () => {
    expect(briefWords('mode', 'music_video')).toBe('music video');
    expect(briefWords('genre', 'Dry comedy')).toBe('dry comedy');
    expect(briefWords('genre', 'LGBTQ romance')).toBe('LGBTQ romance');
    expect(briefWords('language', 'Hindi')).toBe('Hindi');
  });
  it('picks the article', () => {
    expect(['30-second', '80-second', '8-second', '11-second', '18-second', 'animation', 'mystery'].map(articleFor))
      .toEqual(['A', 'An', 'An', 'An', 'An', 'An', 'A']);
  });
  it('lists only what a Story really changes', () => {
    expect(storyDifferences({ durationSec: 30, genre: 'Mystery' }, { durationSec: 60, genre: 'Mystery', rules: 'One location' }))
      .toEqual(['durationSec', 'rules']);
  });
  it('checks values before they are saved', () => {
    expect(parseBriefField('genre', '  ')).toEqual({});
    expect(parseBriefField('durationSec', 'soon').error).toMatch(/45 seconds/);
    expect(parseBriefField('language', 'x').error).toBeTruthy();
    expect(parseBriefField('mode', 'narrative_film')).toEqual({ value: 'narrative_film' });
  });
});
```

- [ ] **Step 2:** `npm --workspace=client run test -- briefWords` fails: module missing.
- [ ] **Step 3: Implement.** `runtimeWords`: whole minutes from 120 seconds up read `N-minute`, everything else `N-second`. `parseRuntime`: `M:SS` with SS below 60; otherwise a number and an optional unit (`s`, `sec`, `second(s)`, `m`, `min`, `minute(s)`, `h`, `hr`, `hour(s)`, with space or hyphen); more than 0 and at most 86400. `briefWords` replaces `_` with a space for `mode`, uses `runtimeWords` for `durationSec`, and lowercases the first letter of `genre` unless its second letter is also a capital. `articleFor` answers "An" for a leading 8, for the numbers 11 and 18, and for a vowel letter. `parseBriefField` returns `{}` for blank text (unset), and otherwise validates with `creativeBriefSchema`. Errors: runtime "Type a length, such as 45 seconds or 2 minutes."; language "Type at least 2 letters.". `BRIEF_CHOICES`: durationSec `15-second, 30-second, 60-second, 3-minute`; genre `Mystery, Comedy, Drama, Horror, Sci-fi`; language `English, Hindi, Spanish, French`; rules `One location, No dialogue, Safe for children`; mode = `PROJECT_MODES`.
- [ ] **Step 4:** Test passes.

### Task 2: The brief sentence

**Files:**
- Create: `client/src/components/writing/BriefSentence.tsx`
- Modify: `client/src/components/writing/IdeaEditor.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: `BriefSentence({ value, onSave, label, editing?, onEditingChange? })` where `value: CreativeBrief`, `onSave: (field: BriefField, value: CreativeBrief[BriefField] | undefined) => Promise<boolean>`, `label: string` (group name, "Creative brief" or "Story brief"), and `editing`/`onEditingChange` optionally control which `BriefField` is open.

Behaviour:
- Reads "A **30-second** **mystery** **narrative film** in **English**. *Add a rule*". Rules, when set, follow the full stop as their own sentence.
- Each value is a button named "Runtime: 30-second", "Genre: not set", and so on. Unset values show a muted, dashed word: `any length`, `any genre`, `film`, `any language`, `Add a rule`.
- Clicking one replaces it with a text field (named "Runtime", "Genre", "Language", "Rules") holding its current words, selected, and shows its choices below the sentence. Format has choices only, in a group named "Format", with focus on the current one. Every optional field that is set also offers "Clear".
- Enter saves; moving focus out of the sentence and its choices saves; opening another value saves the first; Escape cancels and returns focus to the value. Choosing a suggestion saves it. In Rules, Shift+Enter adds a line.
- Unchanged text closes without a request. Invalid text stays open with `aria-invalid` and its message in `role="alert"`.
- While saving, the new words already show. If the save fails, the typed text stays, with "Not saved" and a Retry button.
- The open edit registers with `useHudDraft(dirty, save)` **without** a signature, so leaving the page or switching drafts saves it but typing does not.
- The wrapper has `data-no-selection-toolbar="true"`.

- [ ] **Step 1:** Build it.
- [ ] **Step 2:** In `IdeaEditor`, replace `CreativeBriefEditor` with a "Brief" row under the title (hanging label like Premise). Its `onSave` calls `onEnsureIdeaNode`, then PATCHes `/api/projects/:id/nodes/:nodeId` with `creativeBrief: { ...latest creativeBrief, [field]: value }`, dropping `undefined`. Read the latest node through a ref so two quick edits do not undo each other, and run saves one after another. Delete the unused `scrollTarget`, `treatmentNode` props and their refs.

### Task 3: The Story line and Structure

**Files:**
- Create: `client/src/components/writing/StoryBriefLine.tsx`
- Modify: `client/src/components/writing/StoryEditor.tsx`, `client/src/components/writing/VariantCards.tsx`, `client/src/components/writing/WritingWorkspace.tsx` (only `branchDraft` and `onBranch`)
- Delete: `client/src/components/writing/CreativeBriefEditor.tsx`

**Interfaces:**
- Consumes: `BriefSentence`, `storyDifferences`, `briefWords`, `briefChanges`, `effectiveBrief`, `resolveAncestorIdea`.
- Produces: `StoryBriefLine({ idea, own, onSave })` with `idea: CreativeBrief` (the Idea's brief), `own: CreativeBrief` (what the Story stores).

Behaviour:
- No differences: "Same brief as the idea." and a button "Change for this story".
- With differences: "Same brief as the idea, except it is **60-second**, the genre is **comedy** and the rules are **no dialogue**." Phrases: runtime "it is …", format "it is a …", genre "the genre is …", language "it is in …", rules "the rules are …". Differing values use `text-warning`. After it, one Reset per difference: "Reset to 30-second"; when the Idea has no value, "Remove 60-second".
- "Change for this story", or clicking a differing value, opens the `BriefSentence` below, named "Story brief", holding the Story's effective brief, with a "Done" button. Escape with nothing open also closes it.
- Setting a value equal to the Idea's, or clearing it, makes the Story follow the Idea again. Store with `briefChanges`.
- Structure is a labelled row, "Told in **three acts**", as a native select named "Structure" with `STORY_STRUCTURE_LABELS`. It joins `StoryDraftState`, so one autosave writes it together with the text fields.
- Order: title, Story line, Structure, Synopsis, Creative angle, Ending payoff.
- The duplicate-story dialog only asks for a name. The copy opens with the source's brief changes, which are edited on the page. `onBranch` is `(name) => Promise<unknown>` and `branchDraft` loses its `creativeBrief` parameter.

- [ ] **Step 1:** Build it and delete `CreativeBriefEditor.tsx`. `grep -rn "BriefFields\|CreativeBriefEditor" client/src` finds nothing.
- [ ] **Step 2:** `npm run check`, `npm run lint`, client tests pass.

### Task 4: One Treatment editor for both workspaces

**Files:**
- Create: `client/src/components/treatment/useTreatmentEditor.ts`, `client/src/components/treatment/TreatmentImageWall.tsx`, `client/src/components/treatment/guideOrder.ts`
- Modify: `client/src/components/canvas/hud/TreatmentFloatingHud.tsx`
- Test: `client/src/components/treatment/guideOrder.test.ts`; keep `TreatmentFloatingHud.test.ts` passing (update its imports)

**Interfaces:**
- Produces:
  - `useTreatmentEditor({ node, project, onUpdateProject })` returning `{ draft, setDraft, cleanedDraft, flushDraft, saveFailed, retry }`. It holds everything the panel does today to load, reset, autosave (`useHudDraft` with a signature), share identical saves and flush. `cleanTreatment` and `shouldResetTreatmentDraft` move here and are exported.
  - `guideOrder(images: TreatmentImage[]): TreatmentImage[]`: guides, earliest `guideAt` first.
  - `guideName(images, imageId): 'Main guide' | 'Second guide' | undefined`.
  - `TreatmentImageWall({ node, project, projectJobs, onUpdateProject, flushDraft, columns })` with `columns: 'panel' | 'page'`: add, drop, generate, choose guides, replace, delete, view large.

```ts
import { expect, it } from 'vitest';
import type { TreatmentImage } from '../../../../server/src/domain/treatment';
import { guideName, guideOrder } from './guideOrder';

const image = (id: string, guideAt?: string): TreatmentImage =>
  ({ id, path: `media/${id}.png`, source: 'uploaded', createdAt: '2026-12-22T00:00:00.000Z', ...(guideAt ? { guideAt } : {}) });

it('names guides by when they were chosen, not by their place on the wall', () => {
  const images = [image('a', '2026-12-22T11:00:00.000Z'), image('b'), image('c', '2026-12-22T10:00:00.000Z')];
  expect(guideOrder(images).map((item) => item.id)).toEqual(['c', 'a']);
  expect([guideName(images, 'c'), guideName(images, 'a'), guideName(images, 'b')]).toEqual(['Main guide', 'Second guide', undefined]);
});
```

- [ ] **Step 1:** The test above fails, then passes.
- [ ] **Step 2:** Move the code. The guide button reads "Use as guide", "Main guide" or "Second guide" (`aria-pressed` on the last two; pressing again stops it guiding). The replace menu and the large view use the same names. With at least one guide, one line explains: "The main guide goes to assets, keyframes and video. The second goes to video only. Video models take people, places and props first, then guides if there is room."
- [ ] **Step 3:** The Nodes panel looks as before apart from those labels. `npm run check`, lint and client tests pass.

### Task 5: The Treatment section

**Files:**
- Create: `client/src/components/writing/TreatmentSection.tsx`, `client/src/components/treatment/imagePalette.ts`, `client/src/components/writing/TreatmentVariants.tsx`
- Modify: `client/src/components/writing/WritingWorkspace.tsx`, `client/src/components/writing/StoryEditor.tsx` (remove `TreatmentBar` and its props)
- Delete: `client/src/components/writing/TreatmentBar.tsx`
- Test: `client/src/components/treatment/imagePalette.test.ts`

**Interfaces:**
- Consumes: Task 4; `lookImage` from `ui/mood-visuals`; `effectiveBrief`; `withLookPreset`/`lookPreset`; `GrainSelect`, `HazeSelect`, `PaletteInput`, `ChipListEditor`, the suggestion lists.
- Produces: `TreatmentSection({ project, storyNode, treatmentNode, projectJobs, onUpdateProject })`; `paletteFromPixels(data: ArrayLike<number>): string[]` (RGBA, up to 3 `#rrggbb`, strongest first); `TreatmentVariants({ treatments, currentId, busy, onPick, onCreate })`.

```ts
import { expect, it } from 'vitest';
import { paletteFromPixels } from './imagePalette';

const pixels = (...runs: Array<[number, number[]]>) => runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat());

it('takes up to three clearly different colours, strongest first', () => {
  const found = paletteFromPixels(pixels([60, [192, 50, 43]], [30, [196, 54, 45]], [40, [32, 80, 160]], [30, [240, 220, 180]], [5, [30, 160, 60]]));
  expect(found).toHaveLength(3);
  expect(found[0]).toMatch(/^#c[0-9a-f]3[0-9a-f]2[0-9a-f]$/);
});
it('returns one colour for a flat image and none for an empty one', () => {
  expect(paletteFromPixels(pixels([50, [120, 120, 120]]))).toEqual(['#787878']);
  expect(paletteFromPixels([])).toEqual([]);
});
```

Behaviour, from top to bottom:
1. **Large picture** (21:9): the main guide. Without one, the chosen look's example for the Story's genre, labelled "Example". With neither, a plain band. Feel is its title: an auto-growing text field named "Feel" on the picture, over a dark gradient, in white when there is a picture. Feel suggestions show below the picture while Feel has focus.
2. **Look**: a group named "Look" of the 11 presets as thumbnails for the film's genre (`lookImage(id, brief.genre)`), plus "No preset"; `aria-pressed` on the chosen one.
3. **Look in your words**, **Grain**, **Haze** in one row. When the preset brings a value, the unset choice says so: "Subtle, from the look".
4. **Light**, **Palette**, **Pace**, **Avoid** in two columns. Suggestions show while a field has focus, and picking one keeps focus. "Take from image" fills the palette from the large picture (drawn to a 48×27 canvas); it is hidden without a picture, and says "Could not read the picture." on failure.
5. **Images**: the wall, 4 columns, 2 on narrow pages, with Add and Generate.

A failed save shows "Not saved" with Retry; the text stays. Columns stack on narrow pages. The wrapper has `data-writing-editor="treatment"` and `data-no-selection-toolbar="true"`.

Workspace:
- A page section `data-section="treatment"`, `aria-label="Treatment"`, between Story and Screenplay, shown once a Story is started or a Treatment exists. Without a Treatment it shows a starter card, "Start treatment", which creates one and links it to the Story (creating the Story first if needed).
- A "Treatment" entry (Palette icon) in the left navigation between Story and Script. It lists the Treatments like Stories: "New treatment", then each one by its Feel, or its title when Feel is empty. Picking one links it to the current Story; "New treatment" creates and links one. Pending edits are saved first (`flushBeforeSwitch`), and links use the latest project revision.
- `activeSection` can be `'treatment'`. The writing partner and the selection toolbar treat it as `'story'`, and the partner's context adds the treatment's description.
- The section is keyed by the Treatment's id.

- [ ] **Step 1:** Palette test fails, then passes.
- [ ] **Step 2:** Build the section, navigation and starter; delete `TreatmentBar.tsx`.
- [ ] **Step 3:** `npm run check`, `npm run lint`, client tests pass.

### Task 6: Browser tests and docs

**Files:**
- Modify: `e2e/brief-and-treatment.spec.ts`, `e2e/writing-workspace.spec.ts`, `docs/linear-direction-and-shot-room.md`, `docs/flow-redesign.md`

- [ ] **Step 1:** `brief-and-treatment`: rewrite for in-place editing. Idea 30 to 45 seconds and the Story follows; Story to 60 with "Reset to 45-second"; Idea to 90, Story still 60; Reset, Story follows; reload; nothing extra stored. Escape cancels; a wrong runtime is refused; a failed save keeps the text and Retry saves it. Treatment fields survive a reload; switching drafts right after typing saves; Generate waits for the save. Guides: the first chosen is "Main guide", the next "Second guide"; removing the main one promotes the second; a third asks which to replace.
- [ ] **Step 2:** `writing-workspace`: bring the four outdated tests up to today's screens without weakening what they check. Where a feature was removed on purpose earlier, remove only that check and say so in the commit.
- [ ] **Step 3:** Correct the guide sentence in `flow-redesign.md` (only the main guide reaches assets and keyframes), its Linear section, and mark slice 2 done in the design.
- [ ] **Step 4:** Check by eye in light and dark, wide and narrow, in Linear and Nodes. Run the full suites once. Commit.
