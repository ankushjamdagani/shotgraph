import { afterEach, expect, it, vi } from 'vitest';
import { langfuseTraceUrlTemplate } from '../../src/observability/traceLinks.js';

afterEach(() => vi.unstubAllGlobals());
const env = { LANGFUSE_PUBLIC_KEY: 'pk-lf-test', LANGFUSE_SECRET_KEY: 'sk-lf-test', LANGFUSE_HOST: 'http://langfuse.test/' } as NodeJS.ProcessEnv;

it('is null without Langfuse keys or with remote export off', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  expect(await langfuseTraceUrlTemplate({})).toBeNull();
  expect(await langfuseTraceUrlTemplate({ ...env, STUDIO_TRACE_REMOTE: 'off' })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it('does not cache failures, then resolves and caches the Langfuse project trace URL', async () => {
  const request = vi.fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValue(Response.json({ data: [{ id: 'proj 1' }] }));
  vi.stubGlobal('fetch', request);
  expect(await langfuseTraceUrlTemplate(env)).toBeNull();
  expect(await langfuseTraceUrlTemplate(env)).toBe('http://langfuse.test/project/proj%201/traces/{traceId}');
  expect(await langfuseTraceUrlTemplate(env)).toBe('http://langfuse.test/project/proj%201/traces/{traceId}');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toBe('http://langfuse.test/api/public/projects');
  expect(request.mock.calls[1][1].headers.Authorization).toBe(`Basic ${Buffer.from('pk-lf-test:sk-lf-test').toString('base64')}`);
});
