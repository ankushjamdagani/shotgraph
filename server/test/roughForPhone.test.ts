import { describe, expect, it } from 'vitest';
import { roughForPhone } from '../src/domain/builtPlace.js';

const light = { draws: 40, triangles: 9_000, bytes: 200_000, lights: 3 };
const heavy = { ...light, triangles: 2_000_000 };

describe('the version of a set a phone shows', () => {
  const versions = [
    { id: 'plan-1', kind: 'plan' as const, cost: light }, { id: 'detail-1', kind: 'detail' as const, cost: heavy },
    { id: 'plan-2', kind: 'plan' as const, cost: light }, { id: 'detail-2', kind: 'detail' as const, cost: heavy }, { id: 'detail-3', kind: 'detail' as const, cost: light },
  ];
  it('is the plan a heavy version was made from', () => {
    expect(roughForPhone({ versions }, 'detail-2')).toBe('plan-2');
    expect(roughForPhone({ versions }, 'detail-1')).toBe('plan-1');
  });
  it('is the version itself when that is light, a plan already, or the only one', () => {
    expect(roughForPhone({ versions }, 'detail-3')).toBeUndefined();
    expect(roughForPhone({ versions }, 'plan-2')).toBeUndefined();
    expect(roughForPhone({ versions: versions.slice(1, 2) }, 'detail-1')).toBeUndefined();
    expect(roughForPhone(undefined, 'detail-1')).toBeUndefined();
  });
});
