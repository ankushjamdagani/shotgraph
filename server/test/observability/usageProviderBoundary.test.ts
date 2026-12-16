import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initTracing } from '../../src/observability/otel.js';
import { ATTR, withSpan } from '../../src/observability/trace.js';
import { readUsage } from '../../src/observability/usageLedger.js';
import { GeminiImageProvider, HeadlessCliImageProvider, ImageProviderRegistry, resolveModelForProvider } from '../../src/services/imageProviders.js';
import { ProjectService } from '../../src/services/projectService.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { VoiceGenerationService } from '../../src/services/voiceGenerationService.js';
import { VoiceProviderRegistry, createDeterministicTestVoiceProvider } from '../../src/services/voiceProviders.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

/** Drives the real providers and the real local sink; asserts what lands in `.studio/usage.jsonl`. */
let tracing: ReturnType<typeof initTracing>;
const dirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});
afterAll(async () => {
  await tracing.shutdown();
});

async function tmpRoot(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

async function voiceSetup() {
  const root = await tmpRoot('usage-voice-');
  const project = await ProjectService.initProject(root, 'Usage Voice', { initGit: false, basePresetId: 'naturalist_doc' });
  const scriptId = Object.values(project.nodes).find(n => n.stage === 'script')!.id;
  const script = project.nodes[scriptId];
  script.artifacts.scenes = bindScreenplayAssets(project, script, [{
    id: 'sc_1',
    slugline: 'INT. ROOM - DAY',
    objective: 'Talk',
    elements: [{ id: 'el_1', kind: 'dialogue', speaker: 'Mara', line: 'First complete sentence. Second sentence follows.', channel: 'on_screen' }],
  }]).scenes;
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);
  return { root, project: await ProjectService.loadProject(root), scriptId, elementId: 'el_1' };
}

const pcmResult = () => ({
  audioBytes: Buffer.alloc(24000 * 0.25 * 2, 1),
  mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
  sampleRate: 24000,
  channels: 1,
  adapterVersion: 'test-voice-v1',
});

describe('usage rows at the provider boundary', () => {
  it('records one image row for a Gemini Flash Image invocation that makes two HTTP requests', async () => {
    const root = await tmpRoot('usage-image-');
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    vi.stubEnv('GEMINI_IMAGE_MODELS', '');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const body = {
      candidates: [{ content: { parts: [{ inlineData: { data: png, mimeType: 'image/png' } }] } }],
      usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 1290 },
    };
    const fetchMock = vi.fn().mockImplementation(async () => Response.json(body));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new ImageProviderRegistry([new GeminiImageProvider()]).get('gemini');
    await withSpan('request', 'request', { [ATTR.projectRoot]: root }, () =>
      provider.generate({ projectRoot: root, assetId: 'a1', prompt: 'Neon alley', modelId: 'gemini-2.5-flash-image', count: 2 }, new AbortController().signal));
    await tracing.flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const rows = await readUsage(root);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'image', provider: 'gemini', model: 'gemini-2.5-flash-image', inputTokens: 50, outputTokens: 2580 });
  });

  it('uses the configured Gemini catalog and keeps dynamic CLI models working', () => {
    vi.stubEnv('GEMINI_IMAGE_MODELS', ' custom-image , gemini-3-pro-image-preview ');
    const registry = new ImageProviderRegistry([new GeminiImageProvider(), new HeadlessCliImageProvider()]);
    const gemini = registry.get('gemini');
    const cli = registry.get('antigravity-cli');
    expect(gemini.models.map(model => model.id)).toEqual(['custom-image', 'gemini-3-pro-image-preview']);
    expect(resolveModelForProvider(gemini, null, 'explicit')).toBe('custom-image');
    expect(resolveModelForProvider(gemini, 'unknown', 'inherited')).toBe('custom-image');
    expect(() => resolveModelForProvider(gemini, 'unknown', 'explicit')).toThrow('not supported');
    expect(resolveModelForProvider(cli, 'custom-cli-model', 'explicit')).toBe('custom-cli-model');
    expect(resolveModelForProvider(cli, 'custom-image', 'inherited', 'gemini')).toBe('default');
  });

  it('preserves full Gemini quota details through the traced registry wrapper', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    vi.stubEnv('GEMINI_IMAGE_MODELS', '');
    const message = `Limit reached.\n${'Provider diagnostic. '.repeat(40)}`;
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      error: {
        status: 'RESOURCE_EXHAUSTED', message,
        details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '12.5s' }],
      },
    }, { status: 429 })));
    const provider = new ImageProviderRegistry([new GeminiImageProvider()]).get('gemini');
    expect(provider.models.map(model => model.id)).toEqual(['gemini-2.5-flash-image', 'gemini-3-pro-image-preview']);
    await expect(provider.generate({
      projectRoot: '/tmp', assetId: 'a1', prompt: 'Neon alley', modelId: provider.defaultModelId,
    }, new AbortController().signal)).rejects.toMatchObject({
      code: 'QUOTA_EXHAUSTED', statusCode: 429, retryable: true,
      message: 'Gemini image quota exceeded, retry in 13s. Choose another image provider to continue.',
      details: { status: 'RESOURCE_EXHAUSTED', message, retryDelaySec: 12.5 },
    });
  });

  it('records one voice row for a fresh generation, none for a cache hit', async () => {
    const { root, project, scriptId, elementId } = await voiceSetup();
    let calls = 0;
    const service = new VoiceGenerationService(new VoiceProviderRegistry([
      createDeterministicTestVoiceProvider({ handler: async () => { calls += 1; return pcmResult(); } }),
    ]));

    await withSpan('request', 'request', { [ATTR.projectRoot]: root }, async () => {
      const first = await service.startLineVoiceGeneration(project, scriptId, elementId, { revision: project.revision ?? 0, requestId: 'r1', fresh: false, providerId: 'test-voice', modelId: 'test-tts-v1' });
      await service.waitForAllWorkers();
      expect((await service.getJob(project, scriptId, first.job.id)).cached).toBe(false);
      const reloaded = await ProjectService.loadProject(root);
      const second = await service.startLineVoiceGeneration(reloaded, scriptId, elementId, { revision: reloaded.revision ?? 0, requestId: 'r2', fresh: false, providerId: 'test-voice', modelId: 'test-tts-v1' });
      await service.waitForAllWorkers();
      expect((await service.getJob(reloaded, scriptId, second.job.id)).cached).toBe(true);
    });
    await tracing.flush();

    expect(calls).toBe(1);
    const rows = await readUsage(root);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'voice', provider: 'test-voice', model: 'test-tts-v1' });
  });

  it('records one voice row for two concurrent identical requests that share one in-flight generation', async () => {
    const { root, project, scriptId, elementId } = await voiceSetup();
    let calls = 0;
    const service = new VoiceGenerationService(new VoiceProviderRegistry([
      createDeterministicTestVoiceProvider({ synthesizeDelayMs: 100, handler: async () => { calls += 1; return pcmResult(); } }),
    ]));
    const shared: string[] = [];
    await withSpan('request', 'request', { [ATTR.projectRoot]: root }, async () => {
      const [a, b] = await Promise.all(['r1', 'r2'].map(requestId =>
        service.startLineVoiceGeneration(project, scriptId, elementId, { revision: project.revision ?? 0, requestId, fresh: false, providerId: 'test-voice', modelId: 'test-tts-v1' })));
      await service.waitForAllWorkers();
      const [ja, jb] = await Promise.all([service.getJob(project, scriptId, a.job.id), service.getJob(project, scriptId, b.job.id)]);
      shared.push(String(ja.cached), String(jb.cached));
    });
    await tracing.flush();

    expect(calls).toBe(1);
    expect(shared.sort()).toEqual(['false', 'true']);
    expect(await readUsage(root)).toHaveLength(1);
  });

  it('routes a span of a late-bound trace to its project', async () => {
    const root = await tmpRoot('usage-late-');
    // The child ends before any span names the project; only the request span (ended last) carries it.
    await withSpan('request', 'request', {}, async span => {
      await withSpan('llm.call', 'llm', { [ATTR.provider]: 'ollama', [ATTR.model]: 'qwen3:4b', [ATTR.inputTokens]: 3 }, () => undefined);
      span.setAttribute(ATTR.projectRoot, root);
    });
    await tracing.flush();

    const rows = await readUsage(root);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'llm', provider: 'ollama', inputTokens: 3 });
    expect('outputTokens' in rows[0]).toBe(false);
  });

  it('writes no row for a global llm span without a project root', async () => {
    const root = await tmpRoot('usage-global-');
    await withSpan('request', 'request', {}, () =>
      withSpan('llm.call', 'llm', { [ATTR.provider]: 'ollama', [ATTR.model]: 'qwen3:4b', [ATTR.inputTokens]: 9 }, () => undefined));
    await withSpan('request', 'request', { [ATTR.projectRoot]: root }, () =>
      withSpan('llm.call', 'llm', { [ATTR.provider]: 'ollama', [ATTR.model]: 'qwen3:4b', [ATTR.inputTokens]: 4 }, () => undefined));
    await tracing.flush();

    const rows = await readUsage(root);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ inputTokens: 4 });
    await expect(fs.access(path.join(process.cwd(), '.studio', 'usage.jsonl'))).rejects.toThrow();
  });
});
