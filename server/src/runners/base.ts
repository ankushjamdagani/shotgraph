import { basename } from 'node:path';
import { spawn, ChildProcess } from 'child_process';
import { cancelledError, recordOutput, setAttrs, withSpan } from '../observability/trace.js';

export class ProcessTimeoutError extends Error {
  readonly code = 'PROCESS_TIMEOUT';
  constructor(readonly provider: string, readonly timeoutMs: number, readonly elapsedMs: number) {
    super(`${provider} timed out after ${timeoutMs}ms. Retry or increase the generation time budget.`);
    this.name = 'ProcessTimeoutError';
  }
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  onStdoutChunk?: (chunk: string) => void;
  onStderrChunk?: (chunk: string) => void;
  signal?: AbortSignal;
  onThinking?: (thought: string) => void;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/**
 * Robust process executor for local CLIs.
 * Captures stdout and stderr, streams deltas in real-time,
 * and enforces strict timeout boundaries.
 */
export async function executeProcess(
  command: string,
  args: string[],
  options: RunOptions = {}
): Promise<RunResult> {
  // Long args are prompts; the parent llm/image span already holds them in full.
  const shownArgs = args.map(arg => (arg.length > 240 ? `${arg.slice(0, 240)}… [${arg.length} chars]` : arg));
  return withSpan('process.exec', 'process', { 'process.command': basename(command), 'process.command_args': shownArgs, 'process.cwd': options.cwd, 'studio.timeout_ms': options.timeoutMs ?? 180000 }, async span => {
    const result = await executeProcessUntraced(command, args, options);
    setAttrs({ 'process.exit_code': result.exitCode, 'studio.duration_ms': result.durationMs }, span);
    recordOutput({ stdout: tail(result.stdout), stderr: tail(result.stderr) }, span);
    return result;
  });
}

const TAIL_BYTES = 64 * 1024;
function tail(text: string) {
  return text.length > TAIL_BYTES ? `[…${text.length - TAIL_BYTES} chars dropped…]` + text.slice(-TAIL_BYTES) : text;
}

/** Attach captured process output to an error, so the trace keeps the real reason behind a friendly message. */
export function withProcessOutput<E extends Error>(error: E, result: Pick<RunResult, 'stdout' | 'stderr'> & { exitCode?: number }): E {
  return Object.assign(error, { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode });
}

async function executeProcessUntraced(
  command: string,
  args: string[],
  options: RunOptions = {}
): Promise<RunResult> {
  const startTime = Date.now();
  const timeoutMs = options.timeoutMs ?? 180000; // 3 minutes default

  return new Promise((resolve, reject) => {
    let proc: ChildProcess;
    let timer: NodeJS.Timeout | null = null;
    let stdout = '';
    let stderr = '';
    let escalation: NodeJS.Timeout | null = null;
    let stopped = false;
    const terminate = () => {
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
      const signal = (sig: NodeJS.Signals) => { try { if (process.platform !== 'win32' && proc.pid) process.kill(-proc.pid, sig); else proc.kill(sig); } catch {} };
      signal('SIGTERM');
      escalation = setTimeout(() => signal('SIGKILL'), 1000);
    };
    const abort = () => { stopped = true; terminate(); reject(cancelledError()); };
    options.signal?.addEventListener('abort', abort, { once: true });

    try {
      proc = spawn(command, args, {
        cwd: options.cwd,
        env: {
          ...process.env,
          ...options.env,
          NO_COLOR: '1',
          CI: '1',
        },
        shell: false,
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      return reject(new Error(`Failed to spawn process "${command}": ${(err as Error).message}`));
    }
    // No runner writes to stdin. Close it so CLIs that read piped stdin until EOF (codex exec) do not hang.
    proc.stdin?.end();

    timer = setTimeout(() => {
      stopped = true;
      terminate();
      reject(new ProcessTimeoutError(basename(command), timeoutMs, Date.now() - startTime));
    }, timeoutMs);

    proc.stdout?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      stdout += text;
      options.onStdoutChunk?.(text);
    });

    proc.stderr?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      stderr += text;
      options.onStderrChunk?.(text);
    });

    proc.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (escalation) clearTimeout(escalation);
      options.signal?.removeEventListener('abort', abort);
      if (stopped) return;
      resolve({
        exitCode: code ?? 1,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        durationMs: Date.now() - startTime,
      });
    });

    if (options.signal?.aborted) abort();
    proc.on('error', (err) => {
      options.signal?.removeEventListener('abort', abort);
      if (timer) clearTimeout(timer);
      reject(new Error(`Process error in "${command}": ${err.message}`));
    });
  });
}
