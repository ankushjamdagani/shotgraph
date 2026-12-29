import { shotInPrevis } from '../domain/activeChoices.js';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { diffShotBundles } from '../domain/shotBundle.js';
import { containedPath } from '../services/fileSafety.js';
import { detectImageFormat } from '../services/imageMediaPipeline.js';
import {
  attachMoveClips,
  CAPTURE_ID_RE,
  encodeMoveClips,
  MAX_CLIP_BATCH,
  MAX_CLIP_FRAMES,
  rehearsalAssetRelative,
  saveMoveClipFrames,
} from '../services/moveClips.js';
import { ProjectService, type FilmProject, type RehearsalFrames } from '../services/projectService.js';
import { captureShotTreatment, markTreatmentChanges } from '../services/directorSequence.js';
import { asStep } from '../services/projectUndo.js';
import { deleteShotPlan } from '../services/shotDeletion.js';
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
  const relative = rehearsalAssetRelative(previsId, rehearsalId, label, 'png', hash);
  const absolute = containedPath(projectRoot, relative);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, bytes);
  return relative;
}

const moveClipFramesSchema = z.object({
  rehearsalId: z.string().min(1),
  captureId: z.string().regex(CAPTURE_ID_RE),
  variant: z.enum(['standIns', 'clean']),
  from: z.number().int().min(0),
  frames: z.array(z.string().min(1)).min(1).max(MAX_CLIP_BATCH),
}).strict().refine(
  (data) => data.from + data.frames.length <= MAX_CLIP_FRAMES,
  { message: `Frame range exceeds maximum of ${MAX_CLIP_FRAMES} frames.`, path: ['from'] },
);

const moveClipEncodeSchema = z.object({
  rehearsalId: z.string().min(1),
  captureId: z.string().regex(CAPTURE_ID_RE),
  fps: z.number().positive(),
  count: z.number().int().min(1).max(MAX_CLIP_FRAMES),
}).strict();

const moveClipAttachSchema = z.object({
  rehearsalId: z.string().min(1),
  captureId: z.string().regex(CAPTURE_ID_RE),
  clips: z.object({
    standInsUrl: z.string().min(1),
    cleanUrl: z.string().min(1),
    fps: z.number().positive(),
    durationSec: z.number().positive(),
    capturedAt: z.string().min(1),
  }).strict(),
}).strict();

function assertApprovedRehearsal(
  project: FilmProject | undefined,
  previsId: string,
  planId: string,
  rehearsalId: string,
): { status: 404 | 409; error: string } | { approved: NonNullable<NonNullable<FilmProject['nodes'][string]['previsShots']>[string]['approvedRehearsal']> } {
  const previs = project?.nodes[previsId];
  if (!project || previs?.stage !== 'previs') {
    return { status: 404, error: 'Previs not found.' };
  }
  const approved = previs.previsShots?.[planId]?.approvedRehearsal;
  if (!approved || approved.id !== rehearsalId) {
    return {
      status: 409,
      error: 'Approve the rehearsal first, then capture its move clips. The approved rehearsal changed or is missing.',
    };
  }
  return { approved };
}

const BOUND_FIELDS = COMFY_BINDINGS as readonly ComfyBinding[];

export function registerShotRoutes(server: FastifyInstance, deps: ShotRouteDeps): void {
  // The client captures the previs start and end frames at approval; they become the keyframe composition guide.
  /** Takes a shot out of its scene with its camera, frames and takes. Undo brings it back: no file is removed. */
  server.delete('/api/projects/:id/nodes/:sceneNodeId/shots/:planId', async (req, reply) => {
    const { id, sceneNodeId, planId } = req.params as { id: string; sceneNodeId: string; planId: string };
    const { revision } = z.object({ revision: z.number().int().nonnegative() }).strict().parse(req.body);
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'The project changed. Try again.' });
    const before = captureShotTreatment(project);
    const { scene, plan } = deleteShotPlan(project, sceneNodeId, planId);
    markTreatmentChanges(project, before);
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Deleted ${plan.label || 'a shot'}`, detail: scene.title, owns: ['cut', 'title'] }));
    return { success: true, project };
  });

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
      const shot = shotInPrevis(fresh, previsId, planId);
      if (shot?.sourceRehearsal?.id === rehearsal.id) {
        shot.sourceRehearsal.frames = structuredClone(frames);
      }
    }, { historyLabel: 'Captured rehearsal frames' });
    if (updated.nodes[previsId]?.previsShots?.[planId]?.approvedRehearsal?.frames?.startUrl !== startUrl) {
      return reply.code(409).send({ success: false, error: 'The approved rehearsal changed while its frames were uploading.' });
    }
    return { success: true, frames, project: updated };
  });

  server.post('/api/projects/:id/nodes/:previsId/shots/:planId/move-clips/frames', { bodyLimit: 34 * 1024 * 1024 }, async (req, reply) => {
    const { id, previsId, planId } = req.params as { id: string; previsId: string; planId: string };
    const body = moveClipFramesSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const check = assertApprovedRehearsal(project, previsId, planId, body.rehearsalId);
    if ('error' in check) return reply.code(check.status).send({ success: false, error: check.error, ...(check.status === 409 ? { approvalReplaced: true } : {}) });
    const written = await saveMoveClipFrames(projectRoot, body.captureId, body.variant, body.from, body.frames);
    return { success: true, written };
  });

  server.post('/api/projects/:id/nodes/:previsId/shots/:planId/move-clips/encode', async (req, reply) => {
    const { id, previsId, planId } = req.params as { id: string; previsId: string; planId: string };
    const body = moveClipEncodeSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const check = assertApprovedRehearsal(project, previsId, planId, body.rehearsalId);
    if ('error' in check) return reply.code(check.status).send({ success: false, error: check.error, ...(check.status === 409 ? { approvalReplaced: true } : {}) });
    const clips = await encodeMoveClips(projectRoot, previsId, body.rehearsalId, body.captureId, body.fps, body.count);
    return { success: true, clips };
  });

  server.post('/api/projects/:id/nodes/:previsId/shots/:planId/move-clips/attach', async (req, reply) => {
    const { id, previsId, planId } = req.params as { id: string; previsId: string; planId: string };
    const body = moveClipAttachSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const check = assertApprovedRehearsal(project, previsId, planId, body.rehearsalId);
    if ('error' in check) return reply.code(check.status).send({ success: false, error: check.error, ...(check.status === 409 ? { approvalReplaced: true } : {}) });
    const { project: updated, replaced } = await attachMoveClips(projectRoot, previsId, planId, body.rehearsalId, body.captureId, body.clips);
    if (replaced) {
      return reply.code(409).send({ success: false, error: 'The approved rehearsal changed while its move clips were attaching.', approvalReplaced: true });
    }
    return { success: true, clips: body.clips, project: updated };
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
