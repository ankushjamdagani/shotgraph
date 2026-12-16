import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Breadcrumb, ErrorEvent } from '@sentry/react';

const sentryMocks = vi.hoisted(() => {
  const tags: Record<string, unknown> = {};
  const contexts: Record<string, unknown> = {};
  const scope = {
    setTag: vi.fn((key: string, value: unknown) => {
      tags[key] = value;
    }),
    setContext: vi.fn((key: string, value: unknown) => {
      contexts[key] = value;
    }),
  };
  let eventProcessor: ((event: ErrorEvent) => ErrorEvent | null) | undefined;
  const init = vi.fn();
  const makeFetchTransport = vi.fn();
  const offlineTransport = vi.fn();
  const makeBrowserOfflineTransport = vi.fn(() => offlineTransport);
  const captureException = vi.fn();
  const addEventProcessor = vi.fn((fn: (event: ErrorEvent) => ErrorEvent | null) => {
    eventProcessor = fn;
  });
  const withScope = vi.fn((cb: (s: typeof scope) => void) => cb(scope));
  return {
    tags,
    contexts,
    scope,
    getEventProcessor: () => eventProcessor,
    reset() {
      for (const key of Object.keys(tags)) delete tags[key];
      for (const key of Object.keys(contexts)) delete contexts[key];
      eventProcessor = undefined;
      scope.setTag.mockClear();
      scope.setContext.mockClear();
      init.mockClear();
      makeBrowserOfflineTransport.mockClear();
      offlineTransport.mockClear();
      captureException.mockClear();
      addEventProcessor.mockClear();
      withScope.mockClear();
    },
    init,
    makeFetchTransport,
    offlineTransport,
    makeBrowserOfflineTransport,
    captureException,
    addEventProcessor,
    withScope,
  };
});

vi.mock('@sentry/react', () => ({
  makeFetchTransport: sentryMocks.makeFetchTransport,
  makeBrowserOfflineTransport: sentryMocks.makeBrowserOfflineTransport,
  init: sentryMocks.init,
  captureException: sentryMocks.captureException,
  addEventProcessor: sentryMocks.addEventProcessor,
  withScope: sentryMocks.withScope,
}));

vi.mock('./services/toastService', () => ({
  toast: { error: vi.fn() },
}));

describe('client monitoring', () => {
  beforeEach(() => {
    sentryMocks.reset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  describe('scrubBreadcrumb', () => {
    it('drops console breadcrumb data/arguments and truncates message to 200 chars', async () => {
      const { scrubBreadcrumb } = await import('./monitoring');
      const longMsg = 'prompt secret '.repeat(30);
      const crumb = {
        category: 'console',
        message: longMsg,
        data: { arguments: ['full prompt text'], logger: 'console' },
        arguments: ['extra args'],
      } as Breadcrumb & { arguments?: unknown };

      const scrubbed = scrubBreadcrumb(crumb) as Breadcrumb & { arguments?: unknown };
      expect(scrubbed).not.toBeNull();
      expect(scrubbed.data).toBeUndefined();
      expect(scrubbed.arguments).toBeUndefined();
      expect(scrubbed.message).toHaveLength(200);
      expect(scrubbed.message).toBe(longMsg.slice(0, 200));
    });

    it('drops fetch/xhr bodies, strips URL query/fragment, and truncates data strings recursively', async () => {
      const { scrubBreadcrumb } = await import('./monitoring');
      const longValue = 'x'.repeat(260);
      const crumb: Breadcrumb = {
        category: 'fetch',
        data: {
          method: 'POST',
          url: 'http://localhost:3000/api/projects/p1/nodes?token=secret#hash',
          'url.query': '?token=secret',
          'url.fragment': '#hash',
          body: '{"prompt":"sensitive"}',
          requestBody: 'secret request',
          responseBody: 'secret response',
          request_body: 'secret req',
          response_body: 'secret res',
          data: { nested: 'secret' },
          status_code: 500,
          nested: {
            deep: [longValue, 42],
          },
        },
      };

      const scrubbed = scrubBreadcrumb(crumb);
      expect(scrubbed?.data).toEqual({
        method: 'POST',
        url: 'http://localhost:3000/api/projects/p1/nodes',
        status_code: 500,
        nested: {
          deep: ['x'.repeat(200), 42],
        },
      });
    });
  });

  describe('scrubEvent', () => {
    it('strips request bodies/cookies/headers/query strings, truncates extra and contexts, keeps studio ids and stack abs_path', async () => {
      const { scrubEvent } = await import('./monitoring');
      const longText = 'y'.repeat(300);
      const longId = 'proj_' + 'z'.repeat(240);
      const event: ErrorEvent = {
        type: undefined,
        message: longText,
        request: {
          url: 'http://localhost:3000/api/skills/execute?projectId=p1&secret=1#frag',
          method: 'POST',
          data: '{"prompt":"secret story"}',
          cookies: { session: 'abc' },
          headers: { authorization: 'Bearer 123', 'x-studio-token': 'tok' },
          query_string: 'projectId=p1&secret=1',
        },
        extra: {
          promptText: longText,
          nested: { items: [longText] },
        },
        contexts: {
          studio: {
            traceId: 'a'.repeat(32),
            projectId: longId,
            note: longText,
          },
          react: {
            componentStack: longText,
          },
        },
        exception: {
          values: [
            {
              type: 'Error',
              value: longText,
              stacktrace: {
                frames: [{ filename: 'App.tsx', abs_path: 'http://localhost:3000/src/App.tsx?t=123' }],
              },
            },
          ],
        },
        breadcrumbs: [
          {
            category: 'console',
            message: longText,
            data: { arguments: ['secret'] },
          },
        ],
      };

      const scrubbed = scrubEvent(event);
      expect(scrubbed?.message).toBe('y'.repeat(200));
      expect(scrubbed?.request).toEqual({
        url: 'http://localhost:3000/api/skills/execute',
        method: 'POST',
      });
      expect(scrubbed?.extra).toEqual({
        promptText: 'y'.repeat(200),
        nested: { items: ['y'.repeat(200)] },
      });
      expect(scrubbed?.contexts).toEqual({
        studio: {
          traceId: 'a'.repeat(32),
          projectId: longId,
          note: 'y'.repeat(200),
        },
        react: {
          componentStack: 'y'.repeat(200),
        },
      });
      expect(scrubbed?.exception?.values?.[0].value).toBe('y'.repeat(200));
      expect(scrubbed?.exception?.values?.[0].stacktrace?.frames?.[0].abs_path).toBe(
        'http://localhost:3000/src/App.tsx?t=123',
      );
      expect(scrubbed?.breadcrumbs?.[0]).toEqual({
        category: 'console',
        message: 'y'.repeat(200),
      });
    });
  });

  describe('initMonitoring', () => {
    it('is a no-op when VITE_GLITCHTIP_DSN is unset or empty', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', '');
      const { initMonitoring, captureApiFailure } = await import('./monitoring');
      initMonitoring();
      expect(sentryMocks.init).not.toHaveBeenCalled();

      captureApiFailure(new Error('network down'), { url: '/api/projects', method: 'GET' });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();
    });

    it('configures Sentry with tracing/PII/replay disabled and attaches trace_id and project_id in global processor', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      vi.stubGlobal('window', { location: { search: '?projectId=proj_abc' } });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ id: 'proj_abc', nodes: {} }), {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'x-trace-id': '0123456789abcdef0123456789abcdef',
            },
          }),
        ),
      );

      const { initMonitoring } = await import('./monitoring');
      const { apiFetch } = await import('./services/api');
      await apiFetch('/api/projects/proj_abc');

      initMonitoring();
      expect(sentryMocks.init).toHaveBeenCalledTimes(1);
      expect(sentryMocks.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: 'http://key@127.0.0.1:3400/1',
          dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
          },
          tracesSampleRate: 0,
          tracePropagationTargets: [],
        }),
      );
      expect(sentryMocks.init.mock.calls[0]?.[0]?.normalizeDepth).toBeUndefined();
      // Failed sends are queued in IndexedDB and resent, so events survive GlitchTip being down.
      sentryMocks.init.mock.calls[0]?.[0]?.transport({ url: 'http://127.0.0.1:3400/api/1/envelope/' });
      expect(sentryMocks.makeBrowserOfflineTransport).toHaveBeenCalledWith(sentryMocks.makeFetchTransport);
      expect(sentryMocks.offlineTransport).toHaveBeenCalledWith({ url: 'http://127.0.0.1:3400/api/1/envelope/', flushAtStartup: true, maxQueueSize: 100 });
      expect(sentryMocks.init.mock.calls[0]?.[0]?.normalizeMaxBreadth).toBeUndefined();

      const processor = sentryMocks.getEventProcessor();
      expect(processor).toBeTypeOf('function');
      const processed = processor!({ type: undefined });
      expect(processed?.tags).toEqual({
        'studio.last_trace_id': '0123456789abcdef0123456789abcdef',
        'studio.project_id': 'proj_abc',
      });
      expect(processed?.tags?.['studio.trace_id']).toBeUndefined();

      const explicitTraceId = 'ffffffffffffffffffffffffffffffff';
      const explicitProcessed = processor!({
        type: undefined,
        tags: { 'studio.trace_id': explicitTraceId },
      });
      expect(explicitProcessed?.tags).toEqual({
        'studio.trace_id': explicitTraceId,
        'studio.project_id': 'proj_abc',
      });
    });
  });

  describe('capture filter and apiFetch / postSse integration', () => {
    it('captures 5xx with JSON, network TypeError, and SSE error; skips 4xx, 409, AbortError, and 502/503/504 without JSON', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      const { initMonitoring, captureApiFailure } = await import('./monitoring');
      const { ApiError } = await import('./services/api');
      initMonitoring();

      // 4xx -> no
      captureApiFailure(new ApiError('Bad input', 400, undefined, 't1', true), { url: '/api/x', method: 'POST' });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      // 409 -> no
      captureApiFailure(new ApiError('Conflict', 409, undefined, 't2', true), { url: '/api/x', method: 'PATCH' });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      // AbortError -> no
      captureApiFailure(new DOMException('Aborted', 'AbortError'), { url: '/api/x', method: 'GET' });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      // 502/503/504 without JSON body -> no
      for (const status of [502, 503, 504]) {
        captureApiFailure(new ApiError(`Proxy ${status}`, status, undefined, undefined, false), {
          url: '/api/x',
          method: 'GET',
        });
      }
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      // 500 with traceId -> yes
      const traceId = 'abcdef0123456789abcdef0123456789';
      captureApiFailure(new ApiError('Boom', 500, undefined, traceId, true), {
        url: '/api/projects/p1/nodes?foo=bar',
        method: 'patch',
        action: 'node.save',
        projectId: 'p1',
      });
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentryMocks.tags).toEqual({
        'http.method': 'PATCH',
        url: '/api/projects/p1/nodes',
        status: '500',
        'studio.action': 'node.save',
        'studio.project_id': 'p1',
        'studio.trace_id': traceId,
      });
      expect(sentryMocks.contexts).toEqual({
        studio: {
          traceId,
          traceUrl: `/api/traces/${traceId}/open?projectId=p1`,
        },
      });

      // Network TypeError -> yes
      sentryMocks.captureException.mockClear();
      captureApiFailure(new TypeError('Failed to fetch'), { url: '/api/projects/p1', method: 'GET' });
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
    });

    it('captures 500 from apiFetch and skips 502 without JSON body from apiFetch', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      const traceId = '11223344556677889900aabbccddeeff';
      let mode: '502-html' | '500-json' | '409-json' | 'network' = '502-html';

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url === '/api/session') {
            return new Response(JSON.stringify({ token: 'tok' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (mode === '502-html') {
            return new Response('Bad Gateway', { status: 502, headers: { 'content-type': 'text/html' } });
          }
          if (mode === '409-json') {
            return new Response(JSON.stringify({ error: 'Conflict' }), {
              status: 409,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (mode === 'network') {
            throw new TypeError('Network failure');
          }
          return new Response(JSON.stringify({ error: 'Server failed', traceId }), {
            status: 500,
            headers: { 'content-type': 'application/json', 'x-trace-id': traceId },
          });
        }),
      );

      const { initMonitoring } = await import('./monitoring');
      const { apiFetch } = await import('./services/api');
      initMonitoring();

      mode = '502-html';
      await expect(apiFetch('/api/projects/p1', { method: 'PATCH', errorToast: false })).rejects.toMatchObject({
        status: 502,
      });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      mode = '409-json';
      await expect(apiFetch('/api/projects/p-conflict', { method: 'PATCH', errorToast: false })).rejects.toMatchObject({
        status: 409,
      });
      expect(sentryMocks.captureException).not.toHaveBeenCalled();

      mode = '500-json';
      await expect(
        apiFetch('/api/projects/p-500/nodes?quiet=1', { method: 'POST', action: 'node.create', errorToast: false }),
      ).rejects.toMatchObject({ status: 500, traceId });
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentryMocks.tags['studio.trace_id']).toBe(traceId);
      expect(sentryMocks.tags.url).toBe('/api/projects/p-500/nodes');

      mode = 'network';
      await expect(apiFetch('/api/projects/p1', { method: 'GET', errorToast: false })).rejects.toThrow(TypeError);
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(2);
    });

    it('captures SSE error frame from postSse with traceId', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      const traceId = 'ffeeddccbbaa00998877665544332211';
      const sseBody = new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              `event: error\ndata: ${JSON.stringify({ error: 'Skill failed', diagnostics: { traceId } })}\n\n`,
            ),
          );
          controller.close();
        },
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url === '/api/session') {
            return new Response(JSON.stringify({ token: 'tok' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response(sseBody, {
            status: 200,
            headers: { 'content-type': 'text/event-stream', 'x-trace-id': traceId },
          });
        }),
      );

      const { initMonitoring } = await import('./monitoring');
      const { postSse } = await import('./services/api');
      initMonitoring();

      await expect(postSse('/api/skills/execute', { skillId: 'skill-idea-sharpen', projectId: 'p1' })).rejects.toMatchObject({
        status: 502,
        traceId,
      });
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentryMocks.tags['studio.trace_id']).toBe(traceId);
      expect(sentryMocks.tags['studio.action']).toBe('skill.skill-idea-sharpen');
    });

    it('captures initial fetch and mid-stream network TypeErrors from postSse exactly once', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      let mode: 'initial-network' | 'mid-stream-network' = 'initial-network';

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url === '/api/session') {
            return new Response(JSON.stringify({ token: 'tok' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (mode === 'initial-network') {
            throw new TypeError('Stream connection failed');
          }
          const stream = new ReadableStream({
            pull() {
              return Promise.reject(new TypeError('Stream dropped mid-read'));
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          });
        }),
      );

      const { initMonitoring } = await import('./monitoring');
      const { postSse } = await import('./services/api');
      initMonitoring();

      mode = 'initial-network';
      await expect(
        postSse('/api/skills/execute', { skillId: 'skill-idea-sharpen', projectId: 'p1' }),
      ).rejects.toThrow(TypeError);
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentryMocks.tags['http.method']).toBe('POST');
      expect(sentryMocks.tags['studio.action']).toBe('skill.skill-idea-sharpen');

      sentryMocks.captureException.mockClear();
      mode = 'mid-stream-network';
      await expect(
        postSse('/api/skills/execute', { skillId: 'skill-idea-sharpen', projectId: 'p1' }),
      ).rejects.toThrow(TypeError);
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentryMocks.tags['http.method']).toBe('POST');
      expect(sentryMocks.tags['studio.action']).toBe('skill.skill-idea-sharpen');
    });
  });

  describe('VITE_GLITCHTIP_FULL_PAYLOADS=true', () => {
    it('skips truncation and keeps breadcrumb bodies/arguments/queries while masking secret keys and stripping cookies/headers', async () => {
      const { scrubBreadcrumb, scrubEvent, setFullPayloadsForTest } = await import('./monitoring');
      setFullPayloadsForTest(true);

      const longText = 'prompt detail '.repeat(30);
      const consoleCrumb = {
        category: 'console',
        message: longText,
        data: { arguments: [{ apiKey: 'sk-secret-123', prompt: longText }], logger: 'console' },
        arguments: [{ token: 'tok-abc', note: longText }],
      } as Breadcrumb & { arguments?: unknown };

      const scrubbedConsole = scrubBreadcrumb(consoleCrumb) as Breadcrumb & { arguments?: unknown };
      expect(scrubbedConsole.message).toBe(longText);
      expect(scrubbedConsole.data).toEqual({
        arguments: [{ apiKey: '[REDACTED]', prompt: longText }],
        logger: 'console',
      });
      expect(scrubbedConsole.arguments).toEqual([{ token: '[REDACTED]', note: longText }]);

      const fetchCrumb: Breadcrumb = {
        category: 'fetch',
        data: {
          method: 'POST',
          url: 'http://localhost:3000/api/projects/p1/nodes?foo=bar#frag',
          'url.query': '?foo=bar',
          'url.fragment': '#frag',
          cookies: { session: 'abc' },
          headers: { 'x-studio-token': 'tok-123' },
          body: JSON.stringify({ apiKey: 'sk-secret', prompt: longText }),
          responseBody: { sessionToken: 'tok-999', styleTokens: { color: '#fff' }, output: longText },
        },
      };

      const scrubbedFetch = scrubBreadcrumb(fetchCrumb);
      expect(scrubbedFetch?.data).toEqual({
        method: 'POST',
        url: 'http://localhost:3000/api/projects/p1/nodes?foo=bar#frag',
        'url.query': '?foo=bar',
        'url.fragment': '#frag',
        body: JSON.stringify({ apiKey: '[REDACTED]', prompt: longText }),
        responseBody: { sessionToken: '[REDACTED]', styleTokens: { color: '#fff' }, output: longText },
      });

      const event: ErrorEvent = {
        type: undefined,
        message: longText,
        request: {
          url: 'http://localhost:3000/api/skills/execute?projectId=p1&mode=full#sec',
          method: 'POST',
          data: JSON.stringify({ password: 'pw', prompt: longText }),
          cookies: { session: 'cookie-val' },
          headers: { authorization: 'Bearer 123', 'x-studio-token': 'tok' },
          query_string: 'projectId=p1&mode=full',
        },
        extra: {
          promptText: longText,
          nested: { private_key: 'priv-123', maxTokens: 500 },
        },
        contexts: {
          studio: {
            traceId: 'a'.repeat(32),
            note: longText,
            secret: 'hidden',
          },
        },
        exception: {
          values: [{ type: 'Error', value: longText }],
        },
        breadcrumbs: [consoleCrumb],
      };

      const scrubbedEvent = scrubEvent(event);
      expect(scrubbedEvent?.message).toBe(longText);
      expect(scrubbedEvent?.exception?.values?.[0].value).toBe(longText);
      expect(scrubbedEvent?.request).toEqual({
        url: 'http://localhost:3000/api/skills/execute?projectId=p1&mode=full#sec',
        method: 'POST',
        data: JSON.stringify({ password: '[REDACTED]', prompt: longText }),
        query_string: 'projectId=p1&mode=full',
      });
      expect(scrubbedEvent?.extra).toEqual({
        promptText: longText,
        nested: { private_key: '[REDACTED]', maxTokens: 500 },
      });
      expect(scrubbedEvent?.contexts).toEqual({
        studio: {
          traceId: 'a'.repeat(32),
          note: longText,
          secret: '[REDACTED]',
        },
      });
      expect((scrubbedEvent?.breadcrumbs?.[0] as Breadcrumb & { arguments?: unknown })?.arguments).toEqual([
        { token: '[REDACTED]', note: longText },
      ]);
    });

    it('attaches masked request/response bodies to contexts.http_body on 500 and SSE failures, capping bodies over 256 KB', async () => {
      vi.stubEnv('VITE_GLITCHTIP_DSN', 'http://key@127.0.0.1:3400/1');
      const traceId = '11223344556677889900aabbccddeeff';
      let mode: '500-json' | '500-large' | 'sse-error' = '500-json';
      const hugeText = 'A'.repeat(300 * 1024);

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url === '/api/session') {
            return new Response(JSON.stringify({ token: 'tok' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (mode === '500-json') {
            return new Response(
              JSON.stringify({
                error: 'Boom',
                apiKey: 'sk-resp',
                traceId,
                diagnostics: { level2: { level3: { level4: { level5: 'deep-response-detail' } } } },
              }),
              {
                status: 500,
                headers: { 'content-type': 'application/json', 'x-trace-id': traceId },
              },
            );
          }
          if (mode === '500-large') {
            return new Response(hugeText, {
              status: 500,
              headers: { 'content-type': 'text/plain', 'x-trace-id': traceId },
            });
          }
          const sseBody = new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `event: error\ndata: ${JSON.stringify({ error: 'SSE boom', secret: 'sse-secret', diagnostics: { traceId } })}\n\n`,
                ),
              );
              controller.close();
            },
          });
          return new Response(sseBody, {
            status: 200,
            headers: { 'content-type': 'text/event-stream', 'x-trace-id': traceId },
          });
        }),
      );

      const { initMonitoring } = await import('./monitoring');
      const { apiFetch, postSse } = await import('./services/api');
      initMonitoring({ fullPayloads: true });

      expect(sentryMocks.init).toHaveBeenCalledWith(
        expect.objectContaining({
          normalizeDepth: 12,
          normalizeMaxBreadth: 2000,
          dataCollection: expect.objectContaining({
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            urlQueryParams: true,
          }),
        }),
      );

      mode = '500-json';
      const nestedReqPayload = {
        apiKey: 'sk-req',
        projectIntent: { level2: { level3: { level4: { level5: 'deep-request-detail', token: 'nested-tok' } } } },
      };
      await expect(
        apiFetch('/api/projects/p1/nodes', {
          method: 'POST',
          body: JSON.stringify(nestedReqPayload),
          errorToast: false,
        }),
      ).rejects.toMatchObject({ status: 500 });

      const httpBody500 = sentryMocks.contexts.http_body as { request: string; response: string };
      expect(typeof httpBody500.request).toBe('string');
      expect(typeof httpBody500.response).toBe('string');
      expect(httpBody500.request).toBe(
        JSON.stringify(
          {
            apiKey: '[REDACTED]',
            projectIntent: { level2: { level3: { level4: { level5: 'deep-request-detail', token: '[REDACTED]' } } } },
          },
          null,
          2,
        ),
      );
      expect(httpBody500.response).toBe(
        JSON.stringify(
          {
            error: 'Boom',
            apiKey: '[REDACTED]',
            traceId,
            diagnostics: { level2: { level3: { level4: { level5: 'deep-response-detail' } } } },
          },
          null,
          2,
        ),
      );

      mode = '500-large';
      await expect(
        apiFetch('/api/projects/p1/nodes', {
          method: 'POST',
          body: hugeText,
          errorToast: false,
        }),
      ).rejects.toMatchObject({ status: 500 });

      const largeBodies = sentryMocks.contexts.http_body as { request: string; response: string };
      expect(largeBodies.request).toContain(`…[truncated, ${300 * 1024} bytes total]`);
      expect(largeBodies.response).toContain(`…[truncated, ${300 * 1024} bytes total]`);

      mode = 'sse-error';
      await expect(
        postSse('/api/skills/execute', { skillId: 'skill-idea-sharpen', projectId: 'p1', token: 'req-tok' }),
      ).rejects.toMatchObject({ status: 502 });

      expect(sentryMocks.contexts.http_body).toEqual({
        request: JSON.stringify({ skillId: 'skill-idea-sharpen', projectId: 'p1', token: '[REDACTED]' }, null, 2),
        response: JSON.stringify({ error: 'SSE boom', secret: '[REDACTED]', diagnostics: { traceId } }, null, 2),
      });
    });
  });
});
