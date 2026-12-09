import { describe, expect, it } from 'vitest';
import { createUsageLoader, describeUsage, formatTokens, type ProjectUsage, type UsageState } from './usage';

const base: ProjectUsage = {
  since: '2026-11-22T10:00:00Z', localTracing: true, calls: 10, inputTokens: 1_000_000, inputReportedCalls: 10,
  outputTokens: 200_000, outputReportedCalls: 10, estimateUsd: 1.234, pricedCalls: 5,
  unpriced: { noPrice: 0, missingUsage: 0 }, subscription: { calls: 0, inputTokens: null, outputTokens: null },
  localCalls: 0, localDurationMs: 0,
};

describe('describeUsage', () => {
  it('flags a partial estimate with both gaps', () => {
    expect(describeUsage({ ...base, unpriced: { noPrice: 4, missingUsage: 1 } }).estimate)
      .toBe('$1.23 (partial — 4 calls without a price, 1 without usage)');
  });
  it('shows an exact estimate without a qualifier', () => {
    expect(describeUsage(base).estimate).toBe('$1.23');
  });
  it('never renders unknown as $0.00', () => {
    const view = describeUsage({ ...base, estimateUsd: null, pricedCalls: 0, unpriced: { noPrice: 10, missingUsage: 0 }, inputTokens: null, outputTokens: null });
    expect(view.estimate).toBe('unknown — no priced calls');
    expect(view.tokens).toBe('unknown');
    expect(JSON.stringify(view)).not.toContain('$0.00');
  });
  it('describes subscription calls as not priced, without adding to totals', () => {
    const view = describeUsage({ ...base, calls: 120, subscription: { calls: 120, inputTokens: 1_000_000, outputTokens: 200_000 } });
    expect(view.subscription).toBe('120 subscription calls · 1.2M tokens · not priced');
    expect(view.calls).toBe('120 calls');
  });
  it('explains that nothing is collected while local tracing is off', () => {
    const view = describeUsage({ ...base, localTracing: false });
    expect(view.collecting).toBe(false);
    expect(view.message).toBe("Usage isn't collected while local tracing is off");
  });
  it('shows local runtime only when there are local calls', () => {
    expect(describeUsage(base).local).toBeUndefined();
    expect(describeUsage({ ...base, localCalls: 3, localDurationMs: 125_000 }).local).toBe('3 local calls · 2m 5s');
  });
  it('qualifies token totals when only some calls reported a direction', () => {
    const view = describeUsage({ ...base, calls: 6, inputReportedCalls: 6, outputTokens: 131_000, outputReportedCalls: 4, inputTokens: 1_400_000 });
    expect(view.tokens).toBe('1.4M in · 131K out (4 of 6 calls)');
    expect(describeUsage({ ...base, calls: 6, inputReportedCalls: 4, outputReportedCalls: 4 }).tokens).toBe('1M in · 200K out (4 of 6 calls)');
  });
  it('shows unknown for a direction with zero coverage', () => {
    expect(describeUsage({ ...base, outputTokens: null, outputReportedCalls: 0 }).tokens).toBe('1M in · unknown out');
  });
  it('says why the estimate is unknown', () => {
    const none = { ...base, estimateUsd: null, pricedCalls: 0 };
    expect(describeUsage({ ...none, unpriced: { noPrice: 3, missingUsage: 0 } }).estimate).toBe('unknown — no priced calls');
    expect(describeUsage({ ...none, subscription: { calls: 10, inputTokens: 1, outputTokens: 1 } }).estimate).toBe('nothing to price');
  });
  it('marks subscription tokens with a plus when one direction is missing, and omits them when both are', () => {
    const sub = (inputTokens: number | null, outputTokens: number | null) => describeUsage({ ...base, subscription: { calls: 2, inputTokens, outputTokens } }).subscription;
    expect(sub(1_000_000, null)).toBe('2 subscription calls · 1M+ tokens · not priced');
    expect(sub(null, null)).toBe('2 subscription calls · not priced');
  });
  it('formats compact tokens', () => {
    expect([950, 1200, 12_400, 1_200_000, 3_000_000_000].map(formatTokens)).toEqual(['950', '1.2K', '12K', '1.2M', '3B']);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('createUsageLoader', () => {
  it('drops the stale response when the project changes while loading', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<ProjectUsage>>>();
    const fetched: string[] = [];
    const states: UsageState[] = [];
    const loader = createUsageLoader(id => { fetched.push(id); const d = deferred<ProjectUsage>(); pending.set(id, d); return d.promise; }, s => states.push(s));
    loader.load('a');
    loader.load('b');
    expect(fetched).toEqual(['a', 'b']);
    pending.get('b')!.resolve({ ...base, calls: 2 });
    await flush();
    pending.get('a')!.resolve({ ...base, calls: 99 });
    await flush();
    expect(states.at(-1)).toEqual({ status: 'ready', usage: { ...base, calls: 2 } });
    expect(states.filter(s => s.status === 'ready')).toHaveLength(1);
  });
  it('drops a stale failure and a response after cancel', async () => {
    const first = deferred<ProjectUsage>();
    const second = deferred<ProjectUsage>();
    const queue = [first, second];
    const states: UsageState[] = [];
    const loader = createUsageLoader(() => queue.shift()!.promise, s => states.push(s));
    loader.load('a');
    loader.load('b');
    first.reject(new Error('late'));
    await flush();
    expect(states.every(s => s.status === 'loading')).toBe(true);
    loader.cancel();
    second.resolve(base);
    await flush();
    expect(states.every(s => s.status === 'loading')).toBe(true);
  });
  it('clears the previous project data on a project switch even with nothing loading', async () => {
    const states: UsageState[] = [];
    const loader = createUsageLoader(() => Promise.resolve(base), s => states.push(s));
    loader.setProject('a');
    loader.load('a');
    await flush();
    expect(states.at(-1)?.status).toBe('ready');
    loader.setProject('b');
    expect(states.at(-1)).toEqual({ status: 'loading' });
    const count = states.length;
    loader.setProject('b');
    expect(states).toHaveLength(count);
  });
  it('drops an in-flight response for the previous project after a switch', async () => {
    const d = deferred<ProjectUsage>();
    const states: UsageState[] = [];
    const loader = createUsageLoader(() => d.promise, s => states.push(s));
    loader.load('a');
    loader.setProject('b');
    d.resolve(base);
    await flush();
    expect(states.every(s => s.status === 'loading')).toBe(true);
  });
  it('reports a failure for the latest request', async () => {
    const states: UsageState[] = [];
    createUsageLoader(() => Promise.reject(new Error('boom')), s => states.push(s)).load('a');
    await flush();
    expect(states.at(-1)).toEqual({ status: 'error' });
  });
});
