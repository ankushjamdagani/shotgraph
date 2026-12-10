import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  isLoopbackAddress,
  isLoopbackHostname,
  projectMediaKey,
  registerStudioAccess,
  remoteAccessEnabled,
  sessionCookieName,
} from '../../src/security/studioAccess.js';

const TOKEN = 'a'.repeat(64);
const COOKIE = sessionCookieName(3030);
const LAN = '192.168.1.40';

async function studio(remoteAccess = false) {
  const server = Fastify();
  registerStudioAccess(server, {
    token: TOKEN,
    cookieName: COOKIE,
    remoteAccess,
    isOriginAllowed: origin => !origin || origin === 'http://localhost:3000',
  });
  server.get('/api/health', async () => ({ status: 'ok' }));
  server.get('/api/projects/:id', async () => ({ id: 'p1', prompt: 'secret story' }));
  server.get('/api/projects/:id/traces', async () => []);
  server.get('/api/projects/:id/lineage/:nodeId', async () => ({}));
  server.get('/api/projects/:id/debug-bundle', async () => ({}));
  server.get('/api/projects/:id/media/*', async () => 'bytes');
  server.patch('/api/projects/:id', async () => ({ ok: true }));
  await server.ready();
  return server;
}

let server: FastifyInstance | undefined;
afterEach(async () => { await server?.close(); server = undefined; });

const SENSITIVE = [
  '/api/projects/p1',
  '/api/projects/p1/traces',
  '/api/projects/p1/lineage/n1',
  '/api/projects/p1/debug-bundle',
  '/api/projects/p1/media/assets/a.png',
];

describe('studio access', () => {
  it('rejects sensitive GETs without a token (no Origin header)', async () => {
    server = await studio();
    for (const url of SENSITIVE) {
      const res = await server.inject({ method: 'GET', url, remoteAddress: '127.0.0.1' });
      expect(res.statusCode, url).toBe(401);
      expect(res.body).not.toContain('secret story');
    }
  });

  it('rejects a wrong token and an unknown route without a token', async () => {
    server = await studio();
    expect((await server.inject({ url: '/api/projects/p1', headers: { 'x-studio-token': 'b'.repeat(64) }, remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ url: '/api/nothing-here', remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
  });

  it('serves GETs with the header token', async () => {
    server = await studio();
    const res = await server.inject({ url: '/api/projects/p1', headers: { 'x-studio-token': TOKEN }, remoteAddress: '127.0.0.1' });
    expect(res.statusCode).toBe(200);
  });

  it('hands out the token with an HttpOnly cookie that media GETs accept', async () => {
    server = await studio();
    const session = await server.inject({ url: '/api/session', remoteAddress: '127.0.0.1' });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ token: TOKEN });
    expect(session.headers['cache-control']).toBe('no-store');
    const cookie = String(session.headers['set-cookie']);
    expect(cookie).toContain(`${COOKIE}=${TOKEN}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    const media = await server.inject({ url: '/api/projects/p1/media/assets/a.png', headers: { cookie: `other=1; ${COOKIE}=${TOKEN}` }, remoteAddress: '127.0.0.1' });
    expect(media.statusCode).toBe(200);
    expect(media.body).toBe('bytes');
  });

  it('does not let the cookie alone authorize a write', async () => {
    server = await studio();
    const cookieOnly = await server.inject({ method: 'PATCH', url: '/api/projects/p1', headers: { cookie: `${COOKIE}=${TOKEN}` }, payload: {}, remoteAddress: '127.0.0.1' });
    expect(cookieOnly.statusCode).toBe(401);
    const withHeader = await server.inject({ method: 'PATCH', url: '/api/projects/p1', headers: { 'x-studio-token': TOKEN }, payload: {}, remoteAddress: '127.0.0.1' });
    expect(withHeader.statusCode).toBe(200);
  });

  it('lets a per-project media key read only that project\'s media', async () => {
    server = await studio();
    const keyless = await server.inject({ url: '/api/projects/p1/media-key', remoteAddress: '127.0.0.1' });
    expect(keyless.statusCode).toBe(401);
    const issued = await server.inject({ url: '/api/projects/p1/media-key', headers: { 'x-studio-token': TOKEN }, remoteAddress: '127.0.0.1' });
    const { key } = issued.json();
    expect(key).toBe(projectMediaKey(TOKEN, 'p1'));
    expect(key).not.toContain(TOKEN);
    // Sandboxed preview frames send no cookie and an opaque `Origin: null` on CORS requests; media tags send none.
    expect((await server.inject({ url: `/api/projects/p1/media/clip.mp4?key=${key}`, remoteAddress: '127.0.0.1' })).statusCode).toBe(200);
    expect((await server.inject({ url: `/api/projects/p2/media/clip.mp4?key=${key}`, remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ url: `/api/projects/p1?key=${key}`, remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ url: `/api/projects/p1/traces?key=${key}`, remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'PATCH', url: `/api/projects/p1?key=${key}`, payload: {}, remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ url: '/api/projects/p1/media/clip.mp4?key=wrong', remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
    expect((await server.inject({ url: `/api/projects/p1/media/clip.mp4?key=${key}`, remoteAddress: LAN })).statusCode).toBe(403);
  });

  it('ignores a cookie meant for a studio on another port', async () => {
    server = await studio();
    const res = await server.inject({ url: '/api/projects/p1', headers: { cookie: `${sessionCookieName(3131)}=${TOKEN}` }, remoteAddress: '127.0.0.1' });
    expect(res.statusCode).toBe(401);
  });

  it('rejects non-loopback clients, even for the token bootstrap, unless remote access is on', async () => {
    server = await studio();
    for (const url of ['/api/session', '/api/health', ...SENSITIVE]) {
      const res = await server.inject({ url, headers: { 'x-studio-token': TOKEN }, remoteAddress: LAN });
      expect(res.statusCode, url).toBe(403);
      expect(res.body).not.toContain(TOKEN);
    }
  });

  it('rejects non-loopback Host headers (DNS rebinding) from loopback clients', async () => {
    server = await studio();
    const rebound = await server.inject({ url: '/api/session', headers: { host: 'attacker.example:3030' }, remoteAddress: '127.0.0.1' });
    expect(rebound.statusCode).toBe(403);
    expect(rebound.body).not.toContain(TOKEN);
    for (const host of ['localhost:3030', '127.0.0.1:3030', '[::1]:3030', 'studio.localhost']) {
      expect((await server.inject({ url: '/api/session', headers: { host }, remoteAddress: '::1' })).statusCode, host).toBe(200);
    }
  });

  it('rejects disallowed origins before handing out the token', async () => {
    server = await studio();
    const res = await server.inject({ url: '/api/session', headers: { origin: 'https://evil.vercel.app' }, remoteAddress: '127.0.0.1' });
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain(TOKEN);
  });

  it('with remote access on, LAN clients still need the token for sensitive GETs', async () => {
    server = await studio(true);
    for (const url of SENSITIVE) expect((await server.inject({ url, headers: { host: '192.168.1.10:3030' }, remoteAddress: LAN })).statusCode, url).toBe(401);
    expect((await server.inject({ url: '/api/projects/p1', headers: { host: '192.168.1.10:3030', 'x-studio-token': TOKEN }, remoteAddress: LAN })).statusCode).toBe(200);
  });
});

describe('loopback helpers', () => {
  it('classifies addresses and hostnames', () => {
    for (const address of ['127.0.0.1', '127.8.0.2', '::1', '::ffff:127.0.0.1', '[::1]']) expect(isLoopbackAddress(address), address).toBe(true);
    for (const address of [undefined, '', '0.0.0.0', '::', '192.168.1.4', '::ffff:10.0.0.1', '128.0.0.1']) expect(isLoopbackAddress(address), String(address)).toBe(false);
    for (const host of ['localhost', 'LOCALHOST', 'app.localhost', 'localhost.', '127.0.0.1', '[::1]']) expect(isLoopbackHostname(host), host).toBe(true);
    for (const host of ['localhost.example.com', 'example.com', '0.0.0.0', '10.0.0.2']) expect(isLoopbackHostname(host), host).toBe(false);
  });

  it('turns remote access on only for a non-loopback HOST or Vercel', () => {
    expect(remoteAccessEnabled({})).toBe(false);
    expect(remoteAccessEnabled({ HOST: '127.0.0.1' })).toBe(false);
    expect(remoteAccessEnabled({ HOST: 'localhost' })).toBe(false);
    expect(remoteAccessEnabled({ HOST: '::1' })).toBe(false);
    expect(remoteAccessEnabled({ HOST: '0.0.0.0' })).toBe(true);
    expect(remoteAccessEnabled({ HOST: '192.168.1.4' })).toBe(true);
    expect(remoteAccessEnabled({ VERCEL: '1' })).toBe(true);
  });
});
