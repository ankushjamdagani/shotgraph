import { z } from 'zod';
import { langfuseTarget } from './otel.js';

const projects = z.object({ data: z.array(z.object({ id: z.string().min(1) })).min(1) });
let resolved: { key: string; template: string } | undefined;

/**
 * URL template (`{traceId}` placeholder) for opening a trace in the Langfuse UI, or null when Langfuse
 * isn't configured or reachable. Langfuse trace pages are scoped by its own project id, which the API
 * keys belong to; it is looked up once and cached. Failures are not cached so a later call can recover.
 */
export async function langfuseTraceUrlTemplate(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const target = langfuseTarget(env);
  if (!target) return null;
  const key = target.host + target.authorization;
  if (resolved?.key === key) return resolved.template;
  try {
    const response = await fetch(`${target.host}/api/public/projects`, {
      headers: { Authorization: target.authorization }, signal: AbortSignal.timeout(4000), redirect: 'error',
    });
    if (!response.ok) return null;
    const { data } = projects.parse(await response.json());
    resolved = { key, template: `${target.host}/project/${encodeURIComponent(data[0].id)}/traces/{traceId}` };
    return resolved.template;
  } catch {
    return null;
  }
}
