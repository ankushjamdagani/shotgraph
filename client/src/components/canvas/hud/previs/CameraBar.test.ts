import { expect, it } from 'vitest';
import { planFacts } from '../../../../../../server/src/domain/shotCameras';
import { planChangeWords } from './CameraBar';

it('names what changed in the plan after a camera was made', () => {
  const plan = { id: 'p', label: 'Wide', action: 'She waits.', notes: '', shotType: 'WS', duration: 4 } as never;
  const camera = { number: 2, madeFor: planFacts(plan) } as never;
  expect(planChangeWords(camera, plan)).toBeUndefined();
  expect(planChangeWords(camera, { ...(plan as object), action: 'She runs.' } as never)).toBe('The action changed after camera 2 was made.');
  expect(planChangeWords(camera, { ...(plan as object), action: 'She runs.', shotType: 'CU', duration: 2 } as never))
    .toBe('The action, the size and the length changed after camera 2 was made.');
});
