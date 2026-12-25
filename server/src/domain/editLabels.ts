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
