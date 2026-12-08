import { z } from 'zod';
import { getProviderPreferences } from '../services/providerPreferences.js';
import { executeProcess, ProcessTimeoutError, RunResult } from './base.js';
import { ModelPromptOptions } from './antigravityRunner.js';
import { cancelledError, type TokenUsage } from '../observability/trace.js';

export interface OllamaOptions extends ModelPromptOptions {
  host?: string; // defaults to http://127.0.0.1:11434
  model?: string; // falls back to the saved tag, then DEFAULT_OLLAMA_MODEL when installed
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

export const DEFAULT_OLLAMA_MODEL = 'qwen3:4b';

/**
 * Explicit tag, then the saved preference, then the default — but only when it is installed.
 * Never silently swaps in another installed model: a different model changes output quality.
 */
export async function resolveOllamaModel(explicit?: string) {
  const chosen = explicit || (await getProviderPreferences()).ollamaModel;
  if (chosen) return chosen;
  const installed = await listOllamaModels().then(result => result.installed, () => null);
  // Ollama unreachable: keep the default so the request fails with the connection error, not a model error.
  if (!installed || installed.includes(DEFAULT_OLLAMA_MODEL)) return DEFAULT_OLLAMA_MODEL;
  throw Object.assign(new Error(
    `Ollama model ${DEFAULT_OLLAMA_MODEL} is not installed${installed.length ? ` (installed: ${installed.join(', ')})` : ''}. `
    + `Choose a model in AI Providers or run "ollama pull ${DEFAULT_OLLAMA_MODEL}".`,
  ), { code: 'MODEL_NOT_INSTALLED', statusCode: 400 });
}

/**
 * Local Ollama Runner
 * Uses the HTTP API. Falls back to CLI only when the HTTP connection was refused.
 */
export async function runOllama(
  prompt: string,
  options: OllamaOptions = {}
): Promise<{ text: string; runResult: RunResult; model?: string; usage?: TokenUsage }> {
  const host = options.host ?? localOllama;
  const model = await resolveOllamaModel(options.model);
  const startTime = Date.now();
  const timeoutMs = options.timeoutMs ?? 120000;

  try {
    // Attempt HTTP API call
    const timeout = AbortSignal.timeout(timeoutMs);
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
      const detail = await res.json().then((body: { error?: unknown }) => typeof body.error === 'string' ? body.error : '', () => '');
      throw new Error(`Ollama returned HTTP ${res.status}${detail ? `: ${detail}` : ''} (model ${model}).`);
    }
    const data = (await res.json()) as {
      response?: string;
      model?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const text = data.response ?? '';
    const usage: TokenUsage | undefined =
      typeof data.prompt_eval_count === 'number' || typeof data.eval_count === 'number'
        ? {
            ...(typeof data.prompt_eval_count === 'number' ? { input: data.prompt_eval_count } : {}),
            ...(typeof data.eval_count === 'number' ? { output: data.eval_count } : {}),
          }
        : undefined;
    options.onStdoutChunk?.(text);
    return {
      text,
      model: data.model || model,
      ...(usage ? { usage } : {}),
      runResult: {
        exitCode: 0,
        stdout: text,
        stderr: '',
        durationMs: Date.now() - startTime,
      },
    };
  } catch (error) {
    if (options.signal?.aborted) throw cancelledError();
    if ((error as Error).name === 'TimeoutError') throw new ProcessTimeoutError('ollama', timeoutMs, Date.now() - startTime);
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
    model,
    runResult,
  };
}
