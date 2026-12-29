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

/** Approved cameras. Another one replaces the old as a whole: a mix of the two would show one camera's pictures for the other. */
export const SNAPSHOTS = ['approvedRehearsal', 'sourceRehearsal'];
const isOther = (before: unknown, after: unknown) => isRecord(before) && isRecord(after) && before.id !== after.id;

/** What differs between two saved projects, per field and per list item. Both must be plain JSON. */
export function diffProject(
  before: unknown, after: unknown, ignored: (path: ChangePath) => boolean = () => false,
  path: PathStep[] = [], out: ProjectChange[] = [],
): ProjectChange[] {
  if (before === after || ignored(path)) return out;
  if (isRecord(before) && isRecord(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const next = [...path, key];
      if (key in before && key in after && !(SNAPSHOTS.includes(key) && isOther(before[key], after[key]))) diffProject(before[key], after[key], ignored, next, out);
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
        const was = old.get(id), is = now.get(id);
        // Another kind of thing under the same id: put back whole, with what the ignored fields held.
        const replaced = isRecord(was) && isRecord(is) && was.kind !== is.kind;
        if (old.has(id) && now.has(id) && !replaced) diffProject(was, is, ignored, next, out);
        else out.push({ kind: 'value', path: next, before: was, after: is });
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
  /** Whether something the step changed is still as it left it. */
  same: (change: ValueChange, current: unknown) => boolean;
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
      } else if (readPath(target, change.path.slice(0, -1)) !== undefined && rules.same(change, current)) write(target, change);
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
