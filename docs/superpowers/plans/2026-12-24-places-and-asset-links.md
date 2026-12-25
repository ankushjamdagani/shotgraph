# Places and Asset Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A scene card shows where the scene happens, any name or face shows its card on hover, and words that probably mean an asset are offered as links.

**Architecture:** What fits on a card becomes a pure function (`fitSceneCard`), which also decides where the place's picture goes. One hover card serves the whole page and is anchored to the real element, including the words in the drawn copy behind a script line. Matching is a pure function beside `findAssetMentions`; answers are stored through one route as an alias, as whom a shared name means in a scene or line, or as "not a name". `sceneNames` decides what a shared name means, and every reader of script text passes it to `findAssetMentions`.

**Tech Stack:** React, TypeScript, Tailwind, Radix popover and dropdown menu, Fastify, zod, Vitest, Playwright.

Spec: `docs/superpowers/specs/2026-12-24-living-script-design.md`, sections 1 to 3. Read at commit `523ac14`.

**How to read the code blocks.** New files are given whole. Changes are zero-context diffs: `-` lines go, `+` lines come, and the numbers in `@@ -old +new @@` count from the file as the previous task left it (Task 1 from `523ac14`). If the file has moved since, find the place by the removed line or by the name after `@@`. Another session had uncommitted edits in `FilmStage.tsx` and `WritingWorkspace.tsx` while this was written.

**What was checked.** On a scratch copy of `523ac14`: `tsc --noEmit` for client and server after each of Tasks 2 to 10; ESLint without errors, and the client and touched server unit tests passing, on the finished code. **Not checked:** nothing was opened in a browser and no Playwright test was run. Expect to adjust layout details and the e2e selectors.

## Global Constraints

- Prefix shell commands with `rtk`. End commit messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Pre-release: remove old paths, add no compatibility code.
- Nothing paid starts by itself. "Make a picture" opens the card with the existing form.
- Every write is a normal project mutation with a `historyLabel`. Short writes pass `rebases` and retry on a 409.
- Everything works by keyboard, with reduced motion, in both themes. Nothing needs hover to be reached.
- `client/src/components/cast/AssetHoverCard.tsx` belongs to this plan. Others wrap an element with `useAssetHover` from `hoverCards.ts`.
- One e2e command at a time; no edits in `client/` during a run. Check `ps` for another `playwright test` first.

## Decisions

| Question | Answer |
| --- | --- |
| Card fit | `fitSceneCard` keeps today's numbers: thin under 84 px, faces from 32 px spare, tight when under one 20 px note line is left. The picture comes last. **Wide** (16:9, under the faces) only when the whole note still fits below it. Otherwise **beside** the text, 64 or 43 px wide (at most 43 on a thin row), only when heading and note still fit in the narrower width. Otherwise **none**, and the place returns to the faces. Both kinds of card use it. |
| Text widths | Estimated from the letter count (the font is monospaced), with one line of slack for wrapping. No measuring in the draw loop. |
| Hover primitive | `ui/popover.tsx` with `PopoverAnchor virtualRef`. There is no hover card in `ui`, and Radix's own makes its content unreachable by Tab. Opens after 350 ms, closes 200 ms after leaving. |
| Hover over a textarea | On `pointermove`, the pointer is compared with `getClientRects()` of the name spans in the drawn copy. The textarea keeps every event, so typing, selection and caret are untouched. A pressed button or touch is ignored. Typing closes the card. |
| Keyboard | Tab or arrows onto a face open the card. Alt+Enter on a face, or with the caret in a word, opens it with the focus inside. Escape returns the focus; in a line the caret stays. |
| Matching | Only action lines are read, as today. **Part:** "the" and the end of a descriptive name ("the kitten"), or one capitalised distinctive word of a person's name ("Vale"). **Typo:** same first and last letter and one slip: two letters swapped (5 letters or more), one missing or extra (6), one changed (7). **Shared:** a name several assets have, where the scene does not say who. People need the capital. Common, generic and title words never match alone. Two equal candidates: nothing. |
| Cost | The index is made once per change of names; results are kept per line. Measured on 3,000 lines: 121 ms for the first read, 0.3 ms after changing one line. Text is read through `useDeferredValue`. Resolving the cast of 30 scenes and 300 shots (40 lines a scene, 30 assets) takes 30 ms without a shared name and 194 ms with one, because each line is then read on its own. |
| "Link all N" | Adds the words to the asset's `aliases`. N is counted by applying the choice to a copy. |
| Alias conflict | `nameConflict` compares assets of one category only, but text is matched across all. So the route refuses words that **any** other asset answers to: `"boat" already means Boat.` The question shows this instead of the Link button. An alias always points to one asset. |
| Shared name | Two assets may both be called Alex. In each scene, "Alex" means: (1) the user's answer for that line; (2) the answer for that scene; (3) the only Alex who is in the scene for another reason: speaks there, is its place, is bound to the scene by hand, or is named there by a name nobody shares. A match by the shared name never counts, nor does anyone in `excludedAssetIds`. (4) Otherwise there is no link, but a blue underline and "Which Alex?". |
| Where answers live | `nameAnswers` on the Script node: `{ sceneId, elementId?, words, assetId }`, by script scene and element ids. **Reorder:** ids do not change. **Script variant:** `buildVariant` copies them with the scenes, but not when it is given another screenplay, whose ids may mean other scenes. **Scene variants** share their script scene, so they share the answers. **Project copy:** included. The app has no action that copies a script scene, or merges assets; code that adds one must carry the answers over. |
| Deleting one Alex | Lines that meant the deleted one keep an answer that points to it. Such a name links to nobody and asks again, instead of silently meaning the other Alex. |
| Renaming one Alex | Only text that means that Alex changes. Leaving the text is refused (400), because those lines would then mean the other one. The old name is not kept as an alias, as someone else has it. |
| Who passes the scene | `scriptSceneAssetIds` (so all cast, approvals and staleness), `firstAppearances` in `castModel.ts`, `MentionText` and `MentionTextarea` in `castLinks.tsx`, `namedTexts` in `assetRename.ts` (and through it `renameInText`), `suggestNames`, `linkEffect`. Speakers and headings hold ids and are unchanged. A call without a scene links a shared name to nobody. |
| "Not a name" | `project.ignoredNames`, through the same route. Undone by the toast's Undo, or later under "Not names" at the end of All cast and places. Linking the words also clears it. |
| Cast and approvals | A new alias puts the asset in every scene whose action lines have the words, and in its shots, unless a shot lists its own cast. Approved frames of those shots then ask again ("The cast or a look changed.") and block a take until kept or redone. Takes are marked as made with other assets. The same happens when an answer, a speaker or a binding changes whom a shared name means. Approved cameras stay approved. The question says this first: "Adds The Tiny Kitten to scene 2. 1 approved shot will ask for a look before a take is made." The count applies the choice to a copy and reads it with the same rules, for the scene and, if different, for the line. Nothing is remade by itself. |
| Unknown speakers and headings | They link by id, not by alias. "Use The Tiny Kitten for KITTEN" sets the id; saving then writes the asset's own name. |
| "Change look" | Opens the cast card with the focus on its looks, which is already the look picker. Shown when there are two or more. |

## File map

| File | Responsibility |
| --- | --- |
| `client/src/components/writing/cardFit.ts` (new) | What fits on a scene card |
| `client/src/components/cast/ScenePlace.tsx` (new) | The place on a card, and the menu of places |
| `client/src/components/cast/hoverCards.ts` (new) | Hover card context and `useAssetHover` |
| `client/src/components/cast/AssetHoverCard.tsx` (new) | The one popover and its asset content |
| `server/src/domain/sceneNames.ts` (new) | What a shared name means in a scene, and the stored answers |
| `client/src/components/cast/useSceneNames.ts` (new) | The same for the draft, kept per unchanged scene |
| `server/src/domain/nameSuggestions.ts` (new) | Matching, shared by client and server tests |
| `server/src/domain/nameChoices.ts` (new) | Applies an answer to a project |
| `client/src/components/cast/nameChecks.ts` (new) | Counting and effects, pure |
| `client/src/components/cast/NameCheck.tsx` (new) | The question |
| `e2e/asset-links.spec.ts` (new) | One film, one test per behaviour |
| `castLinks.tsx`, `ScriptEditor.tsx`, `FilmStage.tsx`, `WritingWorkspace.tsx` | Wiring |

---

### Task 1: What fits on a scene card

> Built 2026-12-25 on `feature/places-and-asset-links`. The code below is the first version; the repo differs in two places. A card now reserves only the heading lines it needs, because reserving three hid the picture on most cards with an objective. A card flying to the timeline shows no picture.

**Files:** Create `client/src/components/writing/cardFit.ts`; Test `client/src/components/writing/cardFit.test.ts`

**Interfaces:** Produces `fitSceneCard(needs: CardNeeds): CardFit` and `PICTURE_GAP`.

- [x] **Step 1: Write the test**

`client/src/components/writing/cardFit.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { fitSceneCard, type CardNeeds } from './cardFit';

const card = (over: Partial<CardNeeds> = {}) => fitSceneCard({
  height: 180, width: 320, titleLength: 22, noteLength: 0, pill: false, faces: 'others', place: true, open: false, ...over,
});

describe('fitSceneCard', () => {
  it('shows the place wide where the script leaves a tall card', () => {
    expect(card({ height: 420, noteLength: 60 })).toMatchObject({ picture: 'wide', pictureWidth: 286, faces: true });
  });
  it('shows it beside the text on a row of the stage', () => {
    expect(card()).toMatchObject({ picture: 'beside', pictureWidth: 64, pictureTop: 14, faces: true, noteLines: 1 });
  });
  it('shows a smaller one, in the middle, on a thin row', () => {
    const thin = card({ height: 36 });
    expect(thin).toMatchObject({ picture: 'beside', pictureWidth: 43, thin: true, faces: false });
    expect(thin.pictureTop).toBeCloseTo((34 - (43 * 9) / 16) / 2);
    expect(card({ height: 18 }).picture).toBe('none');
  });
  it('gives way to a long heading or note', () => {
    expect(card({ titleLength: 70 }).picture).toBe('none');
    expect(card({ height: 200, noteLength: 60 }).picture).toBe('none');
    expect(card({ height: 400, noteLength: 40 }).picture).toBe('wide');
    expect(card({ height: 400, noteLength: 240 }).picture).not.toBe('wide');
  });
  it('gives way to an open script, and to a card too narrow to read', () => {
    expect(card({ height: 420, open: true }).picture).toBe('beside');
    expect(card({ height: 420, width: 120 }).picture).toBe('none');
  });
  it('leaves a card without a place as it was', () => {
    expect(card({ place: false, noteLength: 40 })).toMatchObject({ picture: 'none', faces: true, noteLines: 1, titleLines: 3, title: 14, pad: 14 });
    expect(card({ place: false, height: 90 })).toMatchObject({ faces: false, noteLines: -1, titleLines: 1, thin: false });
  });
  it('does not keep a row for a place that has left the faces', () => {
    expect(card({ faces: 'place' }).noteLines).toBe(2);
    expect(card({ faces: 'place', place: false }).noteLines).toBe(1);
  });
  it('takes the pill off the height only where there is room for it', () => {
    expect(card({ pill: true })).toMatchObject({ pill: true, faces: false });
    expect(card({ pill: true, height: 50 }).pill).toBe(false);
  });
});
```

- [x] **Step 2: Run it; it fails** because `./cardFit` does not exist

```bash
rtk npx vitest run --config client/vitest.config.ts client/src/components/writing/cardFit.test.ts
```

- [x] **Step 3: Write `cardFit.ts`**

`client/src/components/writing/cardFit.ts`:

```ts
/** What fits on a scene's card, beside the script and on the film stage. Pure: same card, same answer. */

export interface CardNeeds {
  height: number;
  width: number;
  titleLength: number;
  noteLength: number;
  /** It has a variant pill. */
  pill: boolean;
  /** Who is in the row of faces. The place leaves it for its own picture. */
  faces: 'none' | 'place' | 'others';
  /** It has a place to show, or to ask for. */
  place: boolean;
  /** Its script is open, which needs the room. */
  open: boolean;
}

export interface CardFit {
  pill: boolean;
  title: number;
  pad: number;
  titleLines: 1 | 2 | 3;
  faces: boolean;
  /** Below 1 the note is hidden. */
  noteLines: number;
  thin: boolean;
  /** Under the faces, at the right of the text, or not at all. */
  picture: 'wide' | 'beside' | 'none';
  pictureWidth: number;
  pictureTop: number;
}

/** The faces under a card's heading, with the gap above them. */
const FACES_ROW = 32;
/** The pill under it, with its gap. */
const PILL_ROW = 30;
const NOTE_LINE = 20;
/** Courier is 0.6 of its size wide; the heading adds a little spacing. */
const NOTE_CHAR = 8.4;
const TITLE_CHAR = 0.62;
/** The heading keeps this clear for the arrow on the stage. */
const ARROW = 24;
const SIDE = 32;
export const PICTURE_GAP = 8;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Most lines the text may take. One more than its letters need, because words are not split. */
function linesOf(length: number, width: number, char: number): number {
  if (length === 0) return 0;
  const perLine = Math.floor(width / char);
  if (perLine < 8) return Number.POSITIVE_INFINITY;
  const full = Math.ceil(length / perLine);
  return full > 1 ? full + 1 : 1;
}

export function fitSceneCard(needs: CardNeeds): CardFit {
  const pill = needs.pill && needs.height >= 64;
  const height = needs.height - (pill ? PILL_ROW : 0);
  const title = 8 + 6 * clamp((height - 10) / 30, 0, 1);
  const pad = clamp((height - 2 - title * 1.4) / 2, 0, 14);
  const titleLines = height >= 110 ? 3 : height >= 100 || (height >= 64 && height < 84) ? 2 : 1;
  const thin = height < 84;
  // What the heading and the actions leave; the note goes first when that is less than a line.
  const spare = height - (height >= 110 ? 125 : 104);
  const faces = spare >= FACES_ROW;
  const notes = (row: boolean, taken = 0) => Math.min(8, Math.floor((spare - (faces && row ? FACES_ROW : 0) - taken) / NOTE_LINE));
  const inner = needs.width - 2 - SIDE;

  const fit = (picture: CardFit['picture'], pictureWidth: number, noteLines: number): CardFit => ({
    pill, title, pad, titleLines, faces, noteLines, thin, picture, pictureWidth,
    pictureTop: thin ? (height - 2 - (pictureWidth * 9) / 16) / 2 : pad,
  });
  if (needs.place) {
    const others = needs.faces === 'others';
    const wide = notes(others, (inner * 9) / 16 + PICTURE_GAP);
    if (!needs.open && inner >= 150 && wide >= Math.max(1, Math.min(8, linesOf(needs.noteLength, inner, NOTE_CHAR)))) {
      return fit('wide', inner, wide);
    }
    // Beside the text only where the narrower text still fits: a picture never cuts a word off.
    const noteLines = notes(others);
    for (const width of thin ? [Math.min(43, Math.floor(((height - 8) * 16) / 9))] : [64, 43]) {
      const left = inner - width - PICTURE_GAP;
      if (width >= 24 && linesOf(needs.titleLength, left - ARROW, title * TITLE_CHAR) <= titleLines
        && (noteLines < 1 || linesOf(needs.noteLength, left, NOTE_CHAR) <= noteLines)) return fit('beside', width, noteLines);
    }
  }
  return fit('none', 0, notes(needs.faces !== 'none'));
}
```

- [x] **Step 4: Run it again.** Expected: 8 passed.
- [x] **Step 5: Commit** `Decide what fits on a scene card in one tested place`

---

### Task 2: The place on scene cards

**Files:** Create `client/src/components/cast/ScenePlace.tsx`, `e2e/asset-links.spec.ts`; Modify the files below.

**Interfaces:** Consumes `fitSceneCard`. Produces `ScenePlace({ sceneId, placeId })`, `PlaceChoices({ sceneId, current })`, `assetPicture(project, asset, variant?)`, `useAssetMaking(projectId, assetId)`, `CastLinks.openPlace(builtPlaceId)`, `CastLinks.setPlace(sceneId, assetId | null)`, `ScriptTools { setPlace }`.

The place's face stays in the row in the DOM and is hidden by `data-picture`, so the draw loop decides without rendering React.

- [x] **Step 1: Write the e2e file with its first test**

In `e2e/asset-links.spec.ts`:

```ts
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, replaceScriptScenes } from './fixtures';

/** Two scenes at the harbour. Both call The Tiny Kitten "the kitten", and the second misspells the harbour. */
async function film(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const harbour = await createAsset(request, base, { name: 'Harbour', category: 'environment' });
  const attic = await createAsset(request, base, { name: 'Attic', category: 'environment' });
  const kitten = await createAsset(request, base, { name: 'The Tiny Kitten', category: 'character' });
  const bob = await createAsset(request, base, { name: 'Bob', category: 'character' });
  const action = (id: string, description: string) => ({ id, kind: 'action', description });
  const scene = (n: number, elements: object[]) =>
    ({ id: `sc_${n}`, setting: 'EXT', locationId: harbour.id, timeOfDay: 'NIGHT', objective: '', elements });
  const now = await load();
  const script = Object.values(now.nodes).find((node: any) => node.stage === 'script') as any;
  const saved = await replaceScriptScenes(request, now, script, [
    scene(1, [action('a1', 'The Tiny Kitten sleeps.'), action('a2', 'The kitten wakes.'),
      { id: 'd1', kind: 'dialogue', speakerId: bob.id, speaker: 'BOB', line: 'Morning.', channel: 'on_screen' }]),
    scene(2, [action('a3', 'The kitten runs along the Harbuor.')]),
  ]);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('button', { name: 'Script', exact: true }).first().click();
  return {
    base, load, harbour, attic, kitten, bob,
    card: page.locator('[data-rail-track] [data-scene-card="0"]'),
    hoverCard: page.locator('[data-hover-card]'),
    scenes: async () => (await load()).nodes[script.id].artifacts.scenes as any[],
  };
}
/** On the first word of a line. */
const FIRST_WORD = { position: { x: 20, y: 10 } };
```

In `e2e/asset-links.spec.ts`:

```ts
test('A scene shows its place on its card, and asks for a picture without starting one', async ({ page, request, project }) => {
  const { base, card } = await film(page, request, project);
  await card.getByRole('button', { name: 'Make a picture of Harbour' }).click();
  await expect(page.getByRole('region', { name: 'Harbour' })).toBeVisible();
  const jobs = await (await request.get(`${base}/jobs`)).json();
  expect(jobs.jobs ?? jobs).toEqual([]);
});
```

- [x] **Step 2: Run it; it fails** on the missing button

```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "asks for a picture"
```

- [x] **Step 3: Create `ScenePlace.tsx`**

`client/src/components/cast/ScenePlace.tsx`:

```tsx
import { Box, ImagePlus, MapPin } from 'lucide-react';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { AssetFace } from './AssetFace';
import { assetPicture, castFor } from './castModel';
import { useCastLinks } from './castLinks';
import { useAssetMaking } from './useAssetGeneration';

/**
 * Where a scene happens: a picture under the faces, or a small one beside the text of a short card. `fitSceneCard`
 * decides which, or that there is no room; the place is then one of the faces again.
 */
export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: string }) {
  const links = useCastLinks();
  const making = useAssetMaking(links?.project.id, placeId);
  if (!links) return null;
  const { project, flow } = links;
  const asset = placeId ? project.assets?.[placeId] : undefined;
  const sceneIndex = flow.scenes.find((scene) => scene.scriptScene.id === sceneId)?.index;
  const variant = sceneIndex === undefined ? undefined
    : castFor(project, flow, { kind: 'scene', sceneIndex }).find((entry) => entry.asset.id === placeId)?.variant;
  const built = asset?.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  const pictured = Boolean(asset && assetPicture(project, asset, variant));

  const button =
    'grid size-full place-items-center text-xs text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus';
  const empty = (icon: React.ReactNode, text: string) => (
    <span className="flex flex-col items-center gap-1.5">{icon}<span className="group-data-[picture=beside]/card:sr-only">{text}</span></span>
  );
  return (
    <div
      data-scene-place
      className={cn(
        'z-[1] hidden aspect-video shrink-0 overflow-hidden rounded-md bg-card font-sans',
        'group-data-[picture=wide]/card:relative group-data-[picture=wide]/card:mx-4 group-data-[picture=wide]/card:mt-2 group-data-[picture=wide]/card:block',
        'group-data-[picture=beside]/card:absolute group-data-[picture=beside]/card:right-3 group-data-[picture=beside]/card:top-[var(--picture-top)] group-data-[picture=beside]/card:block group-data-[picture=beside]/card:w-[var(--picture-w)]',
        !pictured && 'border border-dashed border-control',
      )}
    >
      {!asset ? (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Choose a place" title="Choose a place" className={button}>
            {empty(<MapPin className="size-4" aria-hidden="true" />, 'Choose a place')}
          </DropdownMenuTrigger>
          <PlaceChoices sceneId={sceneId} />
        </DropdownMenu>
      ) : pictured ? (
        <>
          <button
            type="button"
            aria-label={built ? `Look around ${asset.name}` : asset.name}
            onClick={() => (built ? links.openPlace(built.id) : links.openCard(asset.id, sceneIndex))}
            className={cn(button, 'block')}
          >
            <AssetFace project={project} asset={asset} variant={variant} className="size-full rounded-none border-0" />
            {built && <Box className="absolute right-1.5 top-1.5 size-4 rounded bg-black/70 p-0.5 text-white group-data-[picture=beside]/card:hidden" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => links.openCard(asset.id, sceneIndex)}
            className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-2 py-1 text-left text-xs font-medium text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white group-data-[picture=beside]/card:hidden"
          >
            {asset.name}
          </button>
        </>
      ) : (
        // Opens the card, where the picture is asked for: nothing paid starts here.
        <button
          type="button"
          aria-label={making ? `Making a picture of ${asset.name}` : `Make a picture of ${asset.name}`}
          title={`Make a picture of ${asset.name}`}
          onClick={() => links.openCard(asset.id, sceneIndex)}
          className={button}
        >
          {empty(<ImagePlus className={cn('size-4', making && 'animate-pulse motion-reduce:animate-none')} aria-hidden="true" />, making ? 'Making a picture…' : 'Make a picture')}
          <span className="absolute inset-x-2 bottom-1 truncate text-left font-medium group-data-[picture=beside]/card:hidden">{asset.name}</span>
        </button>
      )}
    </div>
  );
}

/** Every place of the film, to set a scene in one of them. */
export function PlaceChoices({ sceneId, current }: { sceneId: string; current?: string }) {
  const links = useCastLinks();
  if (!links) return null;
  const places = Object.values(links.project.assets ?? {})
    .filter((asset) => asset.category === 'environment' && asset.id !== current)
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <DropdownMenuContent align="start" className="max-h-[60vh] max-w-72 overflow-y-auto">
      {places.map((asset) => (
        <DropdownMenuItem key={asset.id} onSelect={() => links.setPlace(sceneId, asset.id)}>
          <AssetFace project={links.project} asset={asset} className="aspect-video w-10 text-xs" />
          <span className="truncate">{asset.name}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={() => links.setPlace(sceneId, null)}>Write a new place in the heading</DropdownMenuItem>
    </DropdownMenuContent>
  );
}
```

- [x] **Step 4: Change the cast files**

`client/src/components/cast/castModel.ts`:

```diff
@@ -9,0 +10 @@ import {
+import { placeFiles } from '../../../../server/src/domain/builtPlace';
@@ -35,0 +37,8 @@ export interface AssetUse {
+/** The file that shows an asset: its look's picture, or for a place without one a still of its 3D build. */
+export function assetPicture(
+  project: Pick<FilmProject, 'builtPlaces'>, asset: ProjectAsset, variant: AssetVariant = resolveAssetVariant(asset),
+): string | undefined {
+  const place = asset.category === 'environment' && asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
+  return variant?.media?.mediaUrl ?? (place && placeFiles(place.id, place.versionId).still);
+}
+
```

`client/src/components/cast/AssetFace.tsx`:

```diff
@@ -1 +0,0 @@
-import { placeFiles } from '../../../../server/src/domain/builtPlace';
@@ -4,0 +4 @@ import { cn } from '../ui/cn';
+import { assetPicture } from './castModel';
@@ -21,3 +21 @@ export function AssetFace({
-  const shown = variant ?? asset.variants.find((entry) => entry.id === asset.defaultVariantId) ?? asset.variants[0];
-  const place = asset.category === 'environment' && asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
-  const picture = shown?.media?.mediaUrl ?? (place ? placeFiles(place.id, place.versionId).still : undefined);
+  const picture = assetPicture(project, asset, variant);
```

`client/src/components/cast/useAssetGeneration.ts`:

```diff
@@ -54,0 +55,5 @@ async function poll(projectId: string, assetId: string, jobId: string) {
+/** Whether a picture of it is being made, for whoever only shows that. */
+export function useAssetMaking(projectId: string | undefined, assetId: string | undefined): boolean {
+  return useSyncExternalStore(subscribe, () => Boolean(generations.get(`${projectId}:${assetId}`)?.jobId));
+}
+
```

`client/src/components/cast/castLinks.tsx`:

```diff
@@ -14,0 +15,4 @@ export interface CastLinks {
+  /** Opens the 3D view of a built place. */
+  openPlace: (builtPlaceId: string) => void;
+  /** Sets a scene in another place, or with null leads to its heading to write a new one. */
+  setPlace: (sceneId: string, assetId: string | null) => void;
@@ -150,0 +155,3 @@ const SHOWN = 4;
+/** Hidden on a card that shows the place as a picture (`ScenePlace`). */
+const unlessPictured = 'group-data-[picture=wide]/card:hidden group-data-[picture=beside]/card:hidden';
+
@@ -152 +159 @@ const SHOWN = 4;
-export function SceneFaces({ sceneId, className }: { sceneId: string; className?: string }) {
+export function SceneFaces({ sceneId, placeId, className }: { sceneId: string; placeId?: string; className?: string }) {
@@ -162 +169,3 @@ export function SceneFaces({ sceneId, className }: { sceneId: string; className?
-  const more = entries.length - SHOWN;
+  const place = entries.find(({ asset }) => asset.id === placeId);
+  const others = entries.filter((entry) => entry !== place);
+  const more = others.length - SHOWN;
@@ -164,2 +173,2 @@ export function SceneFaces({ sceneId, className }: { sceneId: string; className?
-    <div role="group" aria-label={`Cast and places of scene ${sceneIndex + 1}`} data-scene-faces className={cn('flex shrink-0 items-center gap-1 font-sans', className)}>
-      {entries.slice(0, SHOWN).map(({ asset, variant }) => (
+    <div role="group" aria-label={`Cast and places of scene ${sceneIndex + 1}`} data-scene-faces={others.length ? 'others' : 'place'} className={cn('flex shrink-0 items-center gap-1 font-sans', others.length === 0 && unlessPictured, className)}>
+      {others.slice(0, SHOWN).map(({ asset, variant }) => (
@@ -167,0 +177 @@ export function SceneFaces({ sceneId, className }: { sceneId: string; className?
+      {place && <span className={unlessPictured}><FaceLink asset={place.asset} variant={place.variant} sceneIndex={sceneIndex} /></span>}
```


- [x] **Step 5: Use the new fit on the film stage**

`client/src/components/writing/FilmStage.tsx`:

```diff
@@ -22,0 +23,2 @@ import type { StageActions } from './useStageActions';
+import { PICTURE_GAP, fitSceneCard } from './cardFit';
+import { ScenePlace } from '../cast/ScenePlace';
@@ -137,23 +139,27 @@ function place(el: HTMLElement | null | undefined, rect: Rect) {
-/** The faces under a card's heading, with the gap above them. */
-const FACES_ROW = 32;
-/** The pill under it, with its gap. */
-const PILL_ROW = 30;
-
-/** Keeps a card's heading readable, and centred, as its row gets thin. */
-function fitCard(el: HTMLElement | null | undefined, full: number) {
-  const pilled = Boolean(el?.querySelector('[data-card-pill]')) && full >= 64;
-  el?.toggleAttribute('data-pilless', !pilled);
-  const height = full - (pilled ? PILL_ROW : 0);
-  const title = mix(8, 14, clamp01((height - 10) / 30));
-  el?.style.setProperty('--title', `${title.toFixed(1)}px`);
-  el?.style.setProperty('--pad', `${Math.max(0, Math.min(14, (height - 2 - title * 1.4) / 2)).toFixed(1)}px`);
-  el?.style.setProperty('--title-lines', height >= 110 ? '3' : height >= 100 || (height >= 64 && height < 84) ? '2' : '1');
-  // What the heading and the actions leave; the note goes first when that is less than a line.
-  const spare = height - (height >= 110 ? 125 : 104);
-  const faces = spare >= FACES_ROW;
-  const lines = Math.min(8, Math.floor((spare - (faces && el?.querySelector('[data-scene-faces]') ? FACES_ROW : 0)) / 20));
-  el?.toggleAttribute('data-faceless', !faces);
-  el?.style.setProperty('--note', lines > 0 ? '1' : '0');
-  el?.style.setProperty('--note-lines', String(Math.max(1, lines)));
-  el?.toggleAttribute('data-tight', lines < 1);
-  el?.toggleAttribute('data-thin', height < 84);
+/** Keeps a card's heading readable, and centred, as its row gets thin, and gives its place the room that is left. */
+function fitCard(el: HTMLElement | null | undefined, height: number, width: number) {
+  if (!el) return;
+  const fit = fitSceneCard({
+    height,
+    width,
+    titleLength: Number(el.dataset.titleLength ?? 0),
+    noteLength: Number(el.dataset.noteLength ?? 0),
+    pill: Boolean(el.querySelector('[data-card-pill]')),
+    faces: (el.querySelector<HTMLElement>('[data-scene-faces]')?.dataset.sceneFaces as 'place' | 'others' | undefined) ?? 'none',
+    place: Boolean(el.querySelector('[data-scene-place]')),
+    open: Boolean(el.querySelector('[data-card-script]')),
+  });
+  el.toggleAttribute('data-pilless', !fit.pill);
+  el.toggleAttribute('data-faceless', !fit.faces);
+  el.toggleAttribute('data-tight', fit.noteLines < 1);
+  el.toggleAttribute('data-thin', fit.thin);
+  if (el.dataset.picture !== fit.picture) el.dataset.picture = fit.picture;
+  const { style } = el;
+  style.setProperty('--title', `${fit.title.toFixed(1)}px`);
+  style.setProperty('--pad', `${fit.pad.toFixed(1)}px`);
+  style.setProperty('--title-lines', String(fit.titleLines));
+  style.setProperty('--note', fit.noteLines > 0 ? '1' : '0');
+  style.setProperty('--note-lines', String(Math.max(1, fit.noteLines)));
+  style.setProperty('--picture-w', `${fit.pictureWidth}px`);
+  style.setProperty('--picture-top', `${fit.pictureTop.toFixed(1)}px`);
+  style.setProperty('--beside', fit.picture === 'beside' ? `${fit.pictureWidth + PICTURE_GAP}px` : '0px');
@@ -202 +208 @@ function SceneCard({
-          'flex w-full flex-col justify-start px-4 pt-[var(--pad,14px)] text-left focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-focus',
+          'flex w-full flex-col justify-start pl-4 pr-[calc(16px+var(--beside,0px))] pt-[var(--pad,14px)] text-left focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-focus',
@@ -238,0 +245 @@ function SceneCard({
+        placeId={scene.scriptScene.locationId}
@@ -240,0 +248 @@ function SceneCard({
+      <ScenePlace sceneId={scene.scriptScene.id} placeId={scene.scriptScene.locationId} />
@@ -535 +543 @@ export function FilmStage({
-          fitCard(box, card.h);
+          fitCard(box, card.h, boxWidth);
@@ -545 +553 @@ export function FilmStage({
-        fitCard(box, rect.h);
+        fitCard(box, rect.h, rect.w);
@@ -843,0 +852,2 @@ export function FilmStage({
+        data-title-length={scenes[i].scriptScene.slugline.length}
+        data-note-length={scenes[i].scriptScene.objective.length}
```


- [x] **Step 6: Put the place on the script's cards and let others set it**

`client/src/components/writing/ScriptEditor.tsx`:

```diff
@@ -30,0 +31 @@ import type { FilmProject, ProjectAsset, VersionNode } from '../../types';
+import { formatSlugline } from '../../../../server/src/domain/assetReferences';
@@ -39 +40 @@ import {
-import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { useSyncedDraft } from './useSyncedDraft';
+import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useSyncedDraft } from './useSyncedDraft';
@@ -66,0 +68,6 @@ export type ScriptDraftState = 'saved' | 'saveable' | 'blocked';
+/** What the rest of the page may ask of the draft. */
+export interface ScriptTools {
+  /** Sets a scene in another place; null leads to its heading. */
+  setPlace: (sceneId: string, assetId: string | null) => void;
+}
+
@@ -79,0 +87 @@ interface ScriptEditorProps {
+  onRegisterTools?: (tools: ScriptTools | null) => void;
@@ -122,0 +131 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  onRegisterTools,
@@ -845,0 +855,24 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  const setPlace: ScriptTools['setPlace'] = (sceneId, assetId) => {
+    const index = scenesRef.current.findIndex((scene) => scene.id === sceneId);
+    if (index < 0) return;
+    if (assetId === null) {
+      goToScene(index);
+      requestAnimationFrame(() => {
+        sluglineRefs.current[sceneId]?.focus({ preventScroll: true });
+        sluglineRefs.current[sceneId]?.select();
+      });
+      return;
+    }
+    updateScene(index, (scene) => {
+      const { setting, timeOfDay } = parseSluglineParts(scene.slugline);
+      const place = { setting, timeOfDay: timeOfDay || scene.timeOfDay, locationId: assetId };
+      return { ...scene, ...place, slugline: formatSlugline(place, projectRef.current.assets) };
+    });
+  };
+  const tools = useRef<ScriptTools>({ setPlace });
+  tools.current = { setPlace };
+  useEffect(() => {
+    onRegisterTools?.({ setPlace: (...args) => tools.current.setPlace(...args) });
+    return () => onRegisterTools?.(null);
+  }, [onRegisterTools]);
+
@@ -1070,0 +1104,2 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+                  const placeId = (project.assets?.[scene.locationId]
+                    ?? findAssetByName(project.assets, parseSluglineParts(scene.slugline).locationName, 'environment'))?.id;
@@ -1074,0 +1110,2 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+                        data-title-length={scene.slugline.length}
+                        data-note-length={scene.objective.length}
@@ -1080 +1117 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-                          <div className="flex min-h-0 flex-col px-4 pt-[var(--pad,14px)]">
+                          <div className="flex min-h-0 flex-col pl-4 pr-[calc(16px+var(--beside,0px))] pt-[var(--pad,14px)]">
@@ -1102 +1139,2 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-                          <SceneFaces sceneId={scene.id} className="mt-2 px-4 group-data-[faceless]/card:hidden" />
+                          <SceneFaces sceneId={scene.id} placeId={placeId} className="mt-2 px-4 group-data-[faceless]/card:hidden" />
+                          <ScenePlace sceneId={scene.id} placeId={placeId} />
```


- [x] **Step 7: Wire the workspace, with one 3D view for the page**

`client/src/components/writing/WritingWorkspace.tsx`:

```diff
@@ -10 +10 @@ import { briefChanges } from './briefChanges';
-import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
+import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
@@ -33 +33 @@ import { TreatmentSection } from './TreatmentSection';
-import { ScriptEditor, type ScriptDraftState } from './ScriptEditor'; import { findAssetByName } from './scriptDraftValidation';
+import { ScriptEditor, type ScriptDraftState, type ScriptTools } from './ScriptEditor'; import { findAssetByName } from './scriptDraftValidation';
@@ -68,0 +69 @@ import { CastPanel, castPanelSpace, useCastView } from '../cast/CastPanel';
+import { placeJobPhaseForPlace } from '../places/placeModel';
@@ -98,0 +100,2 @@ interface WritingWorkspaceProps {
+const PlaceViewer = lazy(() => import('../places/PlaceViewer'));
+
@@ -132,0 +136,5 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+  const scriptTools = useRef<ScriptTools | null>(null);
+  const registerScriptTools = useCallback((tools: ScriptTools | null) => { scriptTools.current = tools; }, []);
+  /** The 3D place being looked around in. */
+  const [openPlaceId, setOpenPlaceId] = useState<string | null>(null);
+
@@ -1499,0 +1508 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+  const openPlace = openPlaceId ? project.builtPlaces?.[openPlaceId] : undefined;
@@ -1512,0 +1522,2 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+      openPlace: setOpenPlaceId,
+      setPlace: (sceneId, assetId) => scriptTools.current?.setPlace(sceneId, assetId),
@@ -1797,0 +1809 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+                    onRegisterTools={registerScriptTools}
@@ -1987,0 +2000,16 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+      {openPlace && (
+        <Suspense fallback={null}>
+          <PlaceViewer
+            open
+            onOpenChange={(open) => { if (!open) setOpenPlaceId(null); }}
+            projectId={project.id}
+            place={openPlace}
+            activeJobPhase={placeJobPhaseForPlace(projectJobs ?? [], openPlace.id)}
+            busy={castActions.busy}
+            onRebuildPart={(zoneId, ask) => castActions.rebuildPlacePart(openPlace.id, zoneId, { ask })}
+            onSetLocked={(locked) => castActions.patchPlace(openPlace.id, { locked })}
+            onSaveBookmarks={(bookmarks) => castActions.patchPlace(openPlace.id, { bookmarks })}
+          />
+        </Suspense>
+      )}
+
```


- [x] **Step 8: Check**

```bash
rtk npm run check && rtk npm run lint
rtk npx playwright test e2e/asset-links.spec.ts e2e/cast-panel.spec.ts e2e/places.spec.ts
```

Then look at it in both themes with `verify-client`: a tall card beside the script, a stage row, a thin row, a long heading, a portrait film, a scene without a place, and a place with a 3D build (its picture opens the 3D view).

- [x] **Step 9: Commit** `Show a scene's place on its card`

---

### Task 3: Hover card on faces, places and the cast column

**Files:** Create `client/src/components/cast/hoverCards.ts`, `client/src/components/cast/AssetHoverCard.tsx`; Modify the files below; Test `e2e/asset-links.spec.ts`

**Interfaces:** Consumes `PlaceChoices`, `CastLinks`. Produces `HoverCardProvider`, `useHoverCards(): HoverCards`, `useAssetHover(assetId, sceneIndex?)` (props to spread on a button), `CastLinks.openCard(assetId, sceneIndex?, focus?: 'looks')`.

- [x] **Step 1: Add the tests**

In `e2e/asset-links.spec.ts`:

```ts
test('A face shows its card on hover and from the keyboard', async ({ page, request, project }) => {
  const { card, hoverCard } = await film(page, request, project);
  const face = card.getByRole('button', { name: 'Bob' });
  await face.hover();
  await expect(hoverCard).toContainText('Bob');
  await page.keyboard.press('Escape');
  await expect(hoverCard).toHaveCount(0);
  await face.focus();
  await page.keyboard.press('Alt+Enter');
  await expect(hoverCard.getByRole('button', { name: 'Open card' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(face).toBeFocused();
  await expect(hoverCard).toHaveCount(0);
});

test('Change place sets the scene somewhere else', async ({ page, request, project }) => {
  const { card, hoverCard, attic, scenes } = await film(page, request, project);
  await card.getByRole('button', { name: 'Make a picture of Harbour' }).hover();
  await hoverCard.getByRole('button', { name: 'Change place' }).click();
  await page.getByRole('menuitem', { name: 'Attic' }).click();
  await expect.poll(async () => (await scenes())[0].locationId).toBe(attic.id);
  expect((await scenes())[1].locationId).not.toBe(attic.id);
});
```

- [x] **Step 2: Run them; they fail** because no hover card exists

```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "A face shows its card|Change place"
```

- [x] **Step 3: Create `hoverCards.ts`**

`client/src/components/cast/hoverCards.ts`:

```ts
import { createContext, useContext, type KeyboardEvent, type PointerEvent } from 'react';

/** What a card is about, and the name, face or picture it opens at. */
export interface HoverTarget {
  at: Element;
  assetId: string;
  sceneIndex?: number;
}

export interface HoverCards {
  /** The pointer or the keyboard is on it: opens after a moment. */
  over(target: HoverTarget): void;
  /** It has left: closes after a moment, unless it went into the card. */
  leave(): void;
  /** At once, with the focus in the card and back to `from` afterwards. */
  open(target: HoverTarget, from: HTMLElement): void;
  close(): void;
}

const none: HoverCards = { over() {}, leave() {}, open() {}, close() {} };
const Cards = createContext<HoverCards>(none);
export const HoverCardsProvider = Cards.Provider;
export const useHoverCards = () => useContext(Cards);

const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/** For anything that stands for an asset. A press still does what it did, and Alt+Enter goes into the card. */
export function useAssetHover(assetId: string | undefined, sceneIndex?: number) {
  const cards = useHoverCards();
  if (!assetId) return {};
  const target = (at: Element): HoverTarget => ({ at, assetId, sceneIndex });
  return {
    'aria-keyshortcuts': 'Alt+Enter',
    onPointerEnter: (event: PointerEvent<HTMLElement>) => { if (event.pointerType !== 'touch') cards.over(target(event.currentTarget)); },
    onPointerLeave: () => cards.leave(),
    onPointerDown: () => cards.close(),
    // The key that brought the focus here comes up here. Focus given back by a closing panel brings no such key.
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => { if (MOVES.has(event.key)) cards.over(target(event.currentTarget)); },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter') return;
      if (!event.altKey) return cards.close();
      event.preventDefault();
      cards.open(target(event.currentTarget), event.currentTarget);
    },
    onBlur: () => cards.leave(),
  };
}
```

- [x] **Step 4: Create `AssetHoverCard.tsx`**

`client/src/components/cast/AssetHoverCard.tsx`:

```tsx
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Play, Square } from 'lucide-react';
import type { ProjectAsset } from '../../types';
import { mediaUrl } from '../timeline/productionAssembly';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/popover';
import { AssetFace } from './AssetFace';
import { useCastLinks } from './castLinks';
import { castFor } from './castModel';
import { HoverCardsProvider, type HoverCards, type HoverTarget } from './hoverCards';
import { PlaceChoices } from './ScenePlace';

const OPEN_AFTER = 350;
const CLOSE_AFTER = 200;
/** One card for the whole page, so two are never open. */
export function HoverCardProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HoverTarget | null>(null);
  const shown = useRef<HoverTarget | null>(null);
  shown.current = target;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What gets the focus back; set only when the card was opened to be used from the keyboard. */
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const cards = useMemo<HoverCards>(() => {
    const later = (run: () => void, wait: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(run, wait);
    };
    const close = () => {
      clearTimeout(timer.current);
      setTarget(null);
    };
    return {
      over: (next) => {
        if (shown.current?.at === next.at) return clearTimeout(timer.current);
        // One that is being used stays until it is closed.
        if (from.current) return;
        later(() => { if (next.at.isConnected) setTarget(next); }, shown.current ? CLOSE_AFTER : OPEN_AFTER);
      },
      leave: () => {
        if (from.current) return;
        // Its own menu lies outside it, and the pointer goes there.
        later(() => { if (!document.querySelector('[data-hover-card] [aria-haspopup][data-state="open"]')) setTarget(null); }, CLOSE_AFTER);
      },
      open: (next, opener) => {
        clearTimeout(timer.current);
        from.current = opener;
        setTarget(next);
      },
      close,
    };
  }, []);

  return (
    <HoverCardsProvider value={cards}>
      {children}
      <Popover open={Boolean(target)} onOpenChange={(open) => { if (!open) cards.close(); }}>
        {target && (
          <>
            <PopoverAnchor virtualRef={{ current: target.at }} />
            <PopoverContent
              side="bottom"
              align="start"
              className="w-72 p-3 font-sans text-sm"
              data-hover-card
              onOpenAutoFocus={(event) => { if (!from.current) event.preventDefault(); }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const back = from.current;
                from.current = null;
                // Only from the card or nowhere: what the user went on to keeps the focus.
                if (back?.isConnected && document.activeElement === document.body) back.focus({ preventScroll: true });
              }}
              onPointerEnter={() => clearTimeout(timer.current)}
              onPointerLeave={() => cards.leave()}
            >
              <AssetCard key={target.assetId} {...target} onDone={cards.close} />
            </PopoverContent>
          </>
        )}
      </Popover>
    </HoverCardsProvider>
  );
}

function AssetCard({ assetId, sceneIndex, onDone }: HoverTarget & { onDone: () => void }) {
  const links = useCastLinks();
  const asset = links?.project.assets?.[assetId];
  const gone = !asset;
  useEffect(() => { if (gone) onDone(); }, [gone, onDone]);
  if (!links || !asset) return null;
  const { project, flow } = links;
  const entry = castFor(project, flow, sceneIndex === undefined ? { kind: 'film' } : { kind: 'scene', sceneIndex })
    .find((found) => found.asset.id === assetId);
  const look = entry?.variant;
  const scene = sceneIndex === undefined ? undefined : flow.scenes.find((found) => found.index === sceneIndex)?.scriptScene;
  const isPlace = asset.category === 'environment';
  const go = (run: () => void) => () => { onDone(); run(); };
  return (
    <div role="group" aria-label={asset.name}>
      <div className={cn('flex gap-3', isPlace && 'flex-col')}>
        <AssetFace project={project} asset={asset} variant={look} className={isPlace ? 'aspect-video w-full text-lg' : 'size-20 text-lg'} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{asset.name}</p>
          {look && (
            <p className="truncate text-xs text-text-secondary">
              {look.label}{sceneIndex !== undefined && ` in scene ${sceneIndex + 1}`}
            </p>
          )}
          {Boolean(asset.aliases?.length) && <p className="mt-1 line-clamp-2 text-xs text-text-secondary">Also called {asset.aliases!.join(', ')}</p>}
          {Boolean(entry?.missing.length) && <p className="mt-1 text-xs text-warning">Needs a {entry!.missing.join(' and a ')}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" onClick={go(() => links.openCard(assetId, sceneIndex))}>Open card</Button>
        {!isPlace && asset.variants.length > 1 && (
          <Button size="sm" variant="quiet" onClick={go(() => links.openCard(assetId, sceneIndex, 'looks'))}>Change look</Button>
        )}
        {isPlace && scene?.locationId === assetId && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="quiet">Change place</Button></DropdownMenuTrigger>
            <PlaceChoices sceneId={scene.id} current={assetId} onChosen={onDone} />
          </DropdownMenu>
        )}
        <VoiceSample projectId={project.id} asset={asset} />
      </div>
    </div>
  );
}

/** Plays the sample a voice already has. It never makes one. */
function VoiceSample({ projectId, asset }: { projectId: string; asset: ProjectAsset }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const url = asset.voiceProfile?.sampleAudioUrl;
  if (!url) return null;
  return (
    <Button
      size="sm"
      variant="quiet"
      onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}
    >
      {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
      {playing ? 'Stop' : 'Hear voice'}
      <audio
        ref={audio}
        src={mediaUrl(projectId, url)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(event) => { setPlaying(false); event.currentTarget.currentTime = 0; }}
      />
    </Button>
  );
}
```

- [x] **Step 5: Use it.** The native `title` goes, or two tooltips would show.

`client/src/components/cast/castLinks.tsx`:

```diff
@@ -7,0 +8 @@ import { castFor } from './castModel';
+import { useAssetHover } from './hoverCards';
@@ -13 +14 @@ export interface CastLinks {
-  openCard: (assetId: string, sceneIndex?: number) => void;
+  openCard: (assetId: string, sceneIndex?: number, focus?: 'looks') => void;
@@ -59,0 +61 @@ export function NameLink({ assetId, sceneIndex, children }: { assetId?: string;
+  const hover = useAssetHover(assetId, sceneIndex);
@@ -63,0 +66 @@ export function NameLink({ assetId, sceneIndex, children }: { assetId?: string;
+      {...hover}
@@ -137,0 +141 @@ export function FaceLink({
+  const hover = useAssetHover(asset.id, sceneIndex);
@@ -141,0 +146 @@ export function FaceLink({
+      {...hover}
@@ -144 +148,0 @@ export function FaceLink({
-      title={asset.name}
```

`client/src/components/cast/ScenePlace.tsx`:

```diff
@@ -6,0 +7 @@ import { useCastLinks } from './castLinks';
+import { useAssetHover } from './hoverCards';
@@ -15,0 +17,2 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
+  const sceneIndex = links?.flow.scenes.find((scene) => scene.scriptScene.id === sceneId)?.index;
+  const hover = useAssetHover(placeId, sceneIndex);
@@ -19 +21,0 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
-  const sceneIndex = flow.scenes.find((scene) => scene.scriptScene.id === sceneId)?.index;
@@ -50,0 +53 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
+            {...hover}
@@ -69,0 +73 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
+          {...hover}
@@ -71 +74,0 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
-          title={`Make a picture of ${asset.name}`}
@@ -84 +87 @@ export function ScenePlace({ sceneId, placeId }: { sceneId: string; placeId?: st
-export function PlaceChoices({ sceneId, current }: { sceneId: string; current?: string }) {
+export function PlaceChoices({ sceneId, current, onChosen }: { sceneId: string; current?: string; onChosen?: () => void }) {
@@ -89,0 +93,4 @@ export function PlaceChoices({ sceneId, current }: { sceneId: string; current?:
+  const choose = (assetId: string | null) => {
+    onChosen?.();
+    links.setPlace(sceneId, assetId);
+  };
@@ -93 +100 @@ export function PlaceChoices({ sceneId, current }: { sceneId: string; current?:
-        <DropdownMenuItem key={asset.id} onSelect={() => links.setPlace(sceneId, asset.id)}>
+        <DropdownMenuItem key={asset.id} onSelect={() => choose(asset.id)}>
@@ -98 +105 @@ export function PlaceChoices({ sceneId, current }: { sceneId: string; current?:
-      <DropdownMenuItem onSelect={() => links.setPlace(sceneId, null)}>Write a new place in the heading</DropdownMenuItem>
+      <DropdownMenuItem onSelect={() => choose(null)}>Write a new place in the heading</DropdownMenuItem>
```

`client/src/components/cast/CastColumn.tsx`:

```diff
@@ -13,0 +14 @@ import type { CastEntry, CastScope, Missing } from './castModel';
+import { useAssetHover } from './hoverCards';
@@ -36,0 +38,4 @@ const itemClass = 'rounded-lg focus-visible:outline focus-visible:outline-2 focu
+function ColumnFace({ assetId, sceneIndex, ...rest }: React.ComponentProps<'button'> & { assetId: string; sceneIndex?: number }) {
+  return <button type="button" {...useAssetHover(assetId, sceneIndex)} {...rest} />;
+}
+
@@ -126 +131 @@ export function CastColumn({
-            <button
+            <ColumnFace
@@ -128 +133,2 @@ export function CastColumn({
-              type="button"
+              assetId={asset.id}
+              sceneIndex={scope.kind === 'scene' ? scope.sceneIndex : undefined}
@@ -132 +137,0 @@ export function CastColumn({
-              title={[asset.name, missingText(missing)].filter(Boolean).join(': ')}
@@ -148 +153 @@ export function CastColumn({
-            </button>
+            </ColumnFace>
```

`client/src/components/cast/CastPanel.tsx`:

```diff
@@ -12 +12 @@ export type CastView =
-  | { kind: 'card' | 'editor'; assetId: string }
+  | { kind: 'card' | 'editor'; assetId: string; focus?: 'looks' }
@@ -93,0 +94 @@ export function CastBody({ project, flow, scope, view, onView, guard, kept, acti
+        focus={view.focus}
```

`client/src/components/cast/CastCard.tsx`:

```diff
@@ -1 +1 @@
-import { useRef, useState } from 'react';
+import { useEffect, useRef, useState } from 'react';
@@ -38,0 +39 @@ export function CastCard({
+  focus,
@@ -52,0 +54,2 @@ export function CastCard({
+  /** What it was opened for. */
+  focus?: 'looks';
@@ -53,0 +57,4 @@ export function CastCard({
+  const looks = useRef<HTMLDivElement>(null);
+  useEffect(() => {
+    if (focus) looks.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
+  }, [focus]);
@@ -167 +174 @@ export function CastCard({
-      <div role="group" aria-label="Looks" className="-m-1 grid max-h-72 shrink-0 grid-cols-3 gap-2 overflow-y-auto p-1">
+      <div ref={looks} role="group" aria-label="Looks" className="-m-1 grid max-h-72 shrink-0 grid-cols-3 gap-2 overflow-y-auto p-1">
```

`client/src/components/writing/WritingWorkspace.tsx`:

```diff
@@ -70,0 +71 @@ import { castFor, plansWithout, type CastScope } from '../cast/castModel';
+import { HoverCardProvider } from '../cast/AssetHoverCard';
@@ -1520 +1521 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
-      openCard: (assetId, sceneIndex) => { inScene(sceneIndex); setCastView({ kind: 'card', assetId }); },
+      openCard: (assetId, sceneIndex, focus) => { inScene(sceneIndex); setCastView({ kind: 'card', assetId, focus }); },
@@ -1601,0 +1603 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+    <HoverCardProvider>
@@ -2050,0 +2053 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+    </HoverCardProvider>
```


- [x] **Step 6: Check**

```bash
rtk npm run check && rtk npm run lint
rtk npx playwright test e2e/asset-links.spec.ts e2e/cast-panel.spec.ts
```

By hand: move from a face into the card and it stays; Escape in a card over an open cast panel closes only the card.

- [x] **Step 7: Commit** `Show a card for a person or place on hover`

---

### Task 4: Hover card over the script's text

**Files:** Modify `client/src/components/cast/castLinks.tsx` (`MentionTextarea`); Test `e2e/asset-links.spec.ts`

**Interfaces:** Consumes `useHoverCards`. Produces `data-name-at="<start>"` on each marked word in the drawn copy.

- [x] **Step 1: Add the test**

In `e2e/asset-links.spec.ts`:

```ts
test('A name in a line shows its card, and typing goes on', async ({ page, request, project }) => {
  const { hoverCard } = await film(page, request, project);
  const line = page.locator('#action-a1');
  await line.hover(FIRST_WORD);
  await expect(hoverCard).toContainText('The Tiny Kitten');
  await line.press('End');
  await expect(hoverCard).toHaveCount(0);
  await line.press('Home');
  await line.press('Alt+Enter');
  await expect(hoverCard.getByRole('button', { name: 'Open card' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(line).toBeFocused();
  await page.keyboard.type('Now ');
  await expect(line).toHaveValue('Now The Tiny Kitten sleeps.');
});
```

- [x] **Step 2: Run it; it fails** at the first hover

```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "typing goes on"
```

- [x] **Step 3: Change `MentionTextarea`**

`client/src/components/cast/castLinks.tsx`:

```diff
@@ -1 +1 @@
-import { createContext, useContext, useDeferredValue, useMemo, type CSSProperties, type ReactNode, type TextareaHTMLAttributes } from 'react';
+import { createContext, useContext, useDeferredValue, useMemo, useRef, type CSSProperties, type ReactNode, type TextareaHTMLAttributes } from 'react';
@@ -8 +8 @@ import { castFor } from './castModel';
-import { useAssetHover } from './hoverCards';
+import { useAssetHover, useHoverCards } from './hoverCards';
@@ -78 +78,2 @@ export function NameLink({ assetId, sceneIndex, children }: { assetId?: string;
- * so both must wrap alike: the same font, padding and width.
+ * so both must wrap alike: the same font, padding and width. The copy also says which name the pointer is on: the
+ * textarea lies over it and keeps every event.
@@ -84,0 +86 @@ export function MentionTextarea({
+  onKeyDown,
@@ -93 +95,21 @@ export function MentionTextarea({
-    project && mentionsIn(box.value, project).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end)?.assetId;
+    project && mentionsIn(box.value, project).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end);
+
+  const cards = useHoverCards();
+  const copy = useRef<HTMLDivElement>(null);
+  const names = () => [...(copy.current?.querySelectorAll<HTMLElement>('[data-name-at]') ?? [])];
+  const targetOf = (name: HTMLElement) => {
+    const mention = mentions.find(({ start }) => start === Number(name.dataset.nameAt));
+    return mention && { at: name, assetId: mention.assetId, sceneIndex };
+  };
+  const onName = useRef<HTMLElement | undefined>(undefined);
+  const point = (event: React.PointerEvent<HTMLTextAreaElement>) => {
+    // A pressed button is selecting text.
+    const name = event.pointerType === 'touch' || event.buttons ? undefined
+      : names().find((entry) => [...entry.getClientRects()].some((box) =>
+        event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom));
+    if (name === onName.current) return;
+    onName.current = name;
+    const target = name && targetOf(name);
+    if (target) cards.over(target);
+    else cards.leave();
+  };
@@ -98,0 +121 @@ export function MentionTextarea({
+          ref={copy}
@@ -103 +126 @@ export function MentionTextarea({
-            <span key={start} className="underline decoration-text-muted decoration-dotted underline-offset-4">{words}</span>
+            <span key={start} data-name-at={start} className="underline decoration-text-muted decoration-dotted underline-offset-4">{words}</span>
@@ -113 +136,21 @@ export function MentionTextarea({
-        onSelect={(event) => links?.ring(under(event.currentTarget) ?? null)}
+        onPointerMove={point}
+        onPointerLeave={() => {
+          if (onName.current) cards.leave();
+          onName.current = undefined;
+        }}
+        onPointerDown={() => cards.close()}
+        onKeyDown={(event) => {
+          // Escape has already closed the card, and must not also leave the line.
+          if (event.key === 'Escape' && event.defaultPrevented) return;
+          if (event.key === 'Enter' && event.altKey) {
+            event.preventDefault();
+            const start = under(event.currentTarget)?.start;
+            const name = names().find((entry) => Number(entry.dataset.nameAt) === start);
+            const target = name && targetOf(name);
+            if (target) cards.open(target, event.currentTarget);
+            return;
+          }
+          if (event.key !== 'Alt') cards.close();
+          onKeyDown?.(event);
+        }}
+        onSelect={(event) => links?.ring(under(event.currentTarget)?.assetId ?? null)}
@@ -117 +160 @@ export function MentionTextarea({
-          const assetId = under(event.currentTarget);
+          const assetId = under(event.currentTarget)?.assetId;
```


- [x] **Step 4: Check**

```bash
rtk npm run check && rtk npm run lint
rtk npx playwright test e2e/asset-links.spec.ts e2e/cast-panel.spec.ts e2e/writing-workspace.spec.ts
```

By hand: select text by dragging across a name; hover a name that wraps over two lines.

- [x] **Step 5: Commit** `Show the card for names in the script`

---

### Task 5: Two assets with one name

**Files:** Create `server/src/domain/sceneNames.ts`, `client/src/components/cast/useSceneNames.ts`; Modify the files below; Test `server/test/domain/sceneNames.test.ts`, `server/test/domain/assetMentions.test.ts`, `server/test/domain/assetRename.test.ts`

**Interfaces:** Produces `NameMeaning { of(key, assetIds); gone }`, `findAssetMentions(text, assets, meaning?)`, `renameInText(text, assets, assetId, to, meaning?)`, `nameKey(value)`, `NameAnswer { sceneId, elementId?, words, assetId }`, `sceneNames(project, scene, source, script?): SceneNames` with `line(elementId?)`, `activeSceneNode(project, scriptId, scriptSceneId)`, `keepNamesOfDeleted(project, assetId)`, `useSceneNames(project, script)`, `VersionNode.nameAnswers?: NameAnswer[]` (on a Script).

This task alone already links "Alex" wherever only one Alex is in the scene. The answers get their route in Task 7.

- [x] **Step 1: Write the tests**

`server/test/domain/sceneNames.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { assetNameUses, renameAsset } from '../../src/domain/assetRename.js';
import { buildProjectAsset, resolveNodeAssets, type AssetProjectLike } from '../../src/domain/assets.js';
import { keepNamesOfDeleted } from '../../src/domain/sceneNames.js';

let project: AssetProjectLike;
const says = (id: string, speakerId: string) => ({ id, kind: 'dialogue', speakerId, line: 'Alex?' });
const action = (id: string, description: string) => ({ id, kind: 'action', description });
const cast = (sceneId: string) => resolveNodeAssets(project, `node_${sceneId}`).map(({ asset }) => asset.id).sort();
const source = (sceneId: string) => project.nodes.script.artifacts!.scenes!.find((scene) => scene.id === sceneId)!;
const node = (sceneId: string) => project.nodes[`node_${sceneId}`];
const answer = (sceneId: string, assetId: string, elementId?: string) =>
  void (project.nodes.script.nameAnswers = [...(project.nodes.script.nameAnswers ?? []), { sceneId, assetId, words: 'Alex', ...(elementId ? { elementId } : {}) }]);

/** `chef` and `pilot` are both called Alex. The chef speaks in s1, the pilot in s2, both in s3, and nobody in s4. */
beforeEach(() => {
  const scenes = [
    { id: 's1', elements: [says('d1', 'chef'), action('a1', 'Alex stirs.')] },
    { id: 's2', elements: [says('d2', 'pilot'), action('a2', 'Alex lands.')] },
    { id: 's3', elements: [says('d3', 'chef'), says('d4', 'pilot'), action('a3', 'Alex waves.'), action('a4', 'Alex waves back.')] },
    { id: 's4', elements: [action('a5', 'Alex sleeps.')] },
  ];
  project = {
    assets: {
      chef: buildProjectAsset({ id: 'chef', name: 'Alex', aliases: ['The cook'] }), pilot: buildProjectAsset({ id: 'pilot', name: 'Alex' }),
      galley: buildProjectAsset({ id: 'galley', name: 'Galley', category: 'environment' }),
    },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes } },
      ...Object.fromEntries(scenes.map(({ id }) => [`node_${id}`, { id: `node_${id}`, stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: id } }])),
    },
  } as unknown as AssetProjectLike;
});

describe('two assets with one name', () => {
  it('means the one who speaks in the scene', () => {
    expect([cast('s1'), cast('s2')]).toEqual([['chef'], ['pilot']]);
    expect(assetNameUses(project, 'chef')).toEqual({ lines: 1, shots: 0, dialogue: 1 });
  });

  it('means nobody when neither is there, or both are', () => {
    expect(cast('s4')).toEqual([]);
    expect(assetNameUses(project, 'pilot').lines).toBe(1);
  });

  it('follows the speaker when that changes', () => {
    source('s1').elements![0].speakerId = 'pilot';
    expect(cast('s1')).toEqual(['pilot']);
    source('s1').elements!.shift();
    expect(cast('s1')).toEqual([]);
  });

  it.each([
    ['another name of theirs', () => source('s4').elements!.push(action('a6', 'The cook snores.'))],
    ['a binding made by hand', () => { node('s4').assetBindings = [{ assetId: 'chef' }]; }],
  ])('also goes by %s', (_, add) => {
    add();
    expect(cast('s4')).toEqual(['chef']);
  });

  it('goes by the place when places share a name', () => {
    project.assets!.other = buildProjectAsset({ id: 'other', name: 'Galley', category: 'environment' });
    source('s4').locationId = 'other';
    source('s4').elements = [action('a5', 'Steam fills the galley.')];
    expect(cast('s4')).toEqual(['other']);
  });

  it('never goes by someone the scene leaves out', () => {
    node('s1').excludedAssetIds = ['chef'];
    expect(cast('s1')).toEqual([]);
    node('s3').excludedAssetIds = ['chef'];
    expect(assetNameUses(project, 'pilot').lines).toBe(3);
  });

  it('takes the answer for a line, then for the scene, then who is there', () => {
    answer('s3', 'chef');
    answer('s3', 'pilot', 'a4');
    expect([assetNameUses(project, 'chef').lines, assetNameUses(project, 'pilot').lines]).toEqual([2, 2]);
    answer('s1', 'pilot');
    expect(cast('s1')).toEqual(['chef', 'pilot']);
  });

  it('keeps answers when scenes and lines move', () => {
    answer('s4', 'pilot', 'a5');
    project.nodes.script.artifacts!.scenes!.reverse();
    source('s4').elements!.unshift(action('new', 'Rain.'));
    expect(cast('s4')).toEqual(['pilot']);
  });

  it('ignores an answer for someone who no longer has the name', () => {
    answer('s1', 'galley');
    expect(cast('s1')).toEqual(['chef']);
  });
});

describe('deleting one of them', () => {
  const remove = (id: string) => { keepNamesOfDeleted(project, id); delete project.assets![id]; };
  it('does not hand their lines to the other one', () => {
    answer('s4', 'chef');
    node('s2').assetBindings = [{ assetId: 'chef' }];
    source('s2').elements!.shift();
    remove('chef');
    expect([cast('s2'), cast('s4')]).toEqual([[], []]);
    source('s4').elements!.push(action('a7', 'Alex wakes.'));
    expect(cast('s4')).toEqual([]);
  });
  it('leaves the lines of the other one, and new scenes, to them', () => {
    remove('chef');
    source('s1').id = 'fresh';
    node('s1').artifacts!.scriptSceneId = 'fresh';
    expect([cast('s1'), cast('s2')]).toEqual([['pilot'], ['pilot']]);
  });
});

describe('renaming one of them', () => {
  it('changes only the lines that mean them', () => {
    answer('s3', 'chef', 'a3');
    renameAsset(project, 'chef', 'Sam', { updateText: true });
    const line = (sceneId: string, at: number) => source(sceneId).elements![at].description;
    expect([line('s1', 1), line('s2', 1), line('s3', 2), line('s3', 3)]).toEqual(['Sam stirs.', 'Alex lands.', 'Sam waves.', 'Alex waves back.']);
    // "Alex" is still spoken, but as another name of the chef it would no longer mean one person.
    expect(project.assets!.chef.aliases).toEqual(['The cook']);
  });
  it('is refused without the text, and changes nothing', () => {
    const before = structuredClone(project);
    expect(() => renameAsset(project, 'chef', 'Sam', { updateText: false })).toThrow('Someone else is called Alex too.');
    expect(project).toEqual(before);
  });
});
```
`server/test/domain/assetMentions.test.ts`:

```diff
@@ -28,0 +29,5 @@ describe('findAssetMentions', () => {
+  it('links a shared name to the one it means there, and an only name to nobody once its asset is gone', () => {
+    const two = [asset('a', 'Mara'), asset('b', 'Mara')];
+    const meaning = { of: (key: string, all: readonly string[]) => (key === 'mara' ? all[1] : undefined), gone: new Set(['tom']) };
+    expect(findAssetMentions('Mara calls Tom.', [...two, asset('t', 'Tom')], meaning).map((mention) => mention.assetId)).toEqual(['b']);
+  });
```

`server/test/domain/assetRename.test.ts`:

```diff
@@ -66 +66,2 @@ describe('renaming', () => {
-  it('touches nothing when two people share the name', () => {
+  it('touches nothing when two people share the name and neither is known to be there', () => {
+    script().elements!.pop();
```


- [x] **Step 2: Run them; they fail** because `sceneNames.js` does not exist

```bash
rtk npm --workspace=server run test -- test/domain/sceneNames.test.ts test/domain/assetMentions.test.ts test/domain/assetRename.test.ts
```

- [x] **Step 3: Let a mention ask what a shared name means**

`server/src/domain/assetMentions.ts`:

```diff
@@ -7 +7,10 @@ export interface AssetMention { start: number; end: number; assetId: string; nam
-const key = (value: string) => value.trim().toLowerCase();
+/** What a shared name means in one place of the script (`sceneNames.ts`). */
+export interface NameMeaning {
+  /** Which of the assets that have the name, or nothing when that is not clear. */
+  of(key: string, assetIds: readonly string[]): string | undefined;
+  /** Names that meant an asset here which is deleted: they mean nobody until the user says who. */
+  gone: ReadonlySet<string>;
+}
+
+export const nameKey = (value: string) => value.trim().toLowerCase();
+const key = nameKey;
@@ -19,2 +28,5 @@ function countsAsName(found: string, name: string, category: AssetCategory): boo
-/** Where text names an asset. The longest name wins; a name two assets share links to neither. */
-export function findAssetMentions(text: string, assets: readonly NamedAsset[]): AssetMention[] {
+/**
+ * Where text names an asset. The longest name wins. A name several assets share links to the one `meaning` answers;
+ * without it, to none of them.
+ */
+export function findAssetMentions(text: string, assets: readonly NamedAsset[], meaning?: NameMeaning): AssetMention[] {
@@ -22 +34 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-  const owners = new Map<string, { name: string; asset: NamedAsset; shared: boolean }>();
+  const owners = new Map<string, { name: string; assets: NamedAsset[] }>();
@@ -28,2 +40,2 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-      if (!owner) owners.set(id, { name: name.trim(), asset, shared: false });
-      else if (owner.asset.id !== asset.id) owner.shared = true;
+      if (!owner) owners.set(id, { name: name.trim(), assets: [asset] });
+      else if (!owner.assets.includes(asset)) owner.assets.push(asset);
@@ -35 +47 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-  for (const [id, { name, asset, shared }] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
+  for (const [id, { name, assets: named }] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
@@ -36,0 +49,2 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
+    const asset = named.length > 1 ? named.find((entry) => entry.id === meaning?.of(id, named.map((one) => one.id)))
+      : meaning?.gone.has(id) ? undefined : named[0];
@@ -40 +54 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-      if (!countsAsName(match[0], name, asset.category)) continue;
+      if (!countsAsName(match[0], name, (asset ?? named[0]).category)) continue;
@@ -43 +57 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-      if (!shared) mentions.push({ start, end, assetId: asset.id, name });
+      if (asset) mentions.push({ start, end, assetId: asset.id, name });
@@ -50 +64 @@ export function findAssetMentions(text: string, assets: readonly NamedAsset[]):
-export function renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string): string {
+export function renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string, meaning?: NameMeaning): string {
@@ -53 +67 @@ export function renameInText(text: string, assets: readonly NamedAsset[], assetI
-  for (const { start, end } of findAssetMentions(text, assets)
+  for (const { start, end } of findAssetMentions(text, assets, meaning)
```


- [x] **Step 4: Create `sceneNames.ts`**

`server/src/domain/sceneNames.ts`:

```ts
import { z } from 'zod';
import { activeScenes } from './activeChoices.js';
import { findAssetMentions, nameKey, type NameMeaning } from './assetMentions.js';
import type { AssetNodeLike, AssetProjectLike, AssetScriptSceneLike } from './assets.js';

/** Whom the user meant by a shared name in a scene, or with `elementId` in one line. Kept on the Script node. */
export const nameAnswerSchema = z.object({
  sceneId: z.string().min(1), elementId: z.string().min(1).optional(),
  words: z.string().trim().min(1).max(80), assetId: z.string().min(1),
}).strict();
export type NameAnswer = z.infer<typeof nameAnswerSchema>;

export interface SceneNames {
  /** For a line, or without an id for text that belongs to the whole scene. */
  line(elementId?: string): NameMeaning;
  /** No name is shared and nothing was answered, so every text can be read the plain way. */
  plain: boolean;
}

/** The text that puts assets in a scene. Dialogue is left out: people talk about those who are absent. */
export function sceneTexts(scene: AssetNodeLike | undefined, source: AssetScriptSceneLike | undefined): Array<{ elementId?: string; text: string }> {
  return [
    ...(source?.elements ?? []).filter((el) => el.kind === 'action').map((el) => ({ elementId: el.id, text: el.description })),
    ...[...(scene?.artifacts?.environment?.practicals ?? []), scene?.artifacts?.continuity?.enteringState, scene?.artifacts?.continuity?.exitingState]
      .map((text) => ({ text })),
  ].filter((entry): entry is { elementId?: string; text: string } => Boolean(entry.text));
}

function hasSharedName(project: AssetProjectLike): boolean {
  const owners = new Map<string, string>();
  return Object.values(project.assets ?? {}).some((asset) => [asset.name, ...(asset.aliases ?? [])].some((name) => {
    const owner = owners.get(nameKey(name));
    owners.set(nameKey(name), asset.id);
    return owner !== undefined && owner !== asset.id;
  }));
}

/**
 * What shared names mean in a scene: the answer for the line, else for the scene, else the only one of them who is in
 * the scene for another reason. `source` may be a draft; `script` is then the Script it belongs to.
 */
export function sceneNames(
  project: AssetProjectLike, scene: AssetNodeLike | undefined, source: AssetScriptSceneLike | undefined,
  script: AssetNodeLike | undefined = project.nodes[scene?.parentId ?? ''],
): SceneNames {
  const assets = project.assets ?? {};
  const answers = (script?.nameAnswers ?? []).filter((answer) => source && answer.sceneId === source.id);
  const answerFor = (key: string, elementId: string | undefined) => {
    const all = answers.filter((answer) => nameKey(answer.words) === key);
    return (elementId ? all.find((answer) => answer.elementId === elementId) : undefined) ?? all.find((answer) => !answer.elementId);
  };
  const goneIn = (elementId: string | undefined) => new Set(answers.map((answer) => nameKey(answer.words)).filter((key) => {
    const answer = answerFor(key, elementId);
    return answer && !assets[answer.assetId];
  }));

  let present: Set<string> | undefined;
  /** Speakers, the place, what was bound by hand, and other names that only one asset has. Never a shared name itself. */
  const inScene = () => {
    if (present) return present;
    present = new Set([
      source?.locationId, scene?.keptLocationId,
      ...(source?.elements ?? []).map((el) => el.speakerId),
      ...(scene?.assetBindings ?? []).map((binding) => binding.assetId),
      ...sceneTexts(scene, source).flatMap(({ elementId, text }) =>
        findAssetMentions(text, Object.values(assets), { of: () => undefined, gone: goneIn(elementId) }).map((mention) => mention.assetId)),
    ].filter((id): id is string => Boolean(id)));
    for (const id of scene?.excludedAssetIds ?? []) present.delete(id);
    return present;
  };

  const lines = new Map<string | undefined, NameMeaning>();
  return {
    plain: answers.length === 0 && !hasSharedName(project),
    line(elementId) {
      const known = lines.get(elementId);
      if (known) return known;
      const gone = goneIn(elementId);
      const meaning: NameMeaning = {
        gone,
        of(key, assetIds) {
          if (gone.has(key)) return undefined;
          const answered = [answerFor(key, elementId), answerFor(key, undefined)].find((answer) => answer && assetIds.includes(answer.assetId));
          if (answered) return answered.assetId;
          const here = assetIds.filter((id) => inScene().has(id));
          return here.length === 1 ? here[0] : undefined;
        },
      };
      lines.set(elementId, meaning);
      return meaning;
    },
  };
}

/** The version of a script scene that the film uses. */
export const activeSceneNode = (project: AssetProjectLike, scriptId: string, scriptSceneId: string): AssetNodeLike | undefined =>
  activeScenes(project, scriptId).find((node) => node.artifacts?.scriptSceneId === scriptSceneId);

/**
 * Before an asset is deleted: lines that meant it by a shared name keep saying so. Otherwise they would silently mean
 * the one who is left.
 */
export function keepNamesOfDeleted(project: AssetProjectLike, assetId: string): void {
  const assets = Object.values(project.assets ?? {});
  const shared = (name: string) => assets.some((other) => other.id !== assetId
    && [other.name, ...(other.aliases ?? [])].some((entry) => nameKey(entry) === nameKey(name)));
  for (const script of Object.values(project.nodes)) {
    if (script.stage !== 'script' || !Array.isArray(script.artifacts?.scenes)) continue;
    const kept = script.artifacts.scenes.flatMap((source): NameAnswer[] => {
      const names = sceneNames(project, activeSceneNode(project, script.id, source.id), source, script);
      return (source.elements ?? []).flatMap(({ id: elementId, kind, description }) => {
        if (kind !== 'action' || !elementId || !description) return [];
        const said = findAssetMentions(description, assets, names.line(elementId)).filter((mention) => mention.assetId === assetId && shared(mention.name));
        return [...new Set(said.map((mention) => mention.name))].map((words) => ({ sceneId: source.id, elementId, words, assetId }));
      });
    });
    if (!kept.length) continue;
    const same = (a: NameAnswer, b: NameAnswer) => a.elementId === b.elementId && nameKey(a.words) === nameKey(b.words);
    script.nameAnswers = [...(script.nameAnswers ?? []).filter((answer) => !kept.some((entry) => same(entry, answer))), ...kept];
  }
}
```

- [x] **Step 5: Use it for the cast of a scene, renaming and deleting**

`server/src/domain/assets.ts`:

```diff
@@ -6,0 +7 @@ import { findAssetMentions } from './assetMentions.js';
+import { sceneNames, sceneTexts, type NameAnswer } from './sceneNames.js';
@@ -139,0 +141 @@ export interface AssetScriptElementLike {
+  id?: string;
@@ -166,0 +169,2 @@ export interface AssetNodeLike {
+  /** On a Script: whom its shared names mean. */
+  nameAnswers?: NameAnswer[];
@@ -318,7 +322,6 @@ export function scriptSceneAssetIds(
-  const text = [
-    ...elements.filter((el) => el.kind === 'action').map((el) => el.description),
-    ...(scene.artifacts?.environment?.practicals ?? []),
-    scene.artifacts?.continuity?.enteringState,
-    scene.artifacts?.continuity?.exitingState,
-  ].filter(Boolean).join('\n');
-  const named = findAssetMentions(text, Object.values(project.assets ?? {})).map((mention) => mention.assetId);
+  const assets = Object.values(project.assets ?? {});
+  const texts = sceneTexts(scene, source);
+  const names = sceneNames(project, scene, source);
+  const named = (names.plain
+    ? findAssetMentions(texts.map(({ text }) => text).join('\n'), assets)
+    : texts.flatMap(({ elementId, text }) => findAssetMentions(text, assets, names.line(elementId)))).map((mention) => mention.assetId);
@@ -518 +521 @@ export function resolveNodeAssetsWithMuted(
-function findScriptSceneForSceneNode(
+export function findScriptSceneForSceneNode(
```

`server/src/domain/assetRename.ts`:

```diff
@@ -1,2 +1,3 @@
-import { findAssetMentions, renameInText, uniqueNames } from './assetMentions.js';
-import type { AssetProjectLike } from './assets.js';
+import { findAssetMentions, nameKey, renameInText, uniqueNames, type NameMeaning } from './assetMentions.js';
+import { findScriptSceneForSceneNode, type AssetProjectLike } from './assets.js';
+import { activeSceneNode, sceneNames } from './sceneNames.js';
@@ -8,0 +10,2 @@ interface NamedText {
+  /** Whom a shared name means there. */
+  meaning: NameMeaning;
@@ -25 +28,2 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-      add(scene, 'objective', { kind: 'line', id: `${node.id}/${scene.id}/objective`, script });
+      const names = sceneNames(project, activeSceneNode(project, node.id, scene.id), scene, node);
+      add(scene, 'objective', { kind: 'line', id: `${node.id}/${scene.id}/objective`, script, meaning: names.line() });
@@ -27,0 +32 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
+        const meaning = names.line(element.id);
@@ -29,2 +34,2 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-          for (const field of ['line', 'delivery', 'beatNote'] as const) add(element, field, { kind: 'dialogue', id }, false);
-        } else add(element, 'description', { kind: 'line', id, script });
+          for (const field of ['line', 'delivery', 'beatNote'] as const) add(element, field, { kind: 'dialogue', id, meaning }, false);
+        } else add(element, 'description', { kind: 'line', id, script, meaning });
@@ -33,0 +39 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
+    const meaning = sceneNames(project, node, findScriptSceneForSceneNode(project, node)).line();
@@ -36 +42 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-      kind: 'line', id: `${node.id}/practicals/${index}`, text, write: (next) => { practicals[index] = next; },
+      kind: 'line', id: `${node.id}/practicals/${index}`, text, meaning, write: (next) => { practicals[index] = next; },
@@ -38,2 +44,2 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-    add(node.artifacts?.continuity, 'enteringState', { kind: 'line', id: `${node.id}/entering` });
-    add(node.artifacts?.continuity, 'exitingState', { kind: 'line', id: `${node.id}/exiting` });
+    add(node.artifacts?.continuity, 'enteringState', { kind: 'line', id: `${node.id}/entering`, meaning });
+    add(node.artifacts?.continuity, 'exitingState', { kind: 'line', id: `${node.id}/exiting`, meaning });
@@ -41,2 +47,2 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-      add(plan, 'action', { kind: 'shot', id: `${node.id}/${plan.id}` });
-      add(plan, 'notes', { kind: 'shot', id: `${node.id}/${plan.id}` });
+      add(plan, 'action', { kind: 'shot', id: `${node.id}/${plan.id}`, meaning });
+      add(plan, 'notes', { kind: 'shot', id: `${node.id}/${plan.id}`, meaning });
@@ -48 +54 @@ function namedTexts(project: AssetProjectLike): NamedText[] {
-function saysName(project: AssetProjectLike, assetId: string): (text: string) => boolean {
+function saysName(project: AssetProjectLike, assetId: string): (entry: NamedText) => boolean {
@@ -51 +57 @@ function saysName(project: AssetProjectLike, assetId: string): (text: string) =>
-  return (text) => findAssetMentions(text, assets).some((mention) => mention.assetId === assetId && mention.name === name);
+  return ({ text, meaning }) => findAssetMentions(text, assets, meaning).some((mention) => mention.assetId === assetId && mention.name === name);
@@ -57 +63 @@ export function assetNameUses(project: AssetProjectLike, assetId: string): { lin
-  const used = namedTexts(project).filter(({ text }) => says(text));
+  const used = namedTexts(project).filter(says);
@@ -64,0 +71 @@ export function assetNameUses(project: AssetProjectLike, assetId: string): { lin
+ * A name someone else has too cannot stay as an alias: the text must change with it, or it would mean the other one.
@@ -70,2 +77,9 @@ export function renameAsset(
-  const before = Object.values(project.assets!).map((entry) => ({ ...entry }));
-  const says = saysName({ ...project, assets: Object.fromEntries(before.map((entry) => [entry.id, entry])) }, assetId);
+  const assets = Object.values(project.assets!);
+  const shared = assets.some((other) => other !== asset
+    && [other.name, ...(other.aliases ?? [])].some((entry) => nameKey(entry) === nameKey(asset.name)));
+  // Who is meant depends on the other lines, so all of it is read before any of it changes.
+  const said = namedTexts(project).filter(saysName(project, assetId))
+    .map((entry) => ({ ...entry, next: renameInText(entry.text, assets, assetId, name, entry.meaning) }));
+  if (shared && !updateText && said.some((entry) => entry.write)) {
+    throw Object.assign(new Error(`Someone else is called ${asset.name} too. Change the name in the script as well, or these lines would mean them.`), { statusCode: 400 });
+  }
@@ -74,2 +88 @@ export function renameAsset(
-  for (const { text, write, script } of namedTexts(project)) {
-    if (!says(text)) continue;
+  for (const { next, write, script } of said) {
@@ -80 +93 @@ export function renameAsset(
-    write(renameInText(text, before, assetId, name));
+    write(next);
@@ -84 +97 @@ export function renameAsset(
-  const aliases = uniqueNames([...(asset.aliases ?? []), ...(stillSaid ? [asset.name] : [])]).filter((alias) => !same(alias, name));
+  const aliases = uniqueNames([...(asset.aliases ?? []), ...(stillSaid && !shared ? [asset.name] : [])]).filter((alias) => !same(alias, name));
```

`server/src/routes/assetRoutes.ts`:

```diff
@@ -2,0 +3 @@ import { normalizeShotSubjects } from '../domain/shotSubjects.js';
+import { keepNamesOfDeleted } from '../domain/sceneNames.js';
@@ -440,0 +442 @@ export function registerAssetRoutes(server: FastifyInstance, deps: AssetRoutesDe
+    keepNamesOfDeleted(project, assetId);
```


- [x] **Step 6: Store the answers with the Script.** The nodes route has a strict body without this field, so saving a draft cannot overwrite it.

`server/src/services/projectService.ts`:

```diff
@@ -166,0 +167,2 @@ export interface VersionNode {
+  /** On a Script: whom its shared names mean. */
+  nameAnswers?: import('../domain/sceneNames.js').NameAnswer[];
@@ -1125,0 +1128,2 @@ export class ProjectService {
+      // Another screenplay may use the same scene ids for other scenes.
+      nameAnswers: screenplay ? undefined : structuredClone(parent.nameAnswers),
```

`server/src/services/projectValidation.ts`:

```diff
@@ -0,0 +1 @@
+import { nameAnswerSchema } from '../domain/sceneNames.js';
@@ -44 +45 @@ export const projectSchema = z.object({
-    nodes: z.record(z.object({ id: z.string(), title: z.string(), stage: z.enum(['ideation', 'treatment', 'story', 'script', 'scene', 'shot', 'previs', 'footage', 'sound', 'assembly']), parentId: z.string().nullable().optional(), creativeBrief: creativeBriefSchema.optional(), continuitySnapshot: shotContinuitySnapshotSchema.optional(), artifacts: record, metadata: z.object({ createdAt: z.string(), status: z.enum(['idle', 'generating', 'ready', 'error']) }).passthrough() }).passthrough()),
+    nodes: z.record(z.object({ id: z.string(), title: z.string(), stage: z.enum(['ideation', 'treatment', 'story', 'script', 'scene', 'shot', 'previs', 'footage', 'sound', 'assembly']), parentId: z.string().nullable().optional(), creativeBrief: creativeBriefSchema.optional(), continuitySnapshot: shotContinuitySnapshotSchema.optional(), artifacts: record, nameAnswers: z.array(nameAnswerSchema).optional(), metadata: z.object({ createdAt: z.string(), status: z.enum(['idle', 'generating', 'ready', 'error']) }).passthrough() }).passthrough()),
```

`client/src/types.ts`:

```diff
@@ -158,0 +159,2 @@ export interface UniversalGraphNode<TData = any, TArtifacts = any> {
+  /** On a Script: whom its shared names mean. */
+  nameAnswers?: import('../../server/src/domain/sceneNames').NameAnswer[];
```


- [x] **Step 7: Use it in the client**

`client/src/components/cast/useSceneNames.ts`:

```ts
import { useCallback, useMemo } from 'react';
import { activeSceneNode, sceneNames, type SceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';

/** What shared names mean in the scenes of a draft. A scene that was not edited keeps its answer, so only one is read again. */
export function useSceneNames(project: FilmProject, script: VersionNode | undefined): (scene: ScreenplayScene) => SceneNames {
  const known = useMemo(() => ({ project, script, names: new WeakMap<ScreenplayScene, SceneNames>() }), [project, script]);
  return useCallback((scene) => {
    const before = known.names.get(scene);
    if (before) return before;
    const node = known.script && activeSceneNode(known.project, known.script.id, scene.id);
    const names = sceneNames(known.project, node, scene, known.script);
    known.names.set(scene, names);
    return names;
  }, [known]);
}
```
`client/src/components/cast/castModel.ts`:

```diff
@@ -11,0 +12 @@ import type { CastChange } from '../../../../server/src/domain/castChanges';
+import { sceneNames } from '../../../../server/src/domain/sceneNames';
@@ -94,0 +96 @@ function firstAppearances(project: FilmProject, scene: SceneFlowEntry): string[]
+  const names = sceneNames(project, scene.sceneNode, scene.scriptScene);
@@ -99 +101 @@ function firstAppearances(project: FilmProject, scene: SceneFlowEntry): string[]
-        ? findAssetMentions(element.description, assets).map((mention) => mention.assetId)
+        ? findAssetMentions(element.description, assets, names.line(element.id)).map((mention) => mention.assetId)
```

`client/src/components/cast/castLinks.tsx`:

```diff
@@ -2 +2,2 @@ import { createContext, useContext, useDeferredValue, useMemo, useRef, type CSSP
-import { findAssetMentions, type AssetMention } from '../../../../server/src/domain/assetMentions';
+import { findAssetMentions, type AssetMention, type NameMeaning } from '../../../../server/src/domain/assetMentions';
+import { sceneNames } from '../../../../server/src/domain/sceneNames';
@@ -30,2 +31,2 @@ const linkFocus = 'rounded-sm focus-visible:outline focus-visible:outline-2 focu
-const mentionsIn = (text: string, project: FilmProject): AssetMention[] =>
-  findAssetMentions(text, Object.values(project.assets ?? {}));
+const mentionsIn = (text: string, project: FilmProject, meaning?: NameMeaning): AssetMention[] =>
+  findAssetMentions(text, Object.values(project.assets ?? {}), meaning);
@@ -44 +45 @@ function split(text: string, mentions: AssetMention[], draw: (mention: AssetMent
-export function MentionText({ text, sceneIndex }: { text: string; sceneIndex?: number }) {
+export function MentionText({ text, sceneIndex, elementId }: { text: string; sceneIndex?: number; elementId?: string }) {
@@ -47 +48,5 @@ export function MentionText({ text, sceneIndex }: { text: string; sceneIndex?: n
-  const mentions = useMemo(() => (project ? mentionsIn(text, project) : []), [text, project]);
+  const scene = links?.flow.scenes.find((entry) => entry.index === sceneIndex);
+  const mentions = useMemo(
+    () => (project ? mentionsIn(text, project, scene && sceneNames(project, scene.sceneNode, scene.scriptScene).line(elementId)) : []),
+    [text, project, scene, elementId],
+  );
@@ -83,0 +89 @@ export function MentionTextarea({
+  meaning,
@@ -88 +94 @@ export function MentionTextarea({
-}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; ref?: React.Ref<HTMLTextAreaElement> }) {
+}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; meaning?: NameMeaning; ref?: React.Ref<HTMLTextAreaElement> }) {
@@ -92 +98 @@ export function MentionTextarea({
-  const mentions = useMemo(() => (project ? mentionsIn(shown, project) : []), [shown, project]);
+  const mentions = useMemo(() => (project ? mentionsIn(shown, project, meaning) : []), [shown, project, meaning]);
@@ -95 +101 @@ export function MentionTextarea({
-    project && mentionsIn(box.value, project).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end);
+    project && mentionsIn(box.value, project, meaning).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end);
```

`client/src/components/writing/FilmStage.tsx`:

```diff
@@ -300 +300 @@ function CardBeat({ beat, sceneIndex }: { beat: ScriptBeat; sceneIndex: number }
-  return <p><MentionText text={beat.description} sceneIndex={sceneIndex} /></p>;
+  return <p><MentionText text={beat.description} sceneIndex={sceneIndex} elementId={beat.id} /></p>;
```

`client/src/components/writing/ScriptEditor.tsx`:

```diff
@@ -40 +40 @@ import {
-import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useSyncedDraft } from './useSyncedDraft';
+import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
@@ -854,0 +855 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  const namesOf = useSceneNames(project, scriptNode);
@@ -1301,0 +1303 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+                              meaning={namesOf(activeScene).line(el.id)}
```


- [x] **Step 8: Run the tests again,** then `rtk npm run check && rtk npm run lint && rtk npm test`. Expected: all pass.
- [x] **Step 9: Commit** `Tell two assets with one name apart by scene`

---

### Task 6: Matching

**Files:** Create `server/src/domain/nameSuggestions.ts`; Test `server/test/domain/nameSuggestions.test.ts`

**Interfaces:** Consumes `NameMeaning`, `nameKey`. Produces `nameIndex(assets, ignored?)`, `suggestNames(text, index, meaning?): NameSuggestion[]`, `likelyAsset(name, assets)`, `isTypo(a, b, sure?)`.

- [x] **Step 1: Write the tests**

`server/test/domain/nameSuggestions.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { NamedAsset } from '../../src/domain/assetMentions.js';
import { isTypo, likelyAsset, nameIndex, suggestNames } from '../../src/domain/nameSuggestions.js';

const asset = (id: string, name: string, category: NamedAsset['category'] = 'character', aliases?: string[]): NamedAsset => ({ id, name, category, aliases });
const cast = [
  asset('kitten', 'The Tiny Kitten'), asset('mara', 'Mara Vale'), asset('will', 'Will Hunter'), asset('henry', 'Henry'),
  asset('martin', 'Martin'), asset('maria', 'Maria'), asset('man', 'The Old Man'),
  asset('harbour', 'Harbour', 'environment'), asset('light', 'The Old Lighthouse', 'environment'),
  asset('door', 'The Cellar Door', 'environment'), asset('lantern', 'Lantern', 'prop'), asset('lamp', 'Brass Lamp', 'prop'),
];
const found = (text: string, assets = cast, ignored: string[] = []) =>
  suggestNames(text, nameIndex(assets, ignored)).map(({ words, reason, assetIds }) => [words, reason, assetIds.join()]);

describe('suggestNames: strong matches', () => {
  it.each([
    ['She lifts the kitten.', 'the kitten', 'part', 'kitten'],
    ['The kitten sleeps.', 'The kitten', 'part', 'kitten'],
    ["He strokes the kitten's ear.", 'the kitten', 'part', 'kitten'],
    ['THE KITTEN jumps.', 'THE KITTEN', 'part', 'kitten'],
    ['Smoke over the lighthouse.', 'the lighthouse', 'part', 'light'],
    ['He lights the lamp.', 'the lamp', 'part', 'lamp'],
    ['Vale runs.', 'Vale', 'part', 'mara'],
    ['Then Vale runs.', 'Vale', 'part', 'mara'],
    ['Captain Vale runs.', 'Vale', 'part', 'mara'],
    ['A shout. Hunter turns.', 'Hunter', 'part', 'will'],
    ['He sees Hnery there.', 'Hnery', 'typo', 'henry'],
    ['Fog in the harbor.', 'harbor', 'typo', 'harbour'],
    ['She drops the lantren.', 'lantren', 'typo', 'lantern'],
    ['Then the tiny kiten yawns.', 'the tiny kiten', 'typo', 'kitten'],
  ])('%s', (text, words, reason, id) => expect(found(text)).toEqual([[words, reason, id]]));
});

describe('suggestNames: must not match', () => {
  it.each([
    ['A kitten sleeps.', 'any kitten'],
    ['The tiny kitten sleeps.', 'already links'],
    ['The tiny bird.', 'only a describing word'],
    ['The old man coughs. The man leaves.', 'the generic word alone'],
    ['He opens the door.', 'a generic thing'],
    ['Will she go? She will.', 'an ordinary word at the start'],
    ['Will waits.', 'a first name that is also a word'],
    ['The hunter aims.', 'a surname as an ordinary word'],
    ['A green vale below.', 'a surname without its capital'],
    ['They cross Vale Street.', 'part of another name'],
    ['John Vale enters.', 'someone else of that family'],
    ['Marvin enters.', 'another name one letter away'],
    ['Then Marina enters.', 'another name with one letter more'],
    ['Then Mario enters.', 'another ending'],
    ['Three lanterns glow.', 'a plural'],
    ['She trips on the lamp-post.', 'half of a joined word'],
    ['He says henri.', 'no capital'],
    ['', 'nothing'],
  ])('%s (%s)', (text) => expect(found(text)).toEqual([]));

  it('shows nothing when two assets fit equally well', () => {
    expect(found('The kitten sleeps.', [...cast, asset('black', 'The Black Kitten')])).toEqual([]);
    expect(found('Vale runs.', [...cast, asset('tom', 'Tom Vale')])).toEqual([]);
  });
  it('never asks again about words that are not a name', () => {
    expect(found('The kitten sleeps.', cast, ['the kitten'])).toEqual([]);
    expect(found('Vale runs to the lamp.', cast, ['VALE'])).toEqual([['the lamp', 'part', 'lamp']]);
  });
});

describe('suggestNames: shared names', () => {
  const two = [asset('a', 'Mara'), asset('b', 'Mara')];
  it('offers everyone who has the name', () => {
    expect(found('Mara runs.', two)).toEqual([['Mara', 'shared', 'a,b']]);
    expect(found('The boat rocks.', [asset('p', 'Boat', 'prop'), asset('e', 'Boat', 'environment')])).toEqual([['boat', 'shared', 'p,e']]);
  });
  it('keeps quiet where it is known who is meant, and asks again elsewhere', () => {
    const index = nameIndex(two);
    const here = { of: () => 'b', gone: new Set<string>() };
    expect(suggestNames('Mara runs.', index, here)).toEqual([]);
    expect(suggestNames('Mara runs.', index)).toHaveLength(1);
  });
  it('asks about the only one left when the one who was meant is deleted', () => {
    const here = { of: () => undefined, gone: new Set(['mara']) };
    expect(suggestNames('Mara runs.', nameIndex([two[0]]), here)).toMatchObject([{ words: 'Mara', reason: 'shared', assetIds: ['a'] }]);
  });
  it('still needs the capital of a person', () => {
    expect(found('She will wait.', [asset('a', 'Will'), asset('b', 'Will')])).toEqual([]);
  });
});

describe('isTypo', () => {
  it.each([['hnery', 'henry', true], ['harbor', 'harbour', true], ['lantren', 'lantern', true], ['marvin', 'martin', false],
    ['maria', 'marina', false], ['helen', 'helena', false], ['mara', 'mara', false], ['mars', 'mara', false], ['jason', 'mason', false],
  ])('%s / %s: %s', (a, b, expected) => expect(isTypo(a, b)).toBe(expected));
});

describe('likelyAsset', () => {
  const people = cast.filter((entry) => entry.category === 'character');
  const places = cast.filter((entry) => entry.category === 'environment');
  it.each([['KITTEN', 'kitten'], ['THE KITTEN', 'kitten'], ['MARA', 'mara'], ['VALE', 'mara'], ['HENRY (V.O.)', 'henry'], ['HNERY', 'henry'],
    ['MAN', undefined], ['WILL', undefined], ['MARVIN', undefined], ['YOUNG MARA', undefined], ['TOM', undefined], ['', undefined],
  ])('speaker %s: %s', (name, id) => expect(likelyAsset(name, people)?.id).toBe(id));
  it.each([['HARBOR', 'harbour'], ['LIGHTHOUSE', 'light'], ['DOOR', undefined], ['HARBOUR STAIRS', undefined]])(
    'place %s: %s', (name, id) => expect(likelyAsset(name, places)?.id).toBe(id));
});

it('reads a long script once, then only the line that changed', () => {
  const index = nameIndex(cast);
  const lines = Array.from({ length: 3000 }, (_, i) => `${i}. Vale carries the kitten along the harbor wall while Henry waits by the old lighthouse door.`);
  const read = () => { const from = performance.now(); lines.forEach((line) => suggestNames(line, index)); return performance.now() - from; };
  const first = read();
  lines[1500] += ' Then';
  const again = read();
  expect(again).toBeLessThan(first / 5);
});
```

- [x] **Step 2: Run them; they fail** on the missing module

```bash
rtk npm --workspace=server run test -- test/domain/nameSuggestions.test.ts
```

- [x] **Step 3: Create `nameSuggestions.ts`**

`server/src/domain/nameSuggestions.ts`:

```ts
import { findAssetMentions, nameKey, type NamedAsset, type NameMeaning } from './assetMentions.js';
import type { AssetCategory } from './assets.js';

export type NameReason = 'shared' | 'part' | 'typo';
/** Words in a text that probably mean an asset, but do not link to one. */
export interface NameSuggestion {
  start: number;
  end: number;
  words: string;
  key: string;
  reason: NameReason;
  /** One asset, or for `shared` everyone who has the name. */
  assetIds: string[];
}

const list = (words: string) => new Set(words.split(' '));
const ARTICLES = list('the a an');
/** Titles may stand before a name without being part of another one. */
const TITLES = list('captain doctor dr mr mrs ms miss sir lady lord king queen prince princess professor officer sergeant detective agent uncle aunt old young little big');
/** Never a name by themselves: also names that are ordinary words, such as Will. */
const COMMON = list(
  'and or but as at by for from in into of off on onto out over to up with then when while where who what now here there this that these those '
  + 'he she it they we you his her its their one two three first last new old young little big small tiny red blue green black white dark '
  + 'will may mark grace hope rose summer dawn faith joy art bill grant chance rich frank drew pat sue may jack brain close cut fade angle '
  + 'behind beside before after under above near inside outside suddenly slowly again still only just not no yes',
);
/** True of too many people, places and things to mean one of them. */
const GENERIC = list(
  'man woman men women boy girl child kid guy lady person people friend stranger figure voice crowd mother father brother sister son daughter wife husband '
  + 'place room house home building street road door office floor wall corner area side city town day night morning evening '
  + 'thing box bag car table chair light water hand head face eyes end top back other way time world',
);
const distinctive = (word: string) => word.length >= 3 && !ARTICLES.has(word) && !COMMON.has(word) && !GENERIC.has(word) && !TITLES.has(word);

const wordsOf = (name: string) => nameKey(name).split(/\s+/);
const contentOf = (words: string[]) => (ARTICLES.has(words[0]) ? words.slice(1) : words);
/** "Mara Vale" is someone's name; "The Tiny Kitten" describes them. */
const personal = (category: AssetCategory, words: string[]) => category === 'character' && !ARTICLES.has(words[0]);

/** A slip of the fingers. Another ending or another first letter is usually another word or name. */
export function isTypo(a: string, b: string, sure = false): boolean {
  if (a === b || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let at = 0;
  while (at < short.length && short[at] === long[at]) at += 1;
  if (long.length === short.length + 1) return short.length >= (sure ? 5 : 6) && short.slice(at) === long.slice(at + 1);
  if (long.length !== short.length) return false;
  const swapped = short[at] === long[at + 1] && short[at + 1] === long[at] && short.slice(at + 2) === long.slice(at + 2);
  return swapped ? short.length >= 5 : short.length >= (sure ? 5 : 7) && short.slice(at + 1) === long.slice(at + 1);
}

interface Owned { word: string; category: AssetCategory; assetId: string }
export interface NameIndex {
  assets: readonly NamedAsset[];
  ignored: ReadonlySet<string>;
  /** Everyone who has a name. */
  holders: Map<string, NamedAsset[]>;
  shared: string[];
  /** "the kitten" for The Tiny Kitten. */
  definite: Map<string, Set<string>>;
  /** "vale" for Mara Vale. */
  parts: Map<string, Set<string>>;
  /** One-word names, by first and last letter. */
  single: Map<string, Owned[]>;
  /** Longer names with one word left open. */
  open: Map<string, Owned[]>;
  longest: number;
  known: Set<string>;
  seen: Map<string, NameSuggestion[]>;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => void (map.get(key)?.push(value) ?? map.set(key, [value]));
const add = (map: Map<string, Set<string>>, key: string, id: string) => void (map.get(key)?.add(id) ?? map.set(key, new Set([id])));
const ends = (word: string) => word[0] + word.at(-1);

/** Everything about the names that does not depend on the text. Make it once per change of the assets. */
export function nameIndex(assets: readonly NamedAsset[], ignored: readonly string[] = []): NameIndex {
  const index: NameIndex = {
    assets, ignored: new Set(ignored.map(nameKey)), holders: new Map(), shared: [], definite: new Map(), parts: new Map(),
    single: new Map(), open: new Map(), longest: 1, known: new Set(), seen: new Map(),
  };
  for (const asset of assets) {
    for (const name of [asset.name, ...(asset.aliases ?? [])]) {
      const key = nameKey(name);
      if (!key) continue;
      if (!index.holders.get(key)?.includes(asset)) push(index.holders, key, asset);
      const words = wordsOf(name);
      const content = contentOf(words);
      content.forEach((word) => index.known.add(word));
      if (personal(asset.category, words)) {
        if (content.length > 1) content.filter(distinctive).forEach((word) => add(index.parts, word, asset.id));
      } else {
        for (let from = 1; from < content.length; from += 1) {
          const tail = content.slice(from);
          if (tail.some(distinctive)) add(index.definite, tail.join(' '), asset.id);
        }
      }
      if (words.length === 1) push(index.single, ends(key), { word: key, category: asset.category, assetId: asset.id });
      else {
        index.longest = Math.max(index.longest, Math.min(words.length, 5));
        words.forEach((word, at) => {
          if (words.length > 5 || !words.some((other, i) => i !== at && !ARTICLES.has(other))) return;
          push(index.open, words.map((other, i) => (i === at ? '*' : other)).join(' '), { word, category: asset.category, assetId: asset.id });
        });
      }
    }
  }
  index.shared = [...index.holders].filter(([, assets]) => assets.length > 1).map(([key]) => key);
  return index;
}

const only = (ids: Iterable<string>) => {
  const all = [...new Set(ids)];
  return all.length === 1 ? all : undefined;
};
const typoOf = (index: NameIndex, word: string) => (index.single.get(ends(word)) ?? []).filter((entry) => isTypo(word, entry.word));
const openTypoOf = (index: NameIndex, words: string[]) =>
  words.flatMap((word, at) => (index.open.get(words.map((other, i) => (i === at ? '*' : other)).join(' ')) ?? [])
    .filter((entry) => isTypo(word, entry.word, true)));

interface Token { text: string; key: string; start: number; end: number; capital: boolean; opens: boolean; hyphen: boolean }

function tokensOf(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\p{N}_]+/gu)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    return {
      text: match[0], key: match[0].toLowerCase(), start, end,
      capital: match[0][0] !== match[0][0].toLowerCase(),
      opens: /(^|[.!?:\n]["'”’)]*\s*["'“‘(]*)$/.test(text.slice(Math.max(0, start - 6), start)),
      hyphen: text[start - 1] === '-' || text[end] === '-',
    };
  });
}

/** Strong matches only, by plain rules. When it is not clear who is meant, there is no suggestion. */
export function suggestNames(text: string, index: NameIndex, meaning?: NameMeaning): NameSuggestion[] {
  const lower = text.toLowerCase();
  /** Shared names in the text, and those of a deleted asset, with whom they mean here. */
  const open = [...new Set([...index.shared, ...(meaning?.gone ?? [])])].filter((key) => lower.includes(key) && index.holders.has(key))
    .map((key) => ({ key, assets: index.holders.get(key)!, means: meaning?.of(key, index.holders.get(key)!.map((asset) => asset.id)) }));
  const seenAs = JSON.stringify([text, ...open.map(({ key, means }) => [key, means ?? null])]);
  const before = index.seen.get(seenAs);
  if (before) return before;
  const found: NameSuggestion[] = [];
  const offer = (start: number, end: number, reason: NameReason, assetIds: string[] | undefined) => {
    const words = text.slice(start, end);
    const key = nameKey(words);
    if (assetIds && !index.ignored.has(key)) found.push({ start, end, words, key, reason, assetIds });
  };

  for (const { key, assets, means } of open) {
    if (means) continue;
    // One of them alone is found by the same rules that link a name.
    const seen = new Map(assets.flatMap((asset) => findAssetMentions(text, [{ ...asset, name: key, aliases: undefined }]))
      .map((mention) => [mention.start, mention.end]));
    for (const [start, end] of seen) offer(start, end, 'shared', assets.map((asset) => asset.id));
  }

  const tokens = tokensOf(text);
  const joined = (a: Token | undefined, b: Token | undefined) => Boolean(a && b && b.start - a.end === 1 && text[a.end] === ' ');
  /** Part of a longer name, such as Vale Street or John Vale. */
  const inOtherName = (at: number) => {
    const [prev, next] = [tokens[at - 1], tokens[at + 1]];
    return (joined(prev, tokens[at]) && prev.capital && !COMMON.has(prev.key) && !TITLES.has(prev.key) && !ARTICLES.has(prev.key))
      || (joined(tokens[at], next) && next.capital);
  };
  tokens.forEach((token, at) => {
    const window = [token];
    while (window.length < Math.max(index.longest, 4) && joined(window.at(-1), tokens[at + window.length])) window.push(tokens[at + window.length]);
    if (token.key === 'the') {
      for (let size = window.length; size > 1; size -= 1) {
        const ids = index.definite.get(window.slice(1, size).map((entry) => entry.key).join(' '));
        if (ids && !window[size - 1].hyphen) offer(token.start, window[size - 1].end, 'part', only(ids));
      }
    }
    for (let size = 2; size <= window.length; size += 1) {
      offer(token.start, window[size - 1].end, 'typo', only(openTypoOf(index, window.slice(0, size).map((entry) => entry.key)).map((entry) => entry.assetId)));
    }
    if (token.hyphen) return;
    if (token.capital && distinctive(token.key) && !inOtherName(at)) {
      const ids = index.parts.get(token.key);
      if (ids) offer(token.start, token.end, 'part', only(ids));
    }
    if (index.known.has(token.key) || !distinctive(token.key)) return;
    const near = typoOf(index, token.key).filter(({ category }) => (category === 'character'
      ? token.capital && !inOtherName(at) && (!token.opens || token.key.length >= 6)
      : token.key.length >= 6));
    offer(token.start, token.end, 'typo', only(near.map((entry) => entry.assetId)));
  });

  const linked = findAssetMentions(text, index.assets, meaning);
  const clash = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && a.end > b.start;
  const kept: NameSuggestion[] = [];
  const rank = { shared: 0, part: 1, typo: 1 };
  for (const entry of found.sort((a, b) => rank[a.reason] - rank[b.reason] || (b.end - b.start) - (a.end - a.start) || a.start - b.start)) {
    if (!linked.some((mention) => clash(mention, entry)) && !kept.some((other) => clash(other, entry))) kept.push(entry);
  }
  kept.sort((a, b) => a.start - b.start);
  // One entry is added for each pause in typing, so a long session must not keep them all.
  if (index.seen.size > 5000) index.seen.clear();
  index.seen.set(seenAs, kept);
  return kept;
}

/** The one asset a new speaker or place probably is: "KITTEN", "MARA (V.O.)", "HARBOR". The whole name counts, in any case. */
export function likelyAsset<T extends NamedAsset>(name: string, assets: readonly T[]): T | undefined {
  const clean = nameKey(name.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' '));
  if (!clean) return undefined;
  const words = wordsOf(clean);
  const content = contentOf(words).join(' ');
  const index = nameIndex(assets);
  const pick = (ids: Iterable<string>) => assets.find((asset) => asset.id === only(ids)?.[0]);
  const exact = assets.filter((asset) => [asset.name, ...(asset.aliases ?? [])].some((entry) => nameKey(entry) === clean));
  if (exact.length) return pick(exact.map((asset) => asset.id));
  const parts = [...(index.definite.get(content) ?? []), ...(index.parts.get(content) ?? [])];
  if (parts.length) return pick(parts);
  if (words.length > 1) return pick(openTypoOf(index, words).map((entry) => entry.assetId));
  return distinctive(clean) ? pick(typoOf(index, clean).map((entry) => entry.assetId)) : undefined;
}
```

- [x] **Step 4: Run them again.** Expected: 64 passed.
- [x] **Step 5: Commit** `Find words that probably mean an asset`

---

### Task 7: Storing the answer

**Files:** Create `server/src/domain/nameChoices.ts`; Modify the files below; Test `server/test/domain/nameChoices.test.ts`, `server/test/routes/assetRoutes.test.ts`, `client/src/components/cast/castApi.test.ts`

**Interfaces:** Consumes `nameKey`, `NameAnswer`. Produces `NameChoice` (`link`, `unlink`, `means`, `ignore`, `ask`; `means` is `{ scriptId, sceneId, elementId?, words, assetId | null }`), `applyNameChoice(project, choice)`, `nameChoiceLabel(choice)`, `POST /api/projects/:id/asset-names` with `{ revision, choice }` answering `{ success, project }`, `CastActions.chooseName(choice)`, `FilmProject.ignoredNames?: string[]`. History labels: `Linked “the kitten”` (also for a shared name), `Unlinked “…”`, `Marked “…” as not a name`, `Asked about “…” again`.

- [x] **Step 1: Write the tests**

`server/test/domain/nameChoices.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { findAssetMentions, type NamedAsset } from '../../src/domain/assetMentions.js';
import { scriptSceneAssetIds } from '../../src/domain/assets.js';
import { applyNameChoice, type NamedProject } from '../../src/domain/nameChoices.js';

let project: NamedProject;
const linked = (text: string) => findAssetMentions(text, Object.values(project.assets!)).map((mention) => mention.assetId);
beforeEach(() => {
  const asset = (id: string, name: string, category: NamedAsset['category'] = 'character'): NamedAsset => ({ id, name, category });
  const line = (id: string) => ({ id, kind: 'action', description: 'Mara runs.' });
  project = {
    assets: { kitten: asset('kitten', 'The Tiny Kitten'), a: asset('a', 'Mara'), b: asset('b', 'Mara'), boat: asset('boat', 'Boat', 'prop') },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes: [{ id: 's', elements: [line('one'), line('two')] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: 's' } },
    },
  } as unknown as NamedProject;
});

describe('applyNameChoice', () => {
  it('links words as another name, and takes them back', () => {
    applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'the kitten' });
    expect(linked('The kitten and the kitten.')).toEqual(['kitten', 'kitten']);
    applyNameChoice(project, { kind: 'unlink', assetId: 'kitten', words: 'The Kitten' });
    expect(project.assets!.kitten).toEqual({ id: 'kitten', name: 'The Tiny Kitten', category: 'character' });
  });
  it('refuses words that already mean someone, also of another kind', () => {
    expect(() => applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'boat' })).toThrow('"boat" already means Boat.');
    expect(project.assets!.kitten.aliases).toBeUndefined();
  });
  it('answers a shared name for a scene or a line, and takes that back', () => {
    const scene = { kind: 'means', scriptId: 'script', sceneId: 's', words: 'Mara' } as const;
    const before = project.nodes.script;
    applyNameChoice(project, { ...scene, assetId: 'a' });
    applyNameChoice(project, { ...scene, elementId: 'one', assetId: 'b' });
    const cast = () => scriptSceneAssetIds(project, project.nodes.scene);
    expect(cast()).toEqual(['b', 'a']);
    applyNameChoice(project, { ...scene, assetId: 'b' });
    expect(cast()).toEqual(['b']);
    applyNameChoice(project, { ...scene, assetId: null });
    applyNameChoice(project, { ...scene, elementId: 'one', assetId: null });
    expect(cast()).toEqual([]);
    expect(before.nameAnswers).toBeUndefined();
    expect(() => applyNameChoice(project, { ...scene, assetId: 'boat' })).toThrow('Boat is not called "Mara".');
    expect(() => applyNameChoice(project, { ...scene, elementId: 'gone', assetId: 'a' })).toThrow('This line is no longer in the script.');
  });
  it('never makes a shared name an alias', () => {
    expect(() => applyNameChoice(project, { kind: 'link', assetId: 'a', words: 'Mara' })).toThrow('"Mara" already means Mara.');
  });
  it('remembers what is not a name until asked again or linked', () => {
    applyNameChoice(project, { kind: 'ignore', words: 'the kitten' });
    applyNameChoice(project, { kind: 'ignore', words: 'The Kitten' });
    expect(project.ignoredNames).toEqual(['the kitten']);
    applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'the kitten' });
    expect(project.ignoredNames).toBeUndefined();
    applyNameChoice(project, { kind: 'ignore', words: 'boat' });
    applyNameChoice(project, { kind: 'ask', words: 'BOAT' });
    expect(project.ignoredNames).toBeUndefined();
  });
});
```
`server/test/routes/assetRoutes.test.ts`:

```diff
@@ -6,0 +7 @@ import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { resolveNodeAssets } from '../../src/domain/assets.js';
@@ -492,0 +494,23 @@ describe('assetRoutes Phase 4', () => {
+  it('links words in one named save, adds the person to the scene, and refuses an old revision or a taken name', async () => {
+    const server = buildServer();
+    const kitten = (await server.inject({ method: 'POST', url: '/api/projects/proj_1/assets', payload: { name: 'The Tiny Kitten' } })).json().asset;
+    project.nodes.script_n = { id: 'script_n', stage: 'script', parentId: null, title: 'Script', artifacts: { scenes: [
+      { id: 'n', setting: 'INT', elements: [{ id: 'x', kind: 'action', description: 'The kitten sleeps.' }] }] } } as never;
+    project.nodes.scene_n = { id: 'scene_n', stage: 'scene', parentId: 'script_n', title: 'n', artifacts: { scriptSceneId: 'n' } } as never;
+    const choose = (revision: number, choice: object) => server.inject({ method: 'POST', url: '/api/projects/proj_1/asset-names', payload: { revision, choice } });
+    const link = { kind: 'link', assetId: kitten.id, words: 'The kitten' };
+    expect((await choose(7, link)).statusCode).toBe(409);
+    expect((await choose(0, { ...link, words: project.assets!.asset_1.name })).statusCode).toBe(400);
+    const saved = (await choose(0, link)).json().project;
+    expect(saved.assets[kitten.id].aliases).toEqual(['The kitten']);
+    expect(resolveNodeAssets(saved, 'scene_n').map((entry) => entry.asset.id)).toEqual([kitten.id]);
+    expect(vi.mocked(ProjectService.saveProject).mock.lastCall?.[2]).toEqual({ historyLabel: 'Linked “The kitten”' });
+    const other = (await server.inject({ method: 'POST', url: '/api/projects/proj_1/assets', payload: { name: 'The Tiny Kitten' } })).json().asset;
+    await choose(0, { kind: 'means', scriptId: 'script_n', sceneId: 'n', words: 'The Tiny Kitten', assetId: other.id });
+    project.nodes.script_n.artifacts.scenes![0].elements[0] = { id: 'x', kind: 'action', description: 'The Tiny Kitten sleeps.' };
+    expect(resolveNodeAssets(project, 'scene_n').map((entry) => entry.asset.id)).toEqual([other.id]);
+    await server.inject({ method: 'DELETE', url: `/api/projects/proj_1/assets/${other.id}` });
+    expect(resolveNodeAssets(project, 'scene_n')).toEqual([]);
+    expect((await choose(0, { kind: 'ignore', words: 'the dog' })).json().project.ignoredNames).toEqual(['the dog']);
+  });
+
```

`client/src/components/cast/castApi.test.ts`:

```diff
@@ -55,0 +56,14 @@ describe('cast saves', () => {
+  it('say again what words mean when the project changed elsewhere, once', async () => {
+    const { cast, status } = await actions();
+    const choice = { kind: 'link', assetId: 'mara', words: 'the kitten' } as const;
+    answer = ({ body }) => (body.revision === 9 ? saved() : json({ error: 'Project revision conflict.' }, 409));
+    expect(await cast.chooseName(choice)).toEqual({ ok: true, value: undefined });
+    expect(sent.map(({ url, body }) => [url.split('/').at(-1), body])).toEqual([
+      ['asset-names', { revision: 1, choice }], ['asset-names', { revision: 9, choice }],
+    ]);
+    expect(status()).not.toBe('conflict');
+    answer = () => json({ error: 'Project revision conflict.' }, 409);
+    expect(await cast.chooseName(choice)).toMatchObject({ ok: false, reason: 'conflict' });
+    expect(status()).not.toBe('conflict');
+  });
+
```


- [x] **Step 2: Run them; they fail**

```bash
rtk npm --workspace=server run test -- test/domain/nameChoices.test.ts test/routes/assetRoutes.test.ts
```
```bash
rtk npx vitest run --config client/vitest.config.ts client/src/components/cast/castApi.test.ts
```

- [x] **Step 3: Create `nameChoices.ts`**

`server/src/domain/nameChoices.ts`:

```ts
import { z } from 'zod';
import { nameKey, uniqueNames, type NamedAsset } from './assetMentions.js';
import type { AssetProjectLike } from './assets.js';
import type { NameAnswer } from './sceneNames.js';

const words = z.string().trim().min(1).max(80);
/** What the user says some words in the script mean. `unlink` and `ask` take back `link` and `ignore`. */
export const nameChoiceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('link'), assetId: z.string().min(1), words }).strict(),
  z.object({ kind: z.literal('unlink'), assetId: z.string().min(1), words }).strict(),
  /** Whom a shared name means in a scene, or in one line of it. Null takes the answer back. */
  z.object({
    kind: z.literal('means'), scriptId: z.string().min(1), sceneId: z.string().min(1), elementId: z.string().min(1).optional(),
    words, assetId: z.string().min(1).nullable(),
  }).strict(),
  z.object({ kind: z.literal('ignore'), words }).strict(),
  z.object({ kind: z.literal('ask'), words }).strict(),
]);
export type NameChoice = z.infer<typeof nameChoiceSchema>;

export type NamedProject = Pick<AssetProjectLike, 'assets' | 'nodes'> & { ignoredNames?: string[] };

function refuse(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

const without = (names: string[] | undefined, key: string) => (names ?? []).filter((name) => nameKey(name) !== key);
const answers = (asset: NamedAsset, key: string) => [asset.name, ...(asset.aliases ?? [])].some((name) => nameKey(name) === key);

/** Puts new assets and nodes in place of changed ones, so a caller may pass a shallow copy to see what would happen. */
export function applyNameChoice(project: NamedProject, choice: NameChoice): void {
  const key = nameKey(choice.words);
  const setIgnored = (names: string[]) => {
    if (names.length) project.ignoredNames = names;
    else delete project.ignoredNames;
  };
  if (choice.kind === 'ignore') return setIgnored(uniqueNames([...(project.ignoredNames ?? []), choice.words]));
  if (choice.kind === 'ask') return setIgnored(without(project.ignoredNames, key));

  const found = () => project.assets?.[choice.assetId ?? ''] ?? refuse('This person, place or prop is no longer in the project.');
  if (choice.kind === 'means') {
    const { scriptId, sceneId, elementId, assetId } = choice;
    const script = project.nodes[scriptId];
    const scene = script?.stage === 'script' ? script.artifacts?.scenes?.find((entry) => entry.id === sceneId) : undefined;
    if (!scene || (elementId && !scene.elements?.some((el) => el.id === elementId))) refuse('This line is no longer in the script.');
    if (assetId && !answers(found(), key)) refuse(`${found().name} is not called "${choice.words}".`);
    const others = (script.nameAnswers ?? []).filter((entry) =>
      entry.sceneId !== sceneId || entry.elementId !== elementId || nameKey(entry.words) !== key);
    const answer: NameAnswer[] = assetId ? [{ sceneId, ...(elementId ? { elementId } : {}), words: choice.words, assetId }] : [];
    project.nodes[scriptId] = { ...script, nameAnswers: [...others, ...answer] };
    if (assetId) setIgnored(without(project.ignoredNames, key));
    return;
  }

  const asset = found();
  const setAliases = (aliases: string[]) => {
    const { aliases: _before, ...rest } = asset;
    project.assets![asset.id] = { ...rest, ...(aliases.length ? { aliases } : {}) };
  };
  if (choice.kind === 'unlink') return setAliases(without(asset.aliases, key));

  // Text is matched against assets of every kind, so an alias must be free among all of them.
  const taken = Object.values(project.assets!).find((other) => other.id !== asset.id && answers(other, key));
  if (taken) refuse(`"${choice.words}" already means ${taken.name}.`);
  if (!answers(asset, key)) setAliases(uniqueNames([...(asset.aliases ?? []), choice.words]));
  setIgnored(without(project.ignoredNames, key));
}

export function nameChoiceLabel(choice: NameChoice): string {
  const { kind, words: said } = choice;
  if (kind === 'means') return choice.assetId ? `Linked “${said}”` : `Unlinked “${said}”`;
  if (kind === 'link') return `Linked “${said}”`;
  if (kind === 'unlink') return `Unlinked “${said}”`;
  return kind === 'ignore' ? `Marked “${said}” as not a name` : `Asked about “${said}” again`;
}
```

- [x] **Step 4: Add the field and the route.**

`server/src/services/projectService.ts`:

```diff
@@ -307,0 +308,2 @@ export interface FilmProject {
+  /** Words the user said are not a name, so nobody asks about them again. */
+  ignoredNames?: string[];
```

`server/src/services/projectValidation.ts`:

```diff
@@ -42,0 +43 @@ export const projectSchema = z.object({
+    ignoredNames: z.array(z.string().trim().min(1).max(80)).optional(),
```

`server/src/routes/assetRoutes.ts`:

```diff
@@ -2,0 +3 @@ import { normalizeShotSubjects } from '../domain/shotSubjects.js';
+import { applyNameChoice, nameChoiceLabel, nameChoiceSchema } from '../domain/nameChoices.js';
@@ -176,0 +178,4 @@ const castBodySchema = z
+const nameChoiceBodySchema = z
+  .object({ revision: z.number().int().nonnegative(), choice: nameChoiceSchema })
+  .strict();
+
@@ -991,0 +997,14 @@ export function registerAssetRoutes(server: FastifyInstance, deps: AssetRoutesDe
+  server.post('/api/projects/:id/asset-names', async (req, reply) => {
+    const { id } = req.params as { id: string };
+    const { revision, choice } = nameChoiceBodySchema.parse(req.body ?? {});
+    const { project } = await deps.resolveProjectRoot(id);
+    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
+    if (revision !== (project.revision ?? 0)) {
+      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
+    }
+    applyNameChoice(project, choice);
+    syncDownstreamAssetStaleness(project);
+    await ProjectService.saveProject(project, undefined, { historyLabel: nameChoiceLabel(choice) });
+    return { success: true, project };
+  });
+
```


- [x] **Step 5: Add the client action**

`client/src/types.ts`:

```diff
@@ -147,0 +148,2 @@ export interface UniversalGraphNode<TData = any, TArtifacts = any> {
+      /** Who the shot showed when it was approved, and in which pictures. */
+      castSignature?: string;
@@ -347,0 +350,2 @@ export interface FilmProject {
+  /** Words the user said are not a name, so nobody asks about them again. */
+  ignoredNames?: string[];
```

`client/src/components/cast/castApi.ts`:

```diff
@@ -9,0 +10 @@ import type { CastChange } from '../../../../server/src/domain/castChanges';
+import type { NameChoice } from '../../../../server/src/domain/nameChoices';
@@ -61,0 +63,2 @@ export interface CastActions {
+  /** Says what words in the script mean. */
+  chooseName(choice: NameChoice): Promise<CastResult>;
@@ -112 +115 @@ export function createCastActions(deps: CastDeps): CastActions {
-  const send = async (path: string, method: string, body?: object) => {
+  const send = async (path: string, method: string, body?: object, rebases = false) => {
@@ -119,0 +123 @@ export function createCastActions(deps: CastDeps): CastActions {
+        rebases,
@@ -211,0 +216,11 @@ export function createCastActions(deps: CastDeps): CastActions {
+    chooseName: (choice) =>
+      run(true, async (revision) => {
+        try {
+          await send('/asset-names', 'POST', { revision, choice }, true);
+        } catch (error) {
+          // The words mean the same on a newer project, which the failed try has already loaded.
+          const latest = deps.getProject().revision ?? 0;
+          if (!(error instanceof ApiError) || error.status !== 409 || latest === revision) throw error;
+          await send('/asset-names', 'POST', { revision: latest, choice }, true);
+        }
+      }),
```


- [x] **Step 6: Run the tests again,** then `rtk npm run check`. Expected: all pass.
- [x] **Step 7: Commit** `Save what words in the script mean`

---

### Task 8: Underlines and the question

**Files:** Create `client/src/components/cast/nameChecks.ts`, `client/src/components/cast/NameCheck.tsx`; Modify the files below; Test `client/src/components/cast/nameChecks.test.ts`, `e2e/asset-links.spec.ts`

**Interfaces:** Consumes Tasks 3 to 7. Produces `NamePlace { scriptId, sceneId, elementId, sceneIndex }`, `HoverTarget` with `check` and `place`, `NameSteps`, `nameGroups(scenes, index, namesOf)`, `choiceFor(...)`, `undoOf(...)`, `linkEffect(project, flow, choice, scriptId, scenes)`, `effectText(...)`, `CastLinks.names`, `CastLinks.scriptScenes`, `CastLinks.chooseName`, `ScriptTools.scenes`.

For a shared name the question lists everyone who has it, with picture and look. After picking one, "In this scene" and "Only this line" save the answer.

The underline is `sky-600`: contrast 4.1 on white and 4.2 on `#1c1c1c`, enough for a mark (3).

- [x] **Step 1: Write the tests**

`client/src/components/cast/nameChecks.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { castSignature, resolveNodeAssets } from '../../../../server/src/domain/assets';
import { applyNameChoice } from '../../../../server/src/domain/nameChoices';
import { nameIndex, suggestNames } from '../../../../server/src/domain/nameSuggestions';
import { activeSceneNode, sceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { choiceFor, effectText, linkEffect, nameGroups, undoOf } from './nameChecks';

const asset = (id: string, name: string) => ({ id, name, category: 'character', variants: [{ id: 'v' }], defaultVariantId: 'v' });
const scene = (id: string, ...lines: string[]) =>
  ({ id, elements: lines.map((description, at) => ({ id: `${id}${at}`, kind: 'action', description })) }) as unknown as ScreenplayScene;

function film() {
  const scenes = [scene('a', 'The Tiny Kitten sleeps.', 'The kitten wakes.'), scene('b', 'The kitten runs from Alex.', 'Alex stops.')];
  const project = {
    assets: { kitten: asset('kitten', 'The Tiny Kitten'), chef: asset('chef', 'Alex'), pilot: asset('pilot', 'Alex') },
    nodes: {
      script: { id: 'script', stage: 'script', artifacts: { scenes } },
      sa: { id: 'sa', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'a' }, shotList: [{ id: 'pa' }] },
      sb: { id: 'sb', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'b' }, shotList: [{ id: 'pb' }] },
      shot: { id: 'shot', stage: 'shot', parentId: 'sb', shotPlanId: 'pb', keyframes: { approval: {} } },
    },
  } as unknown as FilmProject;
  project.nodes.shot.keyframes!.approval!.castSignature = castSignature(resolveNodeAssets(project, 'shot'));
  const flow = { scenes: [
    { index: 0, sceneNode: project.nodes.sa, shots: [] },
    { index: 1, sceneNode: project.nodes.sb, shots: [{ shotNode: project.nodes.shot }] },
  ] } as unknown as PipelineFlowModel;
  const index = nameIndex(Object.values(project.assets!));
  const groups = () => nameGroups(scenes, index, (entry) => sceneNames(project, activeSceneNode(project, 'script', entry.id), entry, project.nodes.script));
  const place = { scriptId: 'script', sceneId: 'b', elementId: 'b0', sceneIndex: 1 };
  return { scenes, project, flow, index, groups, place };
}

describe('names to check', () => {
  it('asks once for the same words, and once in each scene for a shared name', () => {
    const { project, groups } = film();
    expect(groups().map(({ key }) => key)).toEqual(['the kitten', 'b0/alex']);
    const answer = { kind: 'means', scriptId: 'script', sceneId: 'b', words: 'Alex', assetId: 'chef' } as const;
    applyNameChoice(project, { ...answer, elementId: 'b0' });
    expect(groups().map(({ key }) => key)).toEqual(['the kitten', 'b1/alex']);
    applyNameChoice(project, answer);
    expect(groups().map(({ key }) => key)).toEqual(['the kitten']);
  });

  it('says what linking changes, and changes nothing itself', () => {
    const { scenes, project, flow, index, place } = film();
    const [suggestion] = suggestNames('The kitten wakes.', index);
    const effect = linkEffect(project, flow, { ...choiceFor(suggestion, 'kitten', place), assetId: 'kitten' }, 'script', scenes);
    expect(effect).toEqual({ links: 2, scenes: [2], shots: 1 });
    expect(effectText('The Tiny Kitten', effect)).toBe('Adds The Tiny Kitten to scene 2. 1 approved shot will ask for a look before a take is made.');
    expect(project.assets!.kitten.aliases).toBeUndefined();
  });

  it('counts the approved shots for a shared name in a scene and in one line', () => {
    const { scenes, project, flow, index, place } = film();
    const [suggestion] = suggestNames('Alex stops.', index);
    const effect = (span: 'scene' | 'line') => linkEffect(project, flow, { ...choiceFor(suggestion, 'pilot', place, span), assetId: 'pilot' }, 'script', scenes);
    expect(effect('scene')).toEqual({ links: 2, scenes: [2], shots: 1 });
    expect(effect('line')).toEqual({ links: 1, scenes: [2], shots: 1 });
    expect(project.nodes.script.nameAnswers).toBeUndefined();
  });

  it('undoes an answer back to the one before', () => {
    const { project, index, place } = film();
    const [suggestion] = suggestNames('Alex stops.', index);
    const first = choiceFor(suggestion, 'pilot', place);
    expect(undoOf(project, first)).toMatchObject({ kind: 'means', assetId: null });
    applyNameChoice(project, first);
    const second = choiceFor(suggestion, 'chef', place);
    const undo = undoOf(project, second);
    applyNameChoice(project, second);
    applyNameChoice(project, undo);
    expect(project.nodes.script.nameAnswers).toEqual([{ sceneId: 'b', words: 'Alex', assetId: 'pilot' }]);
  });

  it('says why words cannot be linked', () => {
    const { project, flow } = film();
    expect(linkEffect(project, flow, { kind: 'link', assetId: 'kitten', words: 'Alex' }, 'script', []).refused).toBe('"Alex" already means Alex.');
  });
});
```
In `e2e/asset-links.spec.ts`:

```ts
test('Words that may be a name are linked everywhere, or not asked about again', async ({ page, request, project }) => {
  const { load, kitten, hoverCard } = await film(page, request, project);
  const names = async () => (await load()).assets[kitten.id].aliases ?? [];
  const line = page.locator('#action-a2');
  await line.click(FIRST_WORD);
  await expect(hoverCard).toContainText('Is “The kitten” The Tiny Kitten?');
  await expect(hoverCard).toContainText('Adds The Tiny Kitten to scene 2.');
  await hoverCard.getByRole('button', { name: 'Link all 2' }).click();
  await expect.poll(names).toEqual(['The kitten']);
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(names).toEqual([]);

  await line.click(FIRST_WORD);
  await hoverCard.getByRole('button', { name: 'Not a name' }).click();
  await expect.poll(async () => (await load()).ignoredNames).toEqual(['The kitten']);
  await page.getByRole('button', { name: /^All cast and places/ }).click();
  await page.getByRole('button', { name: 'Ask about The kitten again' }).click();
  await expect.poll(async () => (await load()).ignoredNames ?? []).toEqual([]);
});

test('Two people called Alex are told apart by scene and by line', async ({ page, request, project }) => {
  const { base, load, hoverCard } = await film(page, request, project);
  const [chef, pilot] = [await createAsset(request, base, { name: 'Alex', category: 'character', tags: ['Chef'] }), await createAsset(request, base, { name: 'Alex', category: 'character', tags: ['Pilot'] })];
  const now = await load();
  const script = Object.values(now.nodes).find((node: any) => node.stage === 'script') as any;
  const [first, second] = script.artifacts.scenes;
  const line = (id: string) => ({ id, kind: 'action', description: 'Alex waves.' });
  expect((await replaceScriptScenes(request, now, script, [{ ...first, elements: [...first.elements, line('x1'), line('x2')] }, second])).ok()).toBeTruthy();
  await page.reload();
  const answers = async () => ((await load()).nodes[script.id].nameAnswers ?? []).map(({ elementId, assetId }: any) => [elementId, assetId]);

  await page.locator('#action-x1').click(FIRST_WORD);
  await expect(hoverCard).toContainText('Which Alex?');
  await hoverCard.getByRole('button', { name: /Chef/ }).click();
  await hoverCard.getByRole('button', { name: 'In this scene' }).click();
  await expect.poll(answers).toEqual([[undefined, chef.id]]);
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(answers).toEqual([]);

  await page.locator('#action-x2').click(FIRST_WORD);
  await hoverCard.getByRole('button', { name: /Pilot/ }).click();
  await hoverCard.getByRole('button', { name: 'Only this line' }).click();
  await expect.poll(answers).toEqual([['x2', pilot.id]]);
});
```

- [x] **Step 2: Run them; they fail**

```bash
rtk npx vitest run --config client/vitest.config.ts client/src/components/cast/nameChecks.test.ts
```
```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "may be a name|told apart"
```

- [x] **Step 3: Create `nameChecks.ts`**

`client/src/components/cast/nameChecks.ts`:

```ts
import { findAssetMentions, nameKey } from '../../../../server/src/domain/assetMentions';
import { castSignature, resolveNodeAssets } from '../../../../server/src/domain/assets';
import { applyNameChoice, type NameChoice } from '../../../../server/src/domain/nameChoices';
import { suggestNames, type NameIndex, type NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
import { activeSceneNode, sceneNames, type SceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import type { NamePlace } from './hoverCards';

/** One question: the same words everywhere in the script, or a shared name in one scene. */
export interface NameGroup {
  key: string;
  at: { sceneIndex: number; elementId: string; start: number };
}

export function nameGroups(scenes: readonly ScreenplayScene[], index: NameIndex, namesOf: (scene: ScreenplayScene) => SceneNames): NameGroup[] {
  const groups = new Map<string, NameGroup>();
  scenes.forEach((scene, sceneIndex) => scene.elements.forEach((el) => {
    if (el.kind !== 'action') return;
    for (const { key, start, reason } of suggestNames(el.description, index, namesOf(scene).line(el.id))) {
      const shared = reason === 'shared';
      const group = shared ? `${scene.id}/${key}` : key;
      // A line can be answered alone; the scene's next line is then another question.
      if (!groups.has(group)) groups.set(group, { key: shared ? `${el.id}/${key}` : key, at: { sceneIndex, elementId: el.id, start } });
    }
  }));
  return [...groups.values()];
}

/** The answer that gives the words to an asset: a shared name for a scene or one line, other words for the whole film. */
export const choiceFor = (suggestion: NameSuggestion, assetId: string, place: NamePlace, span: 'scene' | 'line' = 'scene'): NameChoice =>
  (suggestion.reason !== 'shared' ? { kind: 'link', assetId, words: suggestion.words } : {
    kind: 'means', scriptId: place.scriptId, sceneId: place.sceneId, ...(span === 'line' ? { elementId: place.elementId } : {}),
    words: suggestion.words, assetId,
  });

/** Takes a choice back: an earlier answer for the same scene or line returns. */
export function undoOf(project: FilmProject, choice: NameChoice): NameChoice {
  if (choice.kind === 'link') return { ...choice, kind: 'unlink' };
  if (choice.kind === 'ignore') return { ...choice, kind: 'ask' };
  if (choice.kind !== 'means') return choice;
  const before = project.nodes[choice.scriptId]?.nameAnswers?.find((answer) => answer.sceneId === choice.sceneId
    && answer.elementId === choice.elementId && nameKey(answer.words) === nameKey(choice.words) && project.assets?.[answer.assetId]);
  return { ...choice, assetId: before?.assetId ?? null };
}

export interface LinkEffect {
  /** Places in the script that will link to it. */
  links: number;
  /** Numbers of the scenes it joins. */
  scenes: number[];
  /** Approved shots whose cast changes, which ask for a look. */
  shots: number;
  /** Why it cannot be done. */
  refused?: string;
}

/** What a choice would do, by doing it to a copy. `scenes` is the script as it is written now. */
export function linkEffect(
  project: FilmProject, flow: PipelineFlowModel, choice: NameChoice & { assetId: string }, scriptId: string, scenes: readonly ScreenplayScene[],
): LinkEffect {
  const { assetId } = choice;
  const after = { ...project, assets: { ...project.assets }, nodes: { ...project.nodes } };
  try {
    applyNameChoice(after, choice);
  } catch (error) {
    return { links: 0, scenes: [], shots: 0, refused: (error as Error).message };
  }
  const count = (from: FilmProject) => scenes.reduce((sum, scene) => {
    const names = sceneNames(from, activeSceneNode(from, scriptId, scene.id), scene, from.nodes[scriptId]);
    return sum + scene.elements.reduce((inScene, el) => inScene + (el.kind !== 'action' ? 0
      : findAssetMentions(el.description, Object.values(from.assets ?? {}), names.line(el.id)).filter((mention) => mention.assetId === assetId).length), 0);
  }, 0);
  const has = (from: FilmProject, nodeId: string) => resolveNodeAssets(from, nodeId).some(({ asset }) => asset.id === assetId);
  const signature = (from: FilmProject, nodeId: string) => castSignature(resolveNodeAssets(from, nodeId));
  return {
    links: count(after) - count(project),
    scenes: flow.scenes.flatMap(({ index, sceneNode }) =>
      (sceneNode && !has(project, sceneNode.id) && has(after, sceneNode.id) ? [index + 1] : [])),
    shots: flow.scenes.flatMap((scene) => scene.shots).filter(({ shotNode }) => {
      const approved = shotNode?.keyframes?.approval?.castSignature;
      return shotNode && approved !== undefined && approved === signature(project, shotNode.id) && approved !== signature(after, shotNode.id);
    }).length,
  };
}

export function effectText(name: string, { scenes, shots }: LinkEffect): string {
  const list = scenes.length > 1 ? `scenes ${scenes.slice(0, -1).join(', ')} and ${scenes.at(-1)}` : `scene ${scenes[0]}`;
  return [
    scenes.length > 0 && `Adds ${name} to ${list}.`,
    shots > 0 && `${shots} approved ${shots === 1 ? 'shot' : 'shots'} will ask for a look before a take is made.`,
  ].filter(Boolean).join(' ');
}
```

- [x] **Step 4: Create `NameCheck.tsx`**

`client/src/components/cast/NameCheck.tsx`:

```tsx
import { useMemo, useState } from 'react';
import type { NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
import type { NameChoice } from '../../../../server/src/domain/nameChoices';
import { toast } from '../../services/toastService';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { resolveAssetVariant } from '../../../../server/src/domain/assets';
import { AssetFace } from './AssetFace';
import { useCastLinks } from './castLinks';
import { castFor } from './castModel';
import type { NamePlace, NameSteps } from './hoverCards';
import { choiceFor, effectText, linkEffect, undoOf } from './nameChecks';

/** Asks what words in the script mean, and says what the answer changes before it is given. */
export function NameCheck({ suggestion, place, steps, onDone }: { suggestion: NameSuggestion; place: NamePlace; steps?: NameSteps; onDone: () => void }) {
  const links = useCastLinks();
  const [picked, setPicked] = useState(suggestion.assetIds.length > 1 ? undefined : suggestion.assetIds[0]);
  const shared = suggestion.reason === 'shared';
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const asset = picked ? links?.project.assets?.[picked] : undefined;
  const looks = useMemo(
    () => new Map(links ? castFor(links.project, links.flow, { kind: 'scene', sceneIndex: place.sceneIndex }).map((entry) => [entry.asset.id, entry.variant]) : []),
    [links, place.sceneIndex],
  );
  const { effect, inLine } = useMemo(() => {
    if (!links || !asset) return {};
    const does = (span: 'scene' | 'line') => linkEffect(links.project, links.flow, { ...choiceFor(suggestion, asset.id, place, span), assetId: asset.id }, place.scriptId, links.scriptScenes());
    return { effect: does('scene'), inLine: shared ? does('line') : undefined };
  }, [links, asset, suggestion, place, shared]);
  if (!links) return null;
  const { project } = links;
  const said = `“${suggestion.words}”`;
  const guess = picked === suggestion.assetIds[0];
  const says = (of: typeof effect) => (asset && of && (of.refused ?? effectText(asset.name, of))) || 'No scene or shot changes.';

  const answer = async (choice: NameChoice, done: string) => {
    const undo = undoOf(project, choice);
    setSaving(true);
    setProblem('');
    const result = await links.chooseName(choice);
    setSaving(false);
    if (!result.ok) return setProblem(result.message);
    toast.success(done, undefined, 6000, {
      label: 'Undo',
      onClick: async () => {
        const back = await links.chooseName(undo);
        if (!back.ok) toast.error(back.message);
      },
    });
    onDone();
    steps?.answered();
  };
  const link = (span?: 'line') => asset && void answer(
    choiceFor(suggestion, asset.id, place, span),
    `${said} now means ${asset.name}${shared ? (span ? ' in this line' : ` in scene ${place.sceneIndex + 1}`) : ''}`,
  );
  const row = (id: string) => {
    const found = project.assets?.[id];
    return found && (
      <>
        <AssetFace project={project} asset={found} variant={looks.get(id)} className={shared ? 'size-10 text-sm' : 'size-7 text-xs'} />
        <span className="min-w-0 truncate">{[found.name, shared && (looks.get(id) ?? resolveAssetVariant(found)).label, found.tags?.[0] ?? found.coreDescription?.slice(0, 32)].filter(Boolean).join(' · ')}</span>
      </>
    );
  };

  return (
    <div role="group" aria-label={`Check ${said}`}>
      <p className="font-semibold">
        {shared ? `Which ${suggestion.words}?` : !asset ? `Who or what is ${said}?` : guess ? `Is ${said} ${asset.name}?` : `Link ${said} to ${asset.name}?`}
      </p>
      {asset && !shared ? (
        <div className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
          <AssetFace project={project} asset={asset} className="size-10 text-sm" />
          <span>{says(effect)}</span>
        </div>
      ) : (
        <ul className="mt-2 grid gap-1">
          {suggestion.assetIds.map((id) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={picked === id}
                onClick={() => setPicked(id)}
                className="flex w-full items-center gap-2 rounded-md p-1 text-left hover:bg-hover aria-pressed:bg-hover aria-pressed:ring-1 aria-pressed:ring-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
              >
                {row(id)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {shared && asset && <p className="mt-2 text-xs text-text-secondary">{says(effect)}{says(inLine) !== says(effect) && ` Only this line: ${says(inLine)}`}</p>}
      {problem && <p role="alert" className="mt-2 text-xs text-danger">{problem}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {asset && !effect?.refused && (
          <Button size="sm" variant="secondary" loading={saving} onClick={() => link()}>
            {shared ? 'In this scene' : effect!.links > 1 ? `Link all ${effect!.links}` : 'Link'}
          </Button>
        )}
        {shared && asset && !inLine?.refused && <Button size="sm" variant="quiet" disabled={saving} onClick={() => link('line')}>Only this line</Button>}
        {/* Words someone else has cannot be an alias, so a shared name offers only those who have it. */}
        {!shared && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="quiet" disabled={saving}>Someone else</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[60vh] max-w-72 overflow-y-auto">
            {Object.values(project.assets ?? {})
              .filter(({ id }) => id !== picked)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ id }) => <DropdownMenuItem key={id} onSelect={() => setPicked(id)}>{row(id)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
        <Button
          size="sm"
          variant="quiet"
          disabled={saving}
          onClick={() => void answer({ kind: 'ignore', words: suggestion.words }, `${said} is not a name`)}
        >
          Not a name
        </Button>
      </div>
      {steps && steps.of > 1 && (
        <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2 text-xs text-text-secondary">
          <span>{steps.at + 1} of {steps.of}</span>
          <Button size="sm" variant="quiet" disabled={saving} onClick={steps.next}>Next</Button>
        </div>
      )}
    </div>
  );
}
```

- [x] **Step 5: Let the hover card ask**

`client/src/components/cast/hoverCards.ts`:

```diff
@@ -0,0 +1 @@
+import type { NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
@@ -3,5 +4,7 @@ import { createContext, useContext, type KeyboardEvent, type PointerEvent } from
-/** What a card is about, and the name, face or picture it opens at. */
-export interface HoverTarget {
-  at: Element;
-  assetId: string;
-  sceneIndex?: number;
+/** Going through all names to check, one after another. */
+export interface NameSteps {
+  at: number;
+  of: number;
+  next: () => void;
+  /** This one is saved: the next opens once the script no longer asks about it. */
+  answered: () => void;
@@ -9,0 +13,10 @@ export interface HoverTarget {
+/** The line some words are in. Its Script and ids are stable; the index is only where it stands now. */
+export interface NamePlace { scriptId: string; sceneId: string; elementId: string; sceneIndex: number }
+
+/** What a card is about, and the name, face or picture it opens at. */
+export type HoverTarget = { at: Element; sceneIndex?: number } & (
+  | { assetId: string; check?: undefined }
+  /** Words that may mean something, to ask about. */
+  | { check: NameSuggestion; place: NamePlace; steps?: NameSteps }
+);
+
@@ -12 +25 @@ export interface HoverCards {
-  over(target: HoverTarget): void;
+  over(target: HoverTarget, now?: boolean): void;
```

`client/src/components/cast/AssetHoverCard.tsx`:

```diff
@@ -12,0 +13 @@ import { HoverCardsProvider, type HoverCards, type HoverTarget } from './hoverCa
+import { NameCheck } from './NameCheck';
@@ -37 +38 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
-      over: (next) => {
+      over: (next, now) => {
@@ -41 +42 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
-        later(() => { if (next.at.isConnected) setTarget(next); }, shown.current ? CLOSE_AFTER : OPEN_AFTER);
+        later(() => { if (next.at.isConnected) setTarget(next); }, now ? 0 : shown.current ? CLOSE_AFTER : OPEN_AFTER);
@@ -64,0 +66 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
+              key={target.check ? `${target.place.elementId}/${target.check.start}` : target.assetId}
@@ -71,0 +74,2 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
+                // The next one is open already.
+                if (shown.current) return;
@@ -80 +84,3 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
-              <AssetCard key={target.assetId} {...target} onDone={cards.close} />
+              {target.check
+                ? <NameCheck suggestion={target.check} place={target.place} steps={target.steps} onDone={cards.close} />
+                : <AssetCard assetId={target.assetId} sceneIndex={target.sceneIndex} onDone={cards.close} />}
@@ -89 +95 @@ export function HoverCardProvider({ children }: { children: ReactNode }) {
-function AssetCard({ assetId, sceneIndex, onDone }: HoverTarget & { onDone: () => void }) {
+function AssetCard({ assetId, sceneIndex, onDone }: { assetId: string; sceneIndex?: number; onDone: () => void }) {
```


- [x] **Step 6: Draw the underlines**

`client/src/components/cast/castLinks.tsx`:

```diff
@@ -2,0 +3 @@ import { findAssetMentions, type AssetMention, type NameMeaning } from '../../..
+import { suggestNames, type NameIndex } from '../../../../server/src/domain/nameSuggestions';
@@ -3,0 +5 @@ import { sceneNames } from '../../../../server/src/domain/sceneNames';
+import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
@@ -7,0 +10 @@ import { AssetFace } from './AssetFace';
+import type { CastActions } from './castApi';
@@ -9 +12 @@ import { castFor } from './castModel';
-import { useAssetHover, useHoverCards } from './hoverCards';
+import { useAssetHover, useHoverCards, type HoverTarget, type NamePlace } from './hoverCards';
@@ -20,0 +24,5 @@ export interface CastLinks {
+  /** Everything the script's names are matched with. */
+  names: NameIndex;
+  /** The script as it is written now, saved or not. */
+  scriptScenes: () => readonly ScreenplayScene[];
+  chooseName: CastActions['chooseName'];
@@ -34 +42 @@ const mentionsIn = (text: string, project: FilmProject, meaning?: NameMeaning):
-function split(text: string, mentions: AssetMention[], draw: (mention: AssetMention, words: string) => ReactNode): ReactNode[] {
+function split<T extends { start: number; end: number }>(text: string, mentions: T[], draw: (mention: T, words: string) => ReactNode): ReactNode[] {
@@ -82 +90 @@ export function NameLink({ assetId, sceneIndex, children }: { assetId?: string;
- * An ordinary textarea with dotted lines under the names in it. The lines belong to a copy of the text behind it,
+ * An ordinary textarea with dotted lines under the names in it, and wavy ones under words that may be a name. The lines belong to a copy of the text behind it,
@@ -89,0 +98 @@ export function MentionTextarea({
+  place,
@@ -94 +103 @@ export function MentionTextarea({
-}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; meaning?: NameMeaning; ref?: React.Ref<HTMLTextAreaElement> }) {
+}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; meaning?: NameMeaning; place?: NamePlace; ref?: React.Ref<HTMLTextAreaElement> }) {
@@ -100,2 +109,7 @@ export function MentionTextarea({
-  const under = (box: HTMLTextAreaElement) =>
-    project && mentionsIn(box.value, project, meaning).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end);
+  const index = place && links?.names;
+  const checks = useMemo(() => (index ? suggestNames(shown, index, meaning) : []), [shown, index, meaning]);
+  const marks = useMemo(() => [...mentions, ...checks].sort((a, b) => a.start - b.start), [mentions, checks]);
+
+  const atCaret = (box: HTMLTextAreaElement) => ({ start, end }: { start: number; end: number }) =>
+    box.selectionStart >= start && box.selectionStart <= end;
+  const under = (box: HTMLTextAreaElement) => project && mentionsIn(box.value, project, meaning).find(atCaret(box));
@@ -105,4 +119,10 @@ export function MentionTextarea({
-  const names = () => [...(copy.current?.querySelectorAll<HTMLElement>('[data-name-at]') ?? [])];
-  const targetOf = (name: HTMLElement) => {
-    const mention = mentions.find(({ start }) => start === Number(name.dataset.nameAt));
-    return mention && { at: name, assetId: mention.assetId, sceneIndex };
+  const spans = () => [...(copy.current?.querySelectorAll<HTMLElement>('[data-name-at]') ?? [])];
+  const targetOf = (name: HTMLElement): HoverTarget | undefined => {
+    const mark = marks.find(({ start }) => start === Number(name.dataset.nameAt));
+    if (!mark) return undefined;
+    return 'assetId' in mark ? { at: name, assetId: mark.assetId, sceneIndex } : place && { at: name, check: mark, place, sceneIndex };
+  };
+  const targetAtCaret = (box: HTMLTextAreaElement) => {
+    const mark = marks.find(atCaret(box));
+    const name = mark && spans().find((entry) => Number(entry.dataset.nameAt) === mark.start);
+    return name && targetOf(name);
@@ -114 +134 @@ export function MentionTextarea({
-      : names().find((entry) => [...entry.getClientRects()].some((box) =>
+      : spans().find((entry) => [...entry.getClientRects()].some((box) =>
@@ -125 +145 @@ export function MentionTextarea({
-      {mentions.length > 0 && (
+      {marks.length > 0 && (
@@ -131,2 +151,8 @@ export function MentionTextarea({
-          {split(shown, mentions, ({ start }, words) => (
-            <span key={start} data-name-at={start} className="underline decoration-text-muted decoration-dotted underline-offset-4">{words}</span>
+          {split(shown, marks, (mark, words) => (
+            <span
+              key={mark.start}
+              data-name-at={mark.start}
+              className={cn('underline underline-offset-4', 'assetId' in mark ? 'decoration-text-muted decoration-dotted' : 'decoration-sky-600 decoration-wavy')}
+            >
+              {words}
+            </span>
@@ -153,3 +179 @@ export function MentionTextarea({
-            const start = under(event.currentTarget)?.start;
-            const name = names().find((entry) => Number(entry.dataset.nameAt) === start);
-            const target = name && targetOf(name);
+            const target = targetAtCaret(event.currentTarget);
@@ -165 +189,7 @@ export function MentionTextarea({
-          if (!event.metaKey && !event.ctrlKey) return;
+          if (!event.metaKey && !event.ctrlKey) {
+            // Touch has no hover, so a press on the words asks too. The caret stays where it was put.
+            const box = event.currentTarget;
+            const target = box.selectionStart === box.selectionEnd ? targetAtCaret(box) : undefined;
+            if (target?.check) cards.over(target, true);
+            return;
+          }
```


- [x] **Step 7: Wire the script, the workspace and the list of what is not a name**

`client/src/components/writing/ScriptEditor.tsx`:

```diff
@@ -40 +40 @@ import {
-import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
+import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import type { NamePlace } from '../cast/hoverCards'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
@@ -71,0 +72,2 @@ export interface ScriptTools {
+  /** The draft as it is written now. */
+  scenes: () => readonly ScreenplayScene[];
@@ -855,0 +858,2 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  const placeOf = (sceneIndex: number, elementId: string): NamePlace | undefined =>
+    scriptNode && { scriptId: scriptNode.id, sceneId: scenes[sceneIndex].id, elementId, sceneIndex };
@@ -873 +877 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-  const tools = useRef<ScriptTools>({ setPlace });
+  const tools = useRef({ setPlace });
@@ -876 +880,4 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-    onRegisterTools?.({ setPlace: (...args) => tools.current.setPlace(...args) });
+    onRegisterTools?.({
+      setPlace: (...args) => tools.current.setPlace(...args),
+      scenes: () => scenesRef.current,
+    });
@@ -878 +885 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-  }, [onRegisterTools]);
+  }, [onRegisterTools, scenesRef]);
@@ -1303,0 +1311 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+                              place={placeOf(sceneIndex, el.id)}
```

`client/src/components/writing/WritingWorkspace.tsx`:

```diff
@@ -68,0 +69,2 @@ import { CastPanel, castPanelSpace, useCastView } from '../cast/CastPanel';
+import type { NamedAsset } from '../../../../server/src/domain/assetMentions';
+import { nameIndex } from '../../../../server/src/domain/nameSuggestions';
@@ -1510,0 +1513,9 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+  // Most saves leave the names alone, and the index remembers every line it has read.
+  const nameKeys = JSON.stringify([
+    Object.values(project.assets ?? {}).map(({ id, name, category, aliases }) => ({ id, name, category, aliases })),
+    project.ignoredNames,
+  ]);
+  const names = useMemo(() => {
+    const [assets, ignored] = JSON.parse(nameKeys) as [NamedAsset[], string[] | null];
+    return nameIndex(assets, ignored ?? []);
+  }, [nameKeys]);
@@ -1524,0 +1536,3 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+      names,
+      scriptScenes: () => scriptTools.current?.scenes() ?? [],
+      chooseName: castActions.chooseName,
@@ -1527 +1541 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
-  }, [project, flowModel, setCastView]);
+  }, [project, flowModel, setCastView, names, castActions.chooseName]);
```

`client/src/components/cast/CastFinder.tsx`:

```diff
@@ -84,0 +85,4 @@ export function CastFinder({
+  const askAgain = async (words: string) => {
+    const result = await actions.chooseName({ kind: 'ask', words });
+    if (!result.ok) setMessage({ text: result.message, bad: true });
+  };
@@ -301,0 +306,11 @@ export function CastFinder({
+      {Boolean(project.ignoredNames?.length) && !pick && (
+        <div role="group" aria-label="Not names" className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto border-t border-subtle px-4 py-2 text-xs text-text-secondary">
+          <span>Not names:</span>
+          {project.ignoredNames!.map((words) => (
+            <Button key={words} variant="quiet" size="sm" disabled={actions.busy} aria-label={`Ask about ${words} again`} title="Ask again" onClick={() => void askAgain(words)}>
+              {words}<X aria-hidden="true" />
+            </Button>
+          ))}
+        </div>
+      )}
+
```


- [x] **Step 8: Check**

```bash
rtk npm run check && rtk npm run lint
rtk npx playwright test e2e/asset-links.spec.ts e2e/cast-panel.spec.ts
```

By hand: type quickly in a long script; answer while a line cannot be saved yet, and the question says "Finish the change in the script first."

- [x] **Step 9: Commit** `Offer links for words that may be a name`

---

### Task 9: Names to check, beside the Script title

**Files:** Modify `client/src/components/writing/ScriptEditor.tsx`, `client/src/components/writing/WritingWorkspace.tsx`; Test `e2e/asset-links.spec.ts`

**Interfaces:** Consumes `nameGroups`, `NameSteps`, `StepNotice`. Produces `ScriptTools.checkNames()` and `onNamesToCheck(count)`.

The same words count once, a shared name once in each scene. After an answer, the next question opens when the script no longer asks about the last one.

- [ ] **Step 1: Add the test**

In `e2e/asset-links.spec.ts`:

```ts
test('The script counts the names to check and goes through them', async ({ page, request, project }) => {
  const { load, kitten, harbour, hoverCard } = await film(page, request, project);
  await page.getByRole('button', { name: '2 names to check' }).click();
  await expect(hoverCard).toContainText('Is “The kitten” The Tiny Kitten?');
  await hoverCard.getByRole('button', { name: 'Next' }).click();
  await expect(hoverCard).toContainText('Is “Harbuor” Harbour?');
  await expect(hoverCard).toContainText('2 of 2');
  await hoverCard.getByRole('button', { name: 'Next' }).click();
  await hoverCard.getByRole('button', { name: 'Link all 2' }).click();
  await expect(hoverCard).toContainText('Is “Harbuor” Harbour?');
  await hoverCard.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(page.getByRole('button', { name: /names? to check$/ })).toHaveCount(0);
  const { assets } = await load();
  expect([assets[kitten.id].aliases, assets[harbour.id].aliases]).toEqual([['The kitten'], ['Harbuor']]);
});
```

- [ ] **Step 2: Run it; it fails** on the missing notice

```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "counts the names"
```

- [ ] **Step 3: Implement**

`client/src/components/writing/ScriptEditor.tsx`:

```diff
@@ -14 +14 @@ import type { ScriptDraftNoticeSummary } from '../project/WorkspaceHeader';
-import React, { Suspense, lazy, useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
+import React, { Suspense, lazy, useDeferredValue, useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
@@ -31,0 +32 @@ import { formatSlugline } from '../../../../server/src/domain/assetReferences';
+import { suggestNames } from '../../../../server/src/domain/nameSuggestions';
@@ -40 +41 @@ import {
-import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import type { NamePlace } from '../cast/hoverCards'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
+import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces, useCastLinks } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useHoverCards, type NamePlace } from '../cast/hoverCards'; import { nameGroups } from '../cast/nameChecks'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
@@ -73,0 +75,2 @@ export interface ScriptTools {
+  /** Goes to the first name to check and asks about it. */
+  checkNames: () => void;
@@ -89,0 +93,2 @@ interface ScriptEditorProps {
+  /** How many questions there are about names. */
+  onNamesToCheck?: (count: number) => void;
@@ -133,0 +139 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  onNamesToCheck,
@@ -877,2 +883,44 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-  const tools = useRef({ setPlace });
-  tools.current = { setPlace };
+  const castLinks = useCastLinks();
+  const cards = useHoverCards();
+  const nameList = castLinks?.names;
+  const settled = useDeferredValue(scenes);
+  const groups = useMemo(() => (nameList ? nameGroups(settled, nameList, namesOf) : []), [settled, nameList, namesOf]);
+  useEffect(() => {
+    onNamesToCheck?.(groups.length);
+    return () => onNamesToCheck?.(0);
+  }, [groups.length, onNamesToCheck]);
+  const answered = useRef<{ key: string; at: number } | null>(null);
+  const checkName = (at: number) => {
+    const group = groups[at];
+    const box = group && elementRefs.current[group.at.elementId];
+    if (!group || !(box instanceof HTMLTextAreaElement)) return;
+    onSelectSceneIndex(group.at.sceneIndex);
+    box.scrollIntoView({ block: 'center' });
+    const word = box.parentElement?.querySelector(`[data-name-at="${group.at.start}"]`);
+    const scene = settled[group.at.sceneIndex];
+    const place = placeOf(group.at.sceneIndex, group.at.elementId);
+    const check = nameList && suggestNames(box.value, nameList, namesOf(scene).line(group.at.elementId)).find(({ start }) => start === group.at.start);
+    if (!word || !check || !place) return;
+    box.setSelectionRange(check.start, check.start);
+    cards.open({
+      at: word,
+      check,
+      place,
+      sceneIndex: group.at.sceneIndex,
+      steps: {
+        at,
+        of: groups.length,
+        next: () => tools.current.checkName((at + 1) % groups.length),
+        answered: () => { answered.current = { key: group.key, at }; },
+      },
+    }, box);
+  };
+  const tools = useRef({ setPlace, checkName });
+  tools.current = { setPlace, checkName };
+  // The script asks about one fewer once an answer is saved: what was next now stands in its place.
+  useEffect(() => {
+    const last = answered.current;
+    if (!last || groups.some(({ key }) => key === last.key)) return;
+    answered.current = null;
+    if (groups.length) requestAnimationFrame(() => tools.current.checkName(last.at % groups.length));
+  }, [groups]);
@@ -882,0 +931 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+      checkNames: () => tools.current.checkName(0),
```

`client/src/components/writing/WritingWorkspace.tsx`:

```diff
@@ -138,0 +139 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+  const [namesToCheck, setNamesToCheck] = useState(0);
@@ -1577,0 +1579,7 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+      {namesToCheck > 0 && (
+        <StepNotice
+          muted
+          label={namesToCheck === 1 ? '1 name to check' : `${namesToCheck} names to check`}
+          onOpen={() => scriptTools.current?.checkNames()}
+        />
+      )}
@@ -1825,0 +1834 @@ export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
+                    onNamesToCheck={setNamesToCheck}
```


- [ ] **Step 4: Check**

```bash
rtk npm run check && rtk npm run lint
rtk npx playwright test e2e/asset-links.spec.ts e2e/writing-workspace.spec.ts
```

- [ ] **Step 5: Commit** `Count the names to check and go through them`

---

### Task 10: A likely asset for new speakers and headings

**Files:** Modify `client/src/components/writing/ScriptEditor.tsx`; Test `e2e/asset-links.spec.ts`

**Interfaces:** Consumes `likelyAsset`, `assetConfirmationKey`.

The notice was only sent again when the **number** of its actions changed; it now compares their labels.

- [ ] **Step 1: Add the test**

In `e2e/asset-links.spec.ts`:

```ts
test('A new speaker is first offered as someone who is already there', async ({ page, request, project }) => {
  const { load, kitten, scenes } = await film(page, request, project);
  await page.locator('#speaker-d1').fill('KITTEN');
  await page.locator('#dialogue-d1').click();
  await page.locator('[data-script-draft-status] button').first().click();
  await page.getByRole('button', { name: 'Use The Tiny Kitten for KITTEN' }).click();
  await expect.poll(async () => (await scenes())[0].elements[2].speakerId).toBe(kitten.id);
  expect(Object.values((await load()).assets).filter((asset: any) => /kitten/i.test(asset.name))).toHaveLength(1);
});
```

- [ ] **Step 2: Run it; it fails** on the missing choice

```bash
rtk npx playwright test e2e/asset-links.spec.ts -g "already there"
```

- [ ] **Step 3: Implement**

`client/src/components/writing/ScriptEditor.tsx`:

```diff
@@ -32 +32 @@ import { formatSlugline } from '../../../../server/src/domain/assetReferences';
-import { suggestNames } from '../../../../server/src/domain/nameSuggestions';
+import { likelyAsset, suggestNames } from '../../../../server/src/domain/nameSuggestions';
@@ -48,0 +49 @@ import {
+  assetConfirmationKey,
@@ -255,0 +257,8 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  /** New names that are probably someone or somewhere the project already has. */
+  const likely = useMemo(
+    () => unconfirmedAssets.flatMap((pending) => {
+      const asset = likelyAsset(pending.name, Object.values(project.assets ?? {}).filter(({ category }) => category === pending.category));
+      return asset ? [{ pending, asset }] : [];
+    }),
+    [unconfirmedAssets, project.assets],
+  );
@@ -612,0 +622,15 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+  /** Links every line or heading with a new name to an asset. Saving then writes the asset's own name there. */
+  const linkExisting = (key: string) => {
+    const found = likely.find(({ pending }) => pending.key === key);
+    if (!found) return;
+    const { pending, asset } = found;
+    const same = (name: string) => assetConfirmationKey(pending.category, name) === key;
+    setScenes((prev) => prev.map((sc) => (pending.category === 'environment'
+      ? !project.assets?.[sc.locationId] && same(parseSluglineParts(sc.slugline).locationName) ? { ...sc, locationId: asset.id } : sc
+      : {
+          ...sc,
+          elements: sc.elements.map((el) =>
+            (el.kind === 'dialogue' && !project.assets?.[el.speakerId] && same(el.speaker) ? { ...el, speakerId: asset.id } : el)),
+        })));
+  };
+
@@ -1038,0 +1063 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+    linkExisting: (_key: string) => {},
@@ -1049,0 +1075 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
+    linkExisting,
@@ -1094 +1120,8 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-                    ? [{ label: 'Create & save', primary: true, onClick: () => alertHandlersRef.current.confirmAssetsAndSave() }]
+                    ? [
+                        ...likely.map(({ pending, asset }) => ({
+                          label: `Use ${asset.name} for ${pending.name}`,
+                          primary: true,
+                          onClick: () => alertHandlersRef.current.linkExisting(pending.key),
+                        })),
+                        { label: 'Create & save', primary: likely.length === 0, onClick: () => alertHandlersRef.current.confirmAssetsAndSave() },
+                      ]
@@ -1116 +1149 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-  const alertActionsCount = showRecoveryOrLocalAlert?.actions.length ?? 0;
+  const alertActions = showRecoveryOrLocalAlert?.actions.map(({ label }) => label).join('|') ?? '';
@@ -1143 +1176 @@ export const ScriptEditor: React.FC<ScriptEditorProps> = ({
-  }, [inlineDraftBadge.label, inlineDraftBadge.tone, stillWriting, alertCount, alertStatusKey, alertDetail, alertActionsCount, onDraftNoticeChange]);
+  }, [inlineDraftBadge.label, inlineDraftBadge.tone, stillWriting, alertCount, alertStatusKey, alertDetail, alertActions, onDraftNoticeChange]);
```


- [ ] **Step 4: Check everything once**

```bash
rtk npm run check && rtk npm run lint && rtk npm test
rtk npx playwright test e2e/asset-links.spec.ts e2e/cast-panel.spec.ts e2e/cast-and-places.spec.ts e2e/places.spec.ts e2e/writing-workspace.spec.ts
```

The full e2e suite runs once, before the merge to main.

- [ ] **Step 5: Add to `AGENTS.md`,** after the "Outline and tools of Linear" note

```markdown
**Hover cards** (`hoverCards.ts`, `AssetHoverCard.tsx`): one card for the page. Spread `useAssetHover` on a button; do not add a `title` or a second popover. Words in a script line are found through `data-name-at` in the drawn copy, because the textarea lies over it.

**Two assets may share a name.** Read script text with `findAssetMentions(text, assets, sceneNames(...).line(elementId))`; without the last argument a shared name links to nobody. The user's answers are on the Script node (`nameAnswers`), keyed by scene and element id. Code that copies scenes under new ids must copy them too.

**Room on a scene card** is decided in `cardFit.ts` only. The draw loop sets `data-picture`; React does not know which picture shows.
```

- [ ] **Step 6: Commit** `Offer someone who is already there for a new speaker`
