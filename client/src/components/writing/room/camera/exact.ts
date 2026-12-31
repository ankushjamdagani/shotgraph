export type Point = readonly [number, number, number];
const DEG = 180 / Math.PI;

/** Where a camera looks, as somebody would say it: how far it is turned around, and how far up or down it is tilted. */
export function angles(from: Point, to: Point) {
  const [x, y, z] = to.map((value, i) => value - from[i]);
  return { turn: Math.atan2(x, z) * DEG, tilt: Math.atan2(y, Math.hypot(x, z)) * DEG };
}

const LIMIT = 10;
/**
 * The shifts that bring a camera to this place and make it look there. A camera moves aside by itself to keep people in view, and may do so
 * again once it is shifted, so what is still missing is added until it stands right. Gives the nearest it got.
 */
export function shiftsTo(wanted: { position: Point; target: Point }, now: { position: Point; target: Point }, poseWith: (position: [number, number, number], target: [number, number, number]) => { position: Point; target: Point }) {
  let shifts = { position: [...now.position] as [number, number, number], target: [...now.target] as [number, number, number] };
  let best = shifts, nearest = Infinity;
  for (let turn = 0; turn < 8; turn += 1) {
    const pose = poseWith(shifts.position, shifts.target);
    const off = Math.hypot(...(['position', 'target'] as const).flatMap((what) => wanted[what].map((value, i) => value - pose[what][i])));
    if (off < nearest) { nearest = off; best = shifts; }
    if (off < 0.002) break;
    const add = (what: 'position' | 'target') => shifts[what].map((value, i) => Math.min(LIMIT, Math.max(-LIMIT, Number((value + wanted[what][i] - pose[what][i]).toFixed(4))))) as [number, number, number];
    shifts = { position: add('position'), target: add('target') };
  }
  return best;
}

/** What it looks at, as far away as before, once it is turned and tilted like this. */
export function aimed(from: Point, to: Point, { turn, tilt }: { turn: number; tilt: number }): [number, number, number] {
  const far = Math.hypot(...to.map((value, i) => value - from[i])) || 1, flat = far * Math.cos(tilt / DEG);
  return [from[0] + flat * Math.sin(turn / DEG), from[1] + far * Math.sin(tilt / DEG), from[2] + flat * Math.cos(turn / DEG)];
}
