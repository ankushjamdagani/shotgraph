import { getProviderPreferences, requireProviderAccess } from '../services/providerPreferences.js';
import { runCodexJson } from './codexRunner.js';
import { runAntigravityCLIJson, ModelPromptOptions } from './antigravityRunner.js';
import { runClaudeCLIJson } from './claudeRunner.js';
import { runOllama } from './ollamaRunner.js';
import { ATTR, recordEvent, recordOutput, recordPrompt, withSpan } from '../observability/trace.js';
export async function defaultLanguageEngine() {
  const { defaults } = await getProviderPreferences();
  const engine = defaults.Text?.slice('engine:'.length);
  if (engine === 'codex-cli' || engine === 'claude-cli' || engine === 'ollama') return engine;
  return 'antigravity-cli';
}

/**
 * Single entry point for every server-side text generation. Each call is an `llm.call` span holding the
 * exact prompt, engine, model and parsed output; the CLI's raw stdout/stderr land on its `process.exec` child.
 */
export async function runModelJson<T>(prompt: string, engine: string | undefined, options: ModelPromptOptions = {}): Promise<T> {
  engine ||= await defaultLanguageEngine();
  const resolvedEngine = engine;
  return withSpan('llm.call', 'llm', { [ATTR.provider]: resolvedEngine, [ATTR.model]: options.model, 'studio.timeout_ms': options.timeoutMs }, async span => {
    recordPrompt({ prompt });
    const data = await runModelJsonUntraced<T>(prompt, resolvedEngine, options, raw => recordEvent('llm.raw_response', { text: raw }));
    recordOutput(data, span);
    return data;
  });
}

async function runModelJsonUntraced<T>(prompt: string, engine: string, options: ModelPromptOptions, onRaw: (text: string) => void): Promise<T> {
  await requireProviderAccess('engine:' + engine, 'Text');
  if (engine === 'codex-cli') return runCodexJson<T>(prompt, options);
  if (engine === 'claude-cli') return (await runClaudeCLIJson<T>(prompt, options)).data;
  if (engine === 'ollama') {
    const {text} = await runOllama(prompt + '\nReturn only valid JSON.', options);
    onRaw(text);
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try { return JSON.parse(fenced?.[1] || text); } catch (cause) { throw Object.assign(new Error('Ollama returned invalid JSON. Retry or choose another engine.', { cause }), { stdout: text }); }
  }
  if (engine === 'antigravity-cli' || !engine) {
    return (await runAntigravityCLIJson<T>(prompt, options)).data;
  }
  throw new Error('Select a language model engine to generate text.');
}
