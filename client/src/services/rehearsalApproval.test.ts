import { oneCamera } from '../../../server/test/helpers/cameras';
import { describe, expect, it, vi } from 'vitest';
import type { FilmProject } from '../types';
import { ApiError } from './api';
import { approveRehearsalWithFrames, SpecMismatchError, type ApiFetchLike } from './rehearsalApproval';

const reply = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
/** As `apiFetch` does: it throws what the server refused. */
const refuse = (body: { error: string; reasons?: string[]; issues?: unknown[] }): never => { throw new ApiError(body.error, 422, undefined, undefined, true, body); };
const project = { nodes: { pv: { previsShots: { plan: oneCamera({ approvedRehearsal: { id: 'r1' } as never }) } } } } as unknown as FilmProject;

describe('approveRehearsalWithFrames', () => {
  it('approves, then captures and uploads frames for the approved rehearsal', async () => {
    const calls: string[] = [];
    const apiFetch = vi.fn<ApiFetchLike>(async (url, init) => {
      calls.push(url.split('/').pop()!);
      return url.endsWith('/approve') ? reply({ project, shotId: 'shot' }) : reply({ project: { ...project, revision: 2 }, init });
    });
    const capture = vi.fn(async () => { calls.push('capture'); return { startBase64: 'data:image/png;base64,AA', endBase64: 'data:image/png;base64,BB' }; });
    const result = await approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', planId: 'plan', capture });
    expect(calls).toEqual(['approve', 'capture', 'rehearsal-frames']);
    expect(apiFetch.mock.calls[0][0]).toBe('/api/projects/p/nodes/pv/shots/plan/cameras/in-use/approve');
    expect(JSON.parse(apiFetch.mock.calls[1][1]!.body as string)).toEqual({ rehearsalId: 'r1', startBase64: 'data:image/png;base64,AA', endBase64: 'data:image/png;base64,BB' });
    expect((result.project as { revision?: number }).revision).toBe(2);
    expect(result.shotId).toBe('shot');
  });

  it('does not capture or upload when the spec blocks approval, and surfaces the reasons', async () => {
    const apiFetch = vi.fn<ApiFetchLike>(async () => refuse({ error: 'no', reasons: ['Lens 85mm needed'], issues: [{ code: 'lens', field: 'lens', message: 'Lens 85mm needed' }] }));
    const capture = vi.fn();
    const failure = await approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', planId: 'plan', capture }).catch(error => error);
    expect(failure).toBeInstanceOf(SpecMismatchError);
    expect((failure as SpecMismatchError).reasons).toEqual(['Lens 85mm needed']);
    expect(capture).not.toHaveBeenCalled();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('reports a failed frame upload', async () => {
    const apiFetch = vi.fn<ApiFetchLike>(async url => url.endsWith('/approve') ? reply({ project, shotId: 'shot' }) : refuse({ error: 'too big' }));
    await expect(approveRehearsalWithFrames({ apiFetch, projectId: 'p', previsId: 'pv', planId: 'plan', capture: async () => ({ startBase64: 'x' }) })).rejects.toThrow('too big');
  });
});
