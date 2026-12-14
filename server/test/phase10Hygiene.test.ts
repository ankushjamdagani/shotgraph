import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyTimeline } from '../src/domain/timeline.js';
import { collectOrphanFilmPictures } from '../src/services/filmTimeline.js';
import { resolveProjectMedia } from '../src/services/mediaServe.js';
import { acquireServerLock } from '../src/services/serverLock.js';

let root: string;
beforeEach(async () => { root = await realpath(await mkdtemp(path.join(tmpdir(), 'phase10-'))); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

function picture(id: string, extra: Record<string, unknown> = {}, mediaUrl?: string) {
  return {
    id, type: 'source.film-picture', stage: 'footage', title: id, parentId: null, prompt: '', modelEngine: 'external', versionLabel: 'v1',
    filmTimelineSource: { ownerId: 'o', itemId: id, kind: 'panel', placeholder: !mediaUrl },
    artifacts: { mediaUrl, metadata: { image: true } }, metadata: {}, ...extra,
  };
}

describe('orphan film pictures', () => {
  it('removes unreferenced placeholders, keeps referenced and pinned media', () => {
    const timeline = emptyTimeline('video');
    timeline.sequence.push({ id: 'c1', sourceId: 'inSequence', frames: 10 } as never);
    timeline.layers.push({ id: 'l1', nodeId: 'inLayer' } as never);
    timeline.filmAlternatives = { slot: 'alt' };
    const project = {
      timelines: { t: timeline },
      nodes: {
        orphan: picture('orphan'), inSequence: picture('inSequence'), inLayer: picture('inLayer'), alt: picture('alt'),
        pinned: picture('pinned', {}, 'media/a.png'),
        other: { ...picture('other'), type: 'source.audio' },
      },
    } as never as Parameters<typeof collectOrphanFilmPictures>[0];
    collectOrphanFilmPictures(project);
    expect(Object.keys(project.nodes).sort()).toEqual(['alt', 'inLayer', 'inSequence', 'other', 'pinned']);
  });
});

describe('media serving', () => {
  it('maps missing files to 404 and keeps containment', async () => {
    const project = path.join(root, 'project');
    await mkdir(project);
    await writeFile(path.join(project, 'a.mp4'), 'x');
    await writeFile(path.join(root, 'secret.txt'), 's');
    await symlink(path.join(root, 'secret.txt'), path.join(project, 'link.txt'));
    expect(await resolveProjectMedia(project, 'a.mp4')).toBe(path.join(project, 'a.mp4'));
    await expect(resolveProjectMedia(project, 'missing.mp4')).rejects.toMatchObject({ statusCode: 404 });
    await expect(resolveProjectMedia(project, 'a.mp4/child')).rejects.toMatchObject({ statusCode: 404 });
    await expect(resolveProjectMedia(project, '../secret.txt')).rejects.not.toMatchObject({ statusCode: 404 });
    await expect(resolveProjectMedia(project, 'link.txt')).rejects.not.toMatchObject({ statusCode: 404 });
  });
});

describe('server lock', () => {
  it('takes, refuses and releases the lock, cleaning stale index temp files', async () => {
    const home = path.join(root, 'home');
    await mkdir(home);
    await writeFile(path.join(home, 'projects-index.json.abc.tmp'), '{}');
    await writeFile(path.join(home, 'projects-index.json'), '{}');
    const release = await acquireServerLock(3030, home);
    const lockPath = path.join(home, 'server.lock');
    expect(JSON.parse(await readFile(lockPath, 'utf8'))).toMatchObject({ pid: process.pid, port: 3030 });
    expect(existsSync(path.join(home, 'projects-index.json.abc.tmp'))).toBe(false);
    expect(existsSync(path.join(home, 'projects-index.json'))).toBe(true);
    await expect(acquireServerLock(3031, home)).rejects.toThrow(new RegExp(`PID ${process.pid}.*port 3030`));
    release();
    expect(existsSync(lockPath)).toBe(false);
    (await acquireServerLock(3032, home))();
  });

  it('replaces a stale lock from a dead pid or reused pid', async () => {
    const home = path.join(root, 'home');
    await mkdir(home);
    const child = spawn(process.execPath, ['-e', '']);
    await new Promise((resolve) => child.once('exit', resolve));
    const lockPath = path.join(home, 'server.lock');
    await writeFile(lockPath, JSON.stringify({ pid: child.pid, startTime: 'x', port: 1 }));
    (await acquireServerLock(3030, home))();
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, startTime: 'not my start time', port: 1 }));
    const release = await acquireServerLock(3030, home);
    expect(JSON.parse(await readFile(lockPath, 'utf8')).port).toBe(3030);
    release();
  });
});
