import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isBlobRef, runsRoot, type StoredSpan } from '../../src/observability/localSink.js';
import { MAX_BLOB_BYTES, inlineBlobs, readTraceSpans } from '../../src/observability/traceStore.js';

const dirs: string[] = [];
async function tmp(prefix = 'trace-store-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const span = (value: unknown, eventValue?: unknown): StoredSpan => ({
  traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 's', start: '2026-01-01T00:00:00.000Z', end: '2026-01-01T00:00:01.000Z',
  durationMs: 1000, status: 'ok', attributes: { 'studio.input': value }, events: eventValue === undefined ? [] : [{ name: 'e', time: '2026-01-01T00:00:00.000Z', attributes: { payload: eventValue } }], links: [],
});

async function putBlob(runs: string, text: string) {
  const id = sha(text);
  await fs.mkdir(path.join(runs, 'blobs'), { recursive: true });
  await fs.writeFile(path.join(runs, 'blobs', `${id}.txt`), text);
  return id;
}

describe('isBlobRef', () => {
  it('requires a 64-hex sha', () => {
    expect(isBlobRef({ $blob: 'a'.repeat(64), bytes: 1 })).toBe(true);
    expect(isBlobRef({ $blob: '../../project.json', bytes: 1 })).toBe(false);
    expect(isBlobRef({ $blob: 'A'.repeat(64), bytes: 1 })).toBe(false);
    expect(isBlobRef({ $blob: 'a'.repeat(63), bytes: 1 })).toBe(false);
  });
});

describe('inlineBlobs', () => {
  it('inlines a normal blob from the project layout and from the global layout', async () => {
    const project = await tmp();
    const runs = runsRoot(project);
    const id = await putBlob(runs, JSON.stringify({ hello: 'project' }));
    const out = await inlineBlobs([span({ $blob: id, bytes: 1 })], runs, { projectRoot: project });
    expect(out[0]!.attributes['studio.input']).toEqual({ hello: 'project' });

    const global = await tmp('global-runs-');
    const gid = await putBlob(global, 'plain global text');
    const gout = await inlineBlobs([span(undefined, { $blob: gid, bytes: 1 })], global, { trustedRoot: true });
    expect(gout[0]!.events[0]!.attributes.payload).toBe('plain global text');
  });

  it('does not read traversal or non-hex $blob values', async () => {
    const project = await tmp();
    await fs.writeFile(path.join(project, 'project.json'), '{"secret":true}');
    const runs = runsRoot(project);
    await fs.mkdir(path.join(runs, 'blobs'), { recursive: true });
    const ref = { $blob: '../../project.json', bytes: 1 };
    const out = await inlineBlobs([span(ref)], runs, { projectRoot: project });
    expect(out[0]!.attributes['studio.input']).toEqual(ref);
  });

  it('does not read a blob file symlinked outside', async () => {
    const project = await tmp();
    const outside = await tmp('outside-');
    const runs = runsRoot(project);
    await fs.mkdir(path.join(runs, 'blobs'), { recursive: true });
    const id = sha('stolen');
    await fs.writeFile(path.join(outside, 'x.txt'), 'stolen');
    await fs.symlink(path.join(outside, 'x.txt'), path.join(runs, 'blobs', `${id}.txt`));
    const ref = { $blob: id, bytes: 6 };
    expect((await inlineBlobs([span(ref)], runs, { projectRoot: project }))[0]!.attributes['studio.input']).toEqual(ref);
  });

  it('does not read through a blobs/ directory symlinked outside', async () => {
    const project = await tmp();
    const outside = await tmp('outside-');
    const id = await putBlob(outside, 'stolen');
    // putBlob wrote <outside>/blobs/<id>.txt; link runs/blobs -> that directory
    const runs = runsRoot(project);
    await fs.mkdir(runs, { recursive: true });
    await fs.symlink(path.join(outside, 'blobs'), path.join(runs, 'blobs'));
    const ref = { $blob: id, bytes: 6 };
    expect((await inlineBlobs([span(ref)], runs, { projectRoot: project }))[0]!.attributes['studio.input']).toEqual(ref);
  });

  it('does not read when the project .studio/runs is symlinked outside the project', async () => {
    const project = await tmp();
    const outside = await tmp('outside-');
    const id = await putBlob(outside, 'stolen');
    await fs.mkdir(path.join(project, '.studio'), { recursive: true });
    await fs.symlink(outside, runsRoot(project));
    const ref = { $blob: id, bytes: 6 };
    expect((await inlineBlobs([span(ref)], runsRoot(project), { projectRoot: project }))[0]!.attributes['studio.input']).toEqual(ref);
  });

  it('does not read a blob over 8 MB', async () => {
    const project = await tmp();
    const runs = runsRoot(project);
    const id = await putBlob(runs, 'x'.repeat(MAX_BLOB_BYTES + 1));
    const ref = { $blob: id, bytes: MAX_BLOB_BYTES + 1 };
    expect((await inlineBlobs([span(ref)], runs, { projectRoot: project }))[0]!.attributes['studio.input']).toEqual(ref);
  });
});

describe('readTraceSpans', () => {
  const line = JSON.stringify(span('hi'));

  it('reads a trace file inside the runs root', async () => {
    const project = await tmp();
    const runs = runsRoot(project);
    await fs.mkdir(path.join(runs, '2026-01-01'), { recursive: true });
    await fs.writeFile(path.join(runs, '2026-01-01', `${'a'.repeat(32)}.jsonl`), `${line}\nnot json\n`);
    const spans = await readTraceSpans(runs, `2026-01-01/${'a'.repeat(32)}.jsonl`, { maxBytes: 1024 * 1024, projectRoot: project });
    expect(spans).toHaveLength(1);
  });

  it('yields no spans for a trace file symlinked outside the runs root', async () => {
    const project = await tmp();
    const outside = await tmp('outside-');
    const runs = runsRoot(project);
    await fs.mkdir(path.join(runs, '2026-01-01'), { recursive: true });
    await fs.writeFile(path.join(outside, 't.jsonl'), line);
    await fs.symlink(path.join(outside, 't.jsonl'), path.join(runs, '2026-01-01', `${'a'.repeat(32)}.jsonl`));
    expect(await readTraceSpans(runs, `2026-01-01/${'a'.repeat(32)}.jsonl`, { maxBytes: 1024 * 1024 })).toEqual([]);
  });

  it('yields no spans for a trace file over the cap', async () => {
    const project = await tmp();
    const runs = runsRoot(project);
    await fs.mkdir(path.join(runs, 'd'), { recursive: true });
    await fs.writeFile(path.join(runs, 'd', 't.jsonl'), line);
    expect(await readTraceSpans(runs, 'd/t.jsonl', { maxBytes: 5 })).toEqual([]);
  });
});
