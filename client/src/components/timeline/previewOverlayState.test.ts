import { describe, expect, it } from 'vitest';
import { resolvePreviewOverlayState } from './TimelinePreviewSurface';

describe('TimelinePreviewSurface overlay states', () => {
  it('shows idle Prepare preview state when no url and not preparing', () => {
    const state = resolvePreviewOverlayState({ url: undefined, ready: false, preparing: false, canRetry: true });
    expect(state.kind).toBe('idle');
    if (state.kind === 'idle') {
      expect(state.message).toContain('prepare the timeline preview');
      expect(state.canRetry).toBe(true);
    }
  });

  it('shows preparing state while preparing or waiting for handshake', () => {
    expect(resolvePreviewOverlayState({ url: undefined, ready: false, preparing: true }).kind).toBe('preparing');
    expect(resolvePreviewOverlayState({ url: 'http://127.0.0.1:4000/', ready: false, preparing: false }).kind).toBe('preparing');
  });

  it('shows error state with retry when auto-prepare or iframe fails', () => {
    const state = resolvePreviewOverlayState({
      url: undefined,
      ready: false,
      error: 'Source video missing',
      canRetry: true,
    });
    expect(state).toEqual({ kind: 'error', message: 'Source video missing', canRetry: true });
  });

  it('shows timeout state with retry when handshake does not arrive within 15s', () => {
    const state = resolvePreviewOverlayState({
      url: 'http://127.0.0.1:4000/',
      ready: false,
      timedOut: true,
      canRetry: true,
    });
    expect(state.kind).toBe('timeout');
    if (state.kind === 'timeout') {
      expect(state.message).toContain('15s');
      expect(state.canRetry).toBe(true);
    }
  });

  it('hides overlay once ready handshake completes', () => {
    const state = resolvePreviewOverlayState({
      url: 'http://127.0.0.1:4000/',
      ready: true,
      preparing: false,
      timedOut: false,
    });
    expect(state).toEqual({ kind: 'ready' });
  });
});
