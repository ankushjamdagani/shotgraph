# Project Undo and Redo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Undo and Redo buttons in Linear's side tools take back the last whole action in the script, its links and the cast, without ever losing work that was saved since.

**Architecture:** The server records what each opted-in save changed, field by field, where every save is already written. Undo applies the inverse to the *newest* project in a normal locked mutation. If anything the step changed is no longer as the step left it, nothing is written and the answer says what is in the way. The client only names its tab, asks for the top step and shows it.

**Tech Stack:** TypeScript, Fastify, zod, Vitest, React 19, Playwright. No new dependency.

Spec: `docs/superpowers/specs/2026-12-24-living-script-design.md` section 6; Increment 3 of `docs/project-saving-history.md`. Written against commit `523ac14` (main); line numbers are from there, so find the quoted code if they moved. The code below was run in a copy of that commit: type checks pass and so do its unit tests. The e2e spec was only type-checked and linted, never run.

## Global Constraints

- Prefix shell commands with `rtk`. In commit steps `BY='Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>'`. Restart `verify-server` after a `server/src` change.
- Pre-release: remove old paths, add no compatibility code.
- Undo writes `project.json` and nothing else: no file, job, ledger, trace, export or cost entry is touched, and no provider is called.
- A refused undo leaves `project.json` byte for byte as it was.
- Tests use mock providers only. Run the named e2e specs; the full suite runs once, before merging.
- Buttons work by keyboard and in both themes. No dead buttons: the pair appears once there is something to undo or redo.

## Approaches compared

| | How | Evidence | Verdict |
| --- | --- | --- | --- |
| **A. Inverse of the changed fields, on the server** | Diff before/after of an opted-in save; undo checks and reverts those fields only | Every save passes `persistProjectLocked` (`projectService.ts:935`), which holds the old and the final project after the cut, titles and warnings have followed. So one place sees all side effects | **Chosen** |
| B. Restore the previous History snapshot | `restoreProjectHistory` with the last entry | It replaces the whole project (`projectHistoryActions.ts`), so another tab's or a job's later save would vanish, and it refuses while any media job runs. History has one entry per autosave, not per action | Rejected: loses work |
| C. Command stack in the browser | Keep inverse requests per action | The browser never sees which Scene and Previs nodes, clips and warnings `syncScriptScenes` and `populateFilmTimeline` made. Replaying creates new ids, so shots and clips would point at nothing | Rejected: cannot restore a deleted scene |

## Decisions

| Question | Answer |
| --- | --- |
| One step | One opted-in save. Two exceptions join the step on top: saves with the same `x-studio-step` id (new person + the line that names them), and typing in the same line, heading, objective or description with pauses up to 5 s, for up to 60 s. A new line and the typing in it are one step. Deleting, moving and changing a line's type stand alone. Nothing joins after an undo |
| Work saved meanwhile | Kept. Undo runs on the newest project inside its write lock; lists merge by `id`, word lists by word |
| Conflict | Each changed field must equal what the step left, and each item the step added must be unchanged. Otherwise 409: `Can’t undo “…”: X was changed since. Nothing was changed.` The step stays on the stack |
| Also refused | A job still running for something that would go; an asset used elsewhere by now; a trimmed or hand-placed clip that would vanish; a script that is not the active one; a project that no longer validates |
| Yields silently | What the project writes by itself: stale warnings, scene titles, film-made clips and stand-in pictures. The save derives them again |
| Side effects | Undone with their cause, because they are in the same diff: Scene and Previs nodes, Shots, bindings, clips, `sceneEdits`, edges. Approvals are computed from their inputs (`shotApprovalState`), so they come back when the inputs do |
| Made since from words that go away | Kept and marked `Script changed: …`, as after any script edit |
| Never touched | Files, jobs, ledgers, traces, exports, costs, positions, `metadata`, voice takes on a line |
| Whose stack | One per project and browser tab (id in `sessionStorage`), in server memory. 200 steps or 20 MB, 50 stacks |
| Reload | Keeps it. A server restart or a restore from History clears it; History itself stays |
| Scope (owner, 2026-12-25) | One global undo for the whole film. Phases 1-5 are all part of it; text fields keep their own undo while typing in them |
| Undo and History | Two lists with the same names, not one. History: every saved state of the project, from anyone, on disk, never shortened; choosing one replaces the whole project. Undo: this tab's recent actions, each reverted alone. An undo or redo is itself saved, so History gains "Undid: …" or "Redid: …". Going back in History clears the undo steps; the way forward again is History |
| Script draft | Undo first flushes the page, then insists the script draft reads `saved`, and the page is inert until the answer is in. So the draft equals the stored text, `useSyncedDraft` follows the undone text and nothing is dirty to write back. A draft that cannot be saved yet stops the undo |
| Keys | Cmd/Ctrl+Z, with Shift for redo, Ctrl+Y. In a text field or CodeMirror they stay the browser's. Off in dialogs, menus, the shot room and the cut |
| Other undos in phase one | The cut keeps `useAssemblyHistory` and its own keys, so the pair is hidden in Edit. The layout undo in the History panel (auto-arrange only, no keys) stays. Phase 5 replaces both |
| Steps outside phase one | Not recorded, so the button skips them; its tooltip names the step it will take. The conflict check protects them |
| Deleted people and looks | Their pictures stay on disk. Today the routes trash them, which no undo or History restore could reverse. The gallery can still trash them |

**Labels.** `describeProjectChange` falls back to "Updated 3 nodes", which is no tooltip. No `historyLabel` today: node PATCH (all stages), node POST, project PATCH, node positions, graph deletion, `tree/branch`, `scenes/:sceneId/shots`, `reuse-take`, `use-in-video`, `shot-overrides`, `resolve-stale`, media import, `style/resolve`, and every route in `assetRoutes.ts`. Phase 1 names script saves and the asset and cast routes; each later phase names its own. A route another plan adds ("Not a name", "Link all") opts in by passing `asStep(req.headers, { label })` to its save.

## File map

| File | Role |
| --- | --- |
| `server/src/services/projectChanges.ts` (new) | Pure: diff, merge and revert |
| `server/src/services/projectUndo.ts` (new) | Stacks, grouping, refusals, the undo itself |
| `server/src/domain/editLabels.ts` (new) | Labels from before and after |
| `server/src/routes/undoRoutes.ts` (new) | `GET` and `POST /api/projects/:id/undo` |
| `client/src/services/editSession.ts` (new) | The tab's id |
| `client/src/components/project/undoKeys.ts`, `useProjectUndo.ts` (new) | Keys; running an undo |
| `e2e/project-undo.spec.ts` (new) | The whole flow |

---

# Phase 1: script, links and cast

### Task 1: Diff and revert

**Files:** Create `server/src/services/projectChanges.ts`, `server/test/services/projectChanges.test.ts`

**Interfaces:** Produces `diffProject(before, after, ignored?)`, `readPath`, `mergeOrder`, `revertChanges(target, commits, rules): { conflicts, skipped }`, types `ProjectChange`, `ValueChange`, `ChangePath`, `RevertRules`.

- [x] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { diffProject, mergeOrder, revertChanges, type RevertRules } from '../../src/services/projectChanges.js';

const strict: RevertRules = { yields: () => false, untouched: (change, current) => JSON.stringify(current) === JSON.stringify(change.after) };
const line = (id: string, text: string) => ({ id, text });
const doc = (...lines: ReturnType<typeof line>[]) => ({ scene: { lines } });
/** Undoes `before → after` in `now`. */
function undo(before: unknown, after: unknown, now: unknown = after) {
  const target = structuredClone(now);
  return { ...revertChanges(target, [diffProject(before, after)], strict), target };
}

describe('project changes', () => {
  it('returns to exactly what was there, with keys and items in their old places', () => {
    const before = { nodes: { a: { id: 'a' }, b: { id: 'b' }, c: { id: 'c' } }, list: [line('1', 'x'), line('2', 'y'), line('3', 'z')], tags: ['p', 'q'], gone: { deep: [1, 2] } };
    const after = { nodes: { a: { id: 'a', stale: true }, c: { id: 'c' } }, list: [line('3', 'z'), line('1', 'new')], tags: ['q', 'r'], extra: null };
    const { target, conflicts } = undo(before, after);
    expect(conflicts).toEqual([]);
    expect(JSON.stringify(target)).toBe(JSON.stringify(before));
  });

  it('keeps edits made elsewhere since', () => {
    const { target, conflicts } = undo(
      doc(line('1', 'old'), line('2', 'two')),
      doc(line('1', 'new'), line('2', 'two')),
      doc(line('0', 'theirs'), line('1', 'new'), line('2', 'their two')),
    );
    expect(conflicts).toEqual([]);
    expect(target).toEqual(doc(line('0', 'theirs'), line('1', 'old'), line('2', 'their two')));
  });

  it('puts a deleted item back beside its old neighbour when others were added since', () => {
    const { target } = undo(doc(line('1', 'a'), line('2', 'b')), doc(line('1', 'a')), doc(line('9', 'n'), line('1', 'a'), line('8', 'm')));
    expect((target as ReturnType<typeof doc>).scene.lines.map(({ id }) => id)).toEqual(['9', '1', '8', '2']);
  });

  it('refuses when the same field, or an item it would take away, changed since', () => {
    expect(undo(doc(line('1', 'old')), doc(line('1', 'new')), doc(line('1', 'theirs'))).conflicts).toHaveLength(1);
    expect(undo(doc(), doc(line('1', 'new')), doc(line('1', 'theirs'))).conflicts).toHaveLength(1);
    expect(undo(doc(line('1', 'old')), doc(line('1', 'new')), doc()).conflicts).toHaveLength(1);
  });

  it('undoes several saves of one step from the newest back', () => {
    const states = ['a', 'ab', 'abc'].map((text) => doc(line('1', text)));
    const target = structuredClone(states[2]);
    const commits = [diffProject(states[0], states[1]), diffProject(states[1], states[2])];
    expect(revertChanges(target, commits, strict).conflicts).toEqual([]);
    expect(target).toEqual(states[0]);
  });

  it('merges names added in two places and refuses a move that was moved again', () => {
    expect(mergeOrder(['kitten', 'cat'], [], ['kitten'])).toEqual(['cat']);
    expect(mergeOrder(['b', 'x', 'a'], ['a', 'b'], ['b', 'a'])).toEqual(['a', 'b', 'x']);
    expect(mergeOrder(['a', 'c', 'b'], ['a', 'b', 'c'], ['c', 'a', 'b'])).toBeUndefined();
  });
});
```

- [x] **Step 2: See it fail.** From `server/`: `rtk npx vitest run test/services/projectChanges.test.ts`. Expected: cannot find `projectChanges.js`.
- [x] **Step 3: Implement**

```ts
import { isDeepStrictEqual } from 'node:util';

/** A key of an object, or the `id` of an item in a list. */
export type PathStep = string | { id: string };
export type ChangePath = readonly PathStep[];
/** `before` and `after` are absent where there was nothing. An `order` change holds ids, or the words of a word list. */
export type ProjectChange =
  | { kind: 'value'; path: ChangePath; before?: unknown; after?: unknown; follows?: string }
  | { kind: 'order'; path: ChangePath; words?: true; before: string[]; after: string[] };
export type ValueChange = Extract<ProjectChange, { kind: 'value' }>;

type Json = Record<string, unknown>;
export const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const unique = (list: string[]) => (new Set(list).size === list.length ? list : undefined);
const idsOf = (list: unknown[]): string[] | undefined =>
  list.every((item) => isRecord(item) && typeof item.id === 'string') ? unique(list.map((item) => (item as { id: string }).id)) : undefined;
const wordsOf = (list: unknown[]): string[] | undefined =>
  list.every((item) => typeof item === 'string') ? unique(list as string[]) : undefined;

/** What differs between two saved projects, per field and per list item. Both must be plain JSON. */
export function diffProject(
  before: unknown, after: unknown, ignored: (path: ChangePath) => boolean = () => false,
  path: PathStep[] = [], out: ProjectChange[] = [],
): ProjectChange[] {
  if (before === after || ignored(path)) return out;
  if (isRecord(before) && isRecord(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const next = [...path, key];
      if (key in before && key in after) diffProject(before[key], after[key], ignored, next, out);
      else if (!ignored(next)) {
        const keys = Object.keys(key in before ? before : after);
        out.push({ kind: 'value', path: next, before: before[key], after: after[key], follows: keys[keys.indexOf(key) - 1] });
      }
    }
    return out;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const from = idsOf(before), to = idsOf(after);
    if (from && to) {
      const old = new Map(from.map((id, index) => [id, before[index]]));
      const now = new Map(to.map((id, index) => [id, after[index]]));
      for (const id of new Set([...from, ...to])) {
        const next = [...path, { id }];
        if (old.has(id) && now.has(id)) diffProject(old.get(id), now.get(id), ignored, next, out);
        else out.push({ kind: 'value', path: next, before: old.get(id), after: now.get(id) });
      }
      if (!isDeepStrictEqual(from, to)) out.push({ kind: 'order', path, before: from, after: to });
      return out;
    }
    const words = wordsOf(before), newWords = wordsOf(after);
    if (words && newWords) {
      if (!isDeepStrictEqual(words, newWords)) out.push({ kind: 'order', path, words: true, before: words, after: newWords });
      return out;
    }
  }
  if (!isDeepStrictEqual(before, after)) out.push({ kind: 'value', path, before, after });
  return out;
}

export function readPath(target: unknown, path: ChangePath): unknown {
  let value = target;
  for (const step of path) {
    if (typeof step === 'string') value = isRecord(value) ? value[step] : undefined;
    else value = Array.isArray(value) ? value.find((item) => isRecord(item) && item.id === step.id) : undefined;
  }
  return value;
}

/** Takes the step's own additions and moves out of a list and keeps what came later. Nothing when a later move is in the way. */
export function mergeOrder(current: string[], before: string[], after: string[]): string[] | undefined {
  const was = new Set(before), now = new Set(after), here = new Set(current);
  if (!isDeepStrictEqual(current.filter((id) => now.has(id)), after.filter((id) => here.has(id)))) return undefined;
  const result = before.filter((id) => here.has(id) || !now.has(id));
  current.forEach((id, index) => {
    if (was.has(id) || now.has(id)) return;
    const previous = current.slice(0, index).reverse().find((entry) => result.includes(entry));
    result.splice(previous === undefined ? 0 : result.indexOf(previous) + 1, 0, id);
  });
  return result;
}

function write(target: unknown, change: ValueChange): void {
  const parent = readPath(target, change.path.slice(0, -1));
  const last = change.path[change.path.length - 1];
  const value = structuredClone(change.before);
  if (typeof last !== 'string') {
    const list = parent as Json[];
    const at = list.findIndex((item) => item.id === last.id);
    if (value === undefined) list.splice(at, 1);
    else list.splice(at < 0 ? list.length : at, at < 0 ? 0 : 1, value as Json);
    return;
  }
  const record = parent as Json;
  if (value === undefined) { delete record[last]; return; }
  if (last in record) { record[last] = value; return; }
  // Back in its old place: the first of several variants is the original.
  const entries = Object.entries(record);
  const at = change.follows === undefined ? 0 : entries.findIndex(([key]) => key === change.follows) + 1 || entries.length;
  entries.splice(at, 0, [last, value]);
  for (const key of Object.keys(record)) delete record[key];
  for (const [key, entry] of entries) record[key] = entry;
}

export interface RevertRules {
  /** A later change to this one is kept without a word. Any other later change stops the whole step. */
  yields: (change: ProjectChange) => boolean;
  /** Whether something the step added is still as it was, so it may be taken away. */
  untouched: (change: ValueChange, current: unknown) => boolean;
}

/** Undoes the changes in `target`, newest first. `skipped` were left as they are. With `conflicts`, throw the target away. */
export function revertChanges(target: unknown, commits: readonly (readonly ProjectChange[])[], rules: RevertRules) {
  const conflicts: ProjectChange[] = [], skipped: ProjectChange[] = [];
  const refuse = (change: ProjectChange) => void (rules.yields(change) ? skipped : conflicts).push(change);
  for (const commit of [...commits].reverse()) {
    for (const change of commit) {
      if (change.kind !== 'value') continue;
      const current = readPath(target, change.path);
      if (change.before === undefined) {
        // Already gone: nothing left to take away.
        if (current === undefined) { skipped.push(change); continue; }
        if (rules.untouched(change, current)) write(target, change); else refuse(change);
      } else if (readPath(target, change.path.slice(0, -1)) !== undefined && isDeepStrictEqual(current, change.after)) write(target, change);
      else refuse(change);
    }
    for (const change of commit) {
      if (change.kind !== 'order') continue;
      const list = readPath(target, change.path);
      const names = Array.isArray(list) ? (change.words ? wordsOf(list) : idsOf(list)) : undefined;
      const merged = names && mergeOrder(names, change.before, change.after);
      if (!names || !merged) { refuse(change); continue; }
      const items = list as unknown[];
      const next = change.words ? merged : merged.flatMap((id) => (names.includes(id) ? [items[names.indexOf(id)]] : []));
      items.splice(0, items.length, ...next);
    }
  }
  return { conflicts, skipped };
}
```

- [x] **Step 4: See it pass.** Same command: 6 passed.
- [x] **Commit:** `git add server/src/services/projectChanges.ts server/test/services/projectChanges.test.ts && git commit -m "Diff and revert saved projects by field" -m "$BY"`

### Task 2: Labels

**Files:** Create `server/src/domain/editLabels.ts`, `server/test/domain/editLabels.test.ts`

**Interfaces:** Produces `describeScriptEdit(before, after): string`, `describeAssetEdit(before, after): { label, detail? }`, `describeCastChanges(project, changes): string`.

- [x] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { describeAssetEdit, describeCastChanges, describeScriptEdit } from '../../src/domain/editLabels.js';
import type { ScreenplayScene, ScriptBeat } from '../../src/domain/screenplay.js';

const act = (id: string, description = 'She waits.'): ScriptBeat => ({ id, kind: 'action', description });
const scene = (id: string, ...elements: ScriptBeat[]): ScreenplayScene =>
  ({ id, setting: 'INT', locationId: 'loc', timeOfDay: 'DAY', slugline: id.toUpperCase(), objective: '', elements });
const kitchen = scene('kitchen', act('1'), act('2')), hall = scene('hall', act('3'));

describe('edit labels', () => {
  it.each([
    ['Edited an action line in KITCHEN', [kitchen], [scene('kitchen', act('1', 'She runs.'), act('2'))]],
    ['Deleted an action line in KITCHEN', [kitchen], [scene('kitchen', act('1'))]],
    ['Moved a line in KITCHEN', [kitchen], [scene('kitchen', act('2'), act('1'))]],
    ['Edited the objective of KITCHEN', [kitchen], [{ ...kitchen, objective: 'Hide it' }]],
    ['Added HALL', [kitchen], [kitchen, hall]],
    ['Moved a scene', [kitchen, hall], [hall, kitchen]],
  ])('%s', (label, before, after) => expect(describeScriptEdit(before, after)).toBe(label));

  it('names people and links', () => {
    const maya = buildProjectAsset({ name: 'Maya', category: 'character' });
    expect(describeAssetEdit(maya, { ...maya, aliases: ['the kitten'] })).toEqual({ label: 'Linked “the kitten”', detail: 'Maya' });
    expect(describeAssetEdit(maya, { ...maya, name: 'Mia' })).toEqual({ label: 'Renamed Maya to Mia' });
    const project = { nodes: { s: { title: 'Kitchen' } }, assets: { [maya.id]: maya } };
    expect(describeCastChanges(project, [{ kind: 'scene', sceneNodeId: 's', assetId: maya.id, present: false }])).toBe('Removed Maya from Kitchen');
  });
});
```

- [x] **Step 2: See it fail.** `rtk npx vitest run test/domain/editLabels.test.ts`
- [x] **Step 3: Implement**

```ts
import type { ProjectAsset } from './assets.js';
import type { CastChange } from './castChanges.js';
import type { ScreenplayScene, ScriptBeat } from './screenplay.js';

const LINE: Record<ScriptBeat['kind'], string> = { action: 'an action line', dialogue: 'a dialogue line', silence: 'a silence', cue: 'a cue' };
/** Voice takes are the server's own and no edit. */
const text = (value: unknown) => JSON.stringify(value, (key, entry) => (key === 'voice' ? undefined : entry));

/** What happened to a list, as a verb and the items it happened to. */
function change<T extends { id: string }>(before: T[], after: T[]): { verb: string; items: T[] } {
  const old = new Map(before.map((item) => [item.id, item])), now = new Set(after.map((item) => item.id));
  const added = after.filter((item) => !old.has(item.id)), removed = before.filter((item) => !now.has(item.id));
  if (added.length && removed.length) return { verb: 'Rewrote', items: added };
  if (added.length) return { verb: 'Added', items: added };
  if (removed.length) return { verb: 'Deleted', items: removed };
  if (before.some((item, index) => item.id !== after[index].id)) return { verb: 'Moved', items: [] };
  return { verb: 'Edited', items: after.filter((item) => text(item) !== text(old.get(item.id))) };
}

/** Labels start with a verb: History shows them as they are, the tools as "Undo: added a cue in …". */
export function describeScriptEdit(before: ScreenplayScene[], after: ScreenplayScene[]): string {
  const { verb, items } = change(before, after);
  if (verb === 'Moved') return 'Moved a scene';
  if (items.length !== 1) return items.length ? `${verb} ${items.length} scenes` : 'Edited the script';
  const name = items[0].slugline || 'a scene';
  if (verb !== 'Edited') return `${verb} ${name}`;
  const was = before.find((scene) => scene.id === items[0].id)!;
  const lines = change(was.elements, items[0].elements);
  if (lines.verb === 'Moved') return `Moved a line in ${name}`;
  if (!lines.items.length) return was.objective === items[0].objective ? `Changed the heading of ${name}` : `Edited the objective of ${name}`;
  return `${lines.verb} ${lines.items.length === 1 ? LINE[lines.items[0].kind] : `${lines.items.length} lines`} in ${name}`;
}

export function describeAssetEdit(before: ProjectAsset, after: ProjectAsset): { label: string; detail?: string } {
  if (before.name !== after.name) return { label: `Renamed ${before.name} to ${after.name}` };
  const old = before.aliases ?? [], now = after.aliases ?? [];
  const linked = now.filter((name) => !old.includes(name)), unlinked = old.filter((name) => !now.includes(name));
  const quoted = (names: string[]) => (names.length === 1 ? `“${names[0]}”` : `${names.length} names`);
  if (linked.length) return { label: `Linked ${quoted(linked)}`, detail: after.name };
  if (unlinked.length) return { label: `Unlinked ${quoted(unlinked)}`, detail: after.name };
  return { label: before.defaultVariantId === after.defaultVariantId ? `Edited ${after.name}` : `Changed the look of ${after.name}` };
}

export function describeCastChanges(
  project: { nodes: Record<string, { title: string }>; assets?: Record<string, { name: string }> }, changes: readonly CastChange[],
): string {
  const people = new Set(changes.map((entry) => entry.assetId)), scenes = new Set(changes.map((entry) => entry.sceneNodeId));
  const who = people.size === 1 ? project.assets?.[changes[0].assetId]?.name ?? 'someone' : `${people.size} people and things`;
  const where = scenes.size === 1 ? project.nodes[changes[0].sceneNodeId]?.title ?? 'a scene' : `${scenes.size} scenes`;
  if (changes.every((entry) => !entry.present)) return `Removed ${who} from ${where}`;
  if (changes.every((entry) => entry.kind === 'scene' && entry.present && entry.variantId !== undefined)) return `Changed the look of ${who} in ${where}`;
  return changes.every((entry) => entry.present) ? `Added ${who} to ${where}` : `Changed the cast of ${where}`;
}
```

- [x] **Step 4: See it pass** (7 passed), then commit. `git add server/src/domain/editLabels.ts server/test/domain/editLabels.test.ts && git commit -m "Name script, link and cast edits" -m "$BY"`

### Task 3: Record steps and undo them

**Files:** Create `server/src/services/projectUndo.ts`, `server/src/routes/undoRoutes.ts`, `server/test/routes/undo.test.ts`. Modify `server/src/services/projectService.ts`, `projectHistoryActions.ts`, `server/src/index.ts`, `server/src/routes/assetRoutes.ts`.

**Interfaces:** Consumes tasks 1 and 2. Produces `SaveOptions` (from `projectService.ts`), `asStep(headers, info): SaveOptions`, `forgetUndo(projectId)`; `GET /api/projects/:id/undo` → `{ success, history: { undo?, redo? } }`, each `{ id, label, detail? }`; `POST` with `{ direction, stepId }` → `{ success, project, history }` or 409 `{ error }`. Headers `x-studio-session` and `x-studio-step`.

- [x] **Step 1: Write the failing test**

```ts
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ScreenplayScene } from '../../src/domain/screenplay.js';
import { listProjectHistory } from '../../src/services/projectHistory.js';
import { restoreProjectHistory } from '../../src/services/projectHistoryActions.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { TYPING_GAP_MS } from '../../src/services/projectUndo.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;
let counter = 0;
const SCRIPT_ID = 'node_scene_01_v1';

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'project-undo-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  headers = { host: 'localhost:3030' };
  headers['x-studio-token'] = (await app.inject({ url: '/api/session', headers })).json().token;
}, 30_000);
afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** The sample film, and tabs that have it open. */
async function film() {
  counter += 1;
  const body = (await app.inject({
    method: 'POST', url: '/api/projects/create', headers,
    payload: { name: `Undo ${counter}`, path: path.join(root, `undo-${counter}`), basePresetId: 'naturalist_doc', emptyDAG: false },
  })).json();
  const { id, projectRoot } = (body.project ?? body) as FilmProject;
  const load = () => ProjectService.loadProject(projectRoot);
  const change = (updater: (project: FilmProject) => void) => ProjectService.mutateProject(projectRoot, updater);
  const tab = (name: string) => {
    const mine = { ...headers, 'x-studio-session': `session-${name}-${counter}` };
    const send = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, extra = {}) =>
      app.inject({ method, url: `/api/projects/${id}${url}`, headers: { ...mine, ...extra }, payload });
    const history = async () => (await app.inject({ url: `/api/projects/${id}/undo`, headers: mine })).json().history as Record<'undo' | 'redo', { id: string; label: string } | undefined>;
    const step = async (direction: 'undo' | 'redo') => send('POST', '/undo', { direction, stepId: (await history())[direction]?.id ?? 'none' });
    const script = async (edit: (scenes: ScreenplayScene[]) => ScreenplayScene[] | void, more = {}, extra = {}) => {
      const { metadata: _metadata, ...artifacts } = structuredClone((await load()).nodes[SCRIPT_ID].artifacts);
      const scenes = edit(artifacts.scenes!) ?? artifacts.scenes;
      const res = await send('PATCH', `/nodes/${SCRIPT_ID}`, { artifacts: { ...artifacts, scenes }, ...more }, extra);
      expect(res.statusCode, res.body).toBe(200);
    };
    return { send, history, step, script };
  };
  // The first save fills in what the sample leaves out.
  await tab('setup').script(() => undefined);
  return { projectRoot, load, change, me: tab('a'), other: tab('b') };
}

/** Everything a step may change. */
const content = (project: FilmProject) => JSON.parse(JSON.stringify({ ...project, revision: 0, activePathNodeIds: 0 },
  (key, value) => (key === 'traceHistory' || key === 'updatedAt' ? undefined : value)));
const actionOf = (scenes: ScreenplayScene[], scene: number) => scenes[scene].elements.find((beat) => beat.kind === 'action') as { description: string };
const read = (project: FilmProject, scene = 0) => actionOf(project.nodes[SCRIPT_ID].artifacts.scenes!, scene).description;
const write = (text: string, scene = 0) => (scenes: ScreenplayScene[]) => { actionOf(scenes, scene).description = text; };
const addScene = (scenes: ScreenplayScene[]) => [...scenes, { ...structuredClone(scenes[0]), id: 'sc_new', elements: [{ id: 'act_new', kind: 'action' as const, description: 'Someone waits.' }] }];
const sceneNode = (project: FilmProject, scriptSceneId: string) => Object.values(project.nodes).find((node) => node.stage === 'scene' && node.artifacts.scriptSceneId === scriptSceneId)!;
const greets = (speakerId: string) => (scenes: ScreenplayScene[]) => {
  scenes[0].elements.push({ id: 'line_z', kind: 'dialogue', speakerId, speaker: 'ZELDA', line: 'Hello.', channel: 'on_screen' });
};

describe('project undo', () => {
  it('takes the saves of one text back in one step, and does them again', async () => {
    const { load, me } = await film();
    const before = await load();
    for (const text of ['She', 'She waits', 'She waits here.']) await me.script(write(text));
    const after = await load();
    expect((await me.history()).undo?.label).toMatch(/^Edited an action line in /);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    expect((await me.history()).undo).toBeUndefined();
    expect((await me.step('redo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(after));
  });

  it('starts a new step after a pause and in another line', async () => {
    const { load, me } = await film();
    await me.script(write('One.'));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + TYPING_GAP_MS + 1);
    await me.script(write('One. Two.'));
    clock.mockRestore();
    await me.script(write('Elsewhere.', 1));
    await me.step('undo');
    expect(read(await load(), 1)).not.toBe('Elsewhere.');
    await me.step('undo');
    expect(read(await load())).toBe('One.');
  });

  it('brings a deleted scene back with its previs, shots and clips', async () => {
    const { load, me } = await film();
    const before = await load();
    const gone = before.nodes[SCRIPT_ID].artifacts.scenes![0].id;
    await me.script((scenes) => scenes.filter((scene) => scene.id !== gone), { removedScenes: { [gone]: 'delete' } });
    expect(sceneNode(await load(), gone)).toBeUndefined();
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    expect(Object.keys((await load()).nodes)).toEqual(Object.keys(before.nodes));
  });

  it('keeps what a job and another tab saved meanwhile', async () => {
    const { load, change, me, other } = await film();
    const original = read(await load());
    await me.script(write('Mine.'));
    await other.script(write('Theirs.', 1));
    await change((project) => { project.name = 'Renamed by a job'; });
    expect((await me.step('undo')).statusCode).toBe(200);
    const project = await load();
    expect([read(project), read(project, 1), project.name]).toEqual([original, 'Theirs.', 'Renamed by a job']);
  });

  it('refuses to overwrite a later change, says what is in the way and writes nothing', async () => {
    const { projectRoot, me, other } = await film();
    await me.script(write('Mine.'));
    await other.script(write('Theirs.'));
    const file = path.join(projectRoot, '.studio/project.json');
    const saved = await fs.readFile(file, 'utf8');
    const res = await me.step('undo');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/^Can’t undo “Edited an action line in .*was changed since\. Nothing was changed\.$/);
    expect(await fs.readFile(file, 'utf8')).toBe(saved);
    expect((await me.history()).undo).toBeDefined();
  });

  it('refuses to remove a scene with work in it since, or a clip trimmed since', async () => {
    const { load, change, me } = await film();
    await me.send('POST', '/film-timeline', { revision: (await load()).revision });
    await me.script(addScene);
    const { id, sceneId } = sceneNode(await load(), 'sc_new');
    await change((project) => { project.nodes[id].artifacts.sceneNotes = 'Rain.'; });
    expect((await me.step('undo')).statusCode).toBe(409);
    await change((project) => {
      delete project.nodes[id].artifacts.sceneNotes;
      const cut = project.timelines[project.activeWorkingCutId!];
      const clip = cut.sequence.find((entry) => entry.sceneId === sceneId)!;
      clip.frames += 5;
      cut.filmEdited = [...cut.filmEdited ?? [], clip.id];
    });
    const res = await me.step('undo');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('the edit was changed since');
    expect(sceneNode(await load(), 'sc_new')).toBeDefined();
  });

  it('warns about a previs made since from words that go away', async () => {
    const { load, change, me } = await film();
    await me.script(write('New words.'));
    const project = await load();
    const scene = sceneNode(project, project.nodes[SCRIPT_ID].artifacts.scenes![0].id);
    expect(scene.isStale).toBe(true);
    await change((fresh) => { delete fresh.nodes[scene.id].isStale; delete fresh.nodes[scene.id].staleReason; });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect((await load()).nodes[scene.id].isStale).toBe(true);
  });

  it('unlinks a name and keeps the ones another tab linked', async () => {
    const { load, me, other } = await film();
    const asset = Object.values((await load()).assets!)[0];
    const names = async () => (await load()).assets![asset.id].aliases ?? [];
    const link = async (who: typeof me, name: string) =>
      who.send('PATCH', `/assets/${asset.id}`, { revision: (await load()).revision, aliases: [...await names(), name] });
    await link(other, 'the first');
    await link(me, 'the kitten');
    await link(other, 'the cat');
    expect((await me.history()).undo).toMatchObject({ label: 'Linked “the kitten”', detail: asset.name });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(await names()).toEqual(['the first', 'the cat']);
  });

  it('undoes a new person together with the line that named them, unless they speak elsewhere by now', async () => {
    const { load, me, other } = await film();
    const before = await load();
    const together = { 'x-studio-step': 'save-1' };
    const zelda = async () => (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' }, together)).json().asset;
    await me.script(greets((await zelda()).id), {}, together);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    const { id } = await zelda();
    await other.script(greets(id));
    expect((await me.step('undo')).json().error).toContain('Zelda is used elsewhere now');
    expect((await load()).assets![id]).toBeDefined();
  });

  it('brings a deleted person back with the picture', async () => {
    const { projectRoot, load, change, me } = await film();
    const { id } = (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' })).json().asset;
    const mediaUrl = 'assets/library/zelda.png';
    await fs.mkdir(path.join(projectRoot, 'assets/library'), { recursive: true });
    await fs.writeFile(path.join(projectRoot, mediaUrl), 'png');
    await change((project) => { project.assets![id].variants[0].media = { mediaUrl, source: 'imported', contentHash: 'x', createdAt: new Date().toISOString() }; });
    const saved = (await load()).assets![id];
    expect((await me.send('DELETE', `/assets/${id}`)).statusCode).toBe(200);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect((await load()).assets![id]).toEqual(saved);
    expect(await fs.readFile(path.join(projectRoot, mediaUrl), 'utf8')).toBe('png');
  });

  it('belongs to one tab, runs once per press, and ends with a jump in History', async () => {
    const { projectRoot, load, me, other } = await film();
    await me.script(write('Mine.'));
    expect(await other.history()).toEqual({});
    const { undo } = await me.history();
    const press = () => me.send('POST', '/undo', { direction: 'undo', stepId: undo!.id });
    expect((await Promise.all([press(), press()])).map((res) => res.statusCode).sort()).toEqual([200, 409]);
    await me.script(write('Again.'));
    expect((await me.history()).redo).toBeUndefined();
    const project = await load();
    const entry = (await listProjectHistory(project)).find((item) => item.revision === project.revision! - 1)!;
    await restoreProjectHistory(projectRoot, entry.id, project.revision!);
    expect(await me.history()).toEqual({});
  });
});
```

- [x] **Step 2: See it fail.** `rtk npx vitest run test/routes/undo.test.ts`
- [x] **Step 3: A hook after the write.** In `projectService.ts` (`onCommitted` runs inside the lock, before `saved` is emitted, so a tab that hears of the save already finds its step):

```ts
export interface SaveOptions {
  /** The project as it will be written is complete here; throwing writes nothing. */
  beforePersist?: (existing: FilmProject) => Promise<void>;
  /** Once the project is written, still inside its write lock. */
  onCommitted?: (before: FilmProject, after: FilmProject) => void;
  historyLabel?: string;
  historyDetail?: string;
  restoredFromId?: string;
}
```

  - Type the `options` of `persistProjectLocked` (938), `mutateProject` (977) and `saveProject` (991) as `SaveOptions = {}`.
  - In `persistProjectLocked`, between `Object.assign(project, projectV3);` and the `saved` event:

```ts
    try { options.onCommitted?.(existing, projectV3); }
    catch { console.warn('Project saved, but the edit cannot be undone.'); }
```

  - `updateNode` (1279): its options become `{ removedScenes?: Record<string, 'delete' | 'keep'>; save?: SaveOptions }`, and its last save `await this.saveProject(project, undefined, options?.save);`.

- [x] **Step 4: Create `projectUndo.ts`**

```ts
import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { assetReferenceUses } from '../domain/assetReferences.js';
import type { ScreenplayScene } from '../domain/screenplay.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { diffProject, isRecord, readPath, revertChanges, type ChangePath, type ProjectChange, type ValueChange } from './projectChanges.js';
import { ProjectService, type FilmProject, type SaveOptions } from './projectService.js';
import { validateProject } from './projectValidation.js';
import { scriptSceneContentSignature } from './scriptSceneSync.js';

export type UndoDirection = 'undo' | 'redo';
export interface StepInfo { label: string; detail?: string; /** The Script the step wrote in. */ scriptId?: string }
interface UndoStep extends StepInfo {
  id: string;
  /** Set by the client when one action takes several saves. */
  stepId?: string;
  /** The one text the step typed in, while more typing may join it. */
  typing?: string;
  startedAt: number;
  at: number;
  bytes: number;
  commits: ProjectChange[][];
}
interface Stack { undo: UndoStep[]; redo: UndoStep[]; usedAt: number }

export const UNDO_STEPS = 200;
const UNDO_BYTES = 20 * 1024 * 1024;
const UNDO_STACKS = 50;
/** Typing in one text is one step until it stops this long, or has gone on for `TYPING_SPAN_MS`. */
export const TYPING_GAP_MS = 5_000;
export const TYPING_SPAN_MS = 60_000;

const stacks = new Map<string, Stack>();
const keyOf = (projectId: string, sessionId: string) => `${projectId}\n${sessionId}`;

function stackFor(projectId: string, sessionId: string): Stack {
  const key = keyOf(projectId, sessionId);
  let stack = stacks.get(key);
  if (!stack) {
    stack = { undo: [], redo: [], usedAt: 0 };
    stacks.set(key, stack);
    if (stacks.size > UNDO_STACKS) {
      const oldest = [...stacks].filter(([other]) => other !== key).sort(([, a], [, b]) => a.usedAt - b.usedAt)[0];
      stacks.delete(oldest[0]);
    }
  }
  stack.usedAt = Date.now();
  return stack;
}

/** After a jump in History the steps describe a project that is no longer there. */
export function forgetUndo(projectId: string): void {
  for (const key of stacks.keys()) if (key.startsWith(`${projectId}\n`)) stacks.delete(key);
}

export function undoState(projectId: string, sessionId: string) {
  const stack = stacks.get(keyOf(projectId, sessionId));
  const top = (direction: UndoDirection) => {
    const step = stack?.[direction].at(-1);
    return step && { id: step.id, label: step.label, ...(step.detail ? { detail: step.detail } : {}) };
  };
  return { undo: top('undo'), redo: top('redo') };
}

/** Never part of a step: identity, layout, run state, traces and voice takes. */
function ignored(path: ChangePath): boolean {
  const [root, , field, inner] = path;
  if (path.length === 1) {
    return ['id', 'projectRoot', 'revision', 'schemaVersion', 'draftId', 'exportHistory', 'aiActionModels', 'activePathNodeIds'].includes(root as string);
  }
  if (root !== 'nodes') return false;
  if (path.length === 3) return field === 'position' || field === 'width' || field === 'metadata';
  if (path.length === 4) return field === 'artifacts' && inner === 'metadata';
  return inner === 'scenes' && path.at(-1) === 'voice';
}

const CUT_ROOTS = ['timelines', 'edges', 'variantChoices', 'sceneEdits', 'scriptCuts', 'activeWorkingCutId', 'activeSinkNodeId'];
const FOLLOWING_FIELDS = ['isStale', 'staleReason', 'updatedAt', 'title', 'titleSource'];
const isCutItem = (path: ChangePath) => path[0] === 'timelines' && path.length === 4 && (path[2] === 'sequence' || path[2] === 'layers');
const isFilmSource = (value: unknown) => isRecord(value) && 'filmTimelineSource' in value;

/** Written by the project itself after an edit: warnings, scene titles, the cut and its stand-in pictures. */
function follows(change: ProjectChange): boolean {
  const { path } = change;
  const root = path[0] as string;
  if (CUT_ROOTS.includes(root)) return true;
  if (root === 'scenes') return path.length !== 2;
  if (root !== 'nodes' && root !== 'assets') return false;
  if (path.length === 2) return isFilmSource(change.before ?? change.after);
  return path.length === 3 && FOLLOWING_FIELDS.includes(path[2] as string);
}

/** The text a save typed in, when it did nothing else. */
export function typingTarget(changes: readonly ProjectChange[]): string | undefined {
  const targets = new Set<string>();
  for (const change of changes) {
    if (follows(change)) continue;
    const [root, id, field, inner, scene, part, element] = change.path;
    if (root === 'assets' && (field === 'coreDescription' || field === 'negativeGuards')) targets.add(`${id}/${field}`);
    else if (root === 'nodes' && field === 'artifacts' && inner === 'scenes' && isRecord(scene) && part) {
      // Taking a line away or changing what it is stands on its own, so the typing before it can still come back.
      if (part === 'elements' && !isRecord(element)) continue;
      if (part === 'elements' && (change.path.at(-1) === 'kind' || (change.path.length === 7 && change.after === undefined))) return undefined;
      targets.add(`${id}/${scene.id}/${isRecord(element) ? element.id : part === 'objective' ? part : 'heading'}`);
    } else return undefined;
  }
  return targets.size === 1 ? [...targets][0] : undefined;
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function trim(stack: Stack) {
  let bytes = stack.undo.reduce((sum, step) => sum + step.bytes, 0);
  while (stack.undo.length > UNDO_STEPS || (bytes > UNDO_BYTES && stack.undo.length > 1)) bytes -= stack.undo.shift()!.bytes;
}

export function recordStep(sessionId: string, info: StepInfo, before: FilmProject, after: FilmProject, stepId?: string, now = Date.now()): void {
  const changes = diffProject(before, plain(after), ignored);
  if (changes.every(follows)) return;
  const stack = stackFor(after.id, sessionId);
  const top = stack.undo.at(-1);
  const typing = typingTarget(changes);
  const bytes = JSON.stringify(changes).length;
  const sameAction = Boolean(top && stepId && top.stepId === stepId);
  const stillTyping = Boolean(top && typing && top.typing === typing && now - top.at <= TYPING_GAP_MS && now - top.startedAt <= TYPING_SPAN_MS);
  if (top && !stack.redo.length && (sameAction || stillTyping)) {
    top.commits.push(changes);
    top.at = now;
    top.bytes += bytes;
    if (sameAction) Object.assign(top, info);
    if (top.typing !== typing) top.typing = undefined;
  } else stack.undo.push({ ...info, id: nanoid(10), stepId, typing, startedAt: now, at: now, bytes, commits: [changes] });
  stack.redo = [];
  trim(stack);
}

type RequestHeaders = Record<string, string | string[] | undefined>;
export function undoSession(headers: RequestHeaders): string | undefined {
  const id = headers['x-studio-session'];
  return typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? id : undefined;
}

/** Save options that name an edit in History and make it a step the tab that asked for it can undo. */
export function asStep(headers: RequestHeaders, info: StepInfo): SaveOptions {
  const sessionId = undoSession(headers);
  const stepId = headers['x-studio-step'];
  return {
    historyLabel: info.label,
    ...(info.detail ? { historyDetail: info.detail } : {}),
    ...(sessionId ? {
      onCommitted: (before: FilmProject, after: FilmProject) =>
        recordStep(sessionId, info, before, after, typeof stepId === 'string' ? stepId.slice(0, 64) : undefined),
    } : {}),
  };
}

const refusal = (message: string) => Object.assign(new Error(message), { statusCode: 409 });

function without(value: unknown, keys: readonly string[]): unknown {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) : value;
}

/** A clip or layer the user placed or edited, unlike one the film made by itself. */
function isCutWork(project: FilmProject, cutId: string, itemId: string): boolean {
  const doc = project.timelines[cutId];
  return !doc?.filmSources?.includes(itemId) || Boolean(doc.filmEdited?.includes(itemId));
}

function untouched(project: FilmProject, change: ValueChange, current: unknown): boolean {
  const { path, after } = change;
  if (path[0] === 'timelines') {
    if (!isCutItem(path)) return isDeepStrictEqual(current, after);
    return isDeepStrictEqual(current, after) || !isCutWork(project, path[1] as string, (path[3] as { id: string }).id);
  }
  const skip = path[0] === 'scenes' ? ['order', 'name']
    : path.length === 2 ? ['isStale', 'staleReason', 'updatedAt', 'position', 'width', 'metadata'] : [];
  return isDeepStrictEqual(without(current, skip), without(after, skip));
}

/** What a refusal is about, in the user's words. */
function nameOf(project: FilmProject, change: ProjectChange): string {
  const [root, id, , inner] = change.path;
  if (root === 'timelines') return 'the edit';
  if (root === 'assets') return project.assets?.[id as string]?.name ?? 'a person, place or prop';
  if (root === 'nodes' && inner === 'scenes') {
    const scene = readPath(project, change.path.slice(0, 5));
    return isRecord(scene) && typeof scene.slugline === 'string' ? scene.slugline : 'the script';
  }
  return (root === 'nodes' && project.nodes[id as string]?.title) || 'the project';
}

/** Previs and shots made since from the words that now go away need another look, like after any script edit. */
function markMadeSince(before: FilmProject, project: FilmProject, commits: ProjectChange[][], skipped: ProjectChange[]) {
  const settled = new Set(commits.flat()
    .filter((change) => change.path[0] === 'nodes' && (change.path.length === 2 || change.path[2] === 'isStale') && !skipped.includes(change))
    .map((change) => change.path[1]));
  for (const script of Object.values(project.nodes)) {
    if (script.stage !== 'script') continue;
    const old = new Map(((before.nodes[script.id]?.artifacts.scenes ?? []) as ScreenplayScene[]).map((scene) => [scene.id, scriptSceneContentSignature(scene)]));
    for (const scene of (script.artifacts.scenes ?? []) as ScreenplayScene[]) {
      if (!old.has(scene.id) || old.get(scene.id) === scriptSceneContentSignature(scene)) continue;
      const sceneIds = new Set(Object.values(project.nodes)
        .filter((node) => node.stage === 'scene' && node.parentId === script.id && node.artifacts.scriptSceneId === scene.id).map((node) => node.sceneId));
      for (const node of Object.values(project.nodes)) {
        if (!['scene', 'previs', 'shot'].includes(node.stage) || !node.sceneId || !sceneIds.has(node.sceneId)) continue;
        if (node.isStale || settled.has(node.id)) continue;
        node.isStale = true;
        node.staleReason = `Script changed: ${scene.slugline}`;
      }
    }
  }
}

export interface RunningWork { nodeId?: string; assetId?: string; assetIds?: string[] }

/**
 * Takes the tab's last step back, or does it again, on the newest project. Everything the step changed must still be as
 * the step left it; otherwise nothing is written and the 409 says what is in the way.
 */
export async function revertStep(projectRoot: string, projectId: string, input: {
  sessionId: string; direction: UndoDirection; stepId: string;
  /** Jobs that have not finished. */
  running: (project: FilmProject) => Promise<RunningWork[]>;
}): Promise<FilmProject> {
  const { sessionId, direction, stepId } = input;
  const stack = stackFor(projectId, sessionId);
  const top = () => {
    const step = stack[direction].at(-1);
    if (step?.id !== stepId) throw refusal('Something else changed first. Look at the button, then try again.');
    return step;
  };
  const step = top();
  const stop = (why: string) => refusal(`Can’t ${direction} “${step.label}”: ${why} Nothing was changed.`);
  let before!: FilmProject, edited!: FilmProject;
  return ProjectService.mutateProject(projectRoot, async (project) => {
    top();
    before = structuredClone(project);
    edited = project;
    if (step.scriptId && project.activeScriptId !== step.scriptId) {
      throw stop(project.nodes[step.scriptId] ? `it belongs to “${project.nodes[step.scriptId].title}”. Switch to that script first.` : 'its script was deleted.');
    }
    const { conflicts, skipped } = revertChanges(project, step.commits, {
      yields: (change) => follows(change) && !(isCutItem(change.path) && change.kind === 'value' && change.before === undefined),
      untouched: (change, current) => untouched(project, change, current),
    });
    if (conflicts.length) throw stop(`${nameOf(before, conflicts[0])} was changed since.`);

    const goneNodes = Object.keys(before.nodes).filter((id) => !project.nodes[id]);
    const goneAssets = Object.keys(before.assets ?? {}).filter((id) => !project.assets?.[id]);
    if (goneNodes.length || goneAssets.length) {
      if ((await input.running(before)).some((job) => goneNodes.includes(job.nodeId ?? '') || goneAssets.some((id) => job.assetId === id || job.assetIds?.includes(id)))) {
        throw stop('something is still being made for it.');
      }
    }
    for (const id of goneAssets) {
      const used = assetReferenceUses(project, id).length || Object.values(project.nodes).some((node) => node.assetBindings?.some((binding) => binding.assetId === id));
      if (used) throw stop(`${before.assets![id].name} is used elsewhere now.`);
    }
    for (const node of Object.values(project.nodes)) {
      if (!before.nodes[node.id] && node.metadata.status === 'generating') node.metadata = { ...node.metadata, status: 'idle' };
    }
    markMadeSince(before, project, step.commits, skipped);
    syncDownstreamAssetStaleness(project);
    try { validateProject(project); } catch { throw stop('later changes depend on it.'); }
  }, {
    historyLabel: `${direction === 'undo' ? 'Undid' : 'Redid'}: ${step.label}`,
    historyDetail: step.detail,
    // Runs once the cut has followed the script and before anything is written.
    beforePersist: async () => {
      const declared = new Set(step.commits.flat().filter((change) => change.kind === 'value' && change.before === undefined).map((change) => JSON.stringify(change.path)));
      for (const [cutId, doc] of Object.entries(before.timelines)) {
        for (const list of ['sequence', 'layers'] as const) {
          const left = new Set((edited.timelines[cutId]?.[list] ?? []).map((item) => item.id));
          for (const item of doc[list]) {
            if (left.has(item.id) || declared.has(JSON.stringify(['timelines', cutId, list, { id: item.id }]))) continue;
            if (isCutWork(before, cutId, item.id)) throw stop('the edit was changed since.');
          }
        }
      }
      const lost = Object.values(before.nodes).find((node) => !edited.nodes[node.id] && !isFilmSource(node) && !declared.has(JSON.stringify(['nodes', node.id])));
      if (lost) throw stop(`${lost.title} was added since.`);
    },
    onCommitted: (_existing, saved) => {
      const changes = diffProject(before, plain(saved), ignored);
      stack[direction].pop();
      const now = Date.now();
      stack[direction === 'undo' ? 'redo' : 'undo'].push({
        label: step.label, detail: step.detail, scriptId: step.scriptId,
        id: nanoid(10), startedAt: now, at: now, bytes: JSON.stringify(changes).length, commits: [changes],
      });
    },
  });
}
```

- [x] **Step 5: Create `undoRoutes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isTerminalJobStatus, listProjectJobs } from '../services/projectJobs.js';
import type { FilmProject } from '../services/projectService.js';
import { revertStep, undoSession, undoState } from '../services/projectUndo.js';

export const UNDO_ROUTE = '/api/projects/:id/undo';

export function registerUndoRoutes(server: FastifyInstance, deps: {
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}): void {
  /** What the tab can undo and redo next. */
  server.get(UNDO_ROUTE, async (req) => {
    const { id } = req.params as { id: string };
    const sessionId = undoSession(req.headers);
    return { success: true, history: sessionId ? undoState(id, sessionId) : {} };
  });

  server.post(UNDO_ROUTE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { direction, stepId } = z.object({ direction: z.enum(['undo', 'redo']), stepId: z.string().min(1) }).strict().parse(req.body);
    const sessionId = undoSession(req.headers);
    if (!sessionId) return reply.code(400).send({ success: false, error: 'Undo needs the tab it belongs to.' });
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    const saved = await revertStep(projectRoot, id, {
      sessionId, direction, stepId,
      running: async (current) => (await listProjectJobs(current)).filter((job) => !isTerminalJobStatus(job.status))
        .flatMap((job) => [job, ...(job.items ?? []).map((item) => ({ nodeId: item.nodeId }))]),
    });
    return { success: true, project: saved, history: undoState(id, sessionId) };
  });
}
```

- [x] **Step 6: Wire it.** In `projectHistoryActions.ts` import `forgetUndo` from `./projectUndo.js` and call `forgetUndo(restored.id);` just before `restoreProjectHistory` returns `restored`. In `server/src/index.ts`:
  - Import `describeScriptEdit` from `./domain/editLabels.js`, `asStep` from `./services/projectUndo.js`, `UNDO_ROUTE, registerUndoRoutes` from `./routes/undoRoutes.js`.
  - Add `UNDO_ROUTE` to the end of the route list in the revision `preHandler` (line 237): undo checks its own step.
  - After `registerTreatmentRoutes(…)` (line 3530): `registerUndoRoutes(server, { resolveProjectRoot });`
  - Cast resolve (line 2685) saves with `asStep(req.headers, { label: 'Resolved story cast', detail: storyNode.title })` as its options.
  - Node PATCH (line 3008), in place of the `updateNode` call:

```ts
    const scenes = existing?.stage === 'script' ? nodePatch.artifacts?.scenes : undefined;
    const save = scenes && asStep(req.headers, {
      label: describeScriptEdit(existing.artifacts.scenes ?? [], scenes), detail: existing.title, scriptId: nodeId,
    });
    const updatedNode = await ProjectService.updateNode(project, nodeId, nodePatch as any, { removedScenes, save });
```

- [x] **Step 7: The asset routes**, and deletions that keep their pictures. In `assetRoutes.ts` import `describeAssetEdit, describeCastChanges` from `../domain/editLabels.js` and `asStep` from `../services/projectUndo.js`. In these routes `await ProjectService.saveProject(project);` becomes `await ProjectService.saveProject(project, undefined, asStep(req.headers, INFO));`

| Save at | Route | INFO |
| --- | --- | --- |
| 275 | POST `assets` | `` { label: `Added ${asset.name}` } `` |
| 414 | PATCH `assets/:assetId` | `describeAssetEdit(previous, project.assets![assetId])`, with `const previous = structuredClone(asset);` above `const aliases = body.aliases` (289) |
| 466 | DELETE `assets/:assetId` | `` { label: `Deleted ${asset.name}` } `` |
| 517 | POST `duplicate` | `` { label: `Duplicated ${source.name}` } `` |
| 565 | POST `variants` | `` { label: `Added the look ${newVariant.label}`, detail: asset.name } `` |
| 595 | DELETE `variants/:variantId` | `` { label: `Deleted the look ${target.label}`, detail: asset.name } `` |
| 972 | `asset-bindings` | `` { label: `Changed who and what is in ${node.title}` } `` |
| 986 | POST `cast` | `{ label: describeCastChanges(project, body.changes) }` |

  Delete `mediaToCheck` (443) with its `trashIfUnshared` loop (461-463), and the `trashIfUnshared` call at 593. Both routes then need only `const { project } =` from `resolveProjectRoot`. Leave a comment in the first: `// Its pictures stay on disk, so the deletion can be undone. The gallery can move them to Trash.`

- [x] **Step 8: See it pass, with the neighbours.** `rtk npx vitest run test/routes/undo.test.ts test/routes/assetRoutes.test.ts test/routes/phase4cScriptScenes.test.ts test/services/projectHistoryActions.test.ts`, then `rtk npm --workspace=server run check` at the root.
- [x] **Commit:** `git add server/src server/test/routes/undo.test.ts && git commit -m "Undo script, link and cast edits on the server" -m "$BY"`

### Task 4: Name the tab and the action

**Files:** Create `client/src/services/editSession.ts`. Modify `client/src/services/api.ts`, `api.test.ts`, `client/src/components/writing/ScriptEditor.tsx`, `client/src/components/cast/useSavedText.ts`. Create `client/src/components/cast/useSavedText.test.ts`.

**Interfaces:** Produces `editSessionId(): string`, `step?: string` on `ApiRequestInit`, `isUnedited(text, saved)`.

- [x] **Step 1: Write the failing tests.** First in the `describe` of `api.test.ts`:

```ts
  it('names the tab on every request and the action when a save is part of one', async () => {
    const seen: (string | null)[][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      const headers = new Headers(init?.headers);
      seen.push([headers.get('x-studio-session'), headers.get('x-studio-step')]);
      return json({ id: 'step-test', nodes: {}, revision: 1 });
    }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/step-test');
    await apiFetch('/api/projects/step-test', { step: 'save-1' });
    expect(seen).toEqual([[expect.stringMatching(/^[\w-]{8,64}$/), null], [seen[0][0], 'save-1']]);
  });
```

`useSavedText.test.ts`. Today a name saved from "Maya " never shows its undo, and leaving the field writes the old name back:

```ts
import { expect, it } from 'vitest';
import { isUnedited } from './useSavedText';

it('sees no edit in the spaces that saving takes off, so an undone name shows', () => {
  expect(isUnedited('Maya ', 'Maya')).toBe(true);
  expect(isUnedited('Mia', 'Maya')).toBe(false);
});
```

- [x] **Step 2: See them fail.** At the root: `rtk npx vitest run --config client/vitest.config.ts client/src/services/api.test.ts client/src/components/cast/useSavedText.test.ts`
- [x] **Step 3: Create `editSession.ts`**

```ts
const KEY = 'studio.editSession';
let current: string | undefined;

/** Whose undo steps an edit joins. It lasts as long as the tab, so a reload keeps them and another tab has its own. */
export function editSessionId(): string {
  if (current) return current;
  try { current = sessionStorage.getItem(KEY) ?? undefined; } catch { /* Storage can be blocked; the steps then end with the page. */ }
  if (!current) {
    current = crypto.randomUUID();
    try { sessionStorage.setItem(KEY, current); } catch { /* As above. */ }
  }
  return current;
}
```

- [x] **Step 4: `api.ts`**

```diff
@@ -3,0 +4 @@
+import { editSessionId } from './editSession';
@@ -37,0 +39,2 @@
+    /** Shared by the saves of one action, which are then undone together. */
+    step?: string;
@@ -105 +108 @@
-    const { errorToast = true, action, prepare, rebases = false, ...requestInit } = init;
+    const { errorToast = true, action, prepare, rebases = false, step, ...requestInit } = init;
@@ -125,0 +129,2 @@
+            headers.set('x-studio-session', editSessionId());
+            if (step) headers.set('x-studio-step', step);
```

- [x] **Step 5: `useSavedText.ts`**

```diff
@@ -3,0 +4,3 @@
+/** Saving trims a text, so spaces at its ends are no edit. */
+export const isUnedited = (text: string, saved: string) => text.trim() === saved.trim();
+
@@ -18 +21 @@
-    if (now.current === base.current) write(saved);
+    if (isUnedited(now.current, base.current)) write(saved);
```

- [x] **Step 6: `ScriptEditor.tsx`**: one id for everything `saveScript` sends. The diff shows `resolveOrCreateAsset`'s new parameter and request option, then `saveScript`'s id, its two calls and its PATCH:

```diff
@@ -351,0 +352 @@
+    step: string,
@@ -360,0 +362 @@
+        step,
@@ -393,0 +396,2 @@
+    // New people and places are undone together with the text that named them.
+    const step = crypto.randomUUID();
@@ -412,0 +417 @@
+            step,
@@ -431 +436 @@
-              const charRes = await resolveOrCreateAsset(currentProject, speakerName, 'character');
+              const charRes = await resolveOrCreateAsset(currentProject, speakerName, 'character', step);
@@ -476,0 +482 @@
+        step,
```

- [x] **Step 7: See them pass**, run `rtk npm --workspace=client run check`, commit. `git add client/src/services client/src/components/cast client/src/components/writing/ScriptEditor.tsx && git commit -m "Name the tab and the action behind each save" -m "$BY"`

### Task 5: The two buttons and the keys

**Files:** Create `client/src/components/project/undoKeys.ts`, `undoKeys.test.ts`, `useProjectUndo.ts`, `e2e/project-undo.spec.ts`. Modify `client/src/components/writing/FloatingTools.tsx`, `WritingWorkspace.tsx`.

**Interfaces:** Consumes the undo routes, `flushBeforeSwitch`, `readScriptDraft`, `castActions`. Produces `ToolHistory` and `history?: ToolHistory` on `FloatingTools`, as the spec names them.

- [x] **Step 1: Write the failing unit test**

```ts
import { describe, expect, it } from 'vitest';
import { midSentence, undoShortcut } from './undoKeys';

const press = (key: string, more = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...more });
describe('undo keys', () => {
  it('reads the usual keys of both platforms', () => {
    expect(undoShortcut(press('z', { metaKey: true }), false)).toBe('undo');
    expect(undoShortcut(press('Z', { metaKey: true, shiftKey: true }), false)).toBe('redo');
    expect(undoShortcut(press('z', { ctrlKey: true }), false)).toBe('undo');
    expect(undoShortcut(press('y', { ctrlKey: true }), false)).toBe('redo');
  });
  it('leaves text fields, plain keys and keys someone else used alone', () => {
    expect(undoShortcut(press('z', { metaKey: true }), true)).toBeUndefined();
    expect(undoShortcut(press('z'), false)).toBeUndefined();
    expect(undoShortcut(press('z', { metaKey: true, altKey: true }), false)).toBeUndefined();
    expect(undoShortcut(press('z', { metaKey: true, defaultPrevented: true }), false)).toBeUndefined();
  });
  it('fits a label into the tooltip', () => expect(midSentence('Linked “the kitten”')).toBe('linked “the kitten”'));
});
```

- [x] **Step 2: See it fail**, then create `undoKeys.ts` and see it pass. `rtk npx vitest run --config client/vitest.config.ts client/src/components/project/undoKeys.test.ts`

```ts
export type UndoDirection = 'undo' | 'redo';

type Press = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>;
/** What a key press asks of the project. In a text field the keys belong to the browser or its editor. */
export function undoShortcut(event: Press, inText: boolean): UndoDirection | undefined {
  if (event.defaultPrevented || event.altKey || inText || !(event.metaKey || event.ctrlKey)) return undefined;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey ? 'redo' : undefined;
}

const TEXT = 'textarea, [contenteditable="true"], input:not([type=checkbox], [type=radio], [type=range], [type=button])';
export const isTextField = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(TEXT));

/** "Linked “the kitten”" as it reads after "Undo: ". */
export const midSentence = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);
```

- [x] **Step 3: Create `useProjectUndo.ts`**

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';
import type { ToolHistory } from '../writing/FloatingTools';
import type { ScriptDraftState } from '../writing/ScriptEditor';
import { isTextField, midSentence, undoShortcut, type UndoDirection } from './undoKeys';

type Steps = Partial<Record<UndoDirection, { id: string; label: string }>>;

/** Undo and redo of this tab's saved edits. `busy` while one runs: nothing may be typed over the project it brings. */
export function useProjectUndo(deps: {
  project: FilmProject;
  /** Off where another undo is in charge, such as the cut's. */
  enabled: boolean;
  /** Saves every open editor; false when one could not be saved. */
  flush: () => Promise<boolean>;
  scriptDraftState: () => ScriptDraftState;
  onUpdate: (project: FilmProject) => void;
}): { history?: ToolHistory; busy: boolean } {
  const { project, enabled } = deps;
  const latest = useRef(deps);
  latest.current = deps;
  const url = `/api/projects/${encodeURIComponent(project.id)}/undo`;
  const [steps, setSteps] = useState<Steps>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    apiJson<{ history: Steps }>(url).then(({ history }) => { if (active) setSteps(history); }).catch(() => {});
    return () => { active = false; };
  }, [url, project.revision]);

  const run = useCallback(async (direction: UndoDirection) => {
    if (running.current) return;
    running.current = true;
    const focused = document.activeElement;
    setBusy(true);
    try {
      if (!(await latest.current.flush())) return void toast.warning('Finish or fix your open edits first.');
      // What was just saved is the last action now.
      const { history } = await apiJson<{ history: Steps }>(url);
      // A draft that cannot be saved yet would later be saved over the undone script.
      if (latest.current.scriptDraftState() !== 'saved') return void toast.warning('Finish the change in the script first.');
      const step = history[direction];
      if (!step) return setSteps(history);
      const result = await apiJson<{ project: FilmProject; history: Steps }>(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases: true,
        body: JSON.stringify({ direction, stepId: step.id }),
      });
      latest.current.onUpdate(result.project);
      setSteps(result.history);
      toast.info(`${direction === 'undo' ? 'Undid' : 'Redid'}: ${midSentence(step.label)}`);
    } catch (error) {
      toast.warning(error instanceof Error ? error.message : 'Nothing was changed.');
    } finally {
      running.current = false;
      setBusy(false);
      // The page is inert meanwhile, which drops the focus.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus({ preventScroll: true });
      });
    }
  }, [url]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = undoShortcut(event, isTextField(event.target));
      if (!direction || document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')) return;
      event.preventDefault();
      void run(direction);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, run]);

  const tool = (direction: UndoDirection) => {
    const step = steps[direction];
    return step && { label: midSentence(step.label), run: () => void run(direction) };
  };
  return { history: enabled ? { undo: tool('undo'), redo: tool('redo') } : undefined, busy };
}
```

- [x] **Step 4: `FloatingTools.tsx`.** The script-sound plan changes the same file: keep its `play` prop, and put the pair first in the bar.

```diff
@@ -1 +1 @@
-import { ArrowRight, Images, Sparkles, type LucideIcon } from 'lucide-react';
+import { ArrowRight, Images, Redo2, Sparkles, Undo2, type LucideIcon } from 'lucide-react';
@@ -12,0 +13,2 @@
+export interface ToolHistory { undo?: { label: string; run: () => void }; redo?: { label: string; run: () => void } }
+
@@ -14 +16,2 @@
-export function FloatingTools({ next, asking, onAsk, bottom }: {
+export function FloatingTools({ history, next, asking, onAsk, bottom }: {
+  history?: ToolHistory;
@@ -28,0 +32,4 @@
+      {(history?.undo || history?.redo) && <>
+        <Tool icon={Undo2} label={history.undo ? `Undo: ${history.undo.label}` : 'Nothing to undo'} disabled={!history.undo} keys="Meta+Z Control+Z" onClick={() => history.undo?.run()} />
+        <Tool icon={Redo2} label={history.redo ? `Redo: ${history.redo.label}` : 'Nothing to redo'} disabled={!history.redo} keys="Meta+Shift+Z Control+Shift+Z" onClick={() => history.redo?.run()} />
+      </>}
@@ -36,2 +43,2 @@
-function Tool({ icon: Icon, label, count, pressed, onClick }: {
-  icon: LucideIcon; label: string; count?: number; pressed?: boolean; onClick: () => void;
+function Tool({ icon: Icon, label, count, pressed, disabled, keys, onClick }: {
+  icon: LucideIcon; label: string; count?: number; pressed?: boolean; disabled?: boolean; keys?: string; onClick: () => void;
@@ -43,0 +51,3 @@
+      // Keeps the focus and its place when the last step is undone.
+      aria-disabled={disabled || undefined}
+      aria-keyshortcuts={keys}
@@ -48,0 +59 @@
+        disabled && 'cursor-default text-text-muted opacity-50 hover:bg-transparent',
```

- [x] **Step 5: `WritingWorkspace.tsx`.** The hook goes right after `inCut`; the page and the cast panel are locked while it runs, and the cast column leaves room for five tools.

```diff
@@ -3,0 +4 @@
+import { useProjectUndo } from '../project/useProjectUndo';
@@ -1472,0 +1474,7 @@
+  const undo = useProjectUndo({
+    project,
+    enabled: !room && !inCut,
+    flush: flushBeforeSwitch,
+    scriptDraftState: () => readScriptDraft.current?.() ?? 'saved',
+    onUpdate: commitProjectUpdate,
+  });
@@ -1632 +1640 @@
-        inert={room ? true : undefined}
+        inert={room || undo.busy ? true : undefined}
@@ -1781,6 +1789 @@
-              {!showScriptStart && (
-                <div data-art-exclusion className={`${PAGE_COLUMN} pt-6`}>
-                  <StepTitle className="mb-5" pill={writingPill('script', storyCard?.scripts ?? [], scriptId)} status={scriptReminders}>Script</StepTitle>
-                </div>
-              )}
-              <div className={`pb-6 lg:pb-8 ${PAGE_GRID}`}>
+              <div className={`pt-6 pb-6 lg:pb-8 ${PAGE_GRID}`}>
@@ -1787,0 +1791,4 @@
+                  <>
+                  <div data-art-exclusion className={PAGE_COLUMN}>
+                    <StepTitle className="mb-5" pill={writingPill('script', storyCard?.scripts ?? [], scriptId)} status={scriptReminders}>Script</StepTitle>
+                  </div>
@@ -1806,0 +1814 @@
+                  </>
@@ -1964,0 +1973 @@
+          history={undo.history}
@@ -1980 +1989 @@
-        actions={castActions}
+        actions={undo.busy ? { ...castActions, busy: true } : castActions}
@@ -2039 +2048 @@
-const TOOLS_SPACE = 164;
+const TOOLS_SPACE = 256;
```

- [x] **Step 6: Write the e2e spec**

```ts
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, replaceScriptScenes } from './fixtures';

/** Longer than autosave waits, so an old draft written back would have landed by then. */
const AUTOSAVE = 3000;

async function film(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const harbour = await createAsset(request, base, { name: 'Harbour', category: 'environment' });
  const mara = await createAsset(request, base, { name: 'Mara', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const says = (id: string, line: string) => ({ id, kind: 'dialogue', speakerId: mara.id, speaker: 'MARA', line, channel: 'on_screen' });
  const scenes = [{ id: 'sc_1', setting: 'EXT', locationId: harbour.id, timeOfDay: 'NIGHT', objective: '', elements: [says('d1', 'Wait!'), says('d2', 'Stay.')] }];
  const saved = await replaceScriptScenes(request, await load(), script, scenes);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const lines = async () => (await load()).nodes[script.id].artifacts.scenes[0].elements.map((beat: any) => beat.line);
  const open = async (target: Page) => {
    await target.goto(`/?projectId=${project.id}&workspace=linear`);
    await target.getByRole('button', { name: 'Script', exact: true }).first().click();
    await expect(target.locator('#dialogue-d1')).toBeVisible();
  };
  await open(page);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  return { load, lines, open, mara, undo: tools.getByRole('button', { name: /^(Undo: |Nothing to undo)/ }), redo: tools.getByRole('button', { name: /^(Redo: |Nothing to redo)/ }) };
}

test('undo takes typing back for good, survives a reload, and redo brings it again', async ({ page, request, project }) => {
  const { lines, undo, redo } = await film(page, request, project);
  const line = page.locator('#dialogue-d1');
  await expect(undo).toHaveCount(0);
  await line.fill('Wait for me!');
  await expect.poll(lines).toEqual(['Wait for me!', 'Stay.']);
  await expect(undo).toHaveAccessibleName(/^Undo: edited a dialogue line in EXT\. HARBOUR/);
  await page.reload();
  await page.getByRole('button', { name: 'Script', exact: true }).first().click();
  await undo.click();
  await expect(line).toHaveValue('Wait!');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['Wait!', 'Stay.']);
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  await redo.click();
  await expect(line).toHaveValue('Wait for me!');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['Wait for me!', 'Stay.']);
});

test('undo saves what is still being typed first, and takes that back', async ({ page, request, project }) => {
  const { lines, undo } = await film(page, request, project);
  await page.locator('#dialogue-d1').fill('First.');
  await expect(undo).toBeVisible();
  await page.locator('#dialogue-d2').fill('Second.');
  await undo.click();
  await expect(page.locator('#dialogue-d2')).toHaveValue('Stay.');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['First.', 'Stay.']);
});

test('another tab keeps its line, and a line it changed again is not overwritten', async ({ page, request, project, context }) => {
  const { lines, open, undo } = await film(page, request, project);
  const other = await context.newPage();
  await page.locator('#dialogue-d1').fill('Mine.');
  await expect.poll(lines).toEqual(['Mine.', 'Stay.']);
  await open(other);
  await other.locator('#dialogue-d2').fill('Theirs.');
  await expect.poll(lines).toEqual(['Mine.', 'Theirs.']);
  await undo.click();
  await expect.poll(lines).toEqual(['Wait!', 'Theirs.']);

  await page.locator('#dialogue-d1').fill('Mine again.');
  await expect.poll(lines).toEqual(['Mine again.', 'Theirs.']);
  await expect(other.locator('#dialogue-d1')).toHaveValue('Mine again.');
  await other.locator('#dialogue-d1').fill('Taken over.');
  await expect.poll(lines).toEqual(['Taken over.', 'Theirs.']);
  await undo.click();
  await expect(page.getByText(/was changed since\. Nothing was changed\./)).toBeVisible();
  expect(await lines()).toEqual(['Taken over.', 'Theirs.']);
});

test('the keys undo the project outside text fields and leave a text field to the browser', async ({ page, request, project }) => {
  const { load, lines, mara, undo } = await film(page, request, project);
  const column = page.getByRole('toolbar', { name: 'Cast and places' });
  await column.getByRole('button', { name: /^All cast and places/ }).click();
  await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: /^Mara/ }).click();
  await page.getByRole('button', { name: 'Edit everything' }).click();
  const names = async () => (await load()).assets[mara.id].aliases ?? [];
  const add = page.getByRole('textbox', { name: 'Add name', exact: true });
  await add.fill('the keeper');
  await add.press('Enter');
  await expect.poll(names).toEqual(['the keeper']);
  await expect(undo).toHaveAccessibleName('Undo: linked “the keeper”');

  await page.locator('#dialogue-d1').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(500);
  expect(await names()).toEqual(['the keeper']);
  await undo.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(names).toEqual([]);
  await expect(page.getByRole('button', { name: 'Remove the keeper' })).toHaveCount(0);
  expect(await lines()).toEqual(['Wait!', 'Stay.']);
});
```

- [x] **Step 7: Check.** `rtk npm --workspace=client run check`, `rtk npm run lint`, then one at a time:

```bash
rtk npx playwright test e2e/project-undo.spec.ts
rtk npx playwright test e2e/step-outline.spec.ts e2e/cast-panel.spec.ts e2e/script-persistence.spec.ts
rtk npx playwright test e2e/project-saving.spec.ts e2e/project-history-actions.spec.ts
```

Look at the bar in both themes at 1440 px and 900 px: five tools must not cover the cast column.
- [x] **Step 8: Document and commit.** Add to `AGENTS.md`: "**Undo**: a route becomes undoable by passing `asStep(req.headers, { label })` to its save. Anything else it writes outside `project.json` is not undone, so do not trash files there." In `docs/project-saving-history.md`, note phase 1 under Increment 3.

`git add client/src e2e/project-undo.spec.ts AGENTS.md docs/project-saving-history.md && git commit -m "Add Undo and Redo to the side tools" -m "$BY"`

---

# Later phases (outlines; each gets its own plan)

**Phase 2: shot plans, scene fields, story.** Opt in the shot plan, shot brief, scene and story saves with labels; add their texts to `typingTarget`. *Risks:* `PrevisShotWorkspace` seeds its camera draft once, so an undone camera needs a new editor key or autosave writes it back. Nodes needs the buttons too.

**Phase 3: picks.** Takes, keyframes, looks, previs picks. *Risks:* a job may pick its own result, which must not become the user's step; undoing a pick must keep the generated take; picks belong to a cut that may no longer be open.

**Phase 4: variants.** `activateNodeVariant` as one step with its `sceneEdits` hand-over, then drop the "Switch to that script first" refusal. *Risks:* clips today yield as derived, but in a switch they are the change itself; `leaveDeletedVariants` must run in reverse; `edges` have no conflict check yet.

**Phase 5: the cut and the layout.** Replace `useAssemblyHistory` and the layout undo with this stack, show the pair in Edit, route its keys here. *Risks:* a drag makes many saves and needs one `step` id; the editor's instant local undo becomes a request; clip edits must conflict per field, not per clip.

## Known limits of phase 1

- The first save of a new script makes its node in an unrecorded request, so undoing it leaves an empty script.
- Refusing is chosen over guessing: after another tab edits the same line, that step stays blocked, and so do the older ones under it. History still restores.
- A duplicated tab shares the stack of its original. The step id in the request keeps a press from undoing something else than it showed.

## Self-review

- Spec section 6: names its step (tasks 2, 5), text fields keep their own undo (5), no files or jobs touched (3), refusal without a write (3), pair in the bar (5).
- Losing work: tests cover another tab, a background job, the same line, a scene, a clip and a person in use, a double press.
- Names agree across tasks: `asStep`, `SaveOptions`, `history`, `step`, `ToolHistory`.
