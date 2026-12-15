import Fastify from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { context } from '@opentelemetry/api';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { initTracing } from '../../src/observability/otel.js';
import { registerTracing } from '../../src/observability/fastifyTracing.js';
import { RemoteTraceExporter, toRemoteAttributes, toRemoteEvents } from '../../src/observability/remoteExporter.js';
import { ATTR, isPayloadAttr, PAYLOAD_PREFIX, recordError, recordEvent, recordOutput, recordPrompt, setAttrs, withScope, withSpan } from '../../src/observability/trace.js';
import { executeProcess } from '../../src/runners/base.js';
import { skillPromptSynthesizer } from '../../src/skills/prompt/skillPromptSynthesizer.js';
import { registerStoryboardRoutes } from '../../src/routes/storyboardRoutes.js';
import { ImagePipelineError } from '../../src/services/imageMediaPipeline.js';
import { ImageProviderRegistry } from '../../src/services/imageProviders.js';
import { ProjectService } from '../../src/services/projectService.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const memory = new InMemorySpanExporter();
let handle: ReturnType<typeof initTracing>;

beforeAll(() => {
  handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'off' } as NodeJS.ProcessEnv });
});
afterAll(async () => {
  await handle.shutdown();
});
beforeEach(() => memory.reset());

function exportWith(mode: 'full' | 'hashes', spans: ReadableSpan[]): ReadableSpan[] {
  const exported: ReadableSpan[] = [];
  const sink = {
    export(batch: ReadableSpan[], cb: (result: { code: number }) => void) {
      exported.push(...batch);
      cb({ code: 0 });
    },
    shutdown: () => Promise.resolve(),
  };
  new RemoteTraceExporter(sink, mode).export(spans, () => undefined);
  return exported;
}

describe('payload policy (hashes mode)', () => {
  it('identifies both registered and studio.payload.* attributes without updating a list', () => {
    expect(isPayloadAttr(ATTR.prompt)).toBe(true);
    expect(isPayloadAttr(ATTR.contextSources)).toBe(true);
    expect(isPayloadAttr('process.command_args')).toBe(true);
    expect(isPayloadAttr(ATTR.voiceText)).toBe(true);
    expect(isPayloadAttr(ATTR.voiceDirection)).toBe(true);
    expect(isPayloadAttr(ATTR.reason)).toBe(true);
    expect(isPayloadAttr(`${PAYLOAD_PREFIX}rating.note`)).toBe(true);
    expect(isPayloadAttr(ATTR.provider)).toBe(false);
    expect(isPayloadAttr(ATTR.inputTokens)).toBe(false);
  });

  it('exports no raw text from span attributes or span events in hashes mode', async () => {
    const secretPrompt = 'SECRET_STORY_PROMPT: Mara steps into the rain.';
    const secretVoice = 'SECRET_VOICE_LINE: Keep the lantern lit.';
    const secretDirection = 'SECRET_DIRECTION: Whispered urgently';
    const secretRawResponse = 'SECRET_RAW_MODEL_RESPONSE';
    const secretNote = 'SECRET_RATING_NOTE: Framing felt cramped';
    const secretErr = 'SECRET_ERR_DETAIL: stack leaked';

    await context.with(withScope({ projectId: 'proj_1', projectRoot: '/tmp/secret-path' }), async () => {
      await withSpan('voice.call', 'voice', {
        [ATTR.provider]: 'gemini',
        [ATTR.model]: 'gemini-2.5-flash-preview-tts',
        [ATTR.voiceId]: 'Kore',
        [ATTR.voiceText]: secretVoice,
        [ATTR.voiceDirection]: secretDirection,
        [ATTR.prompt]: secretPrompt,
        [`${PAYLOAD_PREFIX}rating.note`]: secretNote,
        [ATTR.inputTokens]: 42,
        [ATTR.outputTokens]: 17,
      }, async (span) => {
        recordPrompt({ prompt: secretPrompt, negative: 'SECRET_NEGATIVE' }, span);
        recordOutput({ secretField: 'SECRET_OUTPUT_TEXT' }, span);
        recordEvent('llm.raw_response', { [ATTR.rawResponse]: secretRawResponse }, span);
        recordEvent('motion.console', { type: 'error', [`${PAYLOAD_PREFIX}text`]: 'SECRET_CONSOLE_LINE' }, span);
        recordError(new Error(secretErr), span);
      });
    });

    await handle.flush();
    const spans = memory.getFinishedSpans();
    expect(spans).toHaveLength(1);

    const hashedSpans = exportWith('hashes', spans);
    const serialized = JSON.stringify(hashedSpans);
    for (const secret of [secretPrompt, secretVoice, secretDirection, secretRawResponse, secretNote, secretErr, 'SECRET_NEGATIVE', 'SECRET_OUTPUT_TEXT', 'SECRET_CONSOLE_LINE']) {
      expect(serialized).not.toContain(secret);
    }

    const exported = hashedSpans[0]!;
    expect(exported.attributes['langfuse.observation.type']).toBe('generation');
    expect(exported.attributes['langfuse.observation.input']).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(exported.attributes['langfuse.observation.output']).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(exported.attributes[ATTR.voiceText]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(exported.attributes[ATTR.voiceDirection]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(exported.attributes[`${PAYLOAD_PREFIX}rating.note`]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(exported.attributes[ATTR.provider]).toBe('gemini');
    expect(exported.attributes[ATTR.voiceId]).toBe('Kore');
    expect(exported.attributes[ATTR.inputTokens]).toBe(42);
    expect(exported.attributes[ATTR.outputTokens]).toBe(17);

    const rawEvt = exported.events.find(e => e.name === 'llm.raw_response')!;
    expect(rawEvt.attributes![ATTR.rawResponse]).toMatch(/^sha256:[0-9a-f]{64}$/);
    const consoleEvt = exported.events.find(e => e.name === 'motion.console')!;
    expect(consoleEvt.attributes!.type).toBe('error');
    expect(consoleEvt.attributes![`${PAYLOAD_PREFIX}text`]).toMatch(/^sha256:[0-9a-f]{64}$/);
    const excEvt = exported.events.find(e => e.name === 'exception')!;
    expect(excEvt.attributes!['exception.message']).toMatch(/^sha256:[0-9a-f]{64}$/);

    const fullAttrs = toRemoteAttributes(spans[0]!, 'full');
    const fullEvents = toRemoteEvents(spans[0]!.events, 'full');
    expect(fullAttrs[ATTR.voiceText]).toBe(secretVoice);
    expect(fullEvents.find(e => e.name === 'llm.raw_response')!.attributes![ATTR.rawResponse]).toBe(secretRawResponse);

    await withSpan('custom', 'step', {}, async (span) => {
      setAttrs({ [ATTR.nodeId]: 'node_1', [`${PAYLOAD_PREFIX}custom`]: 'SECRET_CUSTOM' }, span);
    });
    await handle.flush();
    const customHashed = exportWith('hashes', memory.getFinishedSpans().slice(-1))[0]!;
    expect(customHashed.attributes[ATTR.nodeId]).toBe('node_1');
    expect(customHashed.attributes[`${PAYLOAD_PREFIX}custom`]).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('hashes process.command_args from real executeProcess instrumentation in hashes mode', async () => {
    const sentinelArg = 'SECRET_CLI_PROMPT_ARGUMENT_VALUE';
    const result = await executeProcess('node', ['-e', 'console.log("ok")', sentinelArg]);
    expect(result.exitCode).toBe(0);
    await handle.flush();

    const spans = memory.getFinishedSpans();
    const procSpan = spans.find(s => s.name === 'process.exec')!;
    expect(String(procSpan.attributes['process.command_args'])).toContain(sentinelArg);

    const hashed = exportWith('hashes', [procSpan]);
    expect(JSON.stringify(hashed)).not.toContain(sentinelArg);
    expect(hashed[0]!.attributes['process.command']).toBe('node');
    expect(hashed[0]!.attributes['process.command_args']).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('hashes creative-plan studio.context.sources and image.fallback error bodies from production emitters', async () => {
    const sentinelMood = 'SENTINEL_CREATIVE_PLAN_MOOD_VALUE';
    const sentinelLook = 'SENTINEL_CREATIVE_PLAN_LOOK_VALUE';
    await skillPromptSynthesizer.execute(
      {
        targetPlatform: 'runway',
        shotConcept: 'SENTINEL_SHOT_CONCEPT',
        mood: sentinelMood,
        look: sentinelLook,
      },
      { projectRoot: '/tmp', modelEngine: 'antigravity-cli', styleGuideMd: '', styleTokensJson: {} } as any,
    );
    await handle.flush();

    const synthSpan = memory.getFinishedSpans().find(s => s.name === 'prompt.assemble platform-prompt')!;
    expect(String(synthSpan.attributes[ATTR.contextSources])).toContain(sentinelMood);
    const hashedSynth = exportWith('hashes', [synthSpan]);
    const synthJson = JSON.stringify(hashedSynth);
    expect(synthJson).not.toContain(sentinelMood);
    expect(synthJson).not.toContain(sentinelLook);
    expect(hashedSynth[0]!.attributes[ATTR.contextSources]).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Storyboard image.fallback emitter with 429 error body sentinel
    memory.reset();
    const sentinel429 = 'SENTINEL_GEMINI_429_RESPONSE_BODY';
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-fallback-policy-'));
    const app = Fastify();
    try {
      const project = await ProjectService.initProject(root, 'Fallback Policy', { initGit: false, basePresetId: 'naturalist_doc' });
      const sb = Object.values(project.nodes).find(n => n.stage === 'storyboard')!;
      sb.storyboardPanels = [{ ...sb.storyboardPanels![0], id: 'p1', beat: 'Rain falls.', shotSize: 'MCU', lens: '50mm', movement: 'Static', notes: '', duration: 3 }];
      await ProjectService.saveProject(project);

      const failingGemini = {
        id: 'gemini', modelPolicy: 'catalog', label: 'Gemini', defaultModelId: 'g-1', models: [{ id: 'g-1', label: 'G1' }],
        capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 1, aspectRatios: ['16:9'] },
        availability: async () => ({ status: 'ready' as const }),
        generate: async () => {
          throw new ImagePipelineError('PROVIDER_ERROR', `Gemini image request failed (429): ${sentinel429}`, 502, true);
        },
      };
      const workingChatGpt = {
        id: 'chatgpt', modelPolicy: 'catalog', label: 'ChatGPT', defaultModelId: 'c-1', models: [{ id: 'c-1', label: 'C1' }],
        capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 1, aspectRatios: ['16:9'] },
        availability: async () => ({ status: 'ready' as const }),
        generate: async () => ({ images: [{ bytes: Buffer.from(PNG_1X1, 'base64'), mimeType: 'image/png' }], providerId: 'chatgpt', modelId: 'c-1' }),
      };

      registerTracing(app, { resolveProjectRoot: async () => root });
      registerStoryboardRoutes(app, {
        imageRegistry: new ImageProviderRegistry([failingGemini as any, workingChatGpt as any]),
        resolveProjectRoot: async () => ({ projectRoot: root, project: await ProjectService.loadProject(root, { trackOpened: false }) }),
      });
      await app.ready();

      const start = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/nodes/${sb.id}/storyboard-panels/p1/frames`,
        payload: { providerId: 'gemini', style: 'storyboard_sketch' },
      });
      expect(start.statusCode).toBe(202);
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const job = (await app.inject({ method: 'GET', url: `/api/projects/${project.id}/nodes/${sb.id}/storyboard-jobs/${start.json().job.id}` })).json().job;
        if (job.status === 'complete' || job.status === 'failed') {
          expect(job.status).toBe('complete');
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      await handle.flush();

      const rawSpans = memory.getFinishedSpans();
      expect(rawSpans.flatMap(s => s.events).some(e => e.name === 'image.fallback')).toBe(true);
      const hashedFallback = exportWith('hashes', rawSpans);
      expect(JSON.stringify(hashedFallback)).not.toContain(sentinel429);
      const fallbackEvt = hashedFallback.flatMap(s => s.events).find(e => e.name === 'image.fallback')!;
      expect(fallbackEvt.attributes!.from).toBe('gemini');
      expect(fallbackEvt.attributes!.to).toBe('chatgpt');
      expect(fallbackEvt.attributes![ATTR.reason]).toMatch(/^sha256:[0-9a-f]{64}$/);
    } finally {
      await app.close();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
