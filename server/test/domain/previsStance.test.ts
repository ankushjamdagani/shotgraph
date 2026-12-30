import { describe, expect, it } from 'vitest';
import { samplePrevisStance } from '../../src/domain/previs/motion.js';
import type { PrevisObject } from '../../src/services/previsLayout.js';

const baseActor: PrevisObject = {
  name: 'Mara',
  kind: 'actor',
  shape: 'cylinder',
  color: '#75869b',
  position: [0, 0.85, 0],
  size: [0.5, 1.7, 0.35],
};

describe('samplePrevisStance', () => {
  it('keeps somebody seated who only turns, until a mark says otherwise', () => {
    const turns = { name: 'Mara', kind: 'actor', shape: 'box', color: '#888888', size: [0.5, 1.7, 0.4], position: [0, 0.85, 0], stance: 'sit',
      motion: [{ at: 0, position: [0, 0.85, 0] }, { at: 0.4, position: [0, 0.85, 0], facingDeg: 40 }, { at: 0.6, position: [0, 0.85, 0] }, { at: 1, position: [0, 0.85, 0], stance: 'stand' }],
    } as Parameters<typeof samplePrevisStance>[0];
    expect(samplePrevisStance(turns, 0.5, 4).sit).toBe(1);
    expect(samplePrevisStance(turns, 0.7, 4).sit).toBe(1);
    expect(samplePrevisStance(turns, 1, 4).stand).toBe(1);
  });

  it('holds the previous mark stance until at most 0.5 s before the next mark, then eases to it', () => {
    const actor: PrevisObject = {
      ...baseActor,
      motion: [
        { at: 0, position: [0, 0.85, 0], stance: 'stand' },
        { at: 0.5, position: [0, 0.85, 2], stance: 'kneel' },
        { at: 1, position: [0, 0.85, 4], stance: 'sit' },
      ],
    };
    // Duration 4s -> mark 1 is at 2.0s (transition starts at 1.5s, progress 0.375)
    expect(samplePrevisStance(actor, 0, 4).stand).toBe(1);
    expect(samplePrevisStance(actor, 0.35, 4).stand).toBe(1);
    expect(samplePrevisStance(actor, 0.35, 4).kneel).toBe(0);

    // Mid-transition at 1.75s (progress 0.4375): eased 50/50 blend
    const mid = samplePrevisStance(actor, 0.4375, 4);
    expect(mid.stand).toBeCloseTo(0.5, 5);
    expect(mid.kneel).toBeCloseTo(0.5, 5);
    expect(mid.stand + mid.kneel + mid.crouch + mid.sit + mid.lie).toBeCloseTo(1, 6);

    // Reaches kneel at mark 1 (progress 0.5)
    const atMark = samplePrevisStance(actor, 0.5, 4);
    expect(atMark.kneel).toBe(1);
    expect(atMark.stand).toBe(0);

    // Holds kneel until 0.5s before mark 2 (3.5s, progress 0.875)
    expect(samplePrevisStance(actor, 0.8, 4).kneel).toBe(1);
    expect(samplePrevisStance(actor, 1, 4).sit).toBe(1);
  });

  it('is a pure function of progress (seeking backwards gives the exact same result)', () => {
    const actor: PrevisObject = {
      ...baseActor,
      motion: [
        { at: 0, position: [0, 0.85, 0], stance: 'stand' },
        { at: 0.5, position: [0, 1.65, 1], stance: 'crouch' },
        { at: 1, position: [0, 0.85, 2], stance: 'lie' },
      ],
    };
    const first = samplePrevisStance(actor, 0.45, 4);
    samplePrevisStance(actor, 0.95, 4);
    const afterSeekBack = samplePrevisStance(actor, 0.45, 4);
    expect(afterSeekBack).toEqual(first);
  });

  it('sets air > 0 during a jump and 0 on ground, slopes, hills, stairs, and walls', () => {
    const jump: PrevisObject = {
      ...baseActor,
      motion: [
        { at: 0, position: [0, 0.85, 0] },
        { at: 0.5, position: [0, 1.75, 1] },
        { at: 1, position: [0, 0.85, 2] },
      ],
    };
    expect(samplePrevisStance(jump, 0, 1).air).toBe(0);
    expect(samplePrevisStance(jump, 0.5, 1).air).toBe(1);
    expect(samplePrevisStance(jump, 1, 1).air).toBe(0);
    // The same rise and fall taken slowly is a walk over a hill.
    expect(samplePrevisStance(jump, 0.5, 6).air).toBe(0);

    const slope: PrevisObject = {
      ...baseActor,
      motion: [
        { at: 0, position: [0, 0.85, 0] },
        { at: 1, position: [0, 2.85, 4] },
      ],
    };
    expect(samplePrevisStance(slope, 0.5, 2).air).toBe(0);

    const stair: PrevisObject = {
      ...baseActor,
      motion: [
        { at: 0, position: [0, 0.85, 0] },
        { at: 0.25, position: [0, 1.15, 0.4] },
        { at: 0.5, position: [0, 1.45, 0.8] },
        { at: 0.75, position: [0, 1.75, 1.2] },
        { at: 1, position: [0, 2.05, 1.6] },
      ],
    };
    for (const p of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      expect(samplePrevisStance(stair, p, 4).air).toBe(0);
    }

    const wall: PrevisObject = {
      ...baseActor,
      position: [0, 2.85, 0],
      motion: [
        { at: 0, position: [0, 2.85, 0] },
        { at: 1, position: [0, 2.85, 1] },
      ],
    };
    expect(samplePrevisStance(wall, 0.5, 4).air).toBe(0);
  });
});
