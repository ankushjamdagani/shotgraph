import { describe, expect, it, vi } from 'vitest';
import type { FilmProject } from '../types';
import { approveRehearsalWithFrames, SpecMismatchError, type ApiFetchLike } from './rehearsalApproval';

const reply = (ok: boolean, body: unknown) => ({ ok, json: async () => body }) as Response;
const project = { nodes: { pv: { approvedRehearsal: { id: 'r1' } } } } as unknown as FilmProject;

describe('approveRehearsalWithFrames', () => {
  it('approves, then captures and uploads frames for the approved rehearsal', async () => {
    const calls: string[] = [];
    const apiFetch = vi.fn<ApiFetchLike>(async (url, init) => {
      calls.push(url.split('/').pop()!);
      return url.endsWith('approve-rehearsal') ? reply(true, { project }) : reply(true, { project: { ...project, revision: 2 }, init });
    });
    const capture = vi.fn(async () => { calls.push('capture'); return { startBase64: 'data:image/png;base64,AA', endBase64: 'data:image/png;base64,BB' }; });
    const result = await approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', capture });
    expect(calls).toEqual(['approve-rehearsal', 'capture', 'rehearsal-frames']);
    expect(JSON.parse(apiFetch.mock.calls[1][1]!.body as string)).toEqual({ rehearsalId: 'r1', startBase64: 'data:image/png;base64,AA', endBase64: 'data:image/png;base64,BB' });
    expect((result as { revision?: number }).revision).toBe(2);
  });

  it('does not capture or upload when the spec blocks approval, and surfaces the reasons', async () => {
    const apiFetch = vi.fn<ApiFetchLike>(async () => reply(false, { error: 'no', reasons: ['Lens 85mm needed'], issues: [{ code: 'lens', field: 'lens', message: 'Lens 85mm needed' }] }));
    const capture = vi.fn();
    const failure = await approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', capture }).catch(error => error);
    expect(failure).toBeInstanceOf(SpecMismatchError);
    expect((failure as SpecMismatchError).reasons).toEqual(['Lens 85mm needed']);
    expect(capture).not.toHaveBeenCalled();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('reports a failed frame upload', async () => {
    const apiFetch = vi.fn<ApiFetchLike>(async url => url.endsWith('approve-rehearsal') ? reply(true, { project }) : reply(false, { error: 'too big' }));
    await expect(approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', capture: async () => ({ startBase64: 'x' }) })).rejects.toThrow('too big');
  });
});
