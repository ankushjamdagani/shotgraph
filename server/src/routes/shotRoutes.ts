import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { diffShotBundles } from '../domain/shotBundle.js';
import { containedPath } from '../services/fileSafety.js';
import { detectImageFormat } from '../services/imageMediaPipeline.js';
import { ProjectService, type FilmProject, type RehearsalFrames } from '../services/projectService.js';
import { listWorkflows } from '../services/comfyWorkflows.js';
import { buildAndStoreShotBundle, previousTakeBundle } from '../services/shotBundleBuilder.js';
import { ADAPTER_CAPABILITIES } from '../services/videoAdapters/capabilities.js';
import { COMFY_BINDINGS, renderComfyUI, type ComfyBinding } from '../services/videoAdapters/comfyui.js';
import { VIDEO_ADAPTERS, type AdapterId, type AdapterRendering } from '../services/videoAdapters/index.js';

export interface ShotRouteDeps {
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
}

const MAX_FRAME_BYTES = 12 * 1024 * 1024;

const framesBodySchema = z.object({
  /** Id of the approved rehearsal the frames were captured from (`approvedRehearsal.id`). */
  rehearsalId: z.string().min(1),
  /** PNG, as a data URL or raw base64. */
  startBase64: z.string().min(1).max(20_000_000),
  /** PNG. Omit for a shot whose start and end are the same pose: `endUrl` then equals `startUrl`. */
  endBase64: z.string().min(1).max(20_000_000).optional(),
}).strict();

function decodePng(value: string, label: string): Buffer {
  const bytes = Buffer.from(value.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
  if (bytes.length > MAX_FRAME_BYTES) throw Object.assign(new Error(`The ${label} frame exceeds 12 MB.`), { statusCode: 413 });
  if (detectImageFormat(bytes)?.ext !== 'png') throw Object.assign(new Error(`The ${label} frame must be a PNG image.`), { statusCode: 400 });
  return bytes;
}

async function writeFrame(projectRoot: string, previsId: string, rehearsalId: string, label: 'start' | 'end', bytes: Buffer) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '_');
  const relative = path.posix.join('assets', 'rehearsal', safe(previsId), `${safe(rehearsalId)}-${label}-${hash}.png`);
  const absolute = containedPath(projectRoot, relative);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, bytes);
  return relative;
}

const BOUND_FIELDS = COMFY_BINDINGS as readonly ComfyBinding[];

export function registerShotRoutes(server: FastifyInstance, deps: ShotRouteDeps): void {
  // The client captures the previs start and end frames at approval; they become the keyframe composition guide.
  server.post('/api/projects/:id/nodes/:previsId/shots/:planId/rehearsal-frames', { bodyLimit: 34 * 1024 * 1024 }, async (req, reply) => {
    const { id, previsId, planId } = req.params as { id: string; previsId: string; planId: string };
    const body = framesBodySchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const previs = project?.nodes[previsId];
    if (!project || previs?.stage !== 'previs') return reply.code(404).send({ success: false, error: 'Previs not found.' });
    const approved = previs.previsShots?.[planId]?.approvedRehearsal;
    if (!approved || approved.id !== body.rehearsalId) {
      return reply.code(409).send({ success: false, error: 'Approve the rehearsal first, then send its frames. The approved rehearsal changed or is missing.' });
    }
    const start = decodePng(body.startBase64, 'start');
    const end = body.endBase64 ? decodePng(body.endBase64, 'end') : undefined;
    const startUrl = await writeFrame(projectRoot, previsId, body.rehearsalId, 'start', start);
    const endUrl = end ? await writeFrame(projectRoot, previsId, body.rehearsalId, 'end', end) : startUrl;
    const frames: RehearsalFrames = { startUrl, endUrl, capturedAt: new Date().toISOString() };
    const updated = await ProjectService.mutateProject(projectRoot, fresh => {
      const rehearsal = fresh.nodes[previsId]?.previsShots?.[planId]?.approvedRehearsal;
      if (rehearsal?.id !== body.rehearsalId) return false;
      rehearsal.frames = frames;
      // Approval creates the Shot before the browser renders its stills. Keep the
      // snapshot in sync only if the Shot already adopted this exact rehearsal.
      const owner = fresh.nodes[previsId];
      const plan = fresh.nodes[owner.parentId ?? '']?.shotList?.find(item => item.id === planId);
      const shot = fresh.nodes[plan?.linkedShotId ?? ''];
      if (shot?.stage === 'shot' && shot.parentId === previsId && shot.sourceRehearsal?.id === rehearsal.id) {
        shot.sourceRehearsal.frames = structuredClone(frames);
      }
    }, { historyLabel: 'Captured rehearsal frames' });
    if (updated.nodes[previsId]?.previsShots?.[planId]?.approvedRehearsal?.frames?.startUrl !== startUrl) {
      return reply.code(409).send({ success: false, error: 'The approved rehearsal changed while its frames were uploading.' });
    }
    return { success: true, frames, project: updated };
  });

  // Builds the ShotBundle for a Shot, stores it by hash, and shows exactly what each provider adapter would send.
  server.get('/api/projects/:id/shots/:shotId/bundle', async (req, reply) => {
    const { id, shotId } = req.params as { id: string; shotId: string };
    const query = z.object({
      seed: z.coerce.number().int().optional(),
      variations: z.coerce.number().int().min(1).max(8).optional(),
      trimIn: z.coerce.number().min(0).optional(),
      trimOut: z.coerce.number().positive().optional(),
      /** Saved ComfyUI video workflow whose bindings the ComfyUI rendering should respect. */
      workflowId: z.string().min(1).optional(),
    }).parse(req.query ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    if (project.nodes[shotId]?.stage !== 'shot') return reply.code(404).send({ success: false, error: 'Shot not found.' });
    const trim = query.trimOut !== undefined ? { inSec: query.trimIn ?? 0, outSec: query.trimOut } : undefined;
    const built = await buildAndStoreShotBundle(project, shotId, { seed: query.seed, variations: query.variations, trim });
    if (!built.bundle) {
      return { success: true, ready: false, blockers: built.blockers, warnings: built.warnings, bundle: null, hash: null, path: null, renderings: null, previous: null, capabilities: ADAPTER_CAPABILITIES };
    }
    const workflow = query.workflowId ? (await listWorkflows(project)).find(item => item?.id === query.workflowId) : undefined;
    const bound = workflow ? BOUND_FIELDS.filter(field => Boolean((workflow as Record<string, unknown>)[field])) : undefined;
    const renderings = Object.fromEntries(Object.values(VIDEO_ADAPTERS).map(adapter => [
      adapter.id,
      adapter.id === 'comfyui' && workflow
        ? renderComfyUI(built.bundle!, { bound, workflowId: workflow.id })
        : adapter.render(built.bundle!),
    ])) as Record<AdapterId, AdapterRendering>;
    const previous = await previousTakeBundle(project, shotId, built.bundle.hash);
    return {
      success: true,
      ready: true,
      blockers: [],
      warnings: built.warnings,
      bundle: built.bundle,
      hash: built.bundle.hash,
      path: built.path,
      renderings,
      capabilities: ADAPTER_CAPABILITIES,
      previous: previous ? { takeId: previous.takeId, bundle: previous.bundle, changes: diffShotBundles(previous.bundle, built.bundle) } : null,
    };
  });
}
