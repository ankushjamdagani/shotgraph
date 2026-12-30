import { executeProcess, withProcessOutput } from './base.js';
import type { ModelPromptOptions } from './antigravityRunner.js';
import { parseCliBanner, type CliTelemetry } from './cliTelemetry.js';

function codexArgs(sandbox: 'read-only' | 'workspace-write', ephemeral = true) {
  // The human-readable mode prints the resolved model and token total on stderr,
  // and the final agent message on stdout.
  const args = ['--ask-for-approval', 'never', 'exec', '--sandbox', sandbox, '--skip-git-repo-check'];
  if (ephemeral) args.push('--ephemeral');
  args.push('--color', 'never');
  return args;
}

export async function runCodexJsonDetailed<T>(
  prompt: string,
  options: ModelPromptOptions,
): Promise<{ data: T } & CliTelemetry> {
  const args = codexArgs('read-only');
  if (options.model) args.push('--model', options.model);
  for (const image of options.images ?? []) args.push('--image', image);
  args.push('--', prompt + '\nReturn only valid JSON. Do not use tools.');
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 120000 });
  if (result.exitCode !== 0) throw withProcessOutput(new Error('Codex CLI failed. Check its installation and authentication.'), result);
  const text = result.stdout;
  options.onStdoutChunk?.(text);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  try {
    return { data: JSON.parse(fenced?.[1] ?? text), ...parseCliBanner(result.stderr) };
  } catch (cause) {
    throw withProcessOutput(new Error('Codex returned invalid JSON. Retry or choose another engine.', { cause }), result);
  }
}

export async function runCodexJson<T>(prompt: string, options: ModelPromptOptions): Promise<T> {
  return (await runCodexJsonDetailed<T>(prompt, options)).data;
}

/** Runs the image tool in the project workspace so the generated file stays contained. */
export async function runCodexImage(
  prompt: string,
  options: ModelPromptOptions & { referenceImages?: string[] },
): Promise<{ text: string } & CliTelemetry> {
  const args = codexArgs('workspace-write');
  if (options.cwd) args.push('--cd', options.cwd);
  if (options.model) args.push('--model', options.model);
  for (const image of options.referenceImages ?? []) args.push('--image', image);
  args.push('--', prompt);
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 240000 });
  if (result.exitCode !== 0) {
    const lines = result.stderr.split(/\r?\n/).map(line => line.trim());
    const detail = lines.filter(line => /^(?:error|fatal):/i.test(line)).at(-1)
      ?? 'Check its installation and authentication.';
    throw withProcessOutput(new Error(`Codex CLI failed. ${detail.slice(0, 240)}`), result);
  }
  return { text: result.stdout, ...parseCliBanner(result.stderr) };
}

export interface CodexFolderOptions {
  cwd: string;
  images?: string[];
  sessionId?: string;
  model?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CodexFolderResult extends CliTelemetry {
  text: string;
  sessionId?: string;
}

export function buildCodexFolderArgs(prompt: string, options: CodexFolderOptions): string[] {
  const args = codexArgs('workspace-write', false);
  args.push('--cd', options.cwd);
  if (options.sessionId) args.push('resume', options.sessionId);
  if (options.model) args.push('--model', options.model);
  for (const image of options.images ?? []) args.push('--image', image);
  args.push('--', prompt);
  return args;
}

/** Runs Codex in a persistent work folder so later rounds can resume the same session. */
export async function runCodexFolder(
  prompt: string,
  options: CodexFolderOptions,
): Promise<CodexFolderResult> {
  const args = buildCodexFolderArgs(prompt, options);
  const result = await executeProcess('codex', args, {
    cwd: options.cwd,
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? 20 * 60 * 1000,
  });
  if (result.exitCode !== 0) {
    const lines = result.stderr.split(/\r?\n/).map((line) => line.trim());
    const detail =
      lines.filter((line) => /^(?:error|fatal):|usage limit/i.test(line)).at(-1) ??
      lines.filter(Boolean).at(-1) ??
      'Check its installation and authentication.';
    throw withProcessOutput(new Error(`Codex CLI failed. ${detail.slice(0, 240)}`), result);
  }
  const combined = `${result.stderr}\n${result.stdout}`;
  const sessionId = combined.match(/^\s*session id:\s*([^\s]+)/im)?.[1] ?? options.sessionId;
  return {
    text: result.stdout,
    ...(sessionId ? { sessionId } : {}),
    ...parseCliBanner(result.stderr),
  };
}
