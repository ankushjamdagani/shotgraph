import type { LucideIcon } from 'lucide-react';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset } from '../../types';
import { assetUses, whereUsed } from '../cast/castModel';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { cardJobs, jobLabel } from '../writing/sceneJobs';
import { shotStages, stageInHand } from '../writing/shotStages';
import { shotStatus, type ShotStatusKind } from '../writing/shotStatus';

/** In the order they are listed. */
export const FIND_GROUPS = ['Shots', 'Scenes', 'Cast and places', 'Script', 'Steps', 'Do'] as const;
export type FindGroup = (typeof FIND_GROUPS)[number];

export interface FindItem {
  id: string;
  group: FindGroup;
  title: string;
  /** Where it is, or what it involves. */
  note?: string;
  /** What it still needs, at the end of the row. */
  state?: string;
  /** Other words it is found by. */
  words?: string;
  /** Listed before anything is typed. */
  suggested?: boolean;
  picture?: { shot: { previewPath?: string; schematicUrl?: string } } | { asset: ProjectAsset } | { icon: LucideIcon };
  run: () => void;
}

/** Rows a group shows; typing on narrows the rest down. */
export const GROUP_ROWS = 5;

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
export const queryWords = (query: string) => fold(query).split(/\s+/).filter(Boolean);

/** Lower is better. Nothing when a word is missing. */
function rank(item: FindItem, words: string[]): number | undefined {
  const title = fold(item.title);
  const all = `${title} ${fold([item.note, item.words].filter(Boolean).join(' '))}`;
  if (!words.every((word) => all.includes(word))) return undefined;
  if (title.startsWith(words[0])) return 0;
  if (words.every((word) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[^\p{L}\p{N}]/gu, '\\$&')}`, 'u').test(title))) return 1;
  return words.every((word) => title.includes(word)) ? 2 : 3;
}

export function findItems(items: readonly FindItem[], query: string): Array<{ group: FindGroup; items: FindItem[]; total: number }> {
  const words = queryWords(query);
  const found = items.flatMap((item, order) => {
    const at = words.length ? rank(item, words) : item.suggested ? 0 : undefined;
    return at === undefined ? [] : [{ item, at, order }];
  }).sort((a, b) => a.at - b.at || a.order - b.order);
  // Before anything is typed, what to do next leads.
  const order = words.length ? FIND_GROUPS : [...FIND_GROUPS].reverse();
  return order.flatMap((group) => {
    const own = found.filter(({ item }) => item.group === group).map(({ item }) => item);
    return own.length ? [{ group, items: words.length ? own.slice(0, GROUP_ROWS) : own, total: own.length }] : [];
  });
}

/** The parts of a title that were typed, to show them stronger. */
export function markWords(title: string, query: string): Array<{ text: string; hit: boolean }> {
  const words = queryWords(query);
  const letters = [...title];
  const folded = letters.map(fold);
  const hit = letters.map(() => false);
  for (const word of words) {
    for (let from = 0; from < letters.length; from++) {
      let text = '';
      let to = from;
      while (to < letters.length && text.length < word.length) text += folded[to++];
      if (text === word) hit.fill(true, from, to);
    }
  }
  return letters.reduce<Array<{ text: string; hit: boolean }>>((parts, letter, i) => {
    const last = parts[parts.length - 1];
    if (last && last.hit === hit[i]) last.text += letter;
    else parts.push({ text: letter, hit: hit[i] });
    return parts;
  }, []);
}

const NEXT: Partial<Record<ShotStatusKind, string>> = {
  describe: 'Describe', set_camera: 'Set up the camera of', check_camera: 'Check the camera of', make_frame: 'Make a frame of',
  pick_frame: 'Approve the frame of', make_take: 'Make a take of', pick_take: 'Pick a take for',
};
const KIND: Record<string, string> = { character: 'Person', environment: 'Place' };

const lineOf = (beat: ScriptBeat): [text: string, kind: string] | undefined =>
  beat.kind === 'dialogue' ? [beat.line, beat.speaker]
    : beat.kind === 'action' ? [beat.description, 'action']
      : beat.kind === 'cue' ? [beat.description, 'sound'] : undefined;

/** Everything in the film that has a name or says something, and what can be done to its shots. */
export function filmFinds(project: FilmProject, flow: PipelineFlowModel, go: {
  shot: (sceneIndex: number, planId: string) => void;
  scene: (sceneIndex: number) => void;
  asset: (id: string) => void;
  line: (sceneIndex: number, beatId: string) => void;
}): FindItem[] {
  const items: FindItem[] = [];
  for (const scene of flow.scenes) {
    const { index, shots, scriptScene } = scene;
    const n = index + 1;
    shots.forEach((shot, i) => {
      const { plan } = shot;
      if (!plan) return;
      const where = `Scene ${n}, shot ${i + 1}`;
      const stage = stageInHand(shot);
      const status = shotStatus(shot);
      const run = () => go.shot(index, plan.id);
      items.push({
        id: `shot:${scriptScene.id}:${plan.id}`, group: 'Shots', title: shot.label, note: where, words: plan.action, picture: { shot }, run,
        state: !stage ? 'Done' : shotStages(shot)[stage] === 'review' || status.kind === 'working' || status.kind === 'failed' ? status.label : `Needs a ${stage}`,
      });
      const verb = NEXT[status.kind];
      if (verb) {
        items.push({ id: `do:${scriptScene.id}:${plan.id}`, group: 'Do', title: `${verb} ${shot.label}`, run,
          note: status.kind === 'make_take' ? 'Shows the cost before it starts' : where });
      }
    });
    const job = cardJobs(scene)[0];
    items.push({
      id: `scene:${scriptScene.id}`, group: 'Scenes', title: scriptScene.slugline || 'Untitled', words: scriptScene.objective,
      note: `Scene ${n}, ${shots.length ? `${shots.length} ${shots.length === 1 ? 'shot' : 'shots'}` : 'no shots yet'}`,
      state: job && jobLabel(job, scene).label, picture: { shot: shots[0] ?? {} }, run: () => go.scene(index),
    });
    for (const beat of scriptScene.elements ?? []) {
      const line = lineOf(beat);
      if (line?.[0].trim()) items.push({ id: `line:${scriptScene.id}:${beat.id}`, group: 'Script', title: line[0], note: `Scene ${n}, ${line[1]}`, run: () => go.line(index, beat.id) });
    }
  }
  for (const asset of Object.values(project.assets ?? {})) {
    const used = whereUsed(assetUses(project, flow, asset.id), flow.scenes.length);
    items.push({
      id: `asset:${asset.id}`, group: 'Cast and places', title: asset.name, words: [...(asset.aliases ?? []), ...(asset.tags ?? [])].join(' '),
      note: `${KIND[asset.category] ?? 'Prop'}, ${used[0].toLocaleLowerCase()}${used.slice(1)}`, picture: { asset }, run: () => go.asset(asset.id),
    });
  }
  return items;
}
