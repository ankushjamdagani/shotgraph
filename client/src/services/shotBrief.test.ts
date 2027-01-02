import { beforeEach, expect, it, vi } from 'vitest';
import type { FilmProject, VersionNode } from '../types';
import { ApiError } from './api';
import { afterSave, saveShotBrief, storedBrief } from './shotBrief';

const { apiJson } = vi.hoisted(() => ({ apiJson: vi.fn() }));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), apiJson }));
beforeEach(() => { apiJson.mockReset(); });

const shot = (extraDirection: string) => ({ id: 's', extraDirection }) as VersionNode;
const film = (node: VersionNode) => ({ id: 'p', nodes: { s: node } }) as unknown as FilmProject;
const draft = { extraDirection: 'mine', performanceBeatIds: [], base: storedBrief(shot('old')) };

it('saves again when a job saved something first', async () => {
  apiJson.mockRejectedValueOnce(new ApiError('changed', 409)).mockResolvedValueOnce(film(shot('old'))).mockResolvedValueOnce('saved');
  await expect(saveShotBrief(film(shot('old')), shot('old'), draft)).resolves.toBe('saved');
  expect(JSON.parse(apiJson.mock.calls[2][1].body)).toEqual({ extraDirection: 'mine', performanceBeatIds: [] });
});
it('does not replace words that were changed somewhere else, unless asked to', async () => {
  apiJson.mockRejectedValueOnce(new ApiError('changed', 409)).mockResolvedValueOnce(film(shot('theirs')));
  await expect(saveShotBrief(film(shot('old')), shot('old'), draft)).rejects.toThrow('changed');
  await expect(saveShotBrief(film(shot('theirs')), shot('theirs'), draft)).rejects.toThrow('somewhere else');
  apiJson.mockResolvedValueOnce('saved');
  await expect(saveShotBrief(film(shot('theirs')), shot('theirs'), draft, true)).resolves.toBe('saved');
});
it('keeps what was typed during the save as an edit of what was saved', () => {
  expect(afterSave(draft, draft, shot('mine'))).toBeUndefined();
  expect(afterSave({ ...draft, extraDirection: 'more' }, draft, shot('mine'))).toEqual({ extraDirection: 'more', performanceBeatIds: [], base: storedBrief(shot('mine')) });
});
