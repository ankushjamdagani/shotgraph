import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { MONITORING_SERVICE_IDS, MonitoringServiceError, type MonitoringServices } from '../observability/monitoringServices.js';

const LOOPBACK_PEERS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_ORIGIN_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True only for a request from this machine (socket peer and, when sent, the page origin). */
export function isLocalRequest(req: Pick<FastifyRequest, 'headers'> & { raw: { socket: { remoteAddress?: string } } }): boolean {
  if (!LOOPBACK_PEERS.has(req.raw.socket.remoteAddress ?? '')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  return URL.canParse(origin) && LOCAL_ORIGIN_HOSTS.has(new URL(origin).hostname);
}

const actionSchema = z.object({ action: z.enum(['start', 'stop']) }).strict();

/** Status-bar monitoring chips: health of Langfuse and GlitchTip, and local start/stop of their docker stacks. */
export function registerMonitoringRoutes(server: FastifyInstance, services: MonitoringServices): void {
  server.get('/api/monitoring', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { success: true, services: await services.list() };
  });

  server.post('/api/monitoring/:id', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send({ success: false, error: 'Monitoring services can only be started or stopped from this machine.' });
    const { id } = z.object({ id: z.enum(MONITORING_SERVICE_IDS) }).parse(req.params);
    const { action } = actionSchema.parse(req.body);
    try {
      return { success: true, service: await services.request(id, action) };
    } catch (error) {
      if (error instanceof MonitoringServiceError) return reply.code(error.statusCode).send({ success: false, error: error.message });
      throw error;
    }
  });
}
