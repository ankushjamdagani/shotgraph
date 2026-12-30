import { gzipSync } from 'node:zlib';
import { buildProjectAsset } from '../src/domain/assets.js';
import { placeFiles } from '../src/domain/builtPlace.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { createHash } from 'node:crypto';
import { registerStoryboardRoutes } from '../src/routes/storyboardRoutes.js';
import { registerAssetRoutes } from '../src/routes/assetRoutes.js';
import { startMotionJob } from '../src/services/motionRuntime.js';
import { startPrevisBatchJob, clearPrevisBatchJobs as clearPrevis } from '../src/services/previsBatch.js';
import { applyJobRetention, cancelProjectJob, listProjectJobs, TERMINAL_JOB_LIMIT, TERMINAL_JOB_WINDOW_MS, type NormalizedProjectJob } from '../src/services/projectJobs.js';
import type { FilmProject } from '../src/services/projectService.js';
import { SkillRegistry } from '../src/skills/index.js';

const AT = '2026-01-01T00:00:00.000Z';
function makeProject(projectRoot: string, id = 'proj_p8'): FilmProject {
  return {
    id,
    name: 'Phase 8 Test',
    projectRoot,
    schemaVersion: 11,
    styleMarkdown: '',
    styleTokens: {},
    revision: 1,
    fps: 24,
    aspectRatio: '16:9',
    targetDurationSec: 10,
    scenes: [],
    nodes: {
      sb1: {
        id: 'sb1',
        stage: 'scene',
        type: 'scene',
        title: 'Board 1',
        position: { x: 0, y: 0 },
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'idle' },
        shotList: [{ id: 'p1', label: 'Panel 1', action: 'Wide shot', notes: '', locationId: 'yard' }],
      } as any,
      motion1: {
        id: 'motion1',
        stage: 'footage',
        type: 'source.motion',
        title: 'Motion 1',
        position: { x: 0, y: 0 },
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'idle' },
      } as any,
    },
    edges: {},
    timelines: {},
    builtPlaces: { place1: { id: 'place1', name: 'Yard', versionId: 'v1', createdAt: AT, updatedAt: AT, versions: [{ id: 'v1', kind: 'plan', createdAt: AT, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }] } },
    assets: {
      yard: { ...buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }), builtPlaceId: 'place1' },
      asset1: {
        id: 'asset1',
        name: 'Hero',
        category: 'character',
        coreDescription: 'Protagonist',
        variants: [
          {
            id: 'var1',
            label: 'Default',
            angle: 'portrait',
            generation: { providerId: 'gemini' },
            createdAt: new Date().toISOString(),
          },
        ],
        defaultVariantId: 'var1',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    },
  } as unknown as FilmProject;
}

describe('Phase 8 unified jobs', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    clearPrevis();
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it('aggregates jobs from storyboard, asset, comfy, motion, and previs-batch and routes cancel', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'p8-jobs-'));
    dirs.push(root);
    const project = makeProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify({ ...project, nodes: { sb1: project.nodes.sb1 } }, null, 2));
    const plan = path.join(root, placeFiles('place1', 'v1').plan);
    await fs.mkdir(path.dirname(plan), { recursive: true });
    await fs.writeFile(plan, gzipSync(JSON.stringify({ input: {}, plan: { shots: [], performers: [] } })));
    // Motion jobs run in memory only; a valid on-disk code take needs a full shot and composition fixture.
    // The asset job only needs to stay in flight; skill output is irrelevant to cancel routing.
    vi.spyOn(SkillRegistry, 'execute').mockImplementation(() => new Promise(() => {}));

    // Comfy job on disk
    const comfyId = createHash('sha256').update('comfy-1').digest('hex');
    await fs.mkdir(path.join(root, '.studio', 'comfy'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.studio', 'comfy', `job-${comfyId}.json`),
      JSON.stringify({
        id: comfyId,
        nodeId: 'sb1',
        workflowId: 'wf1',
        prompt: 'test',
        status: 'waiting',
        phase: 'queued',
        startedAt: Date.now(),
      }),
    );

    // Motion job
    const motionJob = startMotionJob(project, 'motion1', 'prepare', (_job, signal) => new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));

    // Previs-batch job
    const previsJob = startPrevisBatchJob({
      project,
      projectRoot: root,
      nodeId: 'sb1',
      planIds: ['p1'],
      planCamera: async () => new Promise(() => {}),
    });

    // Storyboard & asset routes
    const app = Fastify();
    const fakeProvider = {
      id: 'gemini',
      defaultModelId: 'm1',
      label: 'Gemini',
      modelPolicy: 'catalog' as const,
      models: [{ id: 'm1', label: 'M1' }],
      capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 1, aspectRatios: ['16:9'] },
      availability: async () => ({ status: 'ready' as const }),
      generate: async () => new Promise<never>(() => {}),
    };
    const imageRegistry = { get: () => fakeProvider } as any;
    registerStoryboardRoutes(app, {
      imageRegistry,
      resolveProjectRoot: async () => ({ projectRoot: root, project }),
    });
    registerAssetRoutes(app, {
      imageRegistry,
      resolveProjectRoot: async () => ({ projectRoot: root, project }),
    });

    const sbRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/sb1/plans/p1/frames`,
      payload: { providerId: 'gemini', style: 'storyboard_sketch', requestId: 'req-sb-1' },
    });
    expect(sbRes.statusCode).toBe(202);
    const sbJobId = sbRes.json().job.id as string;

    const assetRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/assets/asset1/generations`,
      payload: { requestId: 'req-asset-1', revision: 1, mode: 'generate' },
    });
    expect(assetRes.statusCode).toBe(200);
    const assetJobId = assetRes.json().job.id as string;

    const jobs = await listProjectJobs(project, { refreshComfy: false });
    const registries = new Set(jobs.map(j => j.registry));
    expect(registries).toEqual(new Set(['plan', 'asset', 'comfy', 'motion', 'previs-batch']));
    expect(jobs.every(j => typeof j.jobId === 'string' && typeof j.canCancel === 'boolean')).toBe(true);

    // Cancel routing per registry
    const cancelledSb = await cancelProjectJob(project, sbJobId);
    expect(cancelledSb?.status).toBe('cancelled');

    const cancelledAsset = await cancelProjectJob(project, assetJobId);
    expect(cancelledAsset?.status).toBe('cancelled');

    expect(previsJob.error ?? previsJob.panels[0].reason).toBeUndefined();
    const cancelledPrevis = await cancelProjectJob(project, previsJob.id);
    expect(cancelledPrevis?.status).toBe('cancelled');

    const cancelledComfy = await cancelProjectJob(project, comfyId);
    expect(cancelledComfy?.cancellationRequested).toBe(true);

    const cancelledMotion = await cancelProjectJob(project, motionJob.id);
    expect(cancelledMotion?.id).toBe(motionJob.id);

    // Let cancelled background work finish before the temp project is removed.
    await vi.waitFor(async () => {
      const remaining = await listProjectJobs(project, { refreshComfy: false });
      expect(remaining.filter(job => job.registry !== 'comfy' && job.canCancel)).toEqual([]);
    });
    await app.close();
  });

  it('enforces retention limit of 50 terminal jobs or 24h, whichever is smaller', () => {
    const now = Date.UTC(2026, 11, 15, 12, 0, 0);
    const active: NormalizedProjectJob = {
      id: 'active_1',
      jobId: 'active_1',
      registry: 'plan',
      nodeId: 'n1',
      status: 'waiting',
      phase: 'running',
      canCancel: true,
      startedAt: now - 48 * 3600_000,
    };
    const oldTerminal: NormalizedProjectJob = {
      id: 'old_1',
      jobId: 'old_1',
      registry: 'comfy',
      nodeId: 'n1',
      status: 'complete',
      canCancel: false,
      startedAt: now - 25 * 3600_000,
      updatedAt: now - (TERMINAL_JOB_WINDOW_MS + 1000),
    };
    const recentTerminals: NormalizedProjectJob[] = Array.from({ length: 65 }, (_, i) => ({
      id: `term_${i}`,
      jobId: `term_${i}`,
      registry: 'asset',
      nodeId: '',
      status: i % 2 === 0 ? 'complete' : 'failed',
      canCancel: false,
      startedAt: now - i * 60_000,
      updatedAt: now - i * 60_000,
    }));

    const retained = applyJobRetention([active, oldTerminal, ...recentTerminals], now);
    expect(retained.some(j => j.id === 'active_1')).toBe(true);
    expect(retained.some(j => j.id === 'old_1')).toBe(false);
    const retainedTerminals = retained.filter(j => j.id !== 'active_1');
    expect(retainedTerminals).toHaveLength(TERMINAL_JOB_LIMIT);
    expect(retainedTerminals[0]?.id).toBe('term_0');
    expect(retainedTerminals[TERMINAL_JOB_LIMIT - 1]?.id).toBe(`term_${TERMINAL_JOB_LIMIT - 1}`);
  });
});
