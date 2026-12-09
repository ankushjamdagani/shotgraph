import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Fastify from 'fastify';
import {
  createMonitoringServices,
  dockerFailureMessage,
  findDockerRoot,
  parseAutostart,
  type ProcessRunner,
} from '../../src/observability/monitoringServices.js';
import { isLocalRequest, registerMonitoringRoutes } from '../../src/routes/monitoringRoutes.js';

let root: string;
let dockerRoot: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'monitoring-'));
  dockerRoot = join(root, 'docker');
  for (const id of ['langfuse', 'glitchtip']) {
    await mkdir(join(dockerRoot, id), { recursive: true });
    await writeFile(join(dockerRoot, id, 'docker-compose.yml'), 'services: {}\n');
  }
  await writeFile(join(dockerRoot, 'langfuse', '.env'), 'X=1\n');
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const env = { LANGFUSE_PUBLIC_KEY: 'pk', LANGFUSE_SECRET_KEY: 'sk' } as NodeJS.ProcessEnv;

function fakeFetch(up: () => Record<string, boolean>) {
  return vi.fn(async (url: string | URL | Request) => {
    const href = String(url);
    const id = href.includes(':3300') ? 'langfuse' : 'glitchtip';
    if (!up()[id]) throw new TypeError('fetch failed');
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
}

const ok: ProcessRunner = async () => ({ exitCode: 0, stdout: '', stderr: '', durationMs: 1 });

describe('monitoring service status', () => {
  test('reports health, dashboard, wiring and why control is unavailable', async () => {
    const services = createMonitoringServices({ env, dockerRoot, run: ok, fetch: fakeFetch(() => ({ langfuse: true, glitchtip: false })) });
    const [langfuse, glitchtip] = await services.list();
    expect(langfuse).toMatchObject({ id: 'langfuse', health: 'up', dashboardUrl: 'http://localhost:3300', wired: true, control: { available: true } });
    expect(glitchtip).toMatchObject({ id: 'glitchtip', health: 'down', dashboardUrl: 'http://localhost:3400', control: { available: false } });
    expect(glitchtip.control.reason).toContain('docker/glitchtip/.env');
    expect(glitchtip).not.toHaveProperty('wired');
  });

  test('does not offer docker control for a remote host or a production server', async () => {
    const remote = createMonitoringServices({ env: { ...env, LANGFUSE_HOST: 'https://cloud.langfuse.com' }, dockerRoot, run: ok, fetch: fakeFetch(() => ({})) });
    expect((await remote.status('langfuse')).control).toMatchObject({ available: false });
    const production = createMonitoringServices({ env: { ...env, NODE_ENV: 'production' }, dockerRoot, run: ok, fetch: fakeFetch(() => ({})) });
    expect((await production.status('langfuse')).control.reason).toContain('local dev server');
  });

  test('langfuse is not wired when its keys are missing', async () => {
    const services = createMonitoringServices({ env: {}, dockerRoot, run: ok, fetch: fakeFetch(() => ({})) });
    expect((await services.status('langfuse')).wired).toBe(false);
  });
});

describe('start and stop', () => {
  test('start runs docker compose up and reports starting until the service answers', async () => {
    let up = false;
    const calls: string[][] = [];
    let release!: () => void;
    const run: ProcessRunner = (_command, args) => { calls.push(args); return new Promise(resolve => { release = () => resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 1 }); }); };
    const sleep = vi.fn(async () => { up = true; });
    const services = createMonitoringServices({ env, dockerRoot, run, sleep, fetch: fakeFetch(() => ({ langfuse: up })) });
    const pending = await services.request('langfuse', 'start');
    expect(pending.health).toBe('starting');
    release();
    await services.settled('langfuse');
    expect(calls[0]).toEqual(['compose', '-f', join(dockerRoot, 'langfuse', 'docker-compose.yml'), '--env-file', join(dockerRoot, 'langfuse', '.env'), 'up', '-d']);
    const after = await services.status('langfuse');
    expect(after.health).toBe('up');
    expect(after.failure).toBeUndefined();
  });

  test('refuses a second operation while one is running', async () => {
    let release!: () => void;
    const run: ProcessRunner = () => new Promise(resolve => { release = () => resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 1 }); });
    const services = createMonitoringServices({ env, dockerRoot, run, readyTimeoutMs: 0, fetch: fakeFetch(() => ({ langfuse: true })) });
    await services.request('langfuse', 'start');
    await expect(services.request('langfuse', 'stop')).rejects.toThrow('already starting');
    release();
    await services.settled('langfuse');
  });

  test('records a readable failure when Docker is not running', async () => {
    const run: ProcessRunner = async () => ({ exitCode: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?', durationMs: 1 });
    const services = createMonitoringServices({ env, dockerRoot, run, fetch: fakeFetch(() => ({})) });
    await services.request('langfuse', 'start');
    await services.settled('langfuse');
    expect(await services.status('langfuse')).toMatchObject({ health: 'down', failure: 'Docker is not running. Start Docker Desktop and try again.' });
  });

  test('reports a timeout when containers start but the service never answers', async () => {
    const services = createMonitoringServices({ env, dockerRoot, run: ok, sleep: async () => undefined, readyTimeoutMs: 4000, fetch: fakeFetch(() => ({})) });
    await services.request('langfuse', 'start');
    await services.settled('langfuse');
    expect((await services.status('langfuse')).failure).toContain('did not answer at http://localhost:3300');
  });

  test('stop flushes pending traces before stopping the containers', async () => {
    const order: string[] = [];
    let release!: () => void;
    const run: ProcessRunner = (_command, args) => { order.push(args.at(-1)!); return new Promise(resolve => { release = () => resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 1 }); }); };
    let up = true;
    const services = createMonitoringServices({ env, dockerRoot, run, fetch: fakeFetch(() => ({ langfuse: up })), beforeStop: async () => { order.push('flush'); } });
    expect((await services.request('langfuse', 'stop')).health).toBe('stopping');
    up = false;
    release();
    await services.settled('langfuse');
    expect((await services.status('langfuse')).health).toBe('down');
    expect(order).toEqual(['flush', 'stop']);
  });

  test('refuses control when the env file is missing', async () => {
    const services = createMonitoringServices({ env, dockerRoot, run: ok, fetch: fakeFetch(() => ({})) });
    await expect(services.request('glitchtip', 'start')).rejects.toThrow('docker/glitchtip/.env');
  });
});

describe('autostart', () => {
  test('starts nothing unless STUDIO_MONITORING_AUTOSTART is set', async () => {
    const run = vi.fn(ok);
    const services = createMonitoringServices({ env, dockerRoot, run, fetch: fakeFetch(() => ({})) });
    expect(await services.autostart()).toEqual({ started: [], skipped: [], unknown: [] });
    expect(run).not.toHaveBeenCalled();
  });

  test('starts listed services that are down and skips ones it cannot control', async () => {
    const services = createMonitoringServices({ env: { ...env, STUDIO_MONITORING_AUTOSTART: 'all' }, dockerRoot, run: ok, readyTimeoutMs: 0, fetch: fakeFetch(() => ({})) });
    const result = await services.autostart();
    expect(result.started).toEqual(['langfuse']);
    expect(result.skipped).toEqual([{ id: 'glitchtip', reason: expect.stringContaining('.env') }]);
    await services.settled('langfuse');
  });

  test('parses names, all and off values', () => {
    expect(parseAutostart(undefined)).toEqual({ ids: [], unknown: [] });
    expect(parseAutostart('Langfuse, grafana')).toEqual({ ids: ['langfuse'], unknown: ['grafana'] });
    expect(parseAutostart('1').ids).toEqual(['langfuse', 'glitchtip']);
    expect(parseAutostart('off')).toEqual({ ids: [], unknown: [] });
  });
});

describe('helpers', () => {
  test('finds the repo docker folder from a nested directory', async () => {
    await mkdir(join(root, 'server', 'dist', 'src'), { recursive: true });
    expect(await findDockerRoot(join(root, 'server', 'dist', 'src'))).toBe(dockerRoot);
  });

  test('explains a missing docker binary', () => {
    expect(dockerFailureMessage(Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }))).toBe('Docker is not installed or not on PATH.');
  });

  test('only treats loopback requests from a local page as local', () => {
    const req = (remoteAddress: string, origin?: string) => ({ raw: { socket: { remoteAddress } }, headers: origin ? { origin } : {} });
    expect(isLocalRequest(req('127.0.0.1'))).toBe(true);
    expect(isLocalRequest(req('::ffff:127.0.0.1', 'http://localhost:3000'))).toBe(true);
    expect(isLocalRequest(req('192.168.1.20'))).toBe(false);
    expect(isLocalRequest(req('127.0.0.1', 'https://evil.example'))).toBe(false);
  });
});

describe('routes', () => {
  test('lists services and rejects bad ids and actions', async () => {
    const server = Fastify();
    registerMonitoringRoutes(server, createMonitoringServices({ env, dockerRoot, run: ok, fetch: fakeFetch(() => ({ langfuse: true })) }));
    const list = await server.inject({ method: 'GET', url: '/api/monitoring' });
    expect(list.json().services.map((service: { id: string }) => service.id)).toEqual(['langfuse', 'glitchtip']);
    expect((await server.inject({ method: 'POST', url: '/api/monitoring/grafana', payload: { action: 'start' }, remoteAddress: '127.0.0.1' })).statusCode).toBeGreaterThanOrEqual(400);
    const refused = await server.inject({ method: 'POST', url: '/api/monitoring/glitchtip', payload: { action: 'start' }, remoteAddress: '127.0.0.1' });
    expect(refused.statusCode).toBe(409);
    const remote = await server.inject({ method: 'POST', url: '/api/monitoring/langfuse', payload: { action: 'start' }, remoteAddress: '10.0.0.5' });
    expect(remote.statusCode).toBe(403);
    await server.close();
  });
});
