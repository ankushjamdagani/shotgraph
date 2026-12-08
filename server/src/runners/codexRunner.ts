import { executeProcess, withProcessOutput } from './base.js';
import type { ModelPromptOptions } from './antigravityRunner.js';

export async function runCodexJson<T>(prompt: string, options: ModelPromptOptions): Promise<T> {
  const args = ['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--json'];
  if (options.model) args.push('--model', options.model);
  args.push('--', prompt + '\nReturn only valid JSON. Do not use tools.');
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 120000 });
  if (result.exitCode !== 0) throw withProcessOutput(new Error('Codex CLI failed. Check its installation and authentication.'), result);
  const messages: string[] = [];
  for (const line of result.stdout.split('\n').filter(Boolean)) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
        messages.push(event.item.text);
      }
    } catch {
      // Process warnings can appear alongside JSON events.
    }
  }
  const text = messages.at(-1) ?? '';
  options.onStdoutChunk?.(text);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  try { return JSON.parse(fenced?.[1] ?? text); }
  catch (cause) { throw withProcessOutput(new Error('Codex returned invalid JSON. Retry or choose another engine.', { cause }), { stdout: text, stderr: result.stderr }); }
}

/**
 * Runs Codex with its built-in image generation (billed to the signed-in ChatGPT account). The sandbox can write
 * only inside `cwd`, so callers must ask for an output path within it.
 */
export async function runCodexImage(prompt: string, options: ModelPromptOptions & { referenceImages?: string[] }): Promise<{ text: string }> {
  const args = ['--ask-for-approval', 'never', 'exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '--ephemeral', '--json'];
  if (options.cwd) args.push('--cd', options.cwd);
  if (options.model) args.push('--model', options.model);
  for (const image of options.referenceImages ?? []) args.push('--image', image);
  args.push('--', prompt);
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 240000 });
  const messages: string[] = [];
  for (const line of result.stdout.split('\n').filter(Boolean)) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'item.completed' && typeof event.item?.text === 'string') messages.push(event.item.text);
      if (event.type === 'error' && typeof event.message === 'string') messages.push(event.message);
    } catch {
      // Process warnings can appear alongside JSON events.
    }
  }
  const text = [...messages, result.stderr].join('\n').trim();
  if (result.exitCode !== 0 && !messages.length) throw withProcessOutput(new Error(`Codex CLI failed. ${text.slice(-240)}`), result);
  return { text };
}
