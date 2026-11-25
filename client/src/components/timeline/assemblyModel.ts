export interface AssemblyShot {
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
  const shot = shots.find((s) => s.id === item.shotId);
  return shot
    ? item.start + item.duration > shot.duration + 0.00001
    : !item.shotId &&
        item.start + item.duration >
          (shots.length?assemblyDuration(shots):item.start+item.duration) + 0.00001;
}
export function assemblyDuration(shots:AssemblyShot[],items:AssemblyItem[]=[]){return shots.length?shots.reduce((sum,s,index)=>sum+s.duration-(index<shots.length-1?s.transition?.duration??0:0),0):Math.max(0,...items.filter(i=>!i.shotId).map(i=>i.start+i.duration));}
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
