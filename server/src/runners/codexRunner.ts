import { executeProcess } from './base.js';
import type { ModelPromptOptions } from './antigravityRunner.js';

export async function runCodexJson<T>(prompt: string, options: ModelPromptOptions): Promise<T> {
  const args = ['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--json'];
  if (options.model) args.push('--model', options.model);
  args.push('--', prompt + '\nReturn only valid JSON. Do not use tools.');
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 120000 });
  if (result.exitCode !== 0) throw new Error('Codex CLI failed. Check its installation and authentication.');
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
  catch { throw new Error('Codex returned invalid JSON. Retry or choose another engine.'); }
}
