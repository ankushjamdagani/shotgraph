import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VersionNode } from '../../src/services/projectService.js';

const probeMediaMock = vi.fn();
const executeProcessMock = vi.fn();

vi.mock('../../src/services/mediaService.js', () => ({
  probeMedia: (...args: unknown[]) => probeMediaMock(...args),
}));

vi.mock('../../src/runners/base.js', () => ({
  executeProcess: (...args: unknown[]) => executeProcessMock(...args),
}));

const { buildVideoStrip } = await import('../../src/services/videoStrip.js');

afterEach(() => {
  vi.clearAllMocks();
});

const takeNode = (mediaUrl?: string): VersionNode => ({
  id: 'take_1',
  parentId: 'shot_1',
  shotId: 'shot_1',
  stage: 'footage',
  title: 'Take 1',
  prompt: '',
  modelEngine: 'external',
  versionLabel: 'v1',
  artifacts: mediaUrl ? { mediaUrl } : {},
  metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
});

describe('buildVideoStrip', () => {
  it('builds the strip once for concurrent requests and caches it', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'strip-cache-'));
    try {
      await fs.mkdir(path.join(root, 'assets'), { recursive: true });
      await fs.writeFile(path.join(root, 'assets/take.mp4'), 'fake video');
      probeMediaMock.mockResolvedValue({ duration: 3, hasVideo: true, hasAudio: false });
      executeProcessMock.mockImplementation(async (_cmd: string, args: string[]) => {
        const out = args[args.length - 1]!;
        await fs.writeFile(out, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 5 };
      });

      const node = takeNode('assets/take.mp4');
      const [first, second] = await Promise.all([
        buildVideoStrip({ projectRoot: root }, node),
        buildVideoStrip({ projectRoot: root }, node),
      ]);
      expect(first).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      expect(second).toEqual(first);
      expect(executeProcessMock).toHaveBeenCalledTimes(1);

      const third = await buildVideoStrip({ projectRoot: root }, node);
      expect(third).toEqual(first);
      expect(executeProcessMock).toHaveBeenCalledTimes(1);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('returns 404 with a sentence when video or ffmpeg is missing', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'strip-404-'));
    try {
      await expect(buildVideoStrip({ projectRoot: root }, takeNode(undefined)))
        .rejects.toMatchObject({ statusCode: 404, message: expect.stringMatching(/\.$/) });

      await expect(buildVideoStrip({ projectRoot: root }, takeNode('assets/missing.mp4')))
        .rejects.toMatchObject({ statusCode: 404, message: expect.stringMatching(/\.$/) });

      await fs.mkdir(path.join(root, 'assets'), { recursive: true });
      await fs.writeFile(path.join(root, 'assets/take.mp4'), 'fake video');
      probeMediaMock.mockRejectedValue(new Error('ENOENT'));
      await expect(buildVideoStrip({ projectRoot: root }, takeNode('assets/take.mp4')))
        .rejects.toMatchObject({ statusCode: 404, message: expect.stringMatching(/\.$/) });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
