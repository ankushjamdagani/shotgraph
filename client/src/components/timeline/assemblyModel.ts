export interface AssemblyShot {
  id: string;
  nodeId?: string;
  sceneId?: string;
  takeId?: string;
  threeTakeId?: string;
  sourceDuration?: number;
  videoSourceDuration?: number;
  threeSourceDuration?: number;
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
    : shots.slice(0, index).reduce((sum, s) => sum + s.duration, 0);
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
          shots.reduce((total, s) => total + s.duration, 0) + 0.00001;
}
