import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isMediaLedgerEntry, ledgerFile, readLedger, recordGeneration, tombstoneGenerations } from '../../src/services/generationLedger.js';
import { collectMediaReferences, hardReferences } from '../../src/services/mediaReferences.js';
import { ASSEMBLY_CACHE_MAX_IDLE_MS, BUILD_ROOT_MAX_AGE_MS, pruneProjectCaches } from '../../src/services/cachePruning.js';
import { computeProjectStorage, getProjectStorage, inferGeneration } from '../../src/services/projectStorage.js';
import type { FilmProject } from '../../src/services/projectService.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });

async function tempRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ledger-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  return root;
}

async function write(root: string, relPath: string, bytes = 10) {
  const file = path.join(root, relPath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.alloc(bytes, 1));
  return file;
}

describe('generation ledger', () => {
  it('appends entries, folds tombstones and stays idempotent per path', async () => {
    const root = await tempRoot();
    await write(root, 'assets/motion/a.mp4', 100);
    await write(root, 'assets/motion/b.mp4', 50);
    const a = await recordGeneration(root, { path: 'assets/motion/a.mp4', kind: 'motionRender', nodeId: 'n1', traceId: 'f'.repeat(32) });
    const again = await recordGeneration(root, { path: './assets/motion/a.mp4', kind: 'motionRender' });
    const b = await recordGeneration(root, { path: 'assets/motion/b.mp4', kind: 'motionRender' });
    expect(again.id).toBe(a.id);
    expect(a).toMatchObject({ bytes: 100, mime: 'video/mp4', nodeId: 'n1', traceId: 'f'.repeat(32) });
    expect((await readLedger(root)).map(entry => entry.id)).toEqual([a.id, b.id]);

    await tombstoneGenerations(root, [a.id]);
    expect((await readLedger(root)).map(entry => entry.id)).toEqual([b.id]);
    const lines = (await fs.readFile(ledgerFile(root), 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[2]!)).toEqual({ id: a.id, deletedAt: expect.any(String) });
  });

  it('records directories with their recursive size and serializes concurrent writers', async () => {
    const root = await tempRoot();
    await write(root, 'compositions/motion/x/index.html', 30);
    await write(root, 'compositions/motion/x/js/app.js', 20);
    const source = await recordGeneration(root, { path: 'compositions/motion/x', kind: 'motionSource' });
    expect(source).toMatchObject({ bytes: 50, mime: 'inode/directory' });

    await Promise.all(Array.from({ length: 20 }, (_, index) => write(root, `assets/storyboard/n/p/${index}.png`)));
    await Promise.all(Array.from({ length: 20 }, (_, index) =>
      recordGeneration(root, { path: `assets/storyboard/n/p/${index}.png`, kind: 'frame' })));
    const ledger = await readLedger(root);
    expect(ledger).toHaveLength(21);
    expect(new Set(ledger.filter(isMediaLedgerEntry).map(entry => entry.path)).size).toBe(21);
  });

  it('refuses paths outside the project and missing files', async () => {
    const root = await tempRoot();
    await expect(recordGeneration(root, { path: '../escape.mp4', kind: 'export' })).rejects.toThrow(/inside the project/);
    await expect(recordGeneration(root, { path: 'assets/exports/missing.mp4', kind: 'export' })).rejects.toThrow();
    expect(await readLedger(root)).toEqual([]);
  });
});

describe('collectMediaReferences', () => {
  it('finds nested references and marks storyboard frame history as soft', () => {
    const project = {
      projectRoot: '/abs/root',
      nodes: {
        sb: {
          id: 'sb', artifacts: {},
          storyboardPanels: [{ id: 'p1', frame: { mediaUrl: 'assets/storyboard/sb/p1/new.png' }, frameTakes: [
            { mediaUrl: 'assets/storyboard/sb/p1/old.png' }, { mediaUrl: 'assets/storyboard/sb/p1/new.png' },
          ] }],
        },
        voice: { id: 'voice', artifacts: {}, voiceController: { lines: [{ takes: [{ audioUrl: 'assets/voice/takes/vt_1.wav' }] }] } },
      },
      assets: { a1: { variants: [{ media: { mediaUrl: './assets/library/a1/v.png' } }] } },
      timelines: { t1: { layers: [{ file: 'assets/audio/foley_1.wav' }] } },
      prompt: 'see assets/motion/not-a-ref.mp4 please',
    } as unknown as FilmProject;
    const refs = collectMediaReferences(project);
    expect(hardReferences(refs, 'assets/storyboard/sb/p1/old.png')).toEqual([]);
    expect(refs.get('assets/storyboard/sb/p1/old.png')).toEqual([expect.objectContaining({ nodeId: 'sb', soft: true })]);
    expect(hardReferences(refs, 'assets/storyboard/sb/p1/new.png')).toEqual([
      expect.objectContaining({ field: 'nodes.sb.storyboardPanels.0.frame.mediaUrl', nodeId: 'sb' }),
    ]);
    expect(hardReferences(refs, 'assets/voice/takes/vt_1.wav')).toHaveLength(1);
    expect(hardReferences(refs, 'assets/voice/takes/vt_1.wav', 'voice')).toEqual([]);
    expect(hardReferences(refs, 'assets/library/a1/v.png')).toEqual([expect.objectContaining({ assetId: 'a1' })]);
    expect(hardReferences(refs, 'assets/audio/foley_1.wav')).toEqual([expect.objectContaining({ timelineId: 't1' })]);
    expect(refs.has('/abs/root')).toBe(false);
  });
});

describe('cache pruning', () => {
  it('removes stale build roots and idle assembly cache entries, never live roots, job records or ledger paths', async () => {
    const root = await tempRoot();
    const now = Date.now();
    const old = new Date(now - BUILD_ROOT_MAX_AGE_MS - 60_000);
    const uuid = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
    const dirs = {
      stale: `.studio/motion-runtime/${uuid(1)}`,
      live: `.studio/motion-runtime/${uuid(2)}`,
      young: `.studio/timeline-runtime/${uuid(3)}`,
      staleTimeline: `.studio/timeline-runtime/${uuid(4)}`,
    };
    for (const dir of Object.values(dirs)) await write(root, `${dir}/bundle.js`);
    await write(root, '.studio/motion-runtime/jobs/job.json');
    for (const dir of [dirs.stale, dirs.live, dirs.staleTimeline, '.studio/motion-runtime/jobs']) await fs.utimes(path.join(root, dir), old, old);
    const idle = new Date(now - ASSEMBLY_CACHE_MAX_IDLE_MS - 60_000);
    const idleFile = await write(root, '.studio/assembly-cache/idle.mov');
    await fs.utimes(idleFile, idle, idle);
    await write(root, '.studio/assembly-cache/recent.mov');

    const removed = await pruneProjectCaches(root, { now, liveRoots: [path.join(root, dirs.live)] });
    expect(removed.sort()).toEqual([dirs.stale, dirs.staleTimeline, '.studio/assembly-cache/idle.mov'].sort());
    for (const kept of [dirs.live, dirs.young, '.studio/motion-runtime/jobs/job.json', '.studio/assembly-cache/recent.mov']) {
      await expect(fs.access(path.join(root, kept))).resolves.toBeUndefined();
    }
  });

  it('keeps a stale build root that holds a recorded generation', async () => {
    const root = await tempRoot();
    const dir = '.studio/motion-runtime/00000001-0000-4000-8000-000000000000';
    await write(root, `${dir}/kept.mp4`);
    await recordGeneration(root, { path: `${dir}/kept.mp4`, kind: 'motionRender' });
    const old = new Date(Date.now() - 2 * BUILD_ROOT_MAX_AGE_MS);
    await fs.utimes(path.join(root, dir), old, old);
    expect(await pruneProjectCaches(root, { liveRoots: [] })).toEqual([]);
  });
});

describe('project storage', () => {
  it('splits a fixture tree into generated kinds, imported, caches, traces, history and other', async () => {
    const root = await tempRoot();
    await write(root, 'assets/motion/r.mp4', 1000);
    await recordGeneration(root, { path: 'assets/motion/r.mp4', kind: 'motionRender' });
    await write(root, 'assets/storyboard/n/p/unrecorded.png', 200);
    await write(root, 'compositions/motion/src/index.html', 70);
    await write(root, 'raw_footage/clip.mov', 500);
    await write(root, 'references/ref.jpg', 50);
    await write(root, '.studio/motion-runtime/x/b.js', 30);
    await write(root, '.studio/voice-preview/p.wav', 20);
    await write(root, '.studio/runs/2026-12-09/t.jsonl', 40);
    await write(root, '.studio/history/1.json', 15);
    await write(root, '.git/objects/blob', 999);
    const storage = await computeProjectStorage(root);
    expect(storage.generated).toEqual({ total: 1270, byKind: { frame: 200, motionRender: 1000, motionSource: 70 } });
    expect(storage).toMatchObject({ imported: 550, caches: 50, traces: 40, history: 15 });
    expect(storage.total).toBe(storage.generated.total + storage.imported + storage.caches + storage.traces + storage.history + storage.other);
    expect(storage.other).toBe((await fs.stat(ledgerFile(root))).size);
  });

  it('serves a cached value until a ledger write invalidates it', async () => {
    const root = await tempRoot();
    await write(root, 'assets/exports/a.mp4', 100);
    const first = await getProjectStorage(root);
    await write(root, 'assets/exports/b.mp4', 100);
    expect(await getProjectStorage(root)).toBe(first);
    await recordGeneration(root, { path: 'assets/exports/b.mp4', kind: 'export' });
    const next = await getProjectStorage(root);
    expect(next.generated.byKind.export).toBe(200);
  });

  it('infers kinds for unrecorded generated files', () => {
    expect(inferGeneration('assets/generated/x.png')).toEqual({ path: 'assets/generated/x.png', kind: 'image' });
    expect(inferGeneration('assets/generated/x.mp4')?.kind).toBe('shotVideo');
    expect(inferGeneration('compositions/motion/abc/src/main.js')).toEqual({ path: 'compositions/motion/abc', kind: 'motionSource' });
    expect(inferGeneration('assets/voice/rehearsal/x.wav')).toBeUndefined();
    expect(inferGeneration('raw_footage/x.mov')).toBeUndefined();
    expect(inferGeneration('assets/storyboard/n/p/.DS_Store')).toBeUndefined();
    expect(inferGeneration('compositions/motion/.DS_Store')).toBeUndefined();
    expect(inferGeneration('compositions/motion/abc/.gitignore')?.path).toBe('compositions/motion/abc');
  });
});
