import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

const serve = (answer: (url: string, init?: RequestInit) => Response) => {
  const calls: { url: string; body?: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/session') return json({ token: 'test-token' });
    calls.push({ url, body: init?.body && JSON.parse(String(init.body)) });
    return answer(url, init);
  }));
  return calls;
};

it('switches on the newest project when a background job saved first', async () => {
  let tries = 0;
  const calls = serve((_url, init) => init?.method !== 'POST' ? json({ id: 'p', nodes: {}, revision: 8 })
    : (tries += 1) === 1 ? json({ error: 'This project changed.' }, 409)
      : json({ project: { id: 'p', nodes: {}, revision: 9 } }));
  const { switchVariant } = await import('./switchVariant');
  const { projectSaveState } = await import('./projectSaveState');
  expect((await switchVariant('p', 'story-b'))?.revision).toBe(9);
  expect(calls.map((call) => call.body)).toEqual([{ revision: 0 }, undefined, { revision: 8 }]);
  await projectSaveState('p').waitForWrites();
  expect(projectSaveState('p').getSnapshot().status).toBe('saved');
});

it('saves open edits first, and does not switch when they cannot be saved', async () => {
  const order: string[] = [];
  serve(() => { order.push('switch'); return json({ project: { id: 'q', nodes: {}, revision: 1 } }); });
  const { switchVariant } = await import('./switchVariant');
  const { projectSaveState } = await import('./projectSaveState');
  let dirty = true;
  let valid = false;
  projectSaveState('q').register('text', { dirty: () => dirty, valid: () => valid, save: async () => { order.push('save'); dirty = false; return true; } });
  expect(await switchVariant('q', 'b')).toBeUndefined();
  expect(order).toEqual([]);
  valid = true;
  expect(await switchVariant('q', 'b')).toBeDefined();
  expect(order).toEqual(['save', 'switch']);
});
