import { describe, expect, it, vi } from 'vitest';
import { createRatingsRegistry, mergeGenerationRows, outputRatingKey, type OutputRatingRecord } from './outputRatings';

describe('outputRatings helpers & registry', () => {
  it('keys ratings strictly by output kind and id rather than trace id', () => {
    expect(outputRatingKey({ kind: 'node', id: 'node_idea_01' })).toBe('node:node_idea_01');
    expect(outputRatingKey({ kind: 'voiceTake', id: 'vt_1' })).toBe('voiceTake:vt_1');
  });

  it('merges traceHistory with failed/cancelled traces newest first and labels each row kind', () => {
    const genA = 'a'.repeat(32);
    const editB = 'b'.repeat(32);
    const failC = 'c'.repeat(32);
    const cancelD = 'd'.repeat(32);

    const rows = mergeGenerationRows(
      [
        { traceId: editB, action: 'PATCH /nodes/:nodeId', at: '2026-12-08T12:03:00.000Z', kind: 'manual-edit' },
        { traceId: genA, action: 'skill.skill-idea-sharpen', skillId: 'skill-idea-sharpen', at: '2026-12-08T12:01:00.000Z', kind: 'generated' },
      ],
      [
        { traceId: cancelD, name: 'skill.skill-idea-sharpen', action: 'skill.skill-idea-sharpen', start: '2026-12-08T12:04:00.000Z', cancelled: true },
        { traceId: failC, name: 'skill.skill-idea-sharpen', action: 'skill.skill-idea-sharpen', start: '2026-12-08T12:02:00.000Z', cancelled: false },
        { traceId: genA, name: 'skill.skill-idea-sharpen', action: 'skill.skill-idea-sharpen', start: '2026-12-08T12:01:00.000Z', cancelled: false },
      ],
    );

    expect(rows).toEqual([
      { traceId: cancelD, action: 'skill.skill-idea-sharpen', at: '2026-12-08T12:04:00.000Z', kind: 'cancelled', label: 'Cancelled' },
      { traceId: editB, action: 'PATCH /nodes/:nodeId', at: '2026-12-08T12:03:00.000Z', kind: 'manual-edit', label: 'Edited by hand' },
      { traceId: failC, action: 'skill.skill-idea-sharpen', at: '2026-12-08T12:02:00.000Z', kind: 'failed', label: 'Failed' },
      { traceId: genA, action: 'skill.skill-idea-sharpen', at: '2026-12-08T12:01:00.000Z', kind: 'generated', label: 'Generated' },
    ]);
  });

  it('ignores reversed POST/GET responses by monotonic write version and retries after failed initial GET', async () => {
    const traceA = 'a'.repeat(32);
    const traceB = 'b'.repeat(32);
    let resolveDelayedDown!: (v: { rating: OutputRatingRecord; version: number }) => void;
    let resolveDelayedGet!: (v: { ratings: Record<string, OutputRatingRecord>; version: number }) => void;
    let getAttempt = 0;

    const fetcher = vi.fn((_url: string, init?: RequestInit) => {
      if (!init?.method) {
        getAttempt += 1;
        if (getAttempt === 1) return Promise.reject(new Error('network blip'));
        return new Promise((resolve) => { resolveDelayedGet = resolve; });
      }
      const parsed = JSON.parse(String(init.body));
      if (parsed.value === 'down' && parsed.output.id === 'node_a') {
        return new Promise((resolve) => { resolveDelayedDown = resolve; });
      }
      return Promise.resolve({
        rating: { output: parsed.output, value: parsed.value, at: '2026-12-08T12:00:02.000Z' },
        version: parsed.output.id === 'node_a' ? 3 : 4,
      });
    }) as any;

    const registry = createRatingsRegistry(fetcher);
    // Initial failed GET leaves entry eligible for retry on next load.
    await registry.refreshProjectRatings('proj1');
    registry.ensureLoaded('proj1');
    expect(getAttempt).toBe(2);

    // Trigger vote for node_a: down (slow) then up (fast) while GET #2 is still in flight.
    const slowDown = registry.submitOutputRating('proj1', { kind: 'node', id: 'node_a', traceId: traceA }, 'down');
    const fastUp = registry.submitOutputRating('proj1', { kind: 'node', id: 'node_a', traceId: traceA }, 'up');
    await fastUp;
    expect(registry.getSnapshot('proj1')['node:node_a']?.value).toBe('up');

    // Delayed earlier downvote and stale initial GET arrive out of order: neither overwrites the newer vote.
    resolveDelayedDown({
      rating: { output: { kind: 'node', id: 'node_a', traceId: traceA }, value: 'down', at: '2026-12-08T12:00:01.000Z' },
      version: 2,
    });
    await slowDown;
    resolveDelayedGet({
      ratings: {
        'node:node_a': { output: { kind: 'node', id: 'node_a', traceId: traceA }, value: 'down', at: '2026-12-08T12:00:00.000Z' },
        'node:node_b': { output: { kind: 'node', id: 'node_b', traceId: traceB }, value: 'down', at: '2026-12-08T12:00:00.000Z' },
      },
      version: 1,
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(registry.getSnapshot('proj1')['node:node_a']?.value).toBe('up');
    expect(registry.getSnapshot('proj1')['node:node_b']?.value).toBe('down');
  });
});
