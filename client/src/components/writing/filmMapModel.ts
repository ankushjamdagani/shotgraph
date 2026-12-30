import type { SceneFlowEntry } from './pipelineFlowModel';

/** How much of the film a scene takes, in seconds. One without shots keeps a place to go to. */
export const sceneSeconds = (scene: Pick<SceneFlowEntry, 'shots'>) =>
  scene.shots.reduce((sum, shot) => sum + shot.durationSec, 0) || 6;

export interface MapScene { x: number; w: number; numbered: boolean }

/** Narrower than this a scene is hard to press. */
const MIN_SCENE = 6;
const NUMBER = 26;

/** The scenes side by side over the width of the page, by their length, and which of them have room for their number. */
export function layMap(seconds: readonly number[], width: number, current: number): MapScene[] {
  const count = seconds.length;
  if (!count || width <= 0) return [];
  const gap = Math.min(5, (width * 0.2) / count);
  const room = Math.max(0, width - gap * (count - 1));
  const min = Math.min(MIN_SCENE, room / count);
  const total = seconds.reduce((sum, sec) => sum + sec, 0);
  const spare = room - min * count;
  let x = 0;
  const scenes = seconds.map((sec) => {
    const w = min + (sec / total) * spare;
    const scene = { x, w, numbered: false };
    x += w + gap;
    return scene;
  });
  const middle = (i: number) => scenes[i].x + scenes[i].w / 2;
  const free = (list: number[]) => list.every((i, k) => !k || middle(i) - middle(list[k - 1]) >= NUMBER);
  const every = (step: number) => scenes.flatMap((_, i) => (i === 0 || (i + 1) % step === 0 ? [i] : []));
  const shown = [1, 5, 10, 20, 50].map(every).find(free) ?? [0];
  for (const i of shown) scenes[i].numbered = Math.abs(middle(i) - middle(Math.min(current, count - 1))) >= NUMBER;
  if (scenes[current]) scenes[current].numbered = true;
  return scenes;
}

const PLACES = ['#c08f74', '#5f7a80'];

/** The colour a scene has on the board and the map: rooms are blue, and a place outdoors keeps one of its own. */
export function sceneColor({ scriptScene: { setting, locationId, slugline } }: Pick<SceneFlowEntry, 'scriptScene'>): string {
  if (String(setting ?? slugline ?? '').toUpperCase().startsWith('INT')) return '#2b4a66';
  const place = locationId || slugline?.replace(/\s+-\s+[^-]*$/, '') || '';
  return PLACES[[...place].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 0) % PLACES.length];
}
