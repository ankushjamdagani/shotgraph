import Fastify from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendUsage } from '../../src/observability/usageLedger.js';
import { registerGenerationRoutes } from '../../src/routes/generationRoutes.js';
import type { FilmProject } from '../../src/services/projectService.js';

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

async function app(found: boolean) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'usage-route-'));
  dirs.push(root);
  const server = Fastify();
  registerGenerationRoutes(server, {
    resolveProjectRoot: async () => ({ projectRoot: root, ...(found ? { project: { id: 'p1' } as FilmProject } : {}) }),
  });
  return { server, root };
}

describe('GET /api/projects/:id/usage', () => {
  it('404s for a missing project', async () => {
    const { server } = await app(false);
    const res = await server.inject({ method: 'GET', url: '/api/projects/nope/usage' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ success: false, error: 'Project not found' });
  });

  it('returns an empty summary for a project without a ledger', async () => {
    const { server } = await app(true);
    const res = await server.inject({ method: 'GET', url: '/api/projects/p1/usage' });
    expect(res.statusCode).toBe(200);
    expect(res.json().usage).toMatchObject({ since: null, calls: 0, estimateUsd: null, inputTokens: null, localTracing: true });
  });

  it('summarizes ledger rows and reports localTracing off', async () => {
    vi.stubEnv('STUDIO_TRACE_LOCAL', 'off');
    const { server, root } = await app(true);
    await appendUsage(root, { traceId: 't'.repeat(32), spanId: 's1', kind: 'llm', provider: 'ollama', model: 'm', inputTokens: 3, durationMs: 40, status: 'ok', at: '2026-01-01T00:00:00.000Z' });
    const body = (await server.inject({ method: 'GET', url: '/api/projects/p1/usage' })).json();
    expect(body.success).toBe(true);
    expect(body.usage).toMatchObject({ calls: 1, localCalls: 1, localDurationMs: 40, inputTokens: 3, localTracing: false, since: '2026-01-01T00:00:00.000Z' });
  });

  it('fails with a 500 JSON error when the ledger is unreadable', async () => {
    const { server, root } = await app(true);
    await fs.mkdir(path.join(root, '.studio', 'usage.jsonl'), { recursive: true });
    const res = await server.inject({ method: 'GET', url: '/api/projects/p1/usage' });
    expect(res.statusCode).toBe(500);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.json()).not.toHaveProperty('usage');
  });
});
