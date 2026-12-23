# Cast and Places in Linear Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cast, places and props are reachable at every step of Linear from a column on the edge, grouped by tags, and linked wherever they are named.

**Architecture:** Server domain first: names are matched in one module, a scene's cast is derived from its script inside `resolveNodeAssets`, and one atomic route changes cast across scenes and shots. The client drops its own resolver and imports the server's domain functions (as `RoomPlan.tsx` already does). The UI is one column plus one panel host that shows the card, the full list or the editor.

**Tech Stack:** TypeScript, Fastify, zod, Vitest, React, Tailwind, Playwright.

**Design:** `docs/superpowers/specs/2026-12-23-cast-and-places-design.md`

## Global Constraints

- No migration or compatibility code; projects are throwaway.
- `server/src/domain/*` files used by the client must not import `node:*` modules.
- Asset routes check `revision` and answer 409 on a mismatch. Before any cast write from Linear, call `flushBeforeSwitch()`; if it returns false, do not send.
- Never store derived cast. Never write a variant id the user did not choose.
- UI copy: "Also called", "Tags", "People / Places / Props", "Use this look", "Edit everything". Sentence case. 34px controls, 12px minimum text.
- `subjectAssetIds`: absent means everyone, a list (also `[]`) means exactly those people and props plus the shot's place. It never holds a place.
- A 409 that needs an answer from the user carries a `needsDecision` array; anything else locks the project as a conflict.
- Every task ends with the app working and `npm run check` and `npm run lint` clean.
- Every face is a `<button>` with the asset's name as its label. Panels close on Escape and return focus.
- agy implements, Claude specs and verifies, Codex reviews. Follow the agy, e2e and restart notes in `AGENTS.md`.

## Before starting

The branch has about 100 uncommitted files, including `WritingWorkspace.tsx`, `ScriptEditor.tsx`, `FilmStage.tsx`, `FilmStrip.tsx`, `AssetLibraryDrawer.tsx` and `AssetStudioModal.tsx`, all changed by this plan. Their owner commits them first. Then record a clean baseline of `npm run check`, `npm run lint` and `npm test`.

## Files

| File | Responsibility |
|---|---|
| `server/src/domain/assetMentions.ts` (new) | Find and replace asset names in text |
| `server/src/domain/castChanges.ts` (new) | Add, remove and set looks in scenes and shots |
| `server/src/domain/assets.ts` | Schema; who is in a scene and in a shot |
| `client/src/components/canvas/hud/shotList/mergePlans.ts` (new) | Merge server changes into an open shot draft |
| `server/src/domain/assetReferences.ts` | Name lookup by alias, uses, rename |
| `server/src/routes/assetRoutes.ts` | `aliases`, cast route, rename, delete; folders removed |
| `client/src/components/cast/castModel.ts` (new) | Pure view data: column, usage, search, look rows |
| `client/src/components/cast/castApi.ts`, `useCastActions.ts` (new) | Request types; one queue that flushes, sends and reports |
| `client/src/components/cast/AssetFace.tsx` (new) | Picture or initials |
| `client/src/components/cast/CastColumn.tsx` (new) | The 76px column |
| `client/src/components/cast/CastPanel.tsx` (new) | Panel host: card, list or editor |
| `client/src/components/cast/CastCard.tsx`, `CastFinder.tsx`, `CastEditor.tsx` (new) | The three panels |
| `client/src/components/cast/useAssetGeneration.ts` (new) | Follow a picture job, taken out of `AssetStudioModal` |
| `client/src/components/cast/MentionText.tsx` (new) | Underlay for editable lines, buttons for read-only ones |
| Deleted at the end | `AssetLibraryDrawer.tsx`, `resolveClientAssets.ts` |

---

### Task 1: Other names, tags and one name matcher

**Files:**
- Create: `server/src/domain/assetMentions.ts`, `server/test/domain/assetMentions.test.ts`
- Modify: `server/src/domain/assets.ts` (`projectAssetSchema`, `BuildProjectAssetInput`, `buildProjectAsset`), `server/src/domain/assetReferences.ts` (`resolveAssetByName`), `server/src/routes/assetRoutes.ts` (create, patch, `draft-identity`)
- Test: `server/test/domain/assetReferences.test.ts` (its `tags:` fixtures become `aliases:`), `server/test/routes/assetRoutes.test.ts`

**Interfaces:**
- Produces: `ProjectAsset.aliases?: string[]`; `findAssetMentions(text: string, assets: readonly NamedAsset[]): AssetMention[]`; `renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string): string`; `nameConflict(assets: Record<string, ProjectAsset>, candidate: NamedAsset): { alias: string; name: string } | undefined`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { findAssetMentions, nameConflict, renameInText, type NamedAsset } from '../../src/domain/assetMentions.js';

const asset = (id: string, name: string, category: NamedAsset['category'] = 'character', aliases?: string[]): NamedAsset =>
  ({ id, name, category, aliases });
const ids = (text: string, assets: NamedAsset[]) => findAssetMentions(text, assets).map((m) => m.assetId);

describe('findAssetMentions', () => {
  it('matches whole words and gives their place in the text', () => {
    expect(findAssetMentions('Then Mara runs.', [asset('a', 'Mara')])).toEqual([{ start: 5, end: 9, assetId: 'a', name: 'Mara' }]);
    expect(ids('Marathon. Tamara.', [asset('a', 'Mara')])).toEqual([]);
  });
  it('needs a capital for a one-word character, not for a prop', () => {
    expect(ids('She will wait.', [asset('w', 'Will')])).toEqual([]);
    expect(ids('She will wait.', [asset('w', 'Bill', 'character', ['will'])])).toEqual([]);
    expect(ids('WILL waits.', [asset('w', 'Will')])).toEqual(['w']);
    expect(ids('3PO waits.', [asset('p', '3PO')])).toEqual(['p']);
    expect(ids('She lifts the lantern.', [asset('l', 'Lantern', 'prop')])).toEqual(['l']);
  });
  it('matches aliases of several words in any case', () => {
    expect(ids('the girl turns.', [asset('a', 'Mara', 'character', ['The girl'])])).toEqual(['a']);
  });
  it('prefers the longest name and never overlaps', () => {
    expect(ids('In the lamp room.', [asset('l', 'Lamp', 'prop'), asset('r', 'Lamp room', 'environment')])).toEqual(['r']);
  });
  it('links nothing for a name two assets share', () => {
    expect(ids('Mara runs.', [asset('a', 'Mara'), asset('b', 'Mara')])).toEqual([]);
  });
  it('handles regex characters and letters outside ASCII', () => {
    expect(ids('Zoë (Z.) waits.', [asset('z', 'Zoë')])).toEqual(['z']);
    expect(ids('Mr. K+ waits.', [asset('k', 'Mr. K+')])).toEqual(['k']);
  });
});

describe('renameInText', () => {
  const mara = asset('a', 'Mara', 'character', ['The girl']);
  it('keeps capitals, other words and aliases', () => {
    expect(renameInText('Mara and MARA, not Tamara or the girl.', [mara], 'a', 'Nell')).toBe('Nell and NELL, not Tamara or the girl.');
  });
  it('leaves another asset whose name contains it', () => {
    expect(renameInText('Mara meets Mara Vale.', [mara, asset('v', 'Mara Vale')], 'a', 'Nell')).toBe('Nell meets Mara Vale.');
  });
  it('changes nothing when two assets share the name', () => {
    expect(renameInText('Mara runs.', [mara, asset('b', 'Mara')], 'a', 'Nell')).toBe('Mara runs.');
  });
  it('inserts the new name literally', () => {
    expect(renameInText('Mara', [mara], 'a', '$& Co')).toBe('$& Co');
  });
});

describe('nameConflict', () => {
  const all = { a: asset('a', 'Mara', 'character', ['The girl']), t: asset('t', 'Tom') };
  it('refuses an alias that is taken, and a name that is an alias', () => {
    expect(nameConflict(all, asset('t', 'Tom', 'character', ['mara']))).toEqual({ alias: 'mara', name: 'Mara' });
    expect(nameConflict(all, asset('t', 'The Girl'))).toEqual({ alias: 'The Girl', name: 'Mara' });
  });
  it('allows two assets with the same name, and other kinds', () => {
    expect(nameConflict(all, asset('t', 'Mara'))).toBeUndefined();
    expect(nameConflict(all, asset('p', 'Boat', 'prop', ['Mara']))).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it.** `npx vitest run server/test/domain/assetMentions.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
import type { AssetCategory, ProjectAsset } from './assets.js';

export type NamedAsset = Pick<ProjectAsset, 'id' | 'name' | 'category' | 'aliases'>;
/** `name` is the name or alias that matched, as stored on the asset. */
export interface AssetMention { start: number; end: number; assetId: string; name: string }

const key = (value: string) => value.trim().toLowerCase();
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = (name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'giu');

/** "Will" is a person, "will" is a verb: one-word character names count only when capitalised. */
function countsAsName(found: string, name: string, category: AssetCategory): boolean {
  if (category !== 'character' || /\s/.test(name.trim())) return true;
  const first = found[0];
  return first.toLowerCase() === first.toUpperCase() || first !== first.toLowerCase();
}

/** Where text names an asset. The longest name wins; a name two assets share links to neither. */
export function findAssetMentions(text: string, assets: readonly NamedAsset[]): AssetMention[] {
  if (!text.trim()) return [];
  const owners = new Map<string, { name: string; asset: NamedAsset; shared: boolean }>();
  for (const asset of assets) {
    for (const name of [asset.name, ...(asset.aliases ?? [])]) {
      const id = key(name);
      if (!id) continue;
      const owner = owners.get(id);
      if (!owner) owners.set(id, { name: name.trim(), asset, shared: false });
      else if (owner.asset.id !== asset.id) owner.shared = true;
    }
  }
  const lower = text.toLowerCase();
  const mentions: AssetMention[] = [];
  const taken: Array<{ start: number; end: number }> = [];
  for (const [id, { name, asset, shared }] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
    if (!lower.includes(id)) continue;
    for (const match of text.matchAll(wholeWord(name))) {
      const start = match.index;
      const end = start + match[0].length;
      if (!countsAsName(match[0], name, asset.category)) continue;
      if (taken.some((range) => start < range.end && end > range.start)) continue;
      taken.push({ start, end });
      if (!shared) mentions.push({ start, end, assetId: asset.id, name });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

/** Changes an asset's own name in text. Aliases, and names that belong to other assets, stay. */
export function renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string): string {
  const from = assets.find((asset) => asset.id === assetId)?.name.trim();
  let result = text;
  for (const { start, end } of findAssetMentions(text, assets)
    .filter((mention) => mention.assetId === assetId && mention.name === from).reverse()) {
    const found = text.slice(start, end);
    const upper = found === found.toUpperCase() && found !== found.toLowerCase() && found.length > 1;
    result = result.slice(0, start) + (upper ? to.toUpperCase() : to) + result.slice(end);
  }
  return result;
}

/** Two assets of a kind may share a name (the user is asked which), but an alias must point to one asset. */
export function nameConflict(
  assets: Record<string, NamedAsset>, candidate: NamedAsset,
): { alias: string; name: string } | undefined {
  for (const other of Object.values(assets)) {
    if (other.id === candidate.id || other.category !== candidate.category) continue;
    const alias = (candidate.aliases ?? []).find((name) => [other.name, ...(other.aliases ?? [])].some((taken) => key(taken) === key(name)))
      ?? ((other.aliases ?? []).some((taken) => key(taken) === key(candidate.name)) ? candidate.name : undefined);
    if (alias) return { alias, name: other.name };
  }
  return undefined;
}
```

- [ ] **Step 4: Schema and lookup.** In `assets.ts` add beside `tags`:

```ts
  /** Other names the script uses for this asset. The only list used to match text. */
  aliases: z.array(z.string().trim().min(1).max(80)).optional(),
  /** The user's own groups. Never used to match text. */
  tags: z.array(z.string().trim().min(1).max(60)).optional(),
```

Add `aliases?: string[]` to `BuildProjectAssetInput` and copy it in `buildProjectAsset` as `tags` is. In `resolveAssetByName` read `asset.aliases?.some((alias) => alias.trim().toLowerCase() === clean)`.

- [ ] **Step 5: Routes.** Accept `aliases: z.array(z.string().trim().min(1).max(80)).optional()` in the create and patch bodies and use the schema's `tags` limits. Before saving in create, patch and duplicate, drop repeats (ignoring case) from both lists; a duplicate starts without aliases. If `nameConflict` finds one, answer 400 with `"${alias}" already means ${name}.`. In `draft-identity`, remove `tags` from the prompt, the result type and anything that saves it: only the user makes tags.

- [ ] **Step 6: Route tests.** In `assetRoutes.test.ts`: a tag "keeper" does not make a speaker "KEEPER" resolve to that asset, an alias does; an alias that is another character's name is refused with 400; repeats are dropped.

- [ ] **Step 7: Verify.** `npx vitest run server/test/domain server/test/routes/assetRoutes.test.ts`, then `npm run check`. Expected: PASS.

- [ ] **Step 8: Commit.** `Match asset names by "Also called" and keep tags for grouping`

---

### Task 2: Who is in a scene, and who is in a shot

One change because the two rules are read by the same function. Every generation path then agrees.

**Files:**
- Modify: `server/src/domain/assets.ts` (`resolveNodeAssets`, `findScriptSceneForSceneNode`; delete `linkMatchingSceneAssets`), `server/src/domain/storyboard.ts`, `server/src/services/scriptSceneSync.ts`, `server/src/services/ownScene.ts`, `server/src/index.ts` (drop the `stagingUpdated` block near 2850), `server/src/services/storyboardContext.ts`, `storyboardFramePrompt.ts`, `rehearsalContext.ts`, `server/src/routes/storyboardRoutes.ts`, `server/src/skills/storyboard/shotListPlanner.ts`
- Modify: `client/src/components/canvas/hud/shotList/useShotListDraft.ts` (`normalizePlanPayload`), `ShotPlanEditor.tsx`, `ShotListStrip.tsx`, `ShotFloatingHud.tsx`, `client/src/components/writing/room/RoomPlan.tsx`
- Replace, then delete: `client/src/utils/resolveClientAssets.ts` and its exported type `ClientResolvedAsset` (users: `StoryFloatingHud`, `useShotListController`, `ShotPlanEditor`, `AssetLibraryDrawer`, `AssetPills`, `NodeAssetsTab`, `AssetStudioModal`, `RoomPlan`, `assetStudioSync.test.ts`)
- Test: rewrite `server/test/sceneAssetLinking.test.ts`; add `server/test/domain/shotCast.test.ts`; amend `server/test/services/storyboardFramePrompt.test.ts`

**Interfaces:**
- Consumes: `findAssetMentions`
- Produces, all in `assets.ts`:
  - `scriptSceneAssetIds(project: AssetProjectLike, scene: AssetNodeLike): string[]`
  - `shotPlaceId(project: AssetProjectLike, scene: AssetNodeLike | undefined, plan: Pick<ShotPlan, 'locationId'>): string | undefined`
  - `shotCast(project: AssetProjectLike, scene: AssetNodeLike, plan: Pick<ShotPlan, 'locationId' | 'subjectAssetIds'>, entries?: ResolvedAssetEntry[]): ResolvedAssetEntry[]` (`entries` defaults to the scene's)
  - `planCast(project: AssetProjectLike, scene: AssetNodeLike, plan: ShotPlan, previs?: AssetNodeLike): ResolvedAssetEntry[]`
  - `toggledSubjects(current: string[] | undefined, assetId: string, present: boolean, everyone: string[]): string[] | undefined`
  - `resolveNodeAssetsWithMuted(project: AssetProjectLike, nodeId: string): { active: ResolvedAssetEntry[]; muted: ResolvedAssetEntry[] }`

**The stored rule:** `subjectAssetIds` absent means everyone. A list, *including `[]`*, means exactly those people and props. It never holds a place: the shot's place is always present. The first entry stays the lead.

- [ ] **Step 1: Scene tests** (extend `makeAsset` with a second, real variant):
  - a speaker added after the Scene node exists is resolved, and `assetBindings` is still undefined;
  - a name in an action line counts; the same name only in dialogue does not;
  - an excluded speaker stays out;
  - a Story binding fixed to the second variant keeps it when the script also names the asset; a Scene binding wins over it;
  - deleting the line removes the person; resolving twice around a change to the same project object gives the new answer;
  - two scripts whose scenes share an id: the scene reads its own parent script.

- [ ] **Step 2: Shot tests**, each asserted on the scene's shot, its linked Shot and its take:
  - absent: everyone; `['a_mara']`: Mara and the place; `[]`: only the place;
  - a shot elsewhere has its own place, not the scene's;
  - moving a `[]` shot to another place and back still means only the place;
  - an asset bound on the linked Shot is added even when the list leaves it out, one excluded there is gone, and both give the same `planCast` for sketches, final frames, readiness, generation and usage;
  - a plan found only through the Shot's `metadata.planId` behaves the same;
  - a place-only over-the-shoulder shot whose action names Mara has no lead;
  - `toggledSubjects(undefined, 'tom', false, ['mara', 'tom'])` is `['mara']`; removing Mara too gives `[]`; `toggledSubjects(['tom'], 'mara', true, ['mara', 'tom'])` is `['tom', 'mara']`, not absent, so Tom stays the lead.

- [ ] **Step 3: Run.** `npx vitest run server/test/sceneAssetLinking.test.ts server/test/domain/shotCast.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement**

```ts
/** Assets the script puts in a scene. Dialogue is left out: people talk about those who are absent. */
export function scriptSceneAssetIds(project: AssetProjectLike, scene: AssetNodeLike): string[] {
  const source = findScriptSceneForSceneNode(project, scene);
  const elements = source?.elements ?? [];
  const text = [
    ...elements.filter((el) => el.kind === 'action').map((el) => el.description),
    ...(scene.artifacts?.environment?.practicals ?? []),
    scene.artifacts?.continuity?.enteringState,
    scene.artifacts?.continuity?.exitingState,
  ].filter(Boolean).join('\n');
  const named = findAssetMentions(text, Object.values(project.assets ?? {})).map((mention) => mention.assetId);
  return [...new Set([source?.locationId, ...elements.map((el) => el.speakerId), ...named])]
    .filter((id): id is string => !!id && !!project.assets?.[id]);
}

/** Absent subjects mean everyone. The shot's place is always in it. */
export function shotCast(
  project: AssetProjectLike, scene: AssetNodeLike,
  plan: Pick<ShotPlan, 'locationId' | 'subjectAssetIds'>,
  entries: ResolvedAssetEntry[] = resolveNodeAssets(project, scene.id),
): ResolvedAssetEntry[] {
  const here = assetsAtPlace(project, scene.id, entries, plan.locationId);
  if (!plan.subjectAssetIds) return here;
  const place = shotPlaceId(project, scene, plan);
  const byId = new Map(here.map((entry) => [entry.asset.id, entry]));
  return [...plan.subjectAssetIds.filter((id) => id !== place), place]
    .flatMap((id) => (id && byId.get(id)) || []);
}

export function toggledSubjects(
  current: string[] | undefined, assetId: string, present: boolean, everyone: string[],
): string[] | undefined {
  const base = current ?? everyone;
  if (present) return !current || current.includes(assetId) ? current : [...current, assetId];
  return base.filter((id) => id !== assetId);
}
```

"Everyone" is chosen by its own control, which clears the field; a full list is never turned into an absent one, because its order names the lead. `everyone` never contains places.

In `resolveNodeAssets`: for a `scene`, add `scriptSceneAssetIds` after the Story and Script layers and before the Scene's own bindings, skipping assets already resolved (a look fixed higher up stays) or excluded. For a `shot` whose scene has a plan linked to it, replace the `assetsAtPlace` call with `shotCast(project, scene, plan, inheritedEntries)`; the Shot's own exclusions and bindings still apply after it. Find the plan with `resolvePlan` (`shotPlan.ts`), which also handles `metadata.planId`. `findScriptSceneForSceneNode` searches other scripts only when the scene has no parent script.

- [ ] **Step 5: One answer per shot.** `planCast` is the only function other code asks. Precedence, lowest first: Scene, Previs, the plan's list and place, the linked Shot's own exclusions and bindings.

```ts
export function planCast(project: AssetProjectLike, scene: AssetNodeLike, plan: ShotPlan, previs?: AssetNodeLike): ResolvedAssetEntry[] {
  const linked = project.nodes[plan.linkedShotId ?? ''];
  const shot = linked?.stage === 'shot' ? linked : Object.values(project.nodes).find((node) => {
    if (node.stage !== 'shot') return false;
    const found = resolvePlan(project.nodes, node.id);
    return found?.scene.id === scene.id && found.plan.id === plan.id;
  });
  if (shot) return resolveNodeAssets(project, shot.id);
  return shotCast(project, scene, plan, resolveNodeAssets(project, previs?.id ?? scene.id));
}
```

Delete `resolveStoryboardSubjectAssets` and use `planCast` at its three calls. In `resolveRehearsalContext`, delete the loop that adds Previs-only entries back after narrowing. In `storyboardFramePrompt.ts` the reference pool is always the shot's cast; order people first (in list order when there is one), then the place, then props, so ordering no longer depends on how a scene was linked. Raise the `max(50)` on `subjectAssetIds` to 500 in `storyboard.ts` and `storyboardRoutes.ts`.

- [ ] **Step 6: Fix every other reader and writer of `subjectAssetIds`.** `grep -rn subjectAssetIds server/src client/src`. First add `normalizeShotSubjects(project, plans)` beside `normalizeShotPlaces` in `server/src/services/shotPlace.ts`: it drops repeats and answers 400 for an unknown asset, an environment or more than 500 entries. Call it wherever `normalizeShotPlaces` is called, on planner output (dropping bad ids instead of failing) and on the result of cast changes. Changing an asset's kind to a place removes it from every list, leaving `[]` if it was the only one. In `cutContinuity.ts` infer a lead from the action only when the list is absent. In particular: `normalizePlanPayload` keeps `[]`; `ShotPlanEditor` and `RoomPlan` use `toggledSubjects` plus an "Everyone in the scene" control; `ShotFloatingHud` and `ShotListStrip` list `planCast`; the planner keeps an existing list, and for a new shot accepts proposed ids that are in the scene and not places; `null` in the storyboard snapshot still means everyone.

- [ ] **Step 7: Scenes that lose their script.** `keepAsOrphanNodes`: by then the script scene is already gone from the project, so derive from `options.previousScenes` (give `scriptSceneAssetIds` an optional `source` scene), bind the result unless excluded, and save the place as a new optional `keptLocationId` on the node, which `sceneLocationId` falls back to. A `[]` shot in it still has its place. `ownScene`: record the scene's cast before the script is split, then bind it to both halves, except the old place on the new scene. Test both, and that sound cues still follow their lines.

- [ ] **Step 8: One resolver on the client.** Replace the imports. `muted` is what resolving without the node's `excludedAssetIds` adds.

- [ ] **Step 9: Existing assertions.** In `storyboardFramePrompt.test.ts` a narrowed shot now also sends its place, and the four-picture test must expect the new order. Change those by hand and add: narrowed shot at the limit with an explicit reference and an earlier frame competing.

- [ ] **Step 10: Speed.** Resolve every shot of a project with 60 scenes of 30 action lines, 80 assets with two aliases each and 300 shots. Expected: under 500 ms. If slower, index names once per top-level resolve call and pass the index down. Do not cache by project object: routes change it in place.

- [ ] **Step 11: Verify.** `npm test`, `npm run check`, `npm run lint`, `npm --workspace=client run build`, `npx playwright test e2e/shot-room.spec.ts e2e/scene-panel.spec.ts e2e/shoot-and-previs.spec.ts`.

- [ ] **Step 12: Commit.** `Derive who is in a scene from its script and in a shot from its plan`

---

### Task 3: Cast changes reach approved shots

Today an approved shot keeps generating with the people and looks saved in its rehearsal, while its stale check reads the live ones.

**Files:**
- Modify: `server/src/services/rehearsalContext.ts` (`resolveGenerationAssets`), `server/src/domain/shotBundleReadiness.ts` (`shotFingerprint`, `currentInputs`), `server/src/domain/storyboard.ts` (`shotPlanSignature`), `server/src/services/frameFreshness.ts`, `server/src/services/previsBatch.ts` (`previsPanelBasis`), `server/src/services/comfyWorkflows.ts`, `server/src/services/projectService.ts` (`persistProjectLocked`), `server/src/routes/assetRoutes.ts`
- Test: `server/test/services/castApproval.test.ts` (new); amend tests that expect the rehearsal's assets to win

**Interfaces:**
- Consumes: `planCast`, `resolveNodeAssets`
- Produces: `castSignature(entries: ResolvedAssetEntry[]): string` in `assets.ts`: sorted `assetId:variantId:contentHash`, with the media URL where there is no hash; `castSignature?: string` on the keyframe approval

Also modify `server/src/routes/shotKeyframeRoutes.ts` and the approval type and schema.

- [ ] **Step 1: Failing tests** on an approved shot, with and without a rehearsal:
  - changing a scene's look, adding a speaker, excluding someone, changing the default look, binding on the Shot, and replacing the picture inside the same look: generation and recorded snapshots use the new cast, and approval becomes `reconfirm` with "The cast or a look changed.";
  - the same for an imported frame and for an approval kept on purpose;
  - approving again, or keeping, clears it, and an unrelated save does not bring it back;
  - reversing the two people of an over-the-shoulder shot makes its frame stale;
  - a previs job that started before a speaker was added does not save its result;
  - a take generated with nobody and no place goes stale when someone is added;
  - a picture generated from a Scene is not stale after attaching it and saving something else, and is after its asset changes.

- [ ] **Step 2: Implement.** `resolveGenerationAssets` always describes the live cast; `sourceRehearsal.context.assets` stays as history and is not compared. Approving and keeping both store `castSignature`. `shotApprovalState` and `currentInputs` compare it through one shared function, before their `keptFor` shortcut. `previsPanelBasis` includes it. `shotPlanSignature` stops sorting `subjectAssetIds` and tells absent from `[]`. Comfy snapshots come from the live list, and an empty list is stored (`index.ts` near 2206 drops it today).

- [ ] **Step 3: What marks things stale.** Keep the explicit calls to `syncDownstreamAssetStaleness`; do not run it on every save. Add it after: creating and duplicating an asset, `updateNode` when a Script's scenes or a Scene's environment or continuity change, `syncScriptScenes`, and `ownScene`. In the function itself: a take without a `shotId` is compared with the cast of its parent, which generated it; a Shot whose approval is `approved` is not marked for raw frame freshness; a stale reason set by something else is not overwritten. Test each trigger, for a name that starts to match and one that becomes ambiguous.

- [ ] **Step 4: Verify.** `npm test`, `npm run check`, `npm run lint`, `npx playwright test e2e/shoot-and-previs.spec.ts e2e/comfy-generation.spec.ts`.

- [ ] **Step 5: Commit.** `Ask for approval again when a shot's cast changes`

---

### Task 4: Open drafts accept changes from elsewhere

Today a shot draft with no edits looks edited as soon as the server's plans change, and autosave writes the old values back.

**Files:**
- Create: `client/src/components/canvas/hud/shotList/mergePlans.ts`, `mergePlans.test.ts`
- Modify: `useShotListDraft.ts`, `client/src/components/writing/ScriptEditor.tsx`, `WritingWorkspace.tsx`

**Interfaces:**
- Produces: `mergePlans(base: ShotPlan[], local: ShotPlan[], incoming: ShotPlan[]): { plans: ShotPlan[]; conflicts: Array<{ planId: string; field: keyof ShotPlan | 'plan' | 'order' }> }`; `ScriptEditor` prop `onRegisterDraftState(read: () => 'saved' | 'saveable' | 'blocked'): void`

- [ ] **Step 1: `mergePlans` tests**: a field not edited locally takes the incoming value; an edited one stays; both sides changing a field to the same value is fine, to different values is a conflict; a plan deleted on the server is dropped if not edited here and a conflict if it was, and the reverse; new plans on either side are kept; order changed on one side is taken, on both is a conflict; `subjectAssetIds` is compared as a whole; absent and `[]` differ.
- [ ] **Step 2: Use it.** Keep the last server plans in a ref as `base`. On new server plans, merge, then set `base`. `isPlansDirty` compares with `base` while the merge is pending, so autosave cannot fire between the two. On a conflict keep the local text, stop autosave and use the existing `saveIssue` conflict notice, with "Use the saved version" and "Keep mine". Drop an unsaved sketch choice whose plan or take is gone.
- [ ] **Step 3: Script draft state.** `blocked` when a recovered draft is in conflict, or when there are unsaved edits and `canPersistToServer` is false (an unconfirmed new name, a pending scene removal, invalid text or a conflict). `flushBeforeSwitch` cannot see these because `useHudDraft` only registers saveable drafts.
- [ ] **Step 4: Verify.** Unit tests, `npm run check`, then in the browser with a shot room open: change that shot's cast with a direct API call and reload project data, wait 5 seconds, reload, and check the stored plan kept the change.
- [ ] **Step 5: Commit.** `Stop an open shot draft undoing changes made elsewhere`

---

### Task 5: Change cast across scenes and shots in one save

**Files:**
- Create: `server/src/domain/castChanges.ts`, `server/test/domain/castChanges.test.ts`
- Modify: `server/src/routes/assetRoutes.ts`, `server/test/routes/assetRoutes.test.ts`

**Interfaces:**
- Consumes: `resolveNodeAssets`, `shotPlaceId`, `toggledSubjects`
- Produces: `castChangeSchema`, `type CastChange`, `applyCastChanges(project: AssetProjectLike, changes: readonly CastChange[]): void`, `POST /api/projects/:id/cast` with `{ revision, changes }` (1 to 500) returning `{ success, project }`

- [ ] **Step 1: Types**

```ts
export const castChangeSchema = z.discriminatedUnion('kind', [
  /** `variantId`: a string fixes the look, null follows the default, absent leaves it. */
  z.object({ kind: z.literal('scene'), sceneNodeId: z.string().min(1), assetId: z.string().min(1),
    present: z.boolean(), variantId: z.string().min(1).nullable().optional() }).strict(),
  z.object({ kind: z.literal('shot'), sceneNodeId: z.string().min(1), planId: z.string().min(1),
    assetId: z.string().min(1), present: z.boolean() }).strict(),
]);
export type CastChange = z.infer<typeof castChangeSchema>;
```

- [ ] **Step 2: Failing tests**, one each:
  - adding to a scene clears the exclusion; it stores a binding only if the asset is still not in the scene;
  - a look stores `variantId`; `null` removes it, and the binding too if the asset is there without it;
  - removing drops the binding, excludes the asset and takes it out of that scene's shot lists, leaving `[]` where it was the only one;
  - adding Tom to shot 2 of a scene without him adds him to the scene and first writes out the list of every other "everyone" shot, so they do not gain him. Shot 2, if it was "everyone", stays so;
  - a scene's own place cannot be removed from it, and a place cannot be added to or removed from a shot (400, "Change where the shot happens instead.");
  - a speaker can be removed from the picture and keeps their lines and voice;
  - an unknown scene, plan, asset or variant gives 400 and changes nothing, even when an earlier change in the list was valid.

- [ ] **Step 3: Implement** on a `structuredClone` of the nodes that change, run `normalizeShotSubjects` on the resulting plans, and assign them back only after everything succeeded. Test that a scene whose written-out lists would pass 500 is refused unchanged. Only the version of a scene that was named changes, as with every other Linear edit.
- [ ] **Step 4: Route** as `asset-bindings`: resolve, compare `revision` (409), apply, save. Test success, 409 and 400.
- [ ] **Step 5: Verify.** Both test files, `npm run check`, `npm run lint`.
- [ ] **Step 6: Commit.** `Change cast in several scenes and shots with one save`

---

### Task 6: Renaming and deleting

**Files:**
- Modify: `server/src/domain/assetReferences.ts`, `server/src/services/scriptSceneSync.ts`, `server/src/routes/assetRoutes.ts`
- Test: `server/test/domain/assetReferences.test.ts`, `server/test/routes/assetRoutes.test.ts`, `client/src/services/api.test.ts` (create if absent)

**Interfaces:**
- Consumes: `findAssetMentions`, `renameInText`, `nameConflict`
- Produces: `assetNameUses(project, assetId): { lines: number; shots: number; dialogue: number }`; `renameAsset(project, assetId, name, { updateText: boolean }): { changedScriptSceneIds: string[] }`; `AssetReferenceUse.kind` gains `'subject' | 'reference'`; `blocksDeletion(use: AssetReferenceUse): boolean`; `markScriptScenesChanged(project, scriptId, scriptSceneIds)`

- [ ] **Step 1: Rename tests**
  - text on: "Mara" and "MARA" change in action lines, objectives, shot action and notes, practicals and entering and exiting state; "Tamara", dialogue and "Mara Vale" (another character) do not;
  - when two characters are called Mara, no text changes;
  - "Mara" becomes an alias when dialogue, or any text left unchanged, still says it; not when only speaker names or headings said it, since those are rewritten on save; not when another asset answers to it;
  - text off: text stays; the alias follows the same rule;
  - the new name leaves the asset's own aliases; taking a name that is another asset's alias gives 400;
  - voice settings are unchanged.
- [ ] **Step 2: Delete tests**
  - listed only in shots: 409 with `needsDecision: uses` and `canRemoveFromShots: true`; with `?removeFromShots=true` it succeeds;
  - afterwards no plan holds its id, and a plan whose reference came from it has lost `reference`, `referenceAssetId` and `referenceVariantId`; a reference typed by hand stays; the next prompt does not contain the deleted picture;
  - one shot with both uses counts as one shot;
  - a speaker, scene location or shot place: 409 with `canRemoveFromShots: false`, with or without the flag;
  - through `apiFetch`: after either 409 the next ordinary save is sent. `decisionRequired` in `client/src/services/api.ts` recognises a 409 only by a `needsDecision` array; without it the project locks as a conflict.
- [ ] **Step 3: Implement.** `assetNameUses` and `renameAsset` read spans from the same `findAssetMentions` call over all assets before the rename. `PATCH` gains `updateText: z.boolean().default(false)` and uses `renameAsset` when `name` changes. Move the `contentChanged` marking in `scriptSceneSync.ts` into `markScriptScenesChanged` and use it for `changedScriptSceneIds`. `resolveAssetStyleStoryNode` loses its own `inShotList` check, now covered by the uses.
- [ ] **Step 4: Verify.** `npm test`, `npm run check`, `npm run lint`.
- [ ] **Step 5: Commit.** `Carry a rename into the script and stop deletions leaving broken shots`

---

### Task 7: The column and its panel

**Files:**
- Create in `client/src/components/cast/`: `castModel.ts`, `castModel.test.ts`, `castApi.ts`, `useCastActions.ts`, `AssetFace.tsx`, `CastColumn.tsx`, `CastPanel.tsx`
- Modify: `WritingWorkspace.tsx`, `ShotRoom.tsx`, `FilmStage.tsx`, `FilmStrip.tsx`, `WritingPartnerPanel.tsx`, `client/src/components/project/WorkspaceHeader.tsx`

**Interfaces:**

```ts
// castModel.ts: pure, no React
export type CastScope = { kind: 'film' } | { kind: 'scene'; sceneIndex: number };
export type Missing = 'picture' | 'voice';
export interface CastEntry { asset: ProjectAsset; variant: AssetVariant; missing: Missing[]; shotCount: number }
export function castFor(project: FilmProject, flow: PipelineFlowModel, scope: CastScope): CastEntry[];
/** `inScene` is false for a place only some shots visit; such a place always has its default look. */
export interface AssetUse { sceneIndex: number; sceneNodeId: string; inScene: boolean; variantId: string; fixed: boolean; planIds: string[] }
export function assetUses(project: FilmProject, flow: PipelineFlowModel, assetId: string): AssetUse[];
/** Plan ids can repeat across scenes. */
export const planKey = (sceneNodeId: string, planId: string) => `${sceneNodeId}:${planId}`;

// castApi.ts: types shared by every cast write
export type AssetPatch = Partial<Pick<ProjectAsset, 'name' | 'category' | 'coreDescription' | 'negativeGuards' | 'aliases' | 'tags' | 'defaultVariantId'>> & { updateText?: boolean };
/** Everything else the asset routes accept, so voice, studio and uploads use the same queue. */
export type AssetSettings = Partial<Pick<ProjectAsset, 'voiceProfile' | 'voiceVariants' | 'defaultVoiceVariantId'>> & { variantPatch?: { id: string; label?: string; angle?: AssetAngle; promptDelta?: string; generation?: Partial<AssetVariantGeneration> } };
export interface GenerateLook { variantId: string; mode: 'generate' | 'refine'; instruction?: string; count?: number; outputTarget?: 'variant' | 'replace' }
export type CastResult<T = void> = { ok: true; value: T } | { ok: false; reason: 'busy' | 'unsaved' | 'conflict' | 'refused' | 'failed'; message: string };
export interface DeleteBlock { uses: AssetReferenceUse[]; canRemoveFromShots: boolean }

// useCastActions.ts
export interface CastActions {
  busy: boolean;
  change(changes: CastChange[]): Promise<CastResult>;
  patchAsset(assetId: string, patch: AssetPatch & AssetSettings): Promise<CastResult>;
  createAsset(input: { name: string; category: AssetCategory; bindToNodeId?: string }): Promise<CastResult<string>>;
  deleteAsset(assetId: string, removeFromShots: boolean): Promise<CastResult | { ok: false; reason: 'inUse'; block: DeleteBlock }>;
  generateLook(assetId: string, input: GenerateLook): Promise<CastResult<{ jobId: string }>>;
  importPicture(assetId: string, variantId: string, base64: string): Promise<CastResult>;
  /** Flushes, checks the script draft and returns the revision the counts belong to. */
  prepareRename(assetId: string): Promise<CastResult<{ revision: number; uses: ReturnType<typeof assetNameUses> }>>;
  rename(assetId: string, name: string, updateText: boolean, revision: number): Promise<CastResult>;
}

// CastPanel.tsx
export type CastView =
  | { kind: 'card' | 'editor' | 'studio'; assetId: string }
  | { kind: 'list'; pick?: { sceneNodeId: string; planId: string } }
  | null;
```

- [ ] **Step 1: Model tests, then code.** People, places, props; by first appearance in a scene, by shot count for the film. `shotCount` and `planIds` come from `planCast`. A place only one shot visits is in the film's list, with `inScene: false`. `voice` is missing only for characters who speak. An asset in no scene is in the film's list only if the Story or Script binds it.
- [ ] **Step 2: `useCastActions`.** All writes from the column, card, list and editor go through one queue: flush, read the latest project, send, `onUpdate`. `generateLook` adds the current revision and a new `requestId`, and sends `instruction` as `refinementInstruction` for `refine` or `additionalPrompt` for `generate`. A name or alias change also needs the script draft to be `saved` after the flush; if `blocked`, return `unsaved` with "Finish the change in the script first." The hook takes `{ getProject, onUpdate, flush, scriptDraftState }`; Nodes passes its own flush and a reader that looks for a kept script draft of this project (`resolveScriptDraftRecovery`), so it cannot rename under one. Test the queue with a delayed first request, and an editor save overlapping a started picture.
- [ ] **Step 3: Layout.** Wrap `main` and both of `ShotRoom`'s absolute sections in one `relative` container that is really narrower: `absolute inset-y-0 left-0` with `right: castWidth`. (`main` is `relative`, so giving it `right` would shift it, not narrow it.) `FilmStrip` stays outside and full width. The column is outside, `right-0 top-0`, ending 76px up while the strip shows. `castWidth` is 76 from 1024px, else 0, from a hook subscribed to `matchMedia(...).matches`. `WritingPartnerPanel` is `fixed`: add `castWidth` to its right offset, and while the cast panel is open move it left of that panel, or collapse it if fewer than 1280px remain.
- [ ] **Step 4: Scope.** The user's choice in the column heading; else the shot room's scene; else `scriptSceneIdx` while `activeSection` is `script`, or `scene` and not `inCut`; else the film. Moving to another scene or section clears the choice.
- [ ] **Step 5: Selection.** `selectedAssetId`; a second click or Escape clears it. `FilmStage` and `FilmStrip` take `dimmed: ReadonlySet<string>` of `planKey`s, shown at 25% opacity and still clickable.
- [ ] **Step 6: Keyboard.** The column is a `toolbar` (one tab stop, up and down arrows). The panel is a non-modal region labelled with its asset, not `role="dialog"`: focus moves in on open and returns to the face on close. It handles Escape first and calls `preventDefault`; `ShotRoom`'s listener already ignores handled events, so the room stays open.
- [ ] **Step 7: Header.** "Cast & Locations" becomes "Cast and places", shown when the column is hidden, and opens the list over the page. Until Tasks 8 to 10 land, `CastPanel` shows the existing `AssetPanel` for every view.
- [ ] **Step 8: Verify.** `npm run check`, `npm run lint`, `npm test`. In the browser at 1023, 1024, 1180 and 1440px, both themes, navigation open and closed, while resizing: nothing is covered or clipped, the stage lines up while scrolling through every step, the room opens and closes cleanly, and opening the panel does not move the page.
- [ ] **Step 9: Commit.** `Keep the cast on the edge of Linear at every step`

---

### Task 8: The card

**Files:**
- Create: `CastCard.tsx`, `useAssetGeneration.ts`
- Modify: `CastPanel.tsx` (show the card), `AssetStudioModal.tsx` (use the hook), `castModel.ts` and test

**Interfaces:**

```ts
export type LookSpan = 'scene' | 'onward' | 'film';
/** Skips scenes the asset is not in. A scene that only happens to show the look by default is still fixed. */
export function lookChanges(uses: AssetUse[], assetId: string, variantId: string, span: LookSpan, sceneIndex: number): CastChange[];
/** Follows one job; survives the card closing. */
export function useAssetGeneration(projectId: string, assetId: string, onProject: (p: FilmProject) => void): {
  running: boolean; error: string | null; createdVariantIds: string[];
  follow(jobId: string): void; cancel(): Promise<void>;
};
```

- [ ] **Step 1: `lookChanges` tests**: one scene; scene 3 on, skipping a scene 4 without the asset; the whole film; a scene showing the look by default yields a change, one already fixed to it does not; after fixing, changing the default look does not move the scene.
- [ ] **Step 2: Move the polling** out of `AssetStudioModal.tsx` into the hook, unchanged. The studio has no cancel today: use the existing generic job cancel route (`projectJobs.ts`).
- [ ] **Step 3: Card** as designed. With a picture, **Try** calls `generateLook` with `refine`; the new look is selected, not applied. A look without a picture has nothing to compare, so the button reads **Make picture**: it calls `generate`, which fills that look wherever it is used, and the card says so. If the provider cannot use a reference picture, show the server's message and "Image settings", which opens the `studio` view. With the whole film in scope the span is "in every scene" and there is no menu. "Remove from scene 3" reads "Not seen in scene 3" for someone who speaks there, since their lines stay.
- [ ] **Step 4: Typed text.** `CastPanel` keeps "What should change?" per asset, so opening another face, the list or the editor and coming back keeps it. Only the close button and a successful Try clear it.
- [ ] **Step 5: Verify.** Tests, `npm run check`, `npm run lint`; in the browser with the mock provider: try, close the card while it runs, reopen, apply from scene 3 on, reload; scenes 1 and 2 are unchanged.
- [ ] **Step 6: Commit.** `Change how someone looks from any step`

---

### Task 9: The full list, tags, and no folders

**Files:**
- Create: `CastFinder.tsx`, `TagInput.tsx`, `DeleteAssetDialog.tsx`
- Modify: `castModel.ts` and test, `CastPanel.tsx`, `AssetPanel.tsx`, `AssetStudioModal.tsx`, `server/src/domain/assets.ts`, `assetReferences.ts`, `server/src/routes/assetRoutes.ts`
- Delete: `AssetLibraryDrawer.tsx` with its `AssetSortMode` and the folder path state in `AssetPanel.tsx`; the `asset-folders/duplicate` route and its tests

**Interfaces:**

```ts
export type KindFilter = 'all' | 'people' | 'places' | 'props'; // props: prop and product
export interface CastQuery { text: string; kind: KindFilter; tags: string[]; sort: 'name' | 'used' }
export function searchCast(assets: ProjectAsset[], query: CastQuery, shotCount: (id: string) => number): ProjectAsset[];
export function allTags(assets: ProjectAsset[]): Array<{ tag: string; count: number }>; // ignores case
```

- [ ] **Step 1: Tests**: finds by alias and by tag; several tags mean any of them; kind and tag combine; name matches come before alias matches, then tags.
- [ ] **Step 2: `CastFinder`.** Several can be selected to tag, add to the scene or delete. Tagging several and deleting several send one request at a time through the queue and stop at the first failure, saying which are done. "Add all to scene 3" is one `change` call and says how many were new. Dragging (`application/x-shotgraph-asset`, `-assets`) works only in Nodes. With `pick`, choosing someone adds them to that shot.
- [ ] **Step 3: `TagInput`** adds on Enter or comma, suggests existing tags, keeps the first spelling of a tag, and removes with a button or Backspace on an empty field. Also used for "Also called", without suggestions.
- [ ] **Step 4: `DeleteAssetDialog`** lists uses as links. If any blocks: no delete button, and what to change first. If only shots use it: "Remove from 3 shots and delete".
- [ ] **Step 5: Remove folders.** Delete `folder` from the schema, `BuildProjectAssetInput`, every route body, `bindScreenplayAssets`, `resolveStoryCastProposals`, `applyStoryCastChoices` and the studio, and the two `folder:` expectations in `assetReferences.test.ts`. `grep -rnE "asset-folders|\.folder\b" server/src client/src` then finds only project-location code.
- [ ] **Step 6: Verify.** `npm test`, `npm run check`, `npm run lint`; in Nodes, drag one and several assets onto a Scene.
- [ ] **Step 7: Commit.** `Group assets with tags instead of folders`

---

### Task 10: The editor, with looks scene by scene

**Files:**
- Create: `CastEditor.tsx`, `LooksByScene.tsx`
- Modify: `castModel.ts` and test, `CastPanel.tsx`, `AssetPanel.tsx` (the same editor in Nodes), `AssetStudioModal.tsx` (pictures and generation only), `CharacterVoiceSection.tsx` (writes through the queue)

**Interfaces:**
- Consumes: `assetUses`, `lookChanges`, `CastActions`, `TagInput`, `DeleteAssetDialog`
- Produces: `lookRows(project, flow, assetId): Array<AssetUse & { title: string }>`; prop `onOpenShot?: (sceneIndex: number, planId: string) => void`

- [ ] **Step 1: `lookRows` tests**: only scenes with the asset; `fixed` is true only when the Scene itself sets a look; a place only shots visit shows "Follows the default look" and no menu.
- [ ] **Step 2: Saving.** Fields save on blur or Enter through `patchAsset`. A failed save keeps the text and shows why beside the field. Closing waits for a pending save and stays open if it fails. `useHudDraft` does not cover this form (see `AGENTS.md`).
- [ ] **Step 3: Rename.** A new name calls `prepareRename`, then opens a modal dialog with its counts and the design's option, on by default. Confirming sends that revision, not the latest. The dialog stays until the save ends, so nobody can type in the script while it is rewritten. A real 409 leaves the project in conflict, where every later write is refused: close the dialog, keep the typed name in the field and leave it to the existing "Project changed elsewhere" review. The user confirms again afterwards.
- [ ] **Step 4: `LooksByScene`.** A row per scene with the look's picture and a menu; choosing asks "Only scene 3" or "Scene 3 and later".
- [ ] **Step 5: "Used in"** opens the shot room in Linear. Nodes selects the Shot node instead, or the Scene when the shot has none.
- [ ] **Step 6: Verify.** `npm test`, `npm run check`, `npm run lint`; in the browser: rename both ways with the script open, rename while the script has an unconfirmed name (refused with the message), delete in all three cases, looks after a reload, and all of it from Nodes.
- [ ] **Step 7: Commit.** `Edit everything about someone in one place`

---

### Task 11: Links wherever someone is named

**Files:**
- Create: `MentionText.tsx`, `SceneFaces.tsx`
- Modify: `ScriptEditor.tsx`, `scriptDraftValidation.ts`, `WritingWorkspace.tsx` (near 1247), `client/src/components/canvas/hud/AssetCombobox.tsx`, `FilmStage.tsx`, `room/RoomPlan.tsx`, `server/src/domain/storyboard.ts` and `storyboardFramePrompt.ts` (share the picture limits)

- [ ] **Step 1: Typing another name.** The script has its own exact-name lookup, so typing "MISS PELL" would offer to create her. Replace `findAssetByName` in `scriptDraftValidation.ts` with one that uses `resolveAssetByName` (export it) and returns found, missing or ambiguous; use it for validation, creation, partner insertions and the combobox, which searches aliases instead of tags. Ambiguous shows "Several people are called Mara. Pick one." and never creates. Test: an alias as speaker and as location saves without adding an asset.
- [ ] **Step 2: `MentionUnderlay`** sits behind an action `<textarea>` in the same grid cell with the same font, padding and wrapping, `aria-hidden`, transparent text and a dotted underline on names. The textarea stays the only editable element. The caret's mention rings that face in the column (`select`, `keyup`, `click`). Ctrl/Cmd+click opens the card for the name at `selectionStart`. It reads the unsaved text through `useDeferredValue`.
- [ ] **Step 3: Speaker.** A 20px face button before a name that resolves, with `tabIndex={-1}`; the column does the same by keyboard.
- [ ] **Step 4: `SceneFaces`**: four faces, then "+2", which opens the list for that scene. Place it on the rail card, on the stage card and in the heading the script uses when there is no rail (`ScriptEditor.tsx` near 1098). The stage card's heading is itself a button, so the faces are its sibling, above it (`relative z-[1]`). Hidden on `data-thin` cards. `fitCard` counts the row.
- [ ] **Step 5: Read-only text.** `CardBeat` renders names and speakers as buttons.
- [ ] **Step 6: `RoomPlan`.** Faces with checks and "Everyone in the scene" replace the chips, editing the plan draft through `toggledSubjects`. The place is shown checked and fixed. "Add someone else" saves the draft, opens the list with `pick`, and uses the cast route, because it changes the scene and its other shots too. Show the limits line from the design.
- [ ] **Step 7: Verify.** Tests, `npm run check`, `npm run lint`, then in the browser: type fast in a long action line and check the underline stays under its words after wrapping and at 200% zoom; undo, Enter, Tab and arrows behave as before. `npx playwright test e2e/writing-workspace.spec.ts e2e/shot-room.spec.ts`.
- [ ] **Step 8: Commit.** `Link people, places and props wherever they are named`

---

### Task 12: End to end

**Files:**
- Create: `e2e/cast-and-places.spec.ts`
- Modify: `e2e/fixtures.ts`, `docs/flow-redesign.md` (assets section), `AGENTS.md` (only for real surprises)

- [ ] **Step 1: Fixtures.** The current helpers do not fit: `writeScriptScenes` appends scenes with one action, `createBoundAsset` makes only characters and replaces a node's bindings, and `createShotFromPanel` approves at once. Add `createAsset(request, api, { name, category, aliases?, tags?, looks? })`, which binds nothing and gives each look its own picture; `writeScene(request, api, scriptId, { locationId, elements })`; and `planShots(request, api, sceneNodeId, plans)`, which approves nothing.
- [ ] **Step 2: Specs.** Each checks the project on the server after waiting out the autosave:
  1. Write a new speaker into an existing scene: the face appears in the column and by the heading without a reload.
  2. Set a look from scene 2 on: after a reload scene 1 has the first look, scene 2 the second, and scene 2's shot prompt names the second.
  3. The same on an approved shot: it asks for approval again.
  4. Tag two people, filter, add both to a scene.
  5. An "Also called" name typed as a speaker links and creates nobody.
  6. Rename a character and a place with the script open: lines, speakers and heading follow, dialogue stays.
  7. With the shot room open, add Tom from outside the scene to shot 2 only: shots 1 and 3 do not gain him.
  8. Delete someone used only in a shot: it asks, then the shot is clean, and an edit made straight afterwards still saves.
  9. Another client saves while the rename dialog is open: nothing is rewritten, the conflict review appears, and renaming works after it.
  10. The same shot field is edited in the open room and by another client: autosave stops, the notice appears, and either choice is stored.
  11. At 1023px wide the header button opens the list.
  12. Escape closes the card, returns focus to the face and leaves the shot room open.
- [ ] **Step 3: Full checks.** `npm run check`, `npm run lint`, `npm test`, `node client/scripts/check-contrast.mjs`, then the full e2e run compared with `node scripts/e2e-diff.mjs`.
- [ ] **Step 4: Codex reviews** the whole change, read-only.
- [ ] **Step 5: Commit.** `Test cast and places from end to end`
