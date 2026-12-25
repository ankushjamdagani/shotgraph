import type { ProjectAsset } from './assets.js';
import type { CastChange } from './castChanges.js';
import type { ScreenplayScene, ScriptBeat } from './screenplay.js';
import { stableStringify } from './shotBundle.js';
import type { ShotPlan } from './storyboard.js';

const LINE: Record<ScriptBeat['kind'], string> = { action: 'an action line', dialogue: 'a dialogue line', silence: 'a silence', cue: 'a cue' };
/** Voice takes are the server's own and no edit. */
const text = (value: unknown) => stableStringify(JSON.parse(JSON.stringify(value ?? null, (key, entry) => (key === 'voice' ? undefined : entry))));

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

interface EditedNode {
  stage: string;
  title: string;
  versionLabel?: string;
  shotList?: ShotPlan[];
  artifacts: object;
}
/** What each field is called when it alone was edited, by the kind of node it is on. */
const FIELD_LABELS: Record<string, Record<string, string>> = {
  ideation: { creativeBrief: 'Changed the brief', ideaTurns: 'Answered a question about the idea', pitch: 'Edited the idea', prompt: 'Edited the idea' },
  story: { creativeBrief: 'Changed the brief', payoff: 'Edited the ending', structure: 'Changed the shape of the story', feel: 'Changed the feel of the story', pace: 'Changed the pace of the story', synopsis: 'Edited the story' },
  treatment: { treatment: 'Edited the look' },
  scene: { plannedDurationSec: 'Changed the length of', lookShift: 'Changed the look of', sceneNotes: 'Edited the notes of', environment: 'Changed the setting of', continuity: 'Edited the continuity of', aspectRatio: 'Changed the frame shape of' },
  previs: { previsDetailLevel: 'Changed the detail of the previs', lightRig: 'Changed the light', places: 'Changed the light' },
  shot: { prompt: 'Edited the direction of', extraDirection: 'Edited the direction of', shotPerformanceBeatIds: 'Changed the lines played in' },
  footage: { actionAlignment: 'Lined up a take' },
};
const ANY_EDIT: Record<string, string> = { ideation: 'Edited the idea', story: 'Edited the story', treatment: 'Edited the look', scene: 'Edited' };

/** The label of a saved node edit. Nothing for a save that is no edit of the film, such as another AI model. */
export function describeNodeEdit(before: EditedNode, after: EditedNode): { label: string; detail?: string } | undefined {
  const same = (a: unknown, b: unknown) => text(a) === text(b);
  const named = (label: string) => ({ label: /(of|in|Edited)$/.test(label) ? `${label} ${after.title}` : label });
  if (before.title !== after.title || (after.versionLabel !== undefined && before.versionLabel !== after.versionLabel)) {
    const from = before.title === after.title ? before.versionLabel : before.title;
    return { label: `Renamed ${from || 'a version'} to ${before.title === after.title ? after.versionLabel : after.title}` };
  }
  if (!same(before.shotList, after.shotList)) {
    const { verb, items } = change(before.shotList ?? [], after.shotList ?? []);
    if (verb === 'Moved') return { label: `Moved a shot in ${after.title}` };
    const one = items.length === 1 ? items[0].label?.trim() : undefined;
    return { label: `${verb} ${one ? `the shot ${one}` : items.length > 1 ? `${items.length} shots` : 'a shot'} in ${after.title}` };
  }
  const fields = FIELD_LABELS[after.stage];
  if (!fields) return undefined;
  const flat = (node: EditedNode) => ({ ...node, ...node.artifacts, aspectRatio: (node.artifacts as { metadata?: { aspectRatio?: unknown } }).metadata?.aspectRatio }) as Record<string, unknown>;
  const was = flat(before), now = flat(after);
  const changed = Object.keys(fields).filter((key) => !same(was[key], now[key]));
  const labels = new Set(changed.map((key) => fields[key]));
  if (labels.size === 1) return named([...labels][0]);
  const other = ['angle', 'textContent', 'characters', 'logLine', 'dramaticQuestion', 'formatNotes', 'tags', 'blocking'].some((key) => !same(was[key], now[key]));
  const any = ANY_EDIT[after.stage] ?? 'Edited';
  return labels.size || other ? named(any) : undefined;
}

interface EditedCut {
  sequence: { id: string }[];
  layers: { id: string; kind?: string }[];
}
const LAYER: Record<string, string> = { text: 'a title', sound: 'a sound', overlay: 'a picture' };

/** Labels an edit of the cut by what happened to its clips, or else to the titles, sounds and pictures over them. */
export function describeCutEdit(before: EditedCut, after: EditedCut): string {
  const clips = change(before.sequence, after.sequence), over = change(before.layers, after.layers);
  if (clips.items.length || clips.verb === 'Moved') {
    // A split clip leaves two where there was one.
    if (clips.verb === 'Added' && clips.items.length === 1 && before.sequence.some((clip) => text(clip) !== text(after.sequence.find((other) => other.id === clip.id)))) return 'Split a shot in the cut';
    if (clips.verb === 'Moved') return 'Moved a shot in the cut';
    return `${clips.verb} ${clips.items.length === 1 ? 'a shot' : `${clips.items.length} shots`} in the cut`;
  }
  if (over.items.length) return `${over.verb} ${over.items.length === 1 ? LAYER[over.items[0].kind ?? ''] ?? 'an item' : `${over.items.length} items`} in the cut`;
  return 'Edited the cut';
}
