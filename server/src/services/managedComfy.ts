import { spawn, type ChildProcess } from 'node:child_process';
import { access, lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { ComfyClient } from './comfyClient.js';
import { connectComfyProvider } from './aiProviders.js';
import { executeProcess } from '../runners/base.js';

const release = 'v0.46.0';
const endpoint = 'http://127.0.0.1:8190';
const repository = 'https://github.com/Comfy-Org/ComfyUI.git';
const providerRoot = () => join(process.env.STUDIO_HOME || join(homedir(), '.studio'), 'providers');
const installation = () => join(providerRoot(), 'comfyui-' + release);
const platformSupported = process.platform === 'darwin' && process.arch === 'arm64';
const disabled = () => !platformSupported || Boolean(process.env.STUDIO_COMFYUI_URL);
let worker: ChildProcess | undefined;
let phase = 'idle';
let failure: string | undefined;
let runningJob: Promise<void> | undefined;

async function installed() {
  return access(join(installation(), 'main.py')).then(() => true, () => false);
}

export async function managedComfyStatus() {
  return { supported: !disabled(), release, endpoint, directory: installation(),
    installed: await installed(), phase, failure };
}

async function command(binary: string, args: string[], cwd: string, timeoutMs: number) {
  const result = await executeProcess(binary, args, {
    cwd, timeoutMs,
    env: { UV_CACHE_DIR: join(providerRoot(), 'uv-cache'), UV_PYTHON_INSTALL_DIR: join(providerRoot(), 'python') },
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw new Error(`${binary} is required for managed setup. Install it and retry.`);
    throw error;
  });
  if (result.exitCode !== 0) {
    const detail = [result.stderr, result.stdout].join('\n').trim().slice(-900);
    throw new Error(`${binary} exited with code ${result.exitCode}.${detail ? ' ' + detail : ''}`);
  }
}

async function start() {
  if (worker || !await installed()) throw new Error('The managed runtime is already starting or has not been installed.');
  phase = 'starting';
  const occupied = await new Promise<boolean>(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port: 8190 });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(1000, () => { socket.destroy(); resolve(false); });
  });
  if (occupied) throw new Error('Port 8190 is already in use. Connect to the existing server or free the port.');
  const root = installation();
  const child = spawn(join(root, '.venv', 'bin', 'python'), ['main.py', '--listen', '127.0.0.1', '--port', '8190', '--disable-auto-launch'], {
    cwd: root, stdio: 'ignore',
  });
  worker = child;
  let launchError: Error | undefined;
  child.once('error', (error) => { launchError = error; if (worker === child) worker = undefined; });
  child.once('exit', () => {
    if (worker !== child) return;
    worker = undefined;
    if (phase === 'ready') { phase = 'failed'; failure = 'The managed ComfyUI process exited.'; }
  });
  try {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (launchError) throw launchError;
      if (worker !== child) throw new Error('ComfyUI exited before it became ready. Check that port 8190 is available.');
      const available = await new ComfyClient(endpoint).inspect(AbortSignal.timeout(1000)).catch(() => null);
      if (available && Object.keys(available).length) {
        await connectComfyProvider(endpoint, AbortSignal.timeout(2000));
        phase = 'ready';
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error('ComfyUI did not become ready within the startup window.');
  } catch (error) {
    if (worker === child) { worker = undefined; child.kill(); }
    throw error;
  }
}

export function runManagedComfy(action: 'install' | 'start') {
  if (disabled()) throw new Error('Managed setup requires an Apple Silicon Mac without an environment-managed ComfyUI address.');
  if (runningJob) throw new Error('A ComfyUI setup operation is already in progress.');
  if (worker) throw new Error('The managed ComfyUI server is already running.');
  failure = undefined;
  phase = action === 'install' ? 'checking' : 'starting';
  runningJob = (async () => {
    if (action === 'install' && !await installed()) {
      const destination = installation();
      const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (existing) {
        throw new Error(`The managed install path is already occupied: ${destination}. Move it aside to keep a copy, then retry setup.`);
      }
      const root = providerRoot();
      await mkdir(root, { recursive: true, mode: 0o700 });
      const staging = await mkdtemp(join(root, '.comfyui-'));
      try {
        phase = 'downloading';
        await command('git', ['clone', '--depth', '1', '--branch', release, repository, staging], root, 5 * 60_000);
        await command('uv', ['venv', '--relocatable', '--python', '3.12', '.venv'], staging, 10 * 60_000);
        await command('uv', ['pip', 'install', '--python', '.venv/bin/python', '-r', 'requirements.txt'], staging, 30 * 60_000);
        await rename(staging, destination);
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    }
    await start();
  })().catch(error => {
    phase = 'failed';
    failure = error instanceof Error ? error.message : 'Managed setup failed.';
  }).finally(() => { runningJob = undefined; });
}

export function stopManagedComfy() {
  if (runningJob) throw new Error('Wait for the setup operation to finish.');
  shutdownManagedComfy();
  phase = 'idle';
}

export function shutdownManagedComfy() {
  const child = worker;
  worker = undefined;
  child?.kill();
}

process.once('exit', shutdownManagedComfy);
