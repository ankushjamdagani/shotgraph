import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { rebasedWrite } from './rebasedWrite';

const { read } = vi.hoisted(() => ({ read: vi.fn(async () => ({ id: 'p', nodes: {}, revision: 2 })) }));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), apiJson: read }));
beforeEach(() => { read.mockClear(); });

it('reads the project and tries again after a conflict', async () => {
  const send = vi.fn().mockRejectedValueOnce(new ApiError('changed', 409)).mockResolvedValue('done');
  await expect(rebasedWrite('p', send)).resolves.toBe('done');
  expect(read).toHaveBeenCalledTimes(1);
});
it('gives up when the newer project does not suit, and on other errors', async () => {
  const conflict = vi.fn().mockRejectedValue(new ApiError('changed', 409));
  await expect(rebasedWrite('p', conflict, () => false)).rejects.toThrow('changed');
  expect(conflict).toHaveBeenCalledTimes(1);
  await expect(rebasedWrite('p', vi.fn().mockRejectedValue(new ApiError('bad', 422)))).rejects.toThrow('bad');
});
