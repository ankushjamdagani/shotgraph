import { describe, expect, it } from 'vitest';
import {
  parseImageModelId,
  parseVideoWorkflowId,
  resolveAiActionState,
  textModelEngine,
} from './useAiAction';

describe('useAiAction id helpers', () => {
  it('parses text model ids', () => {
    expect(textModelEngine('engine:claude-cli')).toBe('claude-cli');
    expect(textModelEngine('engine:ollama')).toBe('ollama');
    expect(textModelEngine('workflow:abc')).toBeUndefined();
    expect(textModelEngine(undefined)).toBeUndefined();
  });

  it('parses image model ids for workflows and providers', () => {
    expect(parseImageModelId('workflow:abc123')).toEqual({
      providerId: 'comfyui',
      workflowId: 'abc123',
    });
    expect(parseImageModelId('provider:gemini/gemini-2.5-flash-image')).toEqual({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-image',
    });
    expect(parseImageModelId('engine:ollama')).toBeUndefined();
  });

  it('parses video workflow ids', () => {
    expect(parseVideoWorkflowId('workflow:vid123')).toBe('vid123');
    expect(parseVideoWorkflowId('provider:gemini/foo')).toBeUndefined();
  });
});

describe('resolveAiActionState', () => {
  const catalog = {
    defaultId: 'provider:bonsai/default',
    models: [
      {
        id: 'provider:bonsai/default',
        label: 'Bonsai',
        output: 'Image' as const,
        location: 'local' as const,
        available: true,
        acceptsReference: false,
      },
      {
        id: 'provider:gemini/gemini-2.5-flash-image',
        label: 'Nano Banana',
        output: 'Image' as const,
        location: 'hosted' as const,
        available: true,
        acceptsReference: true,
      },
    ],
  };

  it('reports loading and not ready before catalog arrives', () => {
    expect(resolveAiActionState({ failed: false, choosing: false })).toMatchObject({
      loading: true,
      ready: false,
      unavailableReason: 'Loading models…',
    });
  });

  it('reports catalog error and not ready when failed', () => {
    expect(resolveAiActionState({ failed: true, choosing: false })).toMatchObject({
      loading: false,
      ready: false,
      unavailableReason: "Couldn't load models — refocus the window to retry",
    });
  });

  it('marks ready false while choosing is pending', () => {
    expect(resolveAiActionState({ catalog, failed: false, choosing: true })).toMatchObject({
      ready: false,
      choosing: true,
      unavailableReason: undefined,
    });
  });

  it('disables models without acceptsReference when requireReference is true', () => {
    const state = resolveAiActionState({
      catalog,
      failed: false,
      choosing: false,
      requireReference: true,
    });
    expect(state.ready).toBe(false);
    expect(state.unavailableReason).toBe("Can't take a reference image — choose a model");
    expect(state.options[0]).toMatchObject({
      available: false,
      reason: "Can't take a reference image",
    });
    expect(state.options[1]).toMatchObject({
      available: true,
    });
  });
});
