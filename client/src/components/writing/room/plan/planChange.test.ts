import { expect, it } from 'vitest';
import { planFacts } from '../../../../../../server/src/domain/shotCameras';
import { planChangeRows } from './planChange';

const project = { assets: { m: { name: 'Mara' }, t: { name: 'Tomas' }, deck: { name: 'Ferry deck' } } } as never;
const plan = { id: 'p', action: 'She waits.', notes: '', shotType: 'WS', duration: 2 } as never as Parameters<typeof planFacts>[0];
const rows = (changes: object) => planChangeRows(project, { madeFor: planFacts(plan) }, { ...plan, ...changes });

it('says what the camera was made from and what the plan says now', () => {
  expect(rows({})).toEqual([]);
  expect(rows({ duration: 3.5, shotType: 'CU' })).toEqual([{ name: 'Size', from: 'Wide', to: 'Close-up' }, { name: 'Length', from: '2 s', to: '3.5 s' }]);
  expect(rows({ subjectAssetIds: ['m', 't'] })).toEqual([{ name: 'In it', from: 'Everyone in the scene', to: 'Mara, Tomas' }]);
  expect(rows({ subjectAssetIds: [], locationId: 'deck' }).map(({ to }) => to)).toEqual(['Nobody', 'Ferry deck']);
  expect(rows({ action: '' })).toEqual([{ name: 'What happens', to: 'Empty now' }]);
  expect(rows({ action: 'She leaves.', notes: 'Cold light.' })).toEqual([{ name: 'What happens', to: 'Rewritten' }, { name: 'How it should look', to: 'New' }]);
});

it('leaves out what no camera is made from', () => {
  expect(rows({ frame: { id: 'sketch' }, label: 'New name', reference: 'assets/a.png' })).toEqual([]);
});

it('reports where the shot is seen from apart from its size', () => {
  expect(rows({ seenFrom: 'shoulder' })).toEqual([{ name: 'Seen from', from: 'Straight on', to: 'Over the shoulder' }]);
});
