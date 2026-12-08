import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';

vi.mock('../../src/services/providerPreferences.js', () => ({
  getProviderPreferences: async () => ({ defaults: {}, ollamaModel: 'qwen3:4b' }),
  requireProviderAccess: async () => undefined,
}));

const executeMock = vi.fn();
vi.mock('../../src/runners/base.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/runners/base.js')>('../../src/runners/base.js');
  return { ...actual, executeProcess: executeMock };
});

const { initTracing } = await import('../../src/observability/otel.js');
const { ATTR, withSpan } = await import('../../src/observability/trace.js');
const { toRemoteAttributes } = await import('../../src/observability/remoteExporter.js');
const { runModelJson } = await import('../../src/runners/modelRunner.js');
const { runCodexJson } = await import('../../src/runners/codexRunner.js');
const { runClaudeCLI, runClaudeCLIJson } = await import('../../src/runners/claudeRunner.js');
const { GeminiImageProvider, ImageProviderRegistry } = await import('../../src/services/imageProviders.js');
const { GeminiVoiceProvider } = await import('../../src/services/geminiVoiceProvider.js');

const memory = new InMemorySpanExporter();
let handle: ReturnType<typeof initTracing>;

beforeAll(() => {
  handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'off' } as NodeJS.ProcessEnv });
});
afterEach(() => {
  memory.reset();
  executeMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await handle.shutdown();
});

const lastSpan = (name: string): ReadableSpan =>
  [...memory.getFinishedSpans()].reverse().find(s => s.name === name)!;

describe('token usage observability', () => {
  it('records Ollama prompt_eval_count / eval_count and resolved model, omitting when missing', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        model: 'qwen3:4b',
        response: '{"title":"Rain"}',
        prompt_eval_count: 112,
        eval_count: 28,
      }))
      .mockResolvedValueOnce(Response.json({
        response: '{"title":"Plain"}',
      }));
    vi.stubGlobal('fetch', fetchMock);

    await runModelJson('Write title', 'ollama');
    await handle.flush();
    const withUsage = lastSpan('llm.call');
    expect(withUsage.attributes[ATTR.model]).toBe('qwen3:4b');
    expect(withUsage.attributes[ATTR.inputTokens]).toBe(112);
    expect(withUsage.attributes[ATTR.outputTokens]).toBe(28);

    await runModelJson('Write title', 'ollama', { model: 'custom:1' });
    await handle.flush();
    const noUsage = lastSpan('llm.call');
    expect(noUsage.attributes[ATTR.model]).toBe('custom:1');
    expect(noUsage.attributes[ATTR.inputTokens]).toBeUndefined();
    expect(noUsage.attributes[ATTR.outputTokens]).toBeUndefined();
  });

  it('resolves Codex model from config.toml on default invocation, omits when unknown, and records JSONL usage', async () => {
    const codexHome = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-cfg-'));
    try {
      await fs.writeFile(path.join(codexHome, 'config.toml'), 'model = "gpt-5-codex"\n');
      vi.stubEnv('CODEX_HOME', codexHome);

      executeMock.mockResolvedValueOnce({
        exitCode: 0, stderr: '', durationMs: 10,
        stdout: [
          JSON.stringify({ type: 'thread.started' }),
          JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '{"ok":1}' } }),
          JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 300, cached_input_tokens: 50, output_tokens: 45 } }),
        ].join('\n'),
      });
      expect(await runModelJson('Test', 'codex-cli')).toEqual({ ok: 1 });
      await handle.flush();
      const configuredSpan = lastSpan('llm.call');
      expect(configuredSpan.attributes[ATTR.model]).toBe('gpt-5-codex');
      expect(toRemoteAttributes(configuredSpan, 'full')['gen_ai.request.model']).toBe('gpt-5-codex');
      expect(configuredSpan.attributes[ATTR.inputTokens]).toBe(300);
      expect(configuredSpan.attributes[ATTR.outputTokens]).toBe(45);

      // When config.toml has no model and JSONL events report no model, omit gen_ai.request.model rather than guessing
      await fs.writeFile(path.join(codexHome, 'config.toml'), '# no model configured\n');
      const noModelOut = {
        exitCode: 0, stderr: '', durationMs: 10,
        stdout: [
          JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '{"ok":2}' } }),
          JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 12, output_tokens: 4 } }),
        ].join('\n'),
      };
      executeMock.mockResolvedValueOnce(noModelOut).mockResolvedValueOnce(noModelOut);
      expect(await runCodexJson('Test', {})).toEqual({ ok: 2 });
      expect(await runModelJson('Test', 'codex-cli')).toEqual({ ok: 2 });
      await handle.flush();
      const unconfiguredSpan = lastSpan('llm.call');
      expect(unconfiguredSpan.attributes[ATTR.model]).toBeUndefined();
      expect(toRemoteAttributes(unconfiguredSpan, 'full')['gen_ai.request.model']).toBeUndefined();
      expect(unconfiguredSpan.attributes[ATTR.inputTokens]).toBe(12);
      expect(unconfiguredSpan.attributes[ATTR.outputTokens]).toBe(4);
    } finally {
      await fs.rm(codexHome, { recursive: true, force: true });
    }
  });

  it('passes stream-json args to Claude CLI, decodes streamed text chunks, records usage, and rejects malformed envelopes', async () => {
    const streamedLines = [
      JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-sonnet-4-5' }),
      JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '{"scene":' } } }),
      JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '"alley"}' } } }),
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: '{"scene":"alley"}',
        usage: { input_tokens: 80, cache_read_input_tokens: 20, output_tokens: 15 },
        modelUsage: { 'claude-sonnet-4-5': { inputTokens: 100, outputTokens: 15 } },
      }),
    ];
    executeMock.mockImplementationOnce(async (_cmd: string, _args: string[], opts: { onStdoutChunk?: (c: string) => void }) => {
      for (const line of streamedLines) opts.onStdoutChunk?.(line + '\n');
      return { exitCode: 0, stderr: '', durationMs: 10, stdout: streamedLines.join('\n') };
    });

    const receivedChunks: string[] = [];
    expect(await runModelJson('Scene', 'claude-cli', {
      model: 'claude-sonnet-4-5',
      onStdoutChunk: (chunk) => receivedChunks.push(chunk),
    })).toEqual({ scene: 'alley' });

    expect(executeMock).toHaveBeenCalledWith(
      'claude',
      ['--model=claude-sonnet-4-5', '-p', 'Scene\nReturn only valid JSON.', '--output-format', 'stream-json', '--verbose'],
      expect.anything(),
    );
    expect(receivedChunks).toEqual(['{"scene":', '"alley"}']);
    expect(receivedChunks.join('')).not.toContain('modelUsage');
    expect(receivedChunks.join('')).not.toContain('stream_event');

    await handle.flush();
    const span = lastSpan('llm.call');
    expect(span.attributes[ATTR.model]).toBe('claude-sonnet-4-5');
    expect(span.attributes[ATTR.inputTokens]).toBe(100);
    expect(span.attributes[ATTR.outputTokens]).toBe(15);

    // Assistant-event streaming (without stream_event deltas) and result-only envelope both emit decoded text only
    const assistantOnly = [
      JSON.stringify({ type: 'assistant', message: { model: 'claude-sonnet-4-5', content: [{ type: 'text', text: 'Part 1 ' }] } }),
      JSON.stringify({ type: 'result', is_error: false, result: 'Part 1 ' }),
    ].join('\n');
    executeMock.mockImplementationOnce(async (_cmd: string, _args: string[], opts: { onStdoutChunk?: (c: string) => void }) => {
      opts.onStdoutChunk?.(assistantOnly);
      return { exitCode: 0, stderr: '', durationMs: 5, stdout: assistantOnly };
    });
    const assistantChunks: string[] = [];
    expect((await runClaudeCLI('Hi', { onStdoutChunk: c => assistantChunks.push(c) })).text).toBe('Part 1 ');
    expect(assistantChunks).toEqual(['Part 1 ']);

    const resultOnly = JSON.stringify({ type: 'result', is_error: false, result: '{"ok":true}' });
    executeMock.mockImplementationOnce(async (_cmd: string, _args: string[], opts: { onStdoutChunk?: (c: string) => void }) => {
      opts.onStdoutChunk?.(resultOnly);
      return { exitCode: 0, stderr: '', durationMs: 5, stdout: resultOnly };
    });
    const resultChunks: string[] = [];
    expect((await runClaudeCLIJson('Hi', { onStdoutChunk: c => resultChunks.push(c) })).data).toEqual({ ok: true });
    expect(resultChunks).toEqual(['{"ok":true}']);

    // Malformed envelopes and plain stdout must all be rejected
    for (const badStdout of [
      'plain text without envelope',
      '{"result":"missing type field"}',
      '{"type":"result"}',
      JSON.stringify({ type: 'result', is_error: true, result: 'Upstream error' }),
    ]) {
      executeMock.mockResolvedValueOnce({ exitCode: 0, stderr: '', durationMs: 5, stdout: badStdout });
      await expect(runClaudeCLIJson('Hi')).rejects.toThrow(/invalid response envelope|Upstream error/);
    }
  });

  it('records Gemini usageMetadata on image.call and voice.call spans and omits when missing', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gemini-usage-'));
    try {
      vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
      const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(Response.json({
          candidates: [{ content: { parts: [{ inlineData: { data: pngBase64, mimeType: 'image/png' } }] } }],
          usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 1290 },
        }))
        .mockResolvedValueOnce(Response.json({
          candidates: [{ content: { parts: [{ inlineData: { data: pngBase64, mimeType: 'image/png' } }] } }],
          usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 1290 },
        }))
        .mockResolvedValueOnce(Response.json({
          candidates: [{ content: { parts: [{ inlineData: { data: pngBase64, mimeType: 'image/png' } }] } }],
        })));

      const registry = new ImageProviderRegistry([new GeminiImageProvider()]);
      const provider = registry.get('gemini');
      await provider.generate({
        projectRoot: tmpRoot,
        assetId: 'a1',
        prompt: 'Neon alley',
        modelId: 'gemini-2.5-flash-image',
        count: 2,
      }, new AbortController().signal);
      await handle.flush();
      const imgWithUsage = lastSpan('image.call gemini');
      expect(imgWithUsage.attributes[ATTR.inputTokens]).toBe(50);
      expect(imgWithUsage.attributes[ATTR.outputTokens]).toBe(2580);

      await provider.generate({
        projectRoot: tmpRoot,
        assetId: 'a1',
        prompt: 'Neon alley',
        modelId: 'gemini-2.5-flash-image',
        count: 1,
      }, new AbortController().signal);
      await handle.flush();
      const imgNoUsage = lastSpan('image.call gemini');
      expect(imgNoUsage.attributes[ATTR.inputTokens]).toBeUndefined();
      expect(imgNoUsage.attributes[ATTR.outputTokens]).toBeUndefined();

      const pcmBase64 = Buffer.alloc(4800).toString('base64');
      const ttsFetch = vi.fn()
        .mockResolvedValueOnce(Response.json({
          candidates: [{ content: { parts: [{ inlineData: { data: pcmBase64, mimeType: 'audio/L16;rate=24000' } }] } }],
          usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 210 },
        }))
        .mockResolvedValueOnce(Response.json({
          candidates: [{ content: { parts: [{ inlineData: { data: pcmBase64, mimeType: 'audio/L16;rate=24000' } }] } }],
        }));
      const tts = new GeminiVoiceProvider({ apiKey: () => 'test-key', fetchFn: ttsFetch as unknown as typeof fetch });

      await withSpan('voice.call', 'voice', { [ATTR.provider]: 'gemini', [ATTR.model]: 'gemini-2.5-flash-preview-tts' }, () =>
        tts.synthesize({
          transcript: 'Hello',
          compiledDirection: '',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          language: 'en-US',
          mode: 'full',
          timeoutMs: 5000,
        }, new AbortController().signal),
      );
      await handle.flush();
      const voiceWithUsage = lastSpan('voice.call');
      expect(voiceWithUsage.attributes[ATTR.inputTokens]).toBe(18);
      expect(voiceWithUsage.attributes[ATTR.outputTokens]).toBe(210);

      await withSpan('voice.call', 'voice', { [ATTR.provider]: 'gemini', [ATTR.model]: 'gemini-2.5-flash-preview-tts' }, () =>
        tts.synthesize({
          transcript: 'Hello',
          compiledDirection: '',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          language: 'en-US',
          mode: 'full',
          timeoutMs: 5000,
        }, new AbortController().signal),
      );
      await handle.flush();
      const voiceNoUsage = lastSpan('voice.call');
      expect(voiceNoUsage.attributes[ATTR.inputTokens]).toBeUndefined();
      expect(voiceNoUsage.attributes[ATTR.outputTokens]).toBeUndefined();
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
