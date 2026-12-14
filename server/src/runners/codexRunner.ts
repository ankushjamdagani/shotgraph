import { executeProcess, withProcessOutput } from './base.js';
import type { ModelPromptOptions } from './antigravityRunner.js';
import { parseCliBanner, type CliTelemetry } from './cliTelemetry.js';

function codexArgs(sandbox: 'read-only' | 'workspace-write') {
  // The human-readable mode prints the resolved model and token total on stderr,
  // and the final agent message on stdout.
  return ['--ask-for-approval', 'never', 'exec', '--sandbox', sandbox, '--skip-git-repo-check', '--ephemeral', '--color', 'never'];
}

export async function runCodexJsonDetailed<T>(
  prompt: string,
  options: ModelPromptOptions,
): Promise<{ data: T } & CliTelemetry> {
  const args = codexArgs('read-only');
  if (options.model) args.push('--model', options.model);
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
