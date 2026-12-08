import { z } from 'zod';
import { getProviderPreferences } from '../services/providerPreferences.js';
import { executeProcess, RunResult } from './base.js';
import { ModelPromptOptions } from './antigravityRunner.js';
import { cancelledError } from '../observability/trace.js';

export interface OllamaOptions extends ModelPromptOptions {
  host?: string; // defaults to http://127.0.0.1:11434
  model?: string; // falls back to the saved tag, then qwen3:4b
}

const localOllama = 'http://127.0.0.1:11434';
const ollamaModelList = z.object({ models: z.array(z.object({ name: z.string() })) });

export async function listOllamaModels() {
  const load = async (path: string) => {
    const response = await fetch(localOllama + path, { signal: AbortSignal.timeout(4000), redirect: 'error' });
    if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}.`);
    return ollamaModelList.parse(await response.json()).models.map(model => model.name);
  };
  const [installed, loaded] = await Promise.all([load('/api/tags'), load('/api/ps').catch(() => null)]);
  return { installed, loaded };
}

export async function resolveOllamaModel(explicit?: string) {
  return explicit || (await getProviderPreferences()).ollamaModel || 'qwen3:4b';
}

/**
 * Local Ollama Runner
 * Uses the HTTP API. Falls back to CLI only when the HTTP connection was refused.
 */
export async function runOllama(
  prompt: string,
  options: OllamaOptions = {}
): Promise<{ text: string; runResult: RunResult }> {
  const host = options.host ?? localOllama;
  const model = await resolveOllamaModel(options.model);
  const startTime = Date.now();

  try {
    // Attempt HTTP API call
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 120000);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const res = await fetch(`${host}/api/generate`, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama returned HTTP ${res.status}.`);
    }
    const data = (await res.json()) as { response?: string };
    const text = data.response ?? '';
    options.onStdoutChunk?.(text);
    return {
      text,
      runResult: {
        exitCode: 0,
        stdout: text,
        stderr: '',
        durationMs: Date.now() - startTime,
      },
    };
  } catch (error) {
    if (options.signal?.aborted) throw cancelledError();
    const cause = (error as Error).cause as NodeJS.ErrnoException | undefined;
    if (cause?.code !== 'ECONNREFUSED') throw error;
  }

  // Fallback to CLI: ollama run <model> "<prompt>"
  const runResult = await executeProcess('ollama', ['run', model, prompt], {
    signal: options.signal,
    cwd: options.cwd,
    timeoutMs: options.timeoutMs ?? 180000,
    onStdoutChunk: options.onStdoutChunk,
    onStderrChunk: options.onStderrChunk,
  });

  if (runResult.exitCode !== 0) {
    throw new Error(
      `Ollama execution failed with exit code ${runResult.exitCode}: ${runResult.stderr || runResult.stdout}`
    );
  }

  return {
    text: runResult.stdout,
    runResult,
  };
}
