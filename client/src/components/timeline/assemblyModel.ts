export interface AssemblyShot {
  angle?: string;
  panelOrigin?: { ownerId: string; itemId: string };
  thumbnail?: string;
  volume?:number;
  transition?:{kind:'dissolve'|'fade-black';duration:number};
  id: string;
  nodeId?: string;
  sceneId?: string;
  takeId?: string;
  sourceDuration?: number;
  videoSourceDuration?: number;
  plannedSceneDuration?: number;
  placeholder?: boolean;
  scene: string;
  name: string;
  duration: number;
  take: string;
  trimStart?: number;
}
export interface AssemblyItem {
  id: string;
  placeholder?: boolean;
  nodeId?: string;
  sourceStart?: number;
  sourceDuration?: number;
  fadeIn?: number;
  fadeOut?: number;
  lane: string;
  name: string;
  shotId?: string;
  start: number;
  duration: number;
  text?: string;
  kind?: 'text' | 'audio' | 'overlay';
  align?: 'left' | 'center' | 'right';
  font: string;
  size: number;
  color: string;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  volume: number;
  fade: number;
  blendMode?: 'normal' | 'screen' | 'multiply' | 'additive';
  /** Repeats the source to fill the item (music beds). */
  loop?: boolean;
  source?: string;
  mediaType?: string;
}
export const sampleShots: AssemblyShot[] = [
  {
    id: 'arrival',
    scene: '01 · Arrival',
    name: 'The platform',
    duration: 6,
    take: 'Take 02',
  },
  {
    id: 'encounter',
    scene: '02 · Encounter',
    name: 'A familiar face',
    duration: 8,
    take: 'Take 01',
  },
  {
    id: 'departure',
    scene: '03 · Departure',
    name: 'Last train home',
    duration: 6,
    take: 'Take 03',
  },
];
const base = {
  font: 'sans-serif',
  size: 32,
  color: '#ffffff',
  x: 50,
  y: 75,
  scale: 100,
  opacity: 100,
  volume: 75,
  fade: 0,
};
export const sampleItems: AssemblyItem[] = [
  {
    ...base,
    id: 'title',
    kind: 'text',
    lane: 'Text',
    name: 'Opening title',
    text: 'LAST TRAIN HOME',
    shotId: 'arrival',
    start: 1,
    duration: 4,
  },
  {
    ...base,
    id: 'music',
    kind: 'audio',
    lane: 'Music',
    name: 'Night journey',
    start: 0,
    duration: 20,
    fade: 1,
  },
  {
    ...base,
    id: 'sound',
    kind: 'audio',
    lane: 'Station ambience',
    name: 'Platform atmosphere',
    shotId: 'encounter',
    start: 0,
    duration: 7,
  },
  {
    ...base,
    id: 'overlay',
    kind: 'overlay',
    lane: 'Overlays',
    name: 'End frame',
    shotId: 'departure',
    start: 4,
    duration: 2,
    opacity: 65,
  },
];
export function shotStart(shots: AssemblyShot[], id?: string) {
  const index = shots.findIndex((s) => s.id === id);
  return index < 0
    ? 0
    : shots.slice(0, index).reduce((sum, s) => sum + s.duration - (s.transition?.duration ?? 0), 0);
}
export function itemStart(shots: AssemblyShot[], item: AssemblyItem) {
  return shotStart(shots, item.shotId) + item.start;
}
export function overruns(shots: AssemblyShot[], item: AssemblyItem) {
  const shot = shots.find((entry) => entry.id === item.shotId);
  return Boolean(shot && item.start + item.duration > shot.duration + 0.00001);
}
export function assemblyDuration(shots: AssemblyShot[], items: AssemblyItem[] = []) {
  const picture = shots.reduce((sum, shot, index) => sum + shot.duration - (index < shots.length - 1 ? shot.transition?.duration ?? 0 : 0), 0);
  return Math.max(picture, ...items.filter((item) => !item.shotId).map((item) => item.start + item.duration));
}
export function assemblyGroups(shots:AssemblyShot[]){const groups:{key:string;scene:string;shots:AssemblyShot[]}[]=[];for(const shot of shots){let group=groups.at(-1);const scene=shot.sceneId??shot.scene;if(!group||group.scene!==scene){group={key:shot.id,scene,shots:[]};groups.push(group);}group.shots.push(shot);}return groups;}
export function snapTime(value:number,fps:number,targets:number[],threshold=.08){const nearest=targets.reduce((best,t)=>Math.abs(t-value)<Math.abs(best-value)?t:best,Infinity);return Math.round((Math.abs(nearest-value)<=threshold?nearest:value)*fps)/fps;}

/** Preserve transitions after a reorder, fitting both overlaps into each clip. */
export function reconcileAssemblyTransitions(shots: AssemblyShot[], fps: number): AssemblyShot[] {
  let incoming = 0;
  return shots.map((shot, index) => {
    const next = shots[index + 1];
    const frames = Math.max(1, Math.round(shot.duration * fps));
    const nextFrames = next ? Math.max(1, Math.round(next.duration * fps)) : 0;
    const available = Math.max(0, Math.min(frames - 1, frames - incoming, nextFrames - 1));
    const outgoing = shot.transition && next
      ? Math.min(Math.max(1, Math.round(shot.transition.duration * fps)), available)
      : 0;
    incoming = outgoing;
    if (!shot.transition) return shot;
    if (!outgoing) return { ...shot, transition: undefined };
    const duration = outgoing / fps;
    return duration === shot.transition.duration ? shot : { ...shot, transition: { ...shot.transition, duration } };
  });
}

export function trimShortcut(event: { key: string; shiftKey: boolean }, fps: number) {
  const direction = ['.', '>'].includes(event.key) ? 1 : [',', '<'].includes(event.key) ? -1 : 0;
  if (!direction) return;
  return { edge: event.shiftKey ? 'start' as const : 'end' as const, delta: direction / fps };
}

export function trimPlacement(shot: AssemblyShot, edge: 'start' | 'end', delta: number, minimum: number,
  duration = shot.duration, trim = shot.trimStart ?? 0): AssemblyShot {
  if (edge === 'end') {
    const available = shot.sourceDuration === undefined ? Infinity : shot.sourceDuration - trim;
    return { ...shot, duration: Math.max(minimum, Math.min(available, duration + delta)) };
  }
  const applied = Math.max(-trim, Math.min(duration - minimum, delta));
  return { ...shot, trimStart: trim + applied, duration: duration - applied };
}

/** The shot on screen at a time. Where two overlap in a transition, the one coming in. */
export function shotAt(shots: AssemblyShot[], time: number): AssemblyShot | undefined {
  let start = 0;
  let found = shots[0];
  for (const shot of shots) {
    if (start > time + 0.00001) break;
    found = shot;
    start += shot.duration - (shot.transition?.duration ?? 0);
  }
  return found;
}

/** Moves one edge of a shot by `delta` seconds; the shots after it close up. `from` holds the shot as a drag began. */
export function trimShots(shots: AssemblyShot[], id: string, edge: 'start' | 'end', delta: number,
  { fps, from, snapTo }: { fps: number; from?: { duration: number; trim: number }; /** Also stops at the playhead and at other cuts. */ snapTo?: number }): AssemblyShot[] {
  const index = shots.findIndex((shot) => shot.id === id);
  if (index < 0) return shots;
  const shot = shots[index];
  const duration = from?.duration ?? shot.duration;
  const minimum = Math.max(1 / fps, (shots[index - 1]?.transition?.duration ?? 0) + (shot.transition?.duration ?? 0) + 1 / fps);
  const boundary = shotStart(shots, id) + (edge === 'end' ? duration : 0);
  const others = shots.filter((other) => other.id !== id).flatMap((other) => [shotStart(shots, other.id), shotStart(shots, other.id) + other.duration]);
  const moved = from && snapTo !== undefined
    ? snapTime(boundary + delta, fps, [snapTo, ...others], 0.08) - boundary
    : Math.round(delta * fps) / fps;
  return shots.map((other) => (other.id === id ? trimPlacement(shot, edge, moved, minimum, duration, from?.trim ?? shot.trimStart ?? 0) : other));
}

export type JoinKind = 'cut' | 'dissolve' | 'fade-black';

/** How a shot goes over into the next one. A new transition lasts half a second, or less between short shots. */
export function joinShots(shots: AssemblyShot[], id: string, kind: JoinKind, fps: number): AssemblyShot[] {
  return shots.map((shot, index) => {
    if (shot.id !== id) return shot;
    if (kind === 'cut' || !shots[index + 1]) return { ...shot, transition: undefined };
    const duration = Math.max(1 / fps, Math.floor(Math.min(0.5, shot.duration / 3, shots[index + 1].duration / 3) * fps) / fps);
    return { ...shot, transition: { kind, duration } };
  });
}

/** Moves a shot so that it stands before the one now at `slot`; `slot` can be one past the last. */
export function placeShot(shots: AssemblyShot[], id: string, slot: number, fps: number): AssemblyShot[] {
  const from = shots.findIndex((shot) => shot.id === id);
  const to = slot > from ? slot - 1 : slot;
  if (from < 0 || to === from || to < 0 || to >= shots.length) return shots;
  const next = [...shots];
  const [shot] = next.splice(from, 1);
  next.splice(to, 0, shot);
  return reconcileAssemblyTransitions(next, fps);
}

/** Drags a placed sound, title or overlay, or one of its ends. `from` is the item as the drag began. */
export function dragItem(item: AssemblyItem, edge: 'move' | 'start' | 'end', delta: number, fps: number, from: AssemblyItem = item): AssemblyItem {
  if (edge === 'move') return { ...item, start: Math.max(0, from.start + delta) };
  const source = from.sourceStart ?? 0;
  if (edge === 'end') {
    const longest = from.sourceDuration === undefined ? 120 : from.sourceDuration - source;
    return { ...item, duration: Math.max(1 / fps, Math.min(longest, from.duration + delta)) };
  }
  const change = Math.max(-from.start, -source, Math.min(from.duration - 1 / fps, delta));
  return { ...item, start: from.start + change, sourceStart: source + change, duration: from.duration - change };
}

/** The nearest time to `time` that shows this shot. */
export function insideShot(shots: AssemblyShot[], id: string, time: number, fps: number): number {
  const shot = shots.find((entry) => entry.id === id);
  if (!shot) return time;
  const start = shotStart(shots, id);
  return Math.max(start, Math.min(start + shot.duration - (shot.transition?.duration ?? 0) - 1 / fps, time));
}

/** Changes one placed item. What it says and how it is set belong to its source, so every placement of that follows. */
export function patchItems(items: AssemblyItem[], target: AssemblyItem, patch: Partial<AssemblyItem>): AssemblyItem[] {
  const shared = Object.fromEntries((['text', 'font', 'size', 'color', 'align', 'name'] as const).flatMap((key) => (patch[key] === undefined ? [] : [[key, patch[key]]])));
  return items.map((item) => (item.id === target.id ? { ...item, ...patch }
    : (item.nodeId ?? item.id) === (target.nodeId ?? target.id) ? { ...item, ...shared } : item));
}
