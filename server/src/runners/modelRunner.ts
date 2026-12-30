import { getProviderPreferences, requireProviderAccess } from '../services/providerPreferences.js';
import { containedPath } from '../services/fileSafety.js';
import { runCodexJsonDetailed } from './codexRunner.js';
import { runAntigravityCLIJson, ModelPromptOptions } from './antigravityRunner.js';
import { runClaudeCLIJson } from './claudeRunner.js';
import { runOllama } from './ollamaRunner.js';
import { ATTR, recordEvent, recordOutput, recordPrompt, recordUsage, setAttrs, withSpan, type TokenUsage } from '../observability/trace.js';
export async function defaultLanguageEngine() {
  const { defaults } = await getProviderPreferences();
  const engine = defaults.Text?.slice('engine:'.length);
  if (engine === 'codex-cli' || engine === 'claude-cli' || engine === 'ollama') return engine;
  return 'antigravity-cli';
}

/** Whether pictures can go to this engine with a text prompt. Ask first: sending them to another one throws. */
export const takesPictures = (engine: string) => engine === 'codex-cli';

/** The files to send, inside the project. An engine that takes none is refused, so that no picture is dropped in silence. */
function picturesFor(engine: string, { images, cwd }: ModelPromptOptions): string[] | undefined {
  if (!images?.length) return undefined;
  if (!takesPictures(engine)) throw new Error('This language model takes no pictures. Choose Codex.');
  if (!cwd) throw new Error('Pictures need the folder of their project.');
  return images.map((image) => containedPath(cwd, image));
}

/**
 * Single entry point for every server-side text generation. Each call is an `llm.call` span holding the
 * exact prompt, engine, model and parsed output; the CLI's raw stdout/stderr land on its `process.exec` child.
 */
export async function runModelJson<T>(prompt: string, engine: string | undefined, options: ModelPromptOptions = {}): Promise<T> {
  engine ||= await defaultLanguageEngine();
  const resolvedEngine = engine;
  const images = picturesFor(resolvedEngine, options);
  return withSpan('llm.call', 'llm', { [ATTR.provider]: resolvedEngine, [ATTR.model]: options.model ?? (resolvedEngine.endsWith('-cli') ? 'default' : undefined), 'studio.timeout_ms': options.timeoutMs }, async span => {
    recordPrompt({ prompt, references: options.images });
    const result = await runModelJsonUntraced<T>(prompt, resolvedEngine, { ...options, images }, raw => recordEvent('llm.raw_response', { [ATTR.rawResponse]: raw }));
    if (result.requestModel) setAttrs({ [ATTR.model]: result.requestModel }, span);
    if (result.model && result.model !== 'default') setAttrs({ [ATTR.responseModel]: result.model }, span);
    recordUsage(result.usage, span);
    recordOutput(result.data, span);
    return result.data;
  });
}

async function runModelJsonUntraced<T>(
  prompt: string,
  engine: string,
  options: ModelPromptOptions,
  onRaw: (text: string) => void,
): Promise<{ data: T; requestModel?: string; model?: string; usage?: TokenUsage }> {
  await requireProviderAccess('engine:' + engine, 'Text');
  if (engine === 'codex-cli') return runCodexJsonDetailed<T>(prompt, options);
  if (engine === 'claude-cli') {
    const res = await runClaudeCLIJson<T>(prompt, options);
    return { data: res.data, model: res.model, usage: res.usage };
  }
  if (engine === 'ollama') {
    const { text, requestModel, model, usage } = await runOllama(prompt + '\nReturn only valid JSON.', options);
    onRaw(text);
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try { return { data: JSON.parse(fenced?.[1] || text), requestModel, model, usage }; } catch (cause) { throw Object.assign(new Error('Ollama returned invalid JSON. Retry or choose another engine.', { cause }), { stdout: text }); }
  }
  if (engine === 'antigravity-cli' || !engine) {
    const res = await runAntigravityCLIJson<T>(prompt, options);
    return { data: res.data, model: res.model, usage: res.usage };
  }
  throw new Error('Select a language model engine to generate text.');
}
