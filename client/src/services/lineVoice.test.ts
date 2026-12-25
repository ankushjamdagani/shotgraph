import { afterEach, expect, it, vi } from 'vitest';
const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), apiJson: call }));
import { ApiError } from './api';
import { makeLineVoice } from './lineVoice';

afterEach(() => { call.mockReset(); });
const project = { id: 'p', nodes: {} };

it('starts one job, waits for it and returns the project', async () => {
  call.mockResolvedValueOnce({ job: { id: 'j' } })
    .mockResolvedValueOnce({ job: { status: 'complete' }, project });
  await expect(makeLineVoice('p', 's', 'l', { prefer: true, providerId: 'gemini', modelId: 'm' })).resolves.toBe(project);
  expect(JSON.parse(call.mock.calls[0][1].body)).toEqual({ revision: 0, prefer: true, providerId: 'gemini', modelId: 'm' });
  expect(call.mock.calls[1][0]).toBe('/api/projects/p/scripts/s/voice-jobs/j');
});
it('says when the words changed while it was made', async () => {
  call.mockResolvedValueOnce({ job: { id: 'j' } }).mockResolvedValueOnce({ job: { status: 'conflict' }, project });
  await expect(makeLineVoice('p', 's', 'l')).rejects.toThrow('The line changed while its voice was made. Make it again.');
});
it('does not start again on a newer project that asks for something else', async () => {
  call.mockRejectedValueOnce(new ApiError('changed', 409)).mockResolvedValueOnce({ ...project, revision: 2 });
  await expect(makeLineVoice('p', 's', 'l', { stands: () => false })).rejects.toThrow('changed elsewhere');
  expect(call.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});
