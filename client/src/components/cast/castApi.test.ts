import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilmProject } from '../../types';

vi.mock('../../services/toastService', () => ({ toast: { error: vi.fn() } }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Sent = { method: string; url: string; body: any };

let project: FilmProject;
let sent: Sent[];
let answer: (request: Sent) => Promise<Response> | Response;
const saved = () => json({ project: { ...project, revision: (project.revision ?? 0) + 1 } });

beforeEach(() => {
  project = { id: `cast-${Math.random()}`, revision: 1, nodes: {}, assets: {} } as unknown as FilmProject;
  sent = [];
  answer = saved;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/session') return json({ token: 't' });
    if (!init?.method || init.method === 'GET') return json({ ...project, revision: 9 });
    const request = { method: init.method, url, body: init.body ? JSON.parse(init.body as string) : undefined };
    sent.push(request);
    return answer(request);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

async function actions(options: { flush?: () => Promise<boolean>; script?: 'saved' | 'saveable' | 'blocked' } = {}) {
  const { createCastActions } = await import('./castApi');
  const { projectSaveState } = await import('../../services/projectSaveState');
  return {
    cast: createCastActions({
      getProject: () => project,
      onUpdate: (next) => { project = next; },
      flush: options.flush ?? (async () => true),
      scriptDraftState: () => options.script ?? 'saved',
    }),
    status: () => projectSaveState(project.id).getSnapshot().status,
  };
}

describe('cast saves', () => {
  it('go one after another, each on the project the last one left', async () => {
    const { cast } = await actions();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    answer = async () => { if (sent.length === 1) await gate; return saved(); };
    const first = cast.generateLook('mara', { variantId: 'v', mode: 'refine', instruction: 'Soaked' });
    const second = cast.patchAsset('mara', { tags: ['Storm'] });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    release();
    await Promise.all([first, second]);
    expect(sent.map(({ body }) => body.revision)).toEqual([1, 2]);
    expect(sent[0].body).toMatchObject({ mode: 'refine', refinementInstruction: 'Soaked', requestId: expect.any(String) });
  });

  it('say again what words mean when the project changed elsewhere, once', async () => {
    const { cast, status } = await actions();
    const choice = { kind: 'link', assetId: 'mara', words: 'the kitten' } as const;
    answer = ({ body }) => (body.revision === 9 ? saved() : json({ error: 'Project revision conflict.' }, 409));
    expect(await cast.chooseName(choice)).toEqual({ ok: true, value: undefined });
    expect(sent.map(({ url, body }) => [url.split('/').at(-1), body])).toEqual([
      ['asset-names', { revision: 1, choice }], ['asset-names', { revision: 9, choice }],
    ]);
    expect(status()).not.toBe('conflict');
    answer = () => json({ error: 'Project revision conflict.' }, 409);
    expect(await cast.chooseName(choice)).toMatchObject({ ok: false, reason: 'conflict' });
    expect(status()).not.toBe('conflict');
  });

  it('do not overwrite what someone else answered about the same words', async () => {
    const { cast } = await actions();
    answer = () => {
      project = { ...project, ignoredNames: ['The kitten'] };
      return json({ error: 'Project revision conflict.' }, 409);
    };
    expect(await cast.chooseName({ kind: 'link', assetId: 'mara', words: 'the kitten' })).toMatchObject({ ok: false, reason: 'conflict' });
    expect(sent).toHaveLength(1);
  });

  it('wait for open edits, and for the script when a name changes', async () => {
    const stuck = await actions({ flush: async () => false });
    expect(await stuck.cast.change([])).toMatchObject({ ok: false, reason: 'unsaved' });
    const { cast } = await actions({ script: 'blocked' });
    expect(await cast.rename('mara', 'Nora', true, 1)).toMatchObject({ reason: 'unsaved', message: 'Finish the change in the script first.' });
    expect(await cast.patchAsset('mara', { aliases: ['M'] })).toMatchObject({ reason: 'unsaved' });
    expect(sent).toEqual([]);
    expect(await cast.patchAsset('mara', { tags: [] })).toEqual({ ok: true, value: undefined });
  });

  it('say why a change was refused without stopping other saves', async () => {
    const { cast, status } = await actions();
    answer = () => json({ error: '"Tom" already means Tom.' }, 400);
    expect(await cast.patchAsset('mara', { aliases: ['Tom'] })).toEqual({ ok: false, reason: 'refused', message: '"Tom" already means Tom.' });
    expect(status()).toBe('saved');
  });

  it('take in a project changed elsewhere, so trying again works', async () => {
    const { cast, status } = await actions();
    answer = () => json({ error: 'Project revision conflict.' }, 409);
    expect(await cast.change([])).toMatchObject({ reason: 'conflict', message: 'The project changed elsewhere. Try again.' });
    expect(project.revision).toBe(9);
    expect(status()).toBe('saved');
  });

  it('ask before deleting someone shots show', async () => {
    const { cast, status } = await actions();
    answer = ({ url }) => url.endsWith('removeFromShots=true') ? saved()
      : json({ error: 'Shown in 1 shot.', needsDecision: [{ kind: 'subject' }], canRemoveFromShots: true }, 409);
    expect(await cast.deleteAsset('mara', false)).toEqual({ ok: false, reason: 'inUse', block: { uses: [{ kind: 'subject' }], canRemoveFromShots: true } });
    expect(status()).toBe('saved');
    expect(await cast.deleteAsset('mara', true)).toMatchObject({ ok: true });
  });

  it('link, unlink, switch version, rename and delete a 3D place, including refused delete', async () => {
    const { cast, status } = await actions();
    expect(await cast.patchAsset('courtyard', { builtPlaceId: 'place-1' })).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'PATCH', url: '/api/projects/' + project.id + '/assets/courtyard', body: { revision: 1, builtPlaceId: 'place-1' } });

    expect(await cast.patchAsset('courtyard', { builtPlaceId: null })).toEqual({ ok: true, value: undefined });
    expect(sent[1]).toMatchObject({ method: 'PATCH', url: '/api/projects/' + project.id + '/assets/courtyard', body: { revision: 2, builtPlaceId: null } });

    expect(await cast.patchPlace('place-1', { versionId: 'v2' })).toEqual({ ok: true, value: undefined });
    expect(sent[2]).toMatchObject({ method: 'PATCH', url: '/api/projects/' + project.id + '/built-places/place-1', body: { revision: 3, versionId: 'v2' } });

    expect(await cast.patchPlace('place-1', { name: 'Old Courtyard' })).toEqual({ ok: true, value: undefined });
    expect(sent[3]).toMatchObject({ method: 'PATCH', url: '/api/projects/' + project.id + '/built-places/place-1', body: { revision: 4, name: 'Old Courtyard' } });

    answer = () => json({ error: 'Used by 1 location. Unlink them first.', needsDecision: [{ assetId: 'courtyard', name: 'Courtyard' }] }, 409);
    expect(await cast.deletePlace('place-1')).toEqual({ ok: false, reason: 'refused', message: 'Used by 1 location. Unlink them first.' });
    expect(status()).toBe('saved');

    answer = saved;
    expect(await cast.deletePlace('place-1')).toEqual({ ok: true, value: undefined });
    expect(sent[5]).toMatchObject({ method: 'DELETE', url: '/api/projects/' + project.id + '/built-places/place-1' });
  });
});
