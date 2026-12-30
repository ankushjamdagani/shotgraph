import type { PlacePlan, PlacePlanObject } from '../../domain/placePlan.js';

type Range = [number, number];
/** Two faces this close flicker into each other when seen from across a street. */
const SAME_PLANE = 0.003;
const STEP = 0.006;

function extents(object: PlacePlanObject, grow: number): Range[] {
  const turn = (object.turn * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [w, h, d] = object.size;
  return [w * cos + d * sin, h, w * sin + d * cos].map((size, axis) => [
    object.center[axis] - size / 2 - grow,
    object.center[axis] + size / 2 + grow,
  ]);
}

function shareFace(a: Range[], b: Range[]): boolean {
  return [0, 1, 2].some((axis) =>
    [0, 1].some((side) => Math.abs(a[axis][side] - b[axis][side]) < SAME_PLANE)
    && [0, 1, 2].every((other) => other === axis
      || Math.min(a[other][1], b[other][1]) > Math.max(a[other][0], b[other][0])));
}

/**
 * Plans put things exactly level: a drain in the road, paving in a lawn. Drawn as they are, either
 * could show. The smaller of the two grows by a few millimetres so that it always does.
 */
function growToSeparate(objects: readonly PlacePlanObject[]): Map<string, number> {
  const volume = (o: PlacePlanObject) => o.size[0] * o.size[1] * o.size[2];
  const grown = new Map<string, number>();
  const placed: Range[][] = [];
  for (const object of [...objects].sort((a, b) => volume(b) - volume(a))) {
    let grow = 0;
    while (placed.some((other) => shareFace(extents(object, grow), other))) grow += STEP;
    grown.set(object.id, grow);
    placed.push(extents(object, grow));
  }
  return grown;
}

/** What rises higher than this can hide something behind it. Ground, roads and mats lie lower. */
const RISES = 0.3;

/**
 * One box stands for a whole window front, a tree crown or a row of masts. The camera sees through or past those in
 * the finished set, so their boxes must not hide what is behind them.
 */
const seesThrough = (object: PlacePlanObject) => !object.solid && object.center[1] + object.size[1] / 2 > RISES;

/** The plan as plain boxes: shows every camera before a model spends time on detail. */
export function planBoxes(plan: PlacePlan): Record<string, unknown> {
  const shades = ['#d8d3c8', '#d9bf97', '#a9c3d1', '#d3a996', '#b3c7a2'];
  const materials = Object.fromEntries(shades.flatMap((color, i) => [
    [`shade${i}`, { type: 'paint', color, rough: 0.9, wear: 0 }],
    [`clear${i}`, { type: 'glass', tint: color, opacity: 0.16 }],
  ]));
  const parts = [...new Set(plan.objects.map((o) => o.part))];
  const grown = growToSeparate(plan.objects);
  const nodes = plan.objects.map((o) => ({
    id: o.id,
    type: 'group',
    at: o.center,
    rot: [0, o.turn, 0],
    children: [
      {
        type: 'box',
        at: [0, 0, 0],
        size: o.size.map((n) => n + 2 * grown.get(o.id)!),
        bevel: 0,
        material: `${seesThrough(o) ? 'clear' : 'shade'}${parts.indexOf(o.part) % shades.length}`,
      },
    ],
  }));
  const [x, z] = [0, 1].map((i) => (plan.area.min[i] + plan.area.max[i]) / 2);
  const reach = Math.max(plan.area.max[0] - plan.area.min[0], plan.area.max[1] - plan.area.min[1]) / 2;
  // The sun's shadows cover 5 to 200 m. A kitchen is smaller than that, open land may be larger.
  const lit = Math.min(200, Math.max(5, Math.ceil(reach)));
  const environment = {
    sky: [[0, '#b9c6d2'], [0.5, '#e4e6e6'], [1, '#8b8780']],
    skyLight: 1,
    ambient: { sky: '#e8eef5', ground: '#a8a29a', intensity: 2.2 },
    sun: { color: '#fff3e0', intensity: 3, from: [x + 30, 45, z + 20], center: [x, 0, z], size: lit },
    fog: { color: '#e4e6e6', near: 80, far: 300 },
    exposure: 1,
  };
  return { environment, materials, components: {}, nodes };
}
