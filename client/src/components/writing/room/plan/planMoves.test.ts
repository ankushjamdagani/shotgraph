import { expect, it } from 'vitest';
import { parseRehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import { PLAN_MOVES, resolvePlanMove } from '../../../../../../server/src/domain/planMoves';

it('maps every named move two ways through parseRehearsalMove', () => {
  for (const move of PLAN_MOVES) {
    expect(parseRehearsalMove(move.label)).toBe(move.id === 'handheld' ? 'static' : move.id);
    expect(resolvePlanMove(move.label)).toEqual({ choice: move, label: move.label, custom: false });
    expect(resolvePlanMove(move.id)).toEqual({ choice: move, label: move.label, custom: false });
  }
});

it('defaults empty movement to Still', () => {
  expect(resolvePlanMove(undefined)).toMatchObject({ label: 'Still', custom: false });
  expect(resolvePlanMove('   ')).toMatchObject({ label: 'Still', custom: false });
});

it('keeps custom movement text that is not an exact named move or alias', () => {
  expect(resolvePlanMove('Whip pan')).toEqual({ label: 'Whip pan', custom: true });
  expect(resolvePlanMove('Slow push past Mara, then hold')).toEqual({ label: 'Slow push past Mara, then hold', custom: true });
  expect(resolvePlanMove('  dolly in  ')).toMatchObject({ label: 'Push in', custom: false });
});

it('ignores case and outer spaces only for preset names', () => {
  expect(resolvePlanMove('  TURN LEFT  ').choice?.id).toBe('pan_left');
  expect(resolvePlanMove('push--in')).toMatchObject({ custom: true, label: 'push--in' });
  expect(resolvePlanMove('push  in')).toMatchObject({ custom: true, label: 'push  in' });
});
