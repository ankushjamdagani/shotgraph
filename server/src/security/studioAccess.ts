import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Who may talk to the studio server.
 *
 * By default the server binds to loopback and serves this machine only: requests must come from a loopback
 * peer and name a loopback host (the Host check stops DNS-rebinding pages from reaching the API through a
 * hostname that resolves to 127.0.0.1). Binding to a non-loopback `HOST` (or running on Vercel) is the
 * explicit opt-in to remote access, and drops those two checks.
 *
 * Every route except the bootstrap routes needs the session token. Reads accept it from the
 * `x-studio-token` header or from the HttpOnly session cookie, so `<img>`/`<video>`/`<audio>` tags can load
 * media. Writes accept only the header, so a cookie a browser attaches on its own never authorizes a change.
 *
 * Pages that cannot carry the cookie (the timeline preview runs in a sandboxed iframe served by its own runtime
 * on another loopback port, so the app's cookie is not sent) load media with a per-project media key in the
 * `key` query parameter.
 * The key is derived from the session token, reads only that project's media, and dies with the server.
 */

export const DEFAULT_HOST = '127.0.0.1';

/** Routes reachable without a token. The WebSocket gateway checks the token in its handshake query itself. */
const PUBLIC_ROUTES = new Set(['/api/session', '/api/health', '/ws/ag-ui']);
const READ_METHODS = new Set(['GET', 'HEAD']);
const MEDIA_ROUTES = new Set(['/api/projects/:id/media/*', '/api/projects/:id/nodes/:nodeId/strip']);

/** Read-only key for one project's media; see the module comment. */
export function projectMediaKey(token: string, projectId: string) {
  return createHmac('sha256', token).update(`media:${projectId}`).digest('base64url');
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const bare = address.toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = bare.startsWith('::ffff:') ? bare.slice(7) : bare;
  if (isIP(v4) === 4) return v4.startsWith('127.');
  return bare === '::1';
}

export function isLoopbackHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return name === 'localhost' || name.endsWith('.localhost') || isLoopbackAddress(name);
}

/** Hostname of a Host header, or undefined when it is missing or malformed. */
function hostHeaderName(host: string | undefined): string | undefined {
  if (!host) return undefined;
  try {
    return new URL(`http://${host}`).hostname || undefined;
  } catch {
    return undefined;
  }
}

/** Remote access is on when the server binds a non-loopback address or runs on Vercel. */
export function remoteAccessEnabled(env: { HOST?: string; VERCEL?: string }): boolean {
  return Boolean(env.VERCEL) || !isLoopbackHostname(env.HOST || DEFAULT_HOST);
}

export function sessionCookieName(port: number) {
  return `studio_session_${port}`;
}

function sameToken(candidate: unknown, token: string): boolean {
  if (typeof candidate !== 'string') return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

export interface StudioAccessOptions {
  token: string;
  cookieName: string;
  remoteAccess: boolean;
  isOriginAllowed: (origin?: string) => boolean;
}

function rejection(req: FastifyRequest, { token, cookieName, remoteAccess, isOriginAllowed }: StudioAccessOptions): { status: number; error: string } | undefined {
  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(origin)) return { status: 403, error: 'Origin is not allowed' };
  if (!remoteAccess) {
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      return { status: 403, error: 'This studio accepts connections from this machine only. Start the server with HOST=0.0.0.0 to allow other machines.' };
    }
    const hostname = hostHeaderName(req.headers.host);
    if (!hostname || !isLoopbackHostname(hostname)) return { status: 403, error: 'Host is not allowed' };
  }
  if (req.method === 'OPTIONS') return undefined;
  if (PUBLIC_ROUTES.has(req.routeOptions.url ?? '')) return undefined;
  if (sameToken(req.headers['x-studio-token'], token)) return undefined;
  if (READ_METHODS.has(req.method) && sameToken(cookieValue(req.headers.cookie, cookieName), token)) return undefined;
  if (READ_METHODS.has(req.method) && MEDIA_ROUTES.has(req.routeOptions.url ?? '')) {
    const projectId = (req.params as { id?: unknown }).id;
    const key = (req.query as { key?: unknown }).key;
    if (typeof projectId === 'string' && sameToken(key, projectMediaKey(token, projectId))) return undefined;
  }
  return { status: 401, error: 'Studio session expired. Reload and try again.' };
}

/** Adds the access hook and the `/api/session` bootstrap route that hands the token to the client. */
export function registerStudioAccess(server: FastifyInstance, options: StudioAccessOptions) {
  server.addHook('onRequest', async (req, reply) => {
    const rejected = rejection(req, options);
    if (rejected) return reply.code(rejected.status).send({ success: false, error: rejected.error });
  });
  server.get('/api/session', async (req, reply) => {
    const secure = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https';
    reply.header('Cache-Control', 'no-store');
    reply.header('Set-Cookie', `${options.cookieName}=${options.token}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`);
    return { token: options.token };
  });
  server.get('/api/projects/:id/media-key', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { key: projectMediaKey(options.token, (req.params as { id: string }).id) };
  });
}
