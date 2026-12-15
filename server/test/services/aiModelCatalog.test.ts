import { describe, expect, it, vi } from 'vitest';
import { getAiModelCatalog, resolveDefault, type AiModelCatalogSources, type AiModelOption } from '../../src/services/aiModelCatalog.js';
import type { FilmProject } from '../../src/services/projectService.js';

const mockProject = {
  id: 'proj_1',
  name: 'Test Film',
  projectRoot: '/tmp/test-film',
  targetDurationSec: 30,
  aspectRatio: '16:9',
  fps: 24,
  scenes: [],
  timelines: {},
  nodes: {},
  styleMarkdown: '',
  styleTokens: {},
} as unknown as FilmProject;

function makeSources(overrides: Partial<AiModelCatalogSources> = {}): AiModelCatalogSources {
  return {
    getPreferences: vi.fn().mockResolvedValue({ models: {}, defaults: {} }),
    listOllama: vi.fn().mockResolvedValue({ installed: ['qwen3:4b'], loaded: null }),
    hasCommand: vi.fn().mockResolvedValue(true),
    listImageProviders: vi.fn().mockResolvedValue([]),
    listProjectWorkflows: vi.fn().mockResolvedValue([]),
    listVoiceProviders: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('getAiModelCatalog', () => {
  it('composes Text models with ollama running, resolved tag, and preference access checks', async () => {
    const hash = 'a'.repeat(64);
    const sources = makeSources({
      getPreferences: vi.fn().mockResolvedValue({
        ollamaModel: 'qwen3:4b',
        models: {
          'engine:codex-cli': { enabled: false, allowed: ['Text'] },
          [`workflow:${hash}`]: { enabled: true, allowed: ['Image'] },
        },
        defaults: { Text: 'engine:claude-cli' },
      }),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Text', sources);
    expect(catalog.defaultId).toBe('engine:claude-cli');
    expect(catalog.models.find((m) => m.id === 'engine:claude-cli')).toMatchObject({
      label: 'Claude CLI',
      output: 'Text',
      location: 'local',
      available: true,
    });
    expect(catalog.models.find((m) => m.id === 'engine:codex-cli')).toMatchObject({
      available: false,
      reason: 'Disabled for text in AI Providers',
    });
    expect(catalog.models.find((m) => m.id === 'engine:ollama')).toMatchObject({
      label: 'Ollama (qwen3:4b)',
      available: true,
      modelName: 'qwen3:4b',
    });
  });

  it('marks Ollama unavailable when the resolved tag is not installed', async () => {
    const sources = makeSources({
      getPreferences: vi.fn().mockResolvedValue({
        ollamaModel: 'llama3.2:latest',
        models: {},
        defaults: {},
      }),
      listOllama: vi.fn().mockResolvedValue({ installed: ['qwen3:4b'], loaded: null }),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Text', sources);
    expect(catalog.models.find((m) => m.id === 'engine:ollama')).toMatchObject({
      label: 'Ollama (llama3.2:latest)',
      available: false,
      reason: 'Ollama model llama3.2:latest is not installed',
    });
  });

  it('marks Ollama unavailable with reason when Ollama is not running', async () => {
    const sources = makeSources({
      listOllama: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Text', sources);
    expect(catalog.models.find((m) => m.id === 'engine:ollama')).toMatchObject({
      available: false,
      reason: 'Ollama is not running',
    });
  });

  it('marks text CLIs unavailable when the executable is missing', async () => {
    const sources = makeSources({
      hasCommand: vi.fn().mockImplementation(async (cmd: string) => cmd !== 'claude'),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Text', sources);
    expect(catalog.models.find((m) => m.id === 'engine:claude-cli')).toMatchObject({
      available: false,
      reason: 'Claude CLI is not installed',
    });
    expect(catalog.models.find((m) => m.id === 'engine:codex-cli')).toMatchObject({
      available: true,
    });
  });

  it('composes Image models with acceptsReference from provider capabilities and workflow bindings', async () => {
    const wfHash = 'b'.repeat(64);
    const wfNoRefHash = 'd'.repeat(64);
    const sources = makeSources({
      getPreferences: vi.fn().mockResolvedValue({
        models: {},
        defaults: { Image: `workflow:${wfHash}` },
      }),
      listImageProviders: vi.fn().mockResolvedValue([
        {
          id: 'comfyui',
          label: 'ComfyUI',
          defaultModelId: 'default',
          models: [{ id: 'default', label: 'Configured Image Workflow' }],
          capabilities: { textToImage: true, imageToImage: true, multiReference: false, maxVariations: 4, aspectRatios: ['16:9'] },
          availability: { status: 'ready' },
        },
        {
          id: 'bonsai',
          label: 'Bonsai',
          defaultModelId: 'default',
          models: [{ id: 'default', label: 'Bonsai 4B' }],
          capabilities: { textToImage: true, imageToImage: false, multiReference: false, maxVariations: 1, aspectRatios: ['16:9'] },
          availability: { status: 'ready' },
        },
        {
          id: 'gemini',
          label: 'Gemini',
          defaultModelId: 'gemini-2.5-flash-image',
          models: [{ id: 'gemini-2.5-flash-image', label: 'Nano Banana' }],
          capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 4, aspectRatios: ['16:9'] },
          availability: { status: 'missing_credentials', reason: 'Set GEMINI_API_KEY' },
        },
        {
          id: 'external',
          label: 'External',
          defaultModelId: 'midjourney',
          models: [{ id: 'midjourney', label: 'Midjourney' }],
          capabilities: { textToImage: false, imageToImage: false, multiReference: false, maxVariations: 1, aspectRatios: ['16:9'] },
          availability: { status: 'ready' },
        },
      ]),
      listProjectWorkflows: vi.fn().mockResolvedValue([
        { id: wfHash, name: 'Flux Dev', kind: 'image', reference: { nodeId: '1', input: 'image' } } as any,
        { id: wfNoRefHash, name: 'Text2Img', kind: 'image' } as any,
        { id: 'c'.repeat(64), name: 'Wan Video', kind: 'video' } as any,
      ]),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Image', sources);
    expect(catalog.defaultId).toBe(`workflow:${wfHash}`);
    expect(catalog.models).toEqual([
      {
        id: `workflow:${wfHash}`,
        label: 'Flux Dev · ComfyUI',
        output: 'Image',
        location: 'local',
        available: true,
        acceptsReference: true,
      },
      {
        id: `workflow:${wfNoRefHash}`,
        label: 'Text2Img · ComfyUI',
        output: 'Image',
        location: 'local',
        available: true,
        acceptsReference: false,
      },
      {
        id: 'provider:bonsai/default',
        label: 'Bonsai 4B',
        output: 'Image',
        location: 'local',
        available: true,
        acceptsReference: false,
      },
      {
        id: 'provider:gemini/gemini-2.5-flash-image',
        label: 'Nano Banana',
        output: 'Image',
        location: 'hosted',
        available: false,
        acceptsReference: true,
        reason: 'Set GEMINI_API_KEY',
      },
    ]);
  });

  it('composes Video models from project workflows and enforces AI Providers access', async () => {
    const wfHash = 'c'.repeat(64);
    const sources = makeSources({
      getPreferences: vi.fn().mockResolvedValue({
        models: { [`workflow:${wfHash}`]: { enabled: true, allowed: ['Image'] } },
        defaults: { Video: `workflow:${wfHash}` },
      }),
      listImageProviders: vi.fn().mockResolvedValue([
        {
          id: 'comfyui',
          label: 'ComfyUI',
          defaultModelId: 'default',
          models: [],
          capabilities: { textToImage: true, imageToImage: true, multiReference: false, maxVariations: 4, aspectRatios: ['16:9'] },
          availability: { status: 'ready' },
        },
      ]),
      listProjectWorkflows: vi.fn().mockResolvedValue([
        { id: wfHash, name: 'Wan Video', kind: 'video' } as any,
      ]),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Video', sources);
    expect(catalog.defaultId).toBe(`workflow:${wfHash}`);
    expect(catalog.models).toEqual([
      {
        id: `workflow:${wfHash}`,
        label: 'Wan Video · ComfyUI',
        output: 'Video',
        location: 'local',
        available: false,
        reason: 'Disabled for video in AI Providers',
      },
    ]);
  });

  it('composes Voice models from voice providers', async () => {
    const sources = makeSources({
      listVoiceProviders: vi.fn().mockResolvedValue([
        {
          id: 'system',
          label: 'System TTS',
          defaultModelId: 'say',
          models: [{ id: 'say', label: 'macOS Say' }],
          capabilities: { streaming: false, emotionControl: false, cloning: false, multiSpeaker: false },
          availability: { status: 'ready' },
        },
        {
          id: 'elevenlabs',
          label: 'ElevenLabs',
          defaultModelId: 'eleven_multilingual_v2',
          models: [{ id: 'eleven_multilingual_v2', label: 'Multilingual v2' }],
          capabilities: { streaming: true, emotionControl: true, cloning: true, multiSpeaker: false },
          availability: { status: 'missing_credentials', reason: 'Add ELEVENLABS_API_KEY' },
        },
      ]),
    });

    const catalog = await getAiModelCatalog(mockProject, 'Voice', sources);
    expect(catalog.models).toEqual([
      {
        id: 'voice:system/say',
        label: 'macOS Say · System TTS',
        output: 'Voice',
        location: 'local',
        available: true,
      },
      {
        id: 'voice:elevenlabs/eleven_multilingual_v2',
        label: 'Multilingual v2 · ElevenLabs',
        output: 'Voice',
        location: 'hosted',
        available: false,
        reason: 'Add ELEVENLABS_API_KEY',
      },
    ]);
  });
});

describe('resolveDefault', () => {
  const option = (id: string, available: boolean): AiModelOption => ({ id, label: id, output: 'Text', location: 'local', available });
  it('prefers the configured default, else the first available model', () => {
    const models = [option('a', false), option('b', true), option('c', true)];
    expect(resolveDefault(models, 'c')).toBe('c');
    expect(resolveDefault(models)).toBe('b');
    expect(resolveDefault([option('a', false)])).toBeUndefined();
  });
});
