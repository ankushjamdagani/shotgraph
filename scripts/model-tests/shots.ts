import type { FilmKey } from './shared.js';

/** Ten shots of several sizes, inside and outside. None is filmed from a vehicle: its camera is bolted on. */
export const SKETCHED_SHOTS: ReadonlyArray<{ film: FilmKey; shot: string }> = [
  ...['room-1', 'room-2', 'room-3', 'room-4'].map((shot) => ({ film: 'room' as const, shot })),
  ...['car-1', 'car-2', 'car-3', 'car-4'].map((shot) => ({ film: 'car' as const, shot })),
  { film: 'street', shot: 'street-1' }, { film: 'land', shot: 'land-2' },
];
