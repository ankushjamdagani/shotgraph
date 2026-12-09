import { access, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeProcess, type RunOptions, type RunResult } from '../runners/base.js';
import { langfuseTarget } from './otel.js';

/**
 * The self-hosted monitoring stacks under `docker/`: Langfuse (server traces) and GlitchTip (client errors).
 * Reports whether each answers, and starts or stops its docker compose project for the status bar.
 * Nothing starts on its own unless `STUDIO_MONITORING_AUTOSTART` names it.
 */

export const MONITORING_SERVICE_IDS = ['langfuse', 'glitchtip'] as const;
export type MonitoringServiceId = typeof MONITORING_SERVICE_IDS[number];
export type MonitoringHealth = 'up' | 'down' | 'starting' | 'stopping';

export interface MonitoringServiceStatus {
  id: MonitoringServiceId;
  label: string;
  dashboardUrl: string;
  health: MonitoringHealth;
  /** Langfuse only: whether this server exports traces to it. GlitchTip wiring lives in the client build. */
  wired?: boolean;
  control: { available: boolean; reason?: string };
  /** Why the last start or stop failed. Cleared by the next attempt. */
  failure?: string;
}

interface ServiceDefinition {
  id: MonitoringServiceId;
  label: string;
  healthPath: string;
  dashboardUrl(env: NodeJS.ProcessEnv): string;
  wired?(env: NodeJS.ProcessEnv): boolean;
}

const DEFINITIONS: Record<MonitoringServiceId, ServiceDefinition> = {
  langfuse: {
    id: 'langfuse',
    label: 'Langfuse',
    healthPath: '/api/public/health',
    dashboardUrl: env => (langfuseTarget(env)?.host ?? (env.LANGFUSE_HOST || env.LANGFUSE_BASE_URL || 'http://localhost:3300')).replace(/\/$/, ''),
    wired: env => Boolean(langfuseTarget(env)),
  },
  glitchtip: {
    id: 'glitchtip',
    label: 'GlitchTip',
    healthPath: '/_health/',
    dashboardUrl: env => (env.GLITCHTIP_URL || 'http://localhost:3400').replace(/\/$/, ''),
  },
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const COMPOSE_TIMEOUT_MS = 10 * 60_000; // first start pulls images
const STOP_TIMEOUT_MS = 2 * 60_000;
const READY_TIMEOUT_MS = 3 * 60_000;
const READY_POLL_MS = 2000;
const HEALTH_TIMEOUT_MS = 2000;

export type ProcessRunner = (command: string, args: string[], options: RunOptions) => Promise<RunResult>;

export interface MonitoringServicesDeps {
  env?: NodeJS.ProcessEnv;
  /** Directory holding `langfuse/` and `glitchtip/` compose projects. Found from this file when omitted. */
  dockerRoot?: string;
  run?: ProcessRunner;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  readyTimeoutMs?: number;
  /** Called before Langfuse stops, so spans already queued for it are delivered. */
  beforeStop?: (id: MonitoringServiceId) => Promise<void>;
}

/** Walks up from this module to the repo's `docker/` folder; works from `src/` and from `dist/src/`. */
export async function findDockerRoot(from = dirname(fileURLToPath(import.meta.url))): Promise<string | undefined> {
  for (let dir = from, depth = 0; depth < 8; depth += 1) {
    const candidate = join(dir, 'docker');
    if (await access(join(candidate, 'langfuse', 'docker-compose.yml')).then(() => true, () => false)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Turns a failed docker command into a message a person can act on. */
export function dockerFailureMessage(error: unknown, result?: Pick<RunResult, 'exitCode' | 'stderr' | 'stdout'>): string {
  if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return 'Docker is not installed or not on PATH.';
  const output = [result?.stderr, result?.stdout, error instanceof Error ? error.message : ''].filter(Boolean).join('\n');
  if (/cannot connect to the docker daemon|is the docker daemon running|docker desktop is not running|error during connect/i.test(output)) {
    return 'Docker is not running. Start Docker Desktop and try again.';
  }
  const detail = output.trim().slice(-600);
  return result ? `docker compose exited with code ${result.exitCode}.${detail ? ' ' + detail : ''}` : detail || 'docker compose failed.';
}

export function parseAutostart(value: string | undefined): { ids: MonitoringServiceId[]; unknown: string[] } {
  const parts = (value ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean);
  if (parts.some(part => part === 'all' || part === '1' || part === 'true')) return { ids: [...MONITORING_SERVICE_IDS], unknown: [] };
  const ids: MonitoringServiceId[] = [];
  const unknown: string[] = [];
  for (const part of parts) {
    if ((MONITORING_SERVICE_IDS as readonly string[]).includes(part)) { if (!ids.includes(part as MonitoringServiceId)) ids.push(part as MonitoringServiceId); }
    else if (!['0', 'false', 'off', 'none'].includes(part)) unknown.push(part);
  }
  return { ids, unknown };
}

export class MonitoringServiceError extends Error {
  constructor(message: string, readonly statusCode = 409) { super(message); }
}

export function createMonitoringServices(deps: MonitoringServicesDeps = {}) {
  const env = deps.env ?? process.env;
  const run = deps.run ?? executeProcess;
  const fetchImpl = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const readyTimeoutMs = deps.readyTimeoutMs ?? READY_TIMEOUT_MS;
  const dockerRoot = deps.dockerRoot ? Promise.resolve(deps.dockerRoot) : findDockerRoot();
  const operations = new Map<MonitoringServiceId, { kind: 'start' | 'stop'; done: Promise<void> }>();
  const failures = new Map<MonitoringServiceId, string>();

  async function healthy(id: MonitoringServiceId) {
    const definition = DEFINITIONS[id];
    try {
      const response = await fetchImpl(definition.dashboardUrl(env) + definition.healthPath, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS), redirect: 'manual' });
      return response.ok;
    } catch {
      return false;
    }
  }

  async function project(id: MonitoringServiceId) {
    const root = await dockerRoot;
    if (!root) return undefined;
    const dir = join(root, id);
    return { cwd: dirname(root), composeFile: join(dir, 'docker-compose.yml'), envFile: join(dir, '.env') };
  }

  async function control(id: MonitoringServiceId): Promise<MonitoringServiceStatus['control']> {
    if (env.VERCEL || env.NODE_ENV === 'production') return { available: false, reason: 'Start and stop are only available on a local dev server.' };
    const host = URL.canParse(DEFINITIONS[id].dashboardUrl(env)) ? new URL(DEFINITIONS[id].dashboardUrl(env)).hostname : '';
    if (!LOCAL_HOSTS.has(host)) return { available: false, reason: `${DEFINITIONS[id].label} is not on this machine (${host || 'unknown host'}).` };
    const paths = await project(id);
    if (!paths) return { available: false, reason: 'The docker/ folder was not found next to the server.' };
    const envFile = await stat(paths.envFile).catch(() => undefined);
    if (!envFile?.isFile()) return { available: false, reason: `Create docker/${id}/.env from docker/${id}/.env.example first.` };
    return { available: true };
  }

  async function status(id: MonitoringServiceId): Promise<MonitoringServiceStatus> {
    const definition = DEFINITIONS[id];
    const [up, controlStatus] = await Promise.all([healthy(id), control(id)]);
    const operation = operations.get(id);
    return {
      id,
      label: definition.label,
      dashboardUrl: definition.dashboardUrl(env),
      health: operation ? (operation.kind === 'start' ? 'starting' : 'stopping') : up ? 'up' : 'down',
      ...(definition.wired ? { wired: definition.wired(env) } : {}),
      control: controlStatus,
      ...(failures.has(id) ? { failure: failures.get(id) } : {}),
    };
  }

  async function compose(id: MonitoringServiceId, args: string[], timeoutMs: number) {
    const paths = await project(id);
    if (!paths) throw new Error('The docker/ folder was not found next to the server.');
    let result: RunResult | undefined;
    try {
      result = await run('docker', ['compose', '-f', paths.composeFile, '--env-file', paths.envFile, ...args], { cwd: paths.cwd, timeoutMs });
    } catch (error) {
      throw new Error(dockerFailureMessage(error));
    }
    if (result.exitCode !== 0) throw new Error(dockerFailureMessage(undefined, result));
  }

  async function begin(id: MonitoringServiceId, kind: 'start' | 'stop', work: () => Promise<void>) {
    if (!(MONITORING_SERVICE_IDS as readonly string[]).includes(id)) throw new MonitoringServiceError(`Unknown monitoring service: ${id}`, 404);
    const controlStatus = await control(id);
    if (!controlStatus.available) throw new MonitoringServiceError(controlStatus.reason ?? 'Not available.');
    const running = operations.get(id);
    if (running) throw new MonitoringServiceError(`${DEFINITIONS[id].label} is already ${running.kind === 'start' ? 'starting' : 'stopping'}.`);
    failures.delete(id);
    const done = work()
      .catch(error => { failures.set(id, error instanceof Error ? error.message : `Could not ${kind} ${DEFINITIONS[id].label}.`); })
      .finally(() => { operations.delete(id); });
    operations.set(id, { kind, done });
    return { done };
  }

  /** Brings the compose project up and waits (in the background) until the service answers. */
  function start(id: MonitoringServiceId) {
    return begin(id, 'start', async () => {
      await compose(id, ['up', '-d'], COMPOSE_TIMEOUT_MS);
      for (let waited = 0; waited < readyTimeoutMs; waited += READY_POLL_MS) {
        if (await healthy(id)) return;
        await sleep(READY_POLL_MS);
      }
      if (await healthy(id)) return;
      throw new Error(`Containers started, but ${DEFINITIONS[id].label} did not answer at ${DEFINITIONS[id].dashboardUrl(env)} within ${Math.round(readyTimeoutMs / 60_000)} minutes. Check \`docker compose -f docker/${id}/docker-compose.yml logs\`.`);
    });
  }

  /** Stops the containers (keeps them and their data). */
  function stop(id: MonitoringServiceId) {
    return begin(id, 'stop', async () => {
      await deps.beforeStop?.(id).catch(() => undefined);
      await compose(id, ['stop'], STOP_TIMEOUT_MS);
    });
  }

  return {
    status,
    list: () => Promise.all(MONITORING_SERVICE_IDS.map(status)),
    /** Starts or stops in the background; resolves with the status once the operation is under way. */
    async request(id: MonitoringServiceId, action: 'start' | 'stop') {
      await (action === 'start' ? start(id) : stop(id));
      return status(id);
    },
    settled: (id: MonitoringServiceId) => operations.get(id)?.done ?? Promise.resolve(),
    /** Starts the services named in `STUDIO_MONITORING_AUTOSTART` that are down. Off unless set. */
    async autostart() {
      const { ids, unknown } = parseAutostart(env.STUDIO_MONITORING_AUTOSTART);
      const started: MonitoringServiceId[] = [];
      const skipped: { id: MonitoringServiceId; reason: string }[] = [];
      for (const id of ids) {
        if (await healthy(id)) continue;
        const controlStatus = await control(id);
        if (!controlStatus.available) { skipped.push({ id, reason: controlStatus.reason ?? 'not available' }); continue; }
        try {
          await start(id);
          started.push(id);
        } catch (error) {
          skipped.push({ id, reason: error instanceof Error ? error.message : 'could not start' });
        }
      }
      return { started, skipped, unknown };
    },
  };
}

export type MonitoringServices = ReturnType<typeof createMonitoringServices>;
