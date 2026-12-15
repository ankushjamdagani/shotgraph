import { expect, it } from 'vitest';
import { stageMapFrame, stageMapLabelled } from './BlockingEditor';

const object = (name: string, kind: string, position: [number, number, number], extra = {}) =>
  ({ name, kind, shape: 'box', color: '#fff', position, size: [1, 1, 1], ...extra });

it('labels people and stage targets, not scenery', () => {
  const layout = { objects: [
    object('Arthur', 'actor', [0, 0, 0], { lookAt: 'door' }),
    object('wall_n', 'wall', [0, 0, 5]),
    object('door', 'door', [2, 0, 5]),
    object('tread_1', 'prop', [1, 0, 1]),
  ], axis: undefined } as never;
  expect(stageMapLabelled(layout)).toEqual([true, false, true, false]);
});

it('frames the plan on the content, not the origin', () => {
  const layout = { objects: [object('a', 'actor', [10, 0, 10]), object('b', 'actor', [14, 0, 12], { marks: [{ label: 'm', position: [16, 0, 10] }] })] } as never;
  expect(stageMapFrame(layout)).toMatchObject({ cx: 13, cz: 11 });
  expect(stageMapFrame(layout).radius).toBeCloseTo(3.6);
});
