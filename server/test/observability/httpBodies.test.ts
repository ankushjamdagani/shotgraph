import { Readable } from 'node:stream';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { registerTracing } from '../../src/observability/fastifyTracing.js';
import { initTracing } from '../../src/observability/otel.js';
import { RemoteTraceExporter } from '../../src/observability/remoteExporter.js';
import { ATTR } from '../../src/observability/trace.js';

const memory = new InMemorySpanExporter();
let handle: ReturnType<typeof initTracing>;

beforeAll(() => {
  handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'off' } as NodeJS.ProcessEnv });
});

afterAll(async () => {
  await handle.shutdown();
});

beforeEach(() => {
  memory.reset();
});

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

describe('HTTP body tracing (STUDIO_TRACE_HTTP_BODIES)', () => {
  it('records no body attributes when the flag is off', async () => {
    const app = Fastify();
    registerTracing(app, { resolveProjectRoot: async () => undefined });
    app.post('/api/test', async () => ({ secretToken: 'tok-123', ok: true }));
    await app.ready();

    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/test',
        payload: { apiKey: 'sk-test-1234567890abcdef', name: 'x' },
      });
      expect(res.statusCode).toBe(200);
      await handle.flush();

      const span = memory.getFinishedSpans()[0]!;
      expect(span.attributes[ATTR.httpRequestBody]).toBeUndefined();
      expect(span.attributes[ATTR.httpResponseBody]).toBeUndefined();
      expect(span.attributes[ATTR.httpRequestBodySkipped]).toBeUndefined();
      expect(span.attributes[ATTR.httpResponseBodySkipped]).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('records JSON and text bodies with secret keys masked when enabled via env or option', async () => {
    const prev = process.env.STUDIO_TRACE_HTTP_BODIES;
    process.env.STUDIO_TRACE_HTTP_BODIES = '1';
    const app = Fastify();
    try {
      registerTracing(app, { resolveProjectRoot: async () => undefined });
      app.post('/api/json', async () => ({
        status: 'ok',
        sessionToken: 'secret-session-token',
        styleTokens: { palette: ['#000'] },
      }));
      app.post('/api/text', async (_req, reply) => {
        reply.type('text/plain');
        return 'response with sk-abcdefghijklmnopqrstuvwx';
      });
      await app.ready();

      await app.inject({
        method: 'POST',
        url: '/api/json',
        payload: { apiKey: 'sk-test-1234567890abcdef', name: 'x' },
      });
      await app.inject({
        method: 'POST',
        url: '/api/text',
        headers: { 'content-type': 'text/plain' },
        payload: 'hello Bearer tokenvalue123456',
      });
      await handle.flush();

      const spans = memory.getFinishedSpans();
      const jsonSpan = spans.find(s => s.attributes['url.path'] === '/api/json')!;
      expect(JSON.parse(String(jsonSpan.attributes[ATTR.httpRequestBody]))).toEqual({
        apiKey: '[REDACTED]',
        name: 'x',
      });
      expect(JSON.parse(String(jsonSpan.attributes[ATTR.httpResponseBody]))).toEqual({
        status: 'ok',
        sessionToken: '[REDACTED]',
        styleTokens: { palette: ['#000'] },
      });

      const textSpan = spans.find(s => s.attributes['url.path'] === '/api/text')!;
      expect(textSpan.attributes[ATTR.httpRequestBody]).toBe('hello [REDACTED]');
      expect(textSpan.attributes[ATTR.httpResponseBody]).toBe('response with [REDACTED]');
    } finally {
      await app.close();
      if (prev === undefined) delete process.env.STUDIO_TRACE_HTTP_BODIES;
      else process.env.STUDIO_TRACE_HTTP_BODIES = prev;
    }
  });

  it('skips multipart/binary requests and binary/stream/SSE responses with skipped attributes', async () => {
    const app = Fastify();
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    registerTracing(app, { resolveProjectRoot: async () => undefined, captureHttpBodies: true });

    app.post('/api/upload-bin', async (_req, reply) => {
      reply.type('image/png');
      return Buffer.from([1, 2, 3, 4]);
    });
    app.post('/api/upload-multipart', async (_req, reply) => {
      reply.type('application/octet-stream');
      return Readable.from([Buffer.from('streamed')]);
    });
    app.post('/api/sse-hijack', async (_req, reply) => {
      reply.hijack();
      reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      reply.raw.write('event: done\ndata: {"secret":"should-not-appear"}\n\n');
      reply.raw.end();
    });
    app.post('/api/sse-send', async (_req, reply) => {
      reply.type('text/event-stream');
      return 'event: done\ndata: {}\n\n';
    });
    await app.ready();

    try {
      await app.inject({
        method: 'POST',
        url: '/api/upload-bin',
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.from([10, 20, 30, 40, 50]),
      });
      await app.inject({
        method: 'POST',
        url: '/api/upload-multipart',
        headers: { 'content-type': 'multipart/form-data; boundary=---abc' },
        payload: Buffer.from('multipart-bytes'),
      });
      await app.inject({ method: 'POST', url: '/api/sse-hijack', payload: { ok: true } });
      await app.inject({ method: 'POST', url: '/api/sse-send', payload: { ok: true } });
      await handle.flush();

      const spans = memory.getFinishedSpans();

      const binSpan = spans.find(s => s.attributes['url.path'] === '/api/upload-bin')!;
      expect(binSpan.attributes[ATTR.httpRequestBody]).toBeUndefined();
      expect(binSpan.attributes[ATTR.httpRequestBodySkipped]).toBe('application/octet-stream, 5 bytes');
      expect(binSpan.attributes[ATTR.httpResponseBody]).toBeUndefined();
      expect(binSpan.attributes[ATTR.httpResponseBodySkipped]).toBe('image/png, 4 bytes');

      const multipartSpan = spans.find(s => s.attributes['url.path'] === '/api/upload-multipart')!;
      expect(multipartSpan.attributes[ATTR.httpRequestBodySkipped]).toBe('multipart/form-data, 15 bytes');
      expect(multipartSpan.attributes[ATTR.httpResponseBody]).toBeUndefined();
      expect(multipartSpan.attributes[ATTR.httpResponseBodySkipped]).toBe('application/octet-stream');

      const sseHijackSpan = spans.find(s => s.attributes['url.path'] === '/api/sse-hijack')!;
      expect(sseHijackSpan.attributes[ATTR.httpResponseBody]).toBeUndefined();
      expect(sseHijackSpan.attributes[ATTR.httpResponseBodySkipped]).toBe('text/event-stream');

      const sseSendSpan = spans.find(s => s.attributes['url.path'] === '/api/sse-send')!;
      expect(sseSendSpan.attributes[ATTR.httpResponseBody]).toBeUndefined();
      expect(String(sseSendSpan.attributes[ATTR.httpResponseBodySkipped])).toMatch(/^text\/event-stream, \d+ bytes$/);
    } finally {
      await app.close();
    }
  });

  it('truncates bodies exceeding maxHttpBodyBytes with total byte count and hashes them in hashes mode', async () => {
    const prevMax = process.env.STUDIO_TRACE_HTTP_BODY_MAX_BYTES;
    process.env.STUDIO_TRACE_HTTP_BODY_MAX_BYTES = '40';
    const app = Fastify();
    try {
      registerTracing(app, { resolveProjectRoot: async () => undefined, captureHttpBodies: true });
      const sentinelReq = 'REQ_SECRET_SENTINEL_'.repeat(5);
      const sentinelRes = 'RES_SECRET_SENTINEL_'.repeat(5);
      app.post('/api/large', async () => ({ reply: sentinelRes }));
      await app.ready();

      await app.inject({
        method: 'POST',
        url: '/api/large',
        payload: { input: sentinelReq },
      });
      await handle.flush();

      const spans = memory.getFinishedSpans();
      const span = spans[0]!;
      const reqAttr = String(span.attributes[ATTR.httpRequestBody]);
      const resAttr = String(span.attributes[ATTR.httpResponseBody]);
      const expectedReqBytes = Buffer.byteLength(JSON.stringify({ input: sentinelReq }), 'utf8');
      const expectedResBytes = Buffer.byteLength(JSON.stringify({ reply: sentinelRes }), 'utf8');

      expect(reqAttr).toContain(`…[truncated, ${expectedReqBytes} bytes total]`);
      expect(resAttr).toContain(`…[truncated, ${expectedResBytes} bytes total]`);

      const hashed = exportWith('hashes', spans);
      const serialized = JSON.stringify(hashed);
      expect(serialized).not.toContain('REQ_SECRET_SENTINEL');
      expect(serialized).not.toContain('RES_SECRET_SENTINEL');
      expect(hashed[0]!.attributes[ATTR.httpRequestBody]).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(hashed[0]!.attributes[ATTR.httpResponseBody]).toMatch(/^sha256:[0-9a-f]{64}$/);
    } finally {
      await app.close();
      if (prevMax === undefined) delete process.env.STUDIO_TRACE_HTTP_BODY_MAX_BYTES;
      else process.env.STUDIO_TRACE_HTTP_BODY_MAX_BYTES = prevMax;
    }
  });
});
