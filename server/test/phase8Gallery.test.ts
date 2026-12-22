import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  FAILURE_RETENTION_LIMIT,
  FAILURE_RETENTION_WINDOW_MS,
  isFailedAttemptEntry,
  readLedger,
  recordFailedAttempt,
  recordGeneration,
} from '../src/services/generationLedger.js';
import { deleteGenerations, listGenerations, useGeneration } from '../src/services/generationGallery.js';
import { type FilmProject } from '../src/services/projectService.js';

describe('Phase 8 gallery failed attempts & asset owner resolution', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('records pathless failed attempts, resolves asset owners via ref.assetId, and deletes pathless rows safely', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'p8-gallery-'));
    dirs.push(root);

    await fs.mkdir(path.join(root, 'assets', 'library'), { recursive: true });
    const mediaRel = 'assets/library/hero.png';
    await fs.writeFile(path.join(root, mediaRel), Buffer.from('pngbytes'));

    const project: FilmProject = {
      id: 'proj_gal',
      name: 'Gallery Test',
      projectRoot: root,
      schemaVersion: 11,
      styleMarkdown: '',
      styleTokens: {},
      revision: 1,
      fps: 24,
      aspectRatio: '16:9',
      targetDurationSec: 10,
      scenes: [],
      nodes: {},
      edges: {},
      timelines: {},
      assets: {
        asset_hero: {
          id: 'asset_hero',
          name: 'Hero Character',
          category: 'character',
          coreDescription: 'Lead',
          defaultVariantId: 'v1',
          variants: [{ id: 'v1', label: 'Default', angle: 'portrait', generation: { providerId: 'gemini' }, createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as any,
      },
    } as unknown as FilmProject;

    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const mediaEntry = await recordGeneration(root, {
      path: mediaRel,
      kind: 'image',
      ref: { assetId: 'asset_hero', variantId: 'v1' },
      provider: 'gemini',
    });

    const failedEntry = await recordFailedAttempt(root, {
      attemptId: 'att_fail_1',
      kind: 'image',
      ref: { assetId: 'asset_hero', variantId: 'v2' },
      traceId: 'a'.repeat(32),
      provider: 'gemini',
      error: 'Provider quota exceeded',
      target: 'Hero Character',
    });
    expect(isFailedAttemptEntry(failedEntry)).toBe(true);

    // Idempotent per attemptId
    const duplicate = await recordFailedAttempt(root, {
      attemptId: 'att_fail_1',
      kind: 'image',
      error: 'Provider quota exceeded',
    });
    expect(duplicate.id).toBe(failedEntry.id);

    const rows = await listGenerations(project);
    const mediaRow = rows.find(r => r.id === mediaEntry.id);
    const failRow = rows.find(r => r.id === failedEntry.id);

    expect(mediaRow?.path).toBe(mediaRel);
    expect(mediaRow?.owner).toEqual({
      assetId: 'asset_hero',
      kind: 'asset',
      title: 'Hero Character',
      stage: 'asset:character',
    });

    expect(failRow).toBeDefined();
    expect(failRow?.path).toBeUndefined();
    expect(failRow?.status).toBe('failed');
    expect(failRow?.attemptId).toBe('att_fail_1');
    expect(failRow?.error).toBe('Provider quota exceeded');
    expect(failRow?.target).toBe('Hero Character');
    expect(failRow?.traceId).toBe('a'.repeat(32));
    expect(failRow?.canUse).toBe(false);
    expect(failRow?.owner).toEqual({
      assetId: 'asset_hero',
      kind: 'asset',
      title: 'Hero Character',
      stage: 'asset:character',
    });

    // Using a failed attempt is rejected
    await expect(useGeneration(root, failedEntry.id, 1)).rejects.toMatchObject({ statusCode: 422 });

    // Deleting a pathless failed row tombstones it without touching media files
    const del = await deleteGenerations(root, [failedEntry.id]);
    expect(del.deleted).toEqual([failedEntry.id]);
    const remaining = await readLedger(root);
    expect(remaining.some(e => e.id === failedEntry.id)).toBe(false);
    expect(remaining.some(e => e.id === mediaEntry.id)).toBe(true);
  });

  it('applies separate failure retention without pruning media entries', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'p8-fail-ret-'));
    dirs.push(root);

    await fs.mkdir(path.join(root, 'assets', 'library'), { recursive: true });
    const mediaRel = 'assets/library/kept.png';
    await fs.writeFile(path.join(root, mediaRel), Buffer.from('pngbytes'));
    const mediaEntry = await recordGeneration(root, { path: mediaRel, kind: 'image' });

    const now = Date.UTC(2026, 11, 15, 12, 0, 0);
    await recordFailedAttempt(root, {
      attemptId: 'old_fail',
      kind: 'frame',
      error: 'Old failure',
      now: now - FAILURE_RETENTION_WINDOW_MS - 60_000,
    });

    for (let i = 0; i < FAILURE_RETENTION_LIMIT + 5; i += 1) {
      await recordFailedAttempt(root, {
        attemptId: `recent_fail_${i}`,
        kind: 'frame',
        error: `Failure ${i}`,
        now: now + i,
      });
    }

    const ledger = await readLedger(root);
    const failed = ledger.filter(isFailedAttemptEntry);
    expect(failed.some(e => e.attemptId === 'old_fail')).toBe(false);
    expect(failed).toHaveLength(FAILURE_RETENTION_LIMIT);
    expect(ledger.some(e => e.id === mediaEntry.id)).toBe(true);
  });
});
