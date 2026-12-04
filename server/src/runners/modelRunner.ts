import { getProviderPreferences, requireProviderAccess } from '../services/providerPreferences.js';
import { runCodexJson } from './codexRunner.js';
import { runAntigravityCLIJson, ModelPromptOptions } from './antigravityRunner.js';
import { runClaudeCLIJson } from './claudeRunner.js';
import { runOllama } from './ollamaRunner.js';
export async function defaultLanguageEngine() {
  const { defaults } = await getProviderPreferences();
  const engine = defaults.Text?.slice('engine:'.length);
  if (engine === 'codex-cli' || engine === 'claude-cli' || engine === 'ollama') return engine;
  return 'antigravity-cli';
}

export async function runModelJson<T>(prompt: string, engine: string | undefined, options: ModelPromptOptions = {}): Promise<T> {
  engine ||= await defaultLanguageEngine();
  await requireProviderAccess('engine:' + engine, 'Text');
  if (engine === 'codex-cli') return runCodexJson<T>(prompt, options);
  if (engine === 'claude-cli') return (await runClaudeCLIJson<T>(prompt, options)).data;
  if (engine === 'ollama') {
    const {text} = await runOllama(prompt + '\nReturn only valid JSON.', options);
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try { return JSON.parse(fenced?.[1] || text); } catch { throw new Error('Ollama returned invalid JSON. Retry or choose another engine.'); }
  }
  if (engine === 'antigravity-cli' || !engine) {
    return (await runAntigravityCLIJson<T>(prompt, options)).data;
  }
  throw new Error('Select a language model engine to generate text.');
}
