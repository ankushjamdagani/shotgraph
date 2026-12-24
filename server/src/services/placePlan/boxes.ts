import type { PlacePlan } from '../../domain/placePlan.js';

/** The plan as plain boxes: shows every camera before a model spends time on detail. */
export function planBoxes(plan: PlacePlan): Record<string, unknown> {
  const shades = ['#8d8a84', '#a39a8c', '#7f8a8f', '#9c8f86', '#879080'];
  const materials = Object.fromEntries(
    shades.map((color, i) => [`shade${i}`, { type: 'paint', color, rough: 0.9, wear: 0 }]),
  );
  const parts = [...new Set(plan.objects.map((o) => o.part))];
  const nodes = plan.objects.map((o) => ({
    id: o.id,
    type: 'group',
    at: o.center,
    rot: [0, o.turn, 0],
    children: [
      {
        type: 'box',
        at: [0, 0, 0],
        size: o.size,
        bevel: 0,
        material: `shade${parts.indexOf(o.part) % shades.length}`,
      },
    ],
  }));
  const [x, z] = [0, 1].map((i) => (plan.area.min[i] + plan.area.max[i]) / 2);
  const reach = Math.max(plan.area.max[0] - plan.area.min[0], plan.area.max[1] - plan.area.min[1]) / 2;
  const environment = {
    sky: [[0, '#b9c6d2'], [0.5, '#e4e6e6'], [1, '#8b8780']],
    skyLight: 1,
    ambient: { sky: '#e8eef5', ground: '#a8a29a', intensity: 1.4 },
    sun: { color: '#fff3e0', intensity: 3, from: [x + 30, 45, z + 20], center: [x, 0, z], size: Math.ceil(reach) },
    fog: { color: '#e4e6e6', near: 80, far: 300 },
    exposure: 1,
  };
  return { environment, materials, components: {}, nodes };
}
