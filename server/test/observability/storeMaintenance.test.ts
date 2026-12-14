import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compactDraftLineage, draftLineageFile, draftLineageFor, recordDraftLineage } from '../../src/observability/draftLineage.js';
import { buildLineageSnapshot, saveLineageSnapshot } from '../../src/observability/lineageSnapshot.js';
import { maintainObservabilityStores, pruneLineageSnapshots } from '../../src/observability/storeMaintenance.js';
import { compactUsage, readUsage, summarizeUsage, usageFile, type UsageRow } from '../../src/observability/usageLedger.js';
import { ProjectService } from '../../src/services/projectService.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();
const sha = (char: string) => char.repeat(64);
const trace = (char: string) => char.repeat(32);

async function tmp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'store-maint-'));
  dirs.push(dir);
  return dir;
}

async function makeProject() {
  const root = await tmp();
  const project = await ProjectService.initProject(root, 'Maintenance', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

const row = (spanId: string, at: string, extra: Partial<UsageRow> = {}): UsageRow => ({
  traceId: trace('a'), spanId, kind: 'llm', durationMs: 10, status: 'ok', at, ...extra,
});

async function writeLines(file: string, values: unknown[], extra = '') {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, values.map(value => JSON.stringify(value)).join('\n') + '\n' + extra);
}

describe('compactUsage', () => {
  it('folds rows older than the retention into rollups without changing the summary', async () => {
    const root = await tmp();
    const rows = [
      row('o1', daysAgo(400), { provider: 'openai', model: 'gpt-4.1', inputTokens: 1000, outputTokens: 200 }),
      row('o2', daysAgo(300), { provider: 'openai', model: 'gpt-4.1', inputTokens: 3000, outputTokens: 100 }),
      row('o3', daysAgo(250), { provider: 'openai', model: 'gpt-4.1', inputTokens: 50 }), // output not reported
      row('o4', daysAgo(200), { kind: 'image', provider: 'unknown-co', model: 'mystery' }),
      row('o5', daysAgo(190), { provider: 'ollama', model: 'qwen3:4b', durationMs: 1234 }),
      row('n1', daysAgo(10), { provider: 'openai', model: 'gpt-4.1', inputTokens: 7, outputTokens: 9 }),
      row('n2', daysAgo(1), { kind: 'voice', provider: 'claude-cli', inputTokens: 5 }),
    ];
    await writeLines(usageFile(root), [...rows, rows[0], rows[5]], 'not json\n');
    const before = summarizeUsage(await readUsage(root), { localTracing: true });

    expect(await compactUsage(root, { now: NOW, retentionDays: 180 })).toEqual({ folded: 5, kept: 2, dropped: 3 });
    const entries = await readUsage(root);
    expect(entries.filter(entry => 'rollup' in entry)).toHaveLength(4);
    expect(entries.filter(entry => !('rollup' in entry)).map(entry => (entry as UsageRow).spanId)).toEqual(['n1', 'n2']);
    expect(entries).toContainEqual({
      rollup: true, kind: 'llm', provider: 'openai', model: 'gpt-4.1', calls: 2, inputTokens: 4000, outputTokens: 300,
      durationMs: 20, since: daysAgo(400), until: daysAgo(300),
    });
    expect(summarizeUsage(entries, { localTracing: true })).toEqual(before);

    // A second pass with nothing to fold leaves the file as it is.
    const text = await fs.readFile(usageFile(root), 'utf8');
    expect(await compactUsage(root, { now: NOW, retentionDays: 180 })).toEqual({ folded: 0, kept: 2, dropped: 0 });
    expect(await fs.readFile(usageFile(root), 'utf8')).toBe(text);

    // Later, the remaining rows age out too and merge into the existing rollups.
    expect(await compactUsage(root, { now: NOW + 400 * DAY, retentionDays: 180 })).toMatchObject({ folded: 2, kept: 0 });
    const later = await readUsage(root);
    expect(later.every(entry => 'rollup' in entry)).toBe(true);
    expect(later.filter(entry => (entry as { model?: string }).model === 'gpt-4.1' && entry.outputTokens !== undefined))
      .toEqual([expect.objectContaining({ calls: 3, inputTokens: 4007, outputTokens: 309, since: daysAgo(400), until: daysAgo(10) })]);
    expect(summarizeUsage(later, { localTracing: true })).toEqual(before);
  });

  it('does nothing when the ledger is missing', async () => {
    const root = await tmp();
    expect(await compactUsage(root, { now: NOW })).toEqual({ folded: 0, kept: 0, dropped: 0 });
    await expect(fs.access(usageFile(root))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('compactDraftLineage', () => {
  it('keeps the latest entry per trace and drops entries older than the retention', async () => {
    const root = await tmp();
    const file = draftLineageFile(root);
    await writeLines(file, [
      { traceId: trace('1'), lineage: { snapshot: sha('1'), capturedAt: daysAgo(5) } },
      { traceId: trace('2'), lineage: { snapshot: sha('2'), capturedAt: daysAgo(400) } },
      { traceId: trace('1'), lineage: { snapshot: sha('3'), capturedAt: daysAgo(4) } },
      { traceId: trace('4'), lineage: { snapshot: sha('4'), capturedAt: 'not a date' } },
      { traceId: 'bad', lineage: { snapshot: sha('5'), capturedAt: daysAgo(1) } },
    ], '{"torn":');
    await recordDraftLineage(root, trace('6'), { snapshot: sha('6'), capturedAt: daysAgo(1) });

    expect(await compactDraftLineage(root, { now: NOW, retentionDays: 180 })).toEqual({ kept: 2, dropped: 5 });
    const lines = (await fs.readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    expect(lines).toEqual([
      { traceId: trace('1'), lineage: { snapshot: sha('3'), capturedAt: daysAgo(4) } },
      { traceId: trace('6'), lineage: { snapshot: sha('6'), capturedAt: daysAgo(1) } },
    ]);
    expect(await draftLineageFor(root, trace('1'))).toEqual({ snapshot: sha('3'), capturedAt: daysAgo(4) });

    const text = await fs.readFile(file, 'utf8');
    expect(await compactDraftLineage(root, { now: NOW, retentionDays: 180 })).toEqual({ kept: 2, dropped: 0 });
    expect(await fs.readFile(file, 'utf8')).toBe(text);
  });
});

describe('pruneLineageSnapshots', () => {
  async function snapshotFile(root: string, digest: string, ageDays: number) {
    const file = path.join(root, '.studio', 'lineage', `${digest}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, '{}');
    const when = new Date(NOW - ageDays * DAY);
    await fs.utimes(file, when, when);
    return file;
  }

  async function referenceFromProject(root: string, digest: string) {
    const file = path.join(root, '.studio', 'project.json');
    const project = JSON.parse(await fs.readFile(file, 'utf8'));
    project.nodes.node_idea_01.artifacts = {
      ...project.nodes.node_idea_01.artifacts,
      metadata: { traceHistory: [{ traceId: trace('c'), lineage: { snapshot: digest, capturedAt: daysAgo(30) } }] },
    };
    await fs.writeFile(file, JSON.stringify(project, null, 2));
  }

  it('deletes only old snapshots that no project, history version or draft references', async () => {
    const { root } = await makeProject();
    await snapshotFile(root, sha('a'), 30); // referenced by project.json
    await snapshotFile(root, sha('b'), 30); // referenced by a history version
    await snapshotFile(root, sha('c'), 30); // referenced by the draft map
    const orphan = await snapshotFile(root, sha('d'), 30);
    await snapshotFile(root, sha('e'), 0.5); // unreferenced but inside the grace period
    const temp = path.join(root, '.studio', 'lineage', `${sha('f')}.json.0f0e0d0c-0b0a-4908-8706-050403020100.tmp`);
    await fs.writeFile(temp, '{');
    await fs.utimes(temp, new Date(NOW - 2 * DAY), new Date(NOW - 2 * DAY));
    const dangling = path.join(root, '.studio', 'lineage', `${sha('9')}.json`);
    await fs.symlink(path.join(root, 'nowhere.json'), dangling);
    await fs.lutimes(dangling, new Date(NOW - 2 * DAY), new Date(NOW - 2 * DAY));

    await referenceFromProject(root, sha('a'));
    await fs.mkdir(path.join(root, '.studio', 'history'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'history', `${sha('7')}.json`), JSON.stringify({ frame: { lineage: { snapshot: sha('b'), capturedAt: daysAgo(90) } } }, null, 2));
    await recordDraftLineage(root, trace('d'), { snapshot: sha('c'), capturedAt: daysAgo(2) });

    const { removed } = await pruneLineageSnapshots(root, { now: NOW });
    expect(removed.sort()).toEqual([`${sha('9')}.json`, `${sha('d')}.json`, path.basename(temp)].sort());
    const left = (await fs.readdir(path.join(root, '.studio', 'lineage'))).sort();
    expect(left).toEqual([sha('a'), sha('b'), sha('c'), sha('e')].map(digest => `${digest}.json`));
    await expect(fs.access(orphan)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('collects nothing when a history version cannot be read', async () => {
    const { root } = await makeProject();
    await snapshotFile(root, sha('d'), 30);
    await fs.mkdir(path.join(root, '.studio', 'history', `${sha('7')}.json`), { recursive: true }); // not a file
    expect(await pruneLineageSnapshots(root, { now: NOW })).toEqual({ removed: [] });
    expect(await fs.readdir(path.join(root, '.studio', 'lineage'))).toEqual([`${sha('d')}.json`]);
  });

  it('keeps an old snapshot that a new save reuses', async () => {
    const { root, project } = await makeProject();
    const snapshot = buildLineageSnapshot(project, 'node_idea_01')!;
    const digest = await saveLineageSnapshot(root, snapshot);
    const file = path.join(root, '.studio', 'lineage', `${digest}.json`);
    const old = new Date(Date.now() - 30 * DAY);
    await fs.utimes(file, old, old);
    expect(await saveLineageSnapshot(root, snapshot)).toBe(digest);
    expect(await pruneLineageSnapshots(root)).toEqual({ removed: [] });
    await expect(fs.access(file)).resolves.toBeUndefined();
  });
});

describe('maintainObservabilityStores', () => {
  it('never throws, and one failing store does not stop the others', async () => {
    const { root } = await makeProject();
    await fs.mkdir(usageFile(root), { recursive: true }); // unreadable ledger
    await recordDraftLineage(root, trace('1'), { snapshot: sha('1'), capturedAt: daysAgo(400) });
    await expect(maintainObservabilityStores(root, { now: NOW, retentionDays: 180 })).resolves.toBeUndefined();
    expect((await fs.readFile(draftLineageFile(root), 'utf8')).trim()).toBe('');
  });
});
