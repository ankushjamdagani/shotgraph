import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./toastService', () => ({ toast: { error: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
describe('project mutation transport', () => {
  it('names the tab on every request and the action when a save is part of one', async () => {
    const seen: (string | null)[][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      const headers = new Headers(init?.headers);
      seen.push([headers.get('x-studio-session'), headers.get('x-studio-step')]);
      return json({ id: 'step-test', nodes: {}, revision: 1 });
    }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/step-test');
    await apiFetch('/api/projects/step-test', { step: 'save-1' });
    expect(seen).toEqual([[expect.stringMatching(/^[\w-]{8,64}$/), null], [seen[0][0], 'save-1']]);
  });
  it('sends the session token on reads and replays a read once after a restart rejects the old token', async () => {
    let session = 0;
    const seen: (string | null)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: `token-${++session}` });
      const token = new Headers(init?.headers).get('x-studio-token');
      seen.push(token);
      return token === 'token-2' ? json({ id: 'read-test', nodes: {}, revision: 1 }) : json({ error: 'Studio session expired' }, 401);
    }));
    const { apiFetch } = await import('./api');
    const response = await apiFetch('/api/projects/read-test');
    expect(response.ok).toBe(true);
    expect(seen).toEqual(['token-1', 'token-2']);
  });
  it('allows a new project to recover from a destination conflict without clearing saved projects', async () => {
    let requests = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      expect(new Headers(init?.headers).has('x-project-revision')).toBe(false);
      return ++requests === 1 ? json({ error: 'Folder already contains a project' }, 409)
        : json({ project: { id: 'new-film', nodes: {}, revision: 3 } });
    }));
    const { apiFetch, projectRevision } = await import('./api');
    const options = { method: 'POST', errorToast: false, body: '{}' };
    await expect(apiFetch('/api/projects/create', options)).rejects.toMatchObject({ status: 409 });
    await apiFetch('/api/projects/create', options);
    expect(requests).toBe(2);
    expect(projectRevision('new-film')).toBe(3);
  });
  it('sends queued writes with the latest acknowledged revision', async () => {
    const seen: { revision: string | null; bodyRevision: number }[] = [];
    let revision = 10;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'queue-test', nodes: {}, revision });
      seen.push({ revision: new Headers(init.headers).get('x-project-revision'), bodyRevision: JSON.parse(init.body as string).revision });
      return json({ project: { id: 'queue-test', nodes: {}, revision: ++revision } });
    }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/queue-test');
    await Promise.all([
      apiFetch('/api/projects/queue-test', { method: 'PATCH', body: JSON.stringify({ name: 'First', revision: 10 }) }),
      apiFetch('/api/projects/queue-test', { method: 'PATCH', body: JSON.stringify({ fps: 24, revision: 10 }) }),
    ]);
    expect(seen).toEqual([{ revision: '10', bodyRevision: 10 }, { revision: '11', bodyRevision: 11 }]);
  });
  it('sends an upload queued behind a save with the revision that save made', async () => {
    const seen: { header: string | null; form?: unknown }[] = [];
    let revision = 10;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'upload-test', nodes: {}, revision });
      seen.push({ header: new Headers(init.headers).get('x-project-revision'), form: init.body instanceof FormData ? init.body.get('revision') : undefined });
      return json({ project: { id: 'upload-test', nodes: {}, revision: ++revision } });
    }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/upload-test');
    const form = new FormData();
    form.append('revision', '10');
    await Promise.all([
      apiFetch('/api/projects/upload-test/nodes/a', { method: 'PATCH', body: '{}' }),
      apiFetch('/api/projects/upload-test/treatment/b/images', { method: 'POST', body: form }),
    ]);
    expect(seen).toEqual([{ header: '10', form: undefined }, { header: '11', form: '11' }]);
  });
  it('makes a prepared body when its turn comes, from what the write before it saved', async () => {
    const seen: [string | null, unknown][] = [];
    let revision = 1;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (init?.method) seen.push([new Headers(init.headers).get('x-project-revision'), JSON.parse(init.body as string)]);
      return json({ project: { id: 'prepared', name: `v${init?.method ? ++revision : revision}`, nodes: {}, revision } });
    }));
    const { apiFetch, latestProject } = await import('./api');
    await apiFetch('/api/projects/prepared');
    await Promise.all([
      apiFetch('/api/projects/prepared/cast', { method: 'POST', body: '{}' }),
      apiFetch('/api/projects/prepared/nodes/a', {
        method: 'PATCH',
        prepare: () => ({ body: JSON.stringify({ from: latestProject('prepared')!.name }), revision: latestProject('prepared')!.revision! }),
      }),
    ]);
    expect(seen).toEqual([['1', {}], ['2', { from: 'v2' }]]);
  });
  it('does not reload or emit a saved event after a failed mutation', async () => {
    const fetch = vi.fn(async (url: string) => url === '/api/session' ? json({ token: 'test-token' }) : json({ error: 'Changed elsewhere' }, 409));
    const dispatchEvent = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('window', { dispatchEvent });
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await expect(apiFetch('/api/projects/conflict-test', { method: 'PATCH', errorToast: false, body: '{}' })).rejects.toMatchObject({ status: 409 });
    expect(fetch.mock.calls.filter(([url]) => url !== '/api/session')).toHaveLength(1);
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(projectSaveState('conflict-test').getSnapshot().status).toBe('conflict');
  });
  it('keeps saving after the server asks the user to decide', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (init?.method === 'DELETE') return json({ error: 'Shown in 1 shot.', needsDecision: [{ kind: 'subject' }] }, 409);
      return json({ project: { id: 'decide-test', nodes: {}, revision: 2 } });
    }));
    const { apiFetch, decisionRequired } = await import('./api');
    const error = await apiFetch('/api/projects/decide-test/assets/a', { method: 'DELETE', errorToast: false }).catch((caught) => caught);
    expect(decisionRequired(error)).toHaveLength(1);
    expect((await apiFetch('/api/projects/decide-test', { method: 'PATCH', body: '{}' })).ok).toBe(true);
  });
  it('leaves a conflict to a caller that rebuilds its change', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/api/session' ? json({ token: 'test-token' }) : json({ error: 'Changed elsewhere' }, 409)));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await expect(apiFetch('/api/projects/rebase-test', { method: 'PATCH', rebases: true, body: '{}' })).rejects.toMatchObject({ status: 409 });
    const state = projectSaveState('rebase-test');
    await state.waitForWrites();
    expect(state.getSnapshot().status).toBe('saved');
    state.register('text', { dirty: () => true, valid: () => true, save: async () => true, rebases: true });
    expect(state.canRebase()).toBe(true);
    state.register('form', { dirty: () => true, valid: () => true, save: async () => true });
    expect(state.canRebase()).toBe(false);
  });
  it('does not count an executing generation job as a pending authoring write', async () => {
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      await gate;
      return json({ success: true, jobId: 'job' });
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    const job = apiFetch('/api/projects/job-test/comfy/jobs', { method: 'POST', body: '{}' });
    expect(projectSaveState('job-test').getSnapshot().pending).toBe(0);
    finish();
    await job;
  });
  it('retries a failed PATCH with its original revision and refuses an intervening edit', async () => {
    let serverRevision = 4;
    let first = true;
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'retry-test', nodes: {}, revision: serverRevision });
      const expected = new Headers(init.headers).get('x-project-revision')!;
      sent.push(expected);
      if (first) { first = false; return json({ error: 'Drive unavailable' }, 503); }
      if (Number(expected) !== serverRevision) return json({ error: 'Changed elsewhere' }, 409);
      return json({ project: { id: 'retry-test', nodes: {}, revision: ++serverRevision } });
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await apiFetch('/api/projects/retry-test');
    await expect(apiFetch('/api/projects/retry-test', { method: 'PATCH', body: JSON.stringify({ name: 'Draft', revision: 4 }), errorToast: false })).rejects.toThrow();
    serverRevision = 5;
    await apiFetch('/api/projects/retry-test');
    const checkpoint = vi.fn(async () => {});
    expect(await projectSaveState('retry-test').save(checkpoint)).toBe(false);
    expect(sent).toEqual(['4', '4']);
    expect(checkpoint).not.toHaveBeenCalled();
    expect(projectSaveState('retry-test').getSnapshot().status).toBe('conflict');
  });
  it('allows an explicit Save to retry a failed direct PATCH without an inspector', async () => {
    let first = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'direct-retry', nodes: {}, revision: 2 });
      if (first) { first = false; return json({ error: 'Drive unavailable' }, 503); }
      return json({ project: { id: 'direct-retry', nodes: {}, revision: 3 } });
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await apiFetch('/api/projects/direct-retry');
    await expect(apiFetch('/api/projects/direct-retry', { method: 'PATCH', body: '{}', errorToast: false })).rejects.toThrow();
    const checkpoint = vi.fn(async () => {});
    expect(await projectSaveState('direct-retry').save(checkpoint)).toBe(true);
    expect(checkpoint).toHaveBeenCalledOnce();
    expect(projectSaveState('direct-retry').getSnapshot().status).toBe('saved');
  });
  it('excludes only /api/projects/:id/ratings from authoring revision headers, keeping /nodes/ratings tracked', async () => {
    const sent: Array<{ url: string; hasRevision: boolean }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'rate-test', nodes: {}, revision: 7 });
      sent.push({ url, hasRevision: new Headers(init.headers).has('x-project-revision') });
      return json({ project: { id: 'rate-test', nodes: {}, revision: 8 }, success: true });
    }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/rate-test');
    await apiFetch('/api/projects/rate-test/ratings', { method: 'POST', body: '{}' });
    await apiFetch('/api/projects/rate-test/nodes/ratings', { method: 'PATCH', body: '{}' });
    expect(sent).toEqual([
      { url: '/api/projects/rate-test/ratings', hasRevision: false },
      { url: '/api/projects/rate-test/nodes/ratings', hasRevision: true },
    ]);
  });
  it('keeps saving after a camera was refused, so that it can be tried again', async () => {
    const [{ apiFetch }, { projectSaveState }] = await Promise.all([import('./api'), import('./projectSaveState')]);
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method ? json({ error: 'The camera is inside a wall.' }, 422) : json({ id: 'refused', nodes: {}, revision: 1 })));
    await apiFetch('/api/projects/refused');
    await expect(apiFetch('/api/projects/refused/nodes/pv/shots/s/cameras/c/approve', { method: 'POST', errorToast: false })).rejects.toMatchObject({ status: 422 });
    await expect(apiFetch('/api/projects/refused/nodes/pv/shots/s/cameras', { method: 'POST', errorToast: false })).rejects.toMatchObject({ status: 422 });
    expect(projectSaveState('refused').getSnapshot().error).toBeFalsy();
    expect(projectSaveState('refused').hasUnsavedChanges()).toBe(false);
  });

  it('marks a 422 failure as non-retryable error state', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'err-422', nodes: {}, revision: 1 });
      return json({ error: 'Invalid timeline cut' }, 422);
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await apiFetch('/api/projects/err-422');
    await expect(apiFetch('/api/projects/err-422/node-positions', { method: 'PATCH', body: JSON.stringify({ positions: {}, revision: 1 }), errorToast: false })).rejects.toMatchObject({ status: 422 });
    expect(projectSaveState('err-422').getSnapshot()).toMatchObject({
      status: 'error',
      retryable: false,
      error: 'Invalid timeline cut',
    });
  });
  it('marks a 500 failure as retryable error state', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'err-500', nodes: {}, revision: 1 });
      return json({ error: 'Disk full' }, 500);
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await apiFetch('/api/projects/err-500');
    await expect(apiFetch('/api/projects/err-500/node-positions', { method: 'PATCH', body: JSON.stringify({ positions: {}, revision: 1 }), errorToast: false })).rejects.toMatchObject({ status: 500 });
    expect(projectSaveState('err-500').getSnapshot()).toMatchObject({
      status: 'error',
      retryable: true,
      error: 'Disk full',
    });
  });

  it('excludes move-clips frames and encode from authoring writes while keeping attach ordered', async () => {
    const { isAuthoringWrite } = await import('./api');
    const base = '/api/projects/p1/nodes/previs_1/shots/plan_1/move-clips';
    expect(isAuthoringWrite(`${base}/frames`, 'POST')).toBe(false);
    expect(isAuthoringWrite(`${base}/encode`, 'POST')).toBe(false);
    expect(isAuthoringWrite(`${base}/attach`, 'POST')).toBe(true);
    // Where people stand waits for the camera saved just before it: both write the framing.
    expect(isAuthoringWrite('/api/projects/p/nodes/previs/shots/s/cameras/c/blocking', 'PUT')).toBe(true);
    expect(isAuthoringWrite('/api/projects/p/nodes/previs/previs-blocking', 'PUT')).toBe(true);
  });

  const asking = (answer: (init: RequestInit) => Promise<Response>) => {
    const sent: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') return json({ token: 'test-token' });
      if (!init?.method) return json({ id: 'ask', nodes: {}, revision: 1 });
      sent.push({ url, init });
      return url.includes('/writing/') ? answer(init) : json({ id: 'ask', nodes: {}, revision: 2 });
    }));
    return sent;
  };
  const question = { method: 'POST', body: '{}', errorToast: false };
  const rename = { method: 'PATCH', body: JSON.stringify({ name: 'New', revision: 1 }), errorToast: false };

  it('leaves the save state alone when a question to a model is stopped or fails', async () => {
    asking((init) => new Promise((resolve, reject) => {
      if (!init.signal) return resolve(json({ error: 'Out of quota' }, 502));
      init.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')));
    }));
    const { apiFetch } = await import('./api');
    const { projectSaveState } = await import('./projectSaveState');
    await apiFetch('/api/projects/ask');
    const stop = new AbortController();
    const stopped = apiFetch('/api/projects/ask/writing/next-question', { ...question, signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve));
    expect(projectSaveState('ask').getSnapshot().status).toBe('saved');
    stop.abort();
    await expect(stopped).rejects.toThrow('Stopped');
    await expect(apiFetch('/api/projects/ask/writing/next-question', question)).rejects.toMatchObject({ status: 502 });
    expect(projectSaveState('ask').getSnapshot().status).toBe('saved');
  });

  it('saves while a model thinks, and asks it only after earlier saves', async () => {
    let answer!: (response: Response) => void;
    const sent = asking(() => new Promise((resolve) => { answer = resolve; }));
    const { apiFetch } = await import('./api');
    await apiFetch('/api/projects/ask');
    const before = apiFetch('/api/projects/ask', rename);
    const asked = apiFetch('/api/projects/ask/writing/next-question', question);
    await before;
    await vi.waitFor(() => expect(sent.map(({ url }) => url)).toEqual(['/api/projects/ask', '/api/projects/ask/writing/next-question']));
    // No revision goes along: a save that lands meanwhile must not turn the question away.
    expect(new Headers(sent[1].init.headers).has('x-project-revision')).toBe(false);
    await apiFetch('/api/projects/ask', rename);
    expect(sent).toHaveLength(3);
    answer(json({ question: 'Why?', options: [] }));
    await asked;
  });
});
