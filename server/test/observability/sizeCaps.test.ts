import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushEvalSync, resetEvalSyncState } from '../../src/observability/evalDataset.js';
import { MAX_RATINGS_BYTES, ratingsFile, readRatings, readRatingsSnapshot } from '../../src/observability/ratingLog.js';
import { MAX_USAGE_BYTES, readUsage, usageFile } from '../../src/observability/usageLedger.js';
import { ProjectService } from '../../src/services/projectService.js';

const dirs: string[] = [];
beforeEach(() => resetEvalSyncState());
afterEach(async () => {
  await flushEvalSync();
  resetEvalSyncState();
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

async function makeProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'size-caps-'));
  dirs.push(root);
  return { root, project: await ProjectService.initProject(root, 'Caps', { initGit: false, basePresetId: 'naturalist_doc' }) };
}

/** A sparse file one byte over `bytes`: costs no disk, and the cap refuses it from its size alone. */
async function oversize(file: string, bytes: number) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '');
  await fs.truncate(file, bytes + 1);
}

describe('size caps on fixed-name reads', () => {
  it('usage.jsonl over the cap fails the read instead of reading as empty', async () => {
    const { root } = await makeProject();
    await oversize(usageFile(root), MAX_USAGE_BYTES);
    await expect(readUsage(root)).rejects.toMatchObject({ code: 'EFBIG' });
  });

  it('ratings.jsonl over the cap fails reads instead of reading as empty', async () => {
    const { root } = await makeProject();
    await oversize(ratingsFile(root), MAX_RATINGS_BYTES);
    await expect(readRatings(root)).rejects.toMatchObject({ code: 'EFBIG' });
    await expect(readRatingsSnapshot(root)).rejects.toMatchObject({ code: 'EFBIG' });
  });
});
