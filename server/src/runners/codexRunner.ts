import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { executeProcess, withProcessOutput } from './base.js';
import type { ModelPromptOptions } from './antigravityRunner.js';
import type { TokenUsage } from '../observability/trace.js';

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote === '"' && ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === quote) {
      quote = null;
      continue;
    }
    if (!quote && (ch === '"' || ch === "'")) {
      quote = ch;
      continue;
    }
    if (!quote && ch === '#') return line.slice(0, i);
  }
  return line;
}

function unquoteTomlString(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed = JSON.parse(trimmed);
      return typeof parsed === 'string' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return undefined;
}

export async function readCodexConfiguredModel(env?: Record<string, string>): Promise<string | undefined> {
  const codexHome = env?.CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  let raw: string;
  try {
    raw = await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8');
  } catch {
    return undefined;
  }

  let section = '';
  let rootModel: string | undefined;
  let activeProfile: string | undefined;
  const profileModels = new Map<string, string>();

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1]!.trim();
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    const [, key, rawValue] = kv;
    const value = unquoteTomlString(rawValue!);
    if (!value) continue;
    if (!section) {
      if (key === 'model') rootModel = value;
      else if (key === 'profile') activeProfile = value;
    } else if (section.startsWith('profiles.') && key === 'model') {
      const profileName = section.slice('profiles.'.length).replace(/^["']|["']$/g, '');
      profileModels.set(profileName, value);
    }
  }

  if (activeProfile) return profileModels.get(activeProfile) ?? rootModel;
  return rootModel;
}

function eventModel(event: Record<string, unknown>): string | undefined {
  for (const candidate of [
    event.model,
    (event.thread as Record<string, unknown> | undefined)?.model,
    (event.turn as Record<string, unknown> | undefined)?.model,
    (event.item as Record<string, unknown> | undefined)?.model,
    (event.config as Record<string, unknown> | undefined)?.model,
  ]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return undefined;
}

export async function runCodexJsonDetailed<T>(
  prompt: string,
  options: ModelPromptOptions,
): Promise<{ data: T; model?: string; usage?: TokenUsage }> {
  const args = ['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--json'];
  if (options.model) args.push('--model', options.model);
  args.push('--', prompt + '\nReturn only valid JSON. Do not use tools.');
  const result = await executeProcess('codex', args, { ...options, onStdoutChunk: undefined, timeoutMs: options.timeoutMs ?? 120000 });
  if (result.exitCode !== 0) throw withProcessOutput(new Error('Codex CLI failed. Check its installation and authentication.'), result);
  const messages: string[] = [];
  let model: string | undefined;
  const usage: TokenUsage = {};
  let hasUsage = false;
  for (const line of result.stdout.split('\n').filter(Boolean)) {
    try {
      const event = JSON.parse(line) as Record<string, unknown>;
      const item = event.item as Record<string, unknown> | undefined;
      if (event.type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string') {
        messages.push(item.text);
      }
      model = eventModel(event) ?? model;
      const u = event.usage as Record<string, unknown> | undefined;
      if (u && typeof u === 'object') {
        const inp = typeof u.input_tokens === 'number' ? u.input_tokens : typeof u.prompt_tokens === 'number' ? u.prompt_tokens : undefined;
        const out = typeof u.output_tokens === 'number' ? u.output_tokens : typeof u.completion_tokens === 'number' ? u.completion_tokens : undefined;
        if (typeof inp === 'number') {
          usage.input = (usage.input ?? 0) + inp;
          hasUsage = true;
        }
        if (typeof out === 'number') {
          usage.output = (usage.output ?? 0) + out;
          hasUsage = true;
        }
      }
    } catch {
      // Process warnings can appear alongside JSON events.
    }
  }
  const resolvedModel = options.model || model || (await readCodexConfiguredModel(options.env));
  const text = messages.at(-1) ?? '';
  options.onStdoutChunk?.(text);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  try {
    return {
      data: JSON.parse(fenced?.[1] ?? text),
      ...(resolvedModel ? { model: resolvedModel } : {}),
      ...(hasUsage ? { usage } : {}),
    };
  }
  catch (cause) { throw withProcessOutput(new Error('Codex returned invalid JSON. Retry or choose another engine.', { cause }), { stdout: text, stderr: result.stderr }); }
}

export async function runCodexJson<T>(prompt: string, options: ModelPromptOptions): Promise<T> {
  return (await runCodexJsonDetailed<T>(prompt, options)).data;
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
  const errors: string[] = [];
  let turnFailed = false;
  for (const line of result.stdout.split('\n').filter(Boolean)) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'item.completed' && typeof event.item?.text === 'string') messages.push(event.item.text);
      if (event.type === 'turn.failed') turnFailed = true;
      const error = event.type === 'turn.failed' ? event.error?.message : event.type === 'error' ? event.message : undefined;
      if (typeof error === 'string') errors.push(error);
    } catch {
      // Process warnings can appear alongside JSON events.
    }
  }
  if (result.exitCode !== 0 || turnFailed) {
    const processLines = `${result.stderr}\n${result.stdout}`.split(/\r?\n/).map(line => line.trim())
      .filter(line => line && !line.startsWith('{') && !/\b(?:warn(?:ing)?|approval)\b/i.test(line));
    const detail = errors.at(-1)?.trim().split(/\r?\n/, 1)[0]
      || processLines.filter(line => /\b(?:error|failed|fatal)\b/i.test(line)).at(-1)
      || processLines.at(-1)
      || 'Check its installation and authentication.';
    throw withProcessOutput(new Error(`Codex CLI failed. ${detail}`), result);
  }
  return { text: messages.join('\n').trim() };
}
