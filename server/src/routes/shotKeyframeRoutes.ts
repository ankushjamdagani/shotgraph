import { madeWithCamera } from '../domain/shotBundleReadiness.js';
import { planSignature, shotCastSignature } from '../domain/shotBundleReadiness.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { listWorkflows } from '../services/comfyWorkflows.js';
import { prepareChange, type PreparedChange } from '../services/frameChange.js';
import { basedOnImport, frameChangeSchema, frameRefinementSchema, inCut, type KeyframeEnd, type ShotKeyframes } from '../domain/storyboard.js';
import { planById, resolvePlan } from '../domain/shotPlan.js';
import { currentTraceId } from '../observability/trace.js';
import { shotApprovalState, shotKeyframeFreshness } from '../services/frameFreshness.js';
import { recordFailedAttemptSafely } from '../services/generationLedger.js';
import { resolveModelForProvider } from '../services/imageProviders.js';
import { emitJobChange } from '../services/jobEvents.js';
import { asStep } from '../services/projectUndo.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { adoptRehearsal, createShot } from '../services/shotCreation.js';
import { cameraWithdrawn, shotRehearsalState } from '../services/shotRehearsalState.js';
import { buildStoryboardFramePrompt, framePromptCut, referenceLimit, resolveShotComposition } from '../services/storyboardFramePrompt.js';
import { persistStoryboardFrame, shotFingerprint, updateShotFrame } from '../services/storyboardFrames.js';
import { END_ERROR, generateFrame, resolveProvider } from '../services/frameGeneration.js';
import { keyframeStyleGate } from '../services/styleConflictInputs.js';
import {
  findStoryboardJob, frameOptionsSchema, registerKeyframeJob, type KeyframeJob, type StoryboardRouteDeps,
} from './storyboardRoutes.js';

const whichSchema = z.enum(['start', 'end']);
const generate = frameOptionsSchema.extend({ which: whichSchema, direction:z.string().trim().max(1000).optional(), refinement:frameRefinementSchema.optional(), requestId: z.string().min(1).max(120).optional() });
const change = generate.extend({ ...frameChangeSchema.shape, marked: z.string().optional() })
  .refine(input => input.direction || input.notes.length, 'Write a direction or a note.');
const batch = generate.extend({
  scope: z.enum(['default', 'selected', 'all']), planIds: z.array(z.string().min(1)).optional(),
  onlyMissing: z.boolean().default(true), which: z.enum(['start', 'end', 'both']).optional(),
});
type Batch = z.infer<typeof batch>;
type Params = { id: string; shotId: string };
type SceneParams = { id: string; sceneId: string };

function fail(message: string, statusCode = 422): never {
  throw Object.assign(new Error(message), { statusCode });
}

function target(project: FilmProject, id: string) {
  const found = resolvePlan(project, id);
  const shot = project.nodes[id];
  if (!found || shot?.stage !== 'shot') fail('Shot or plan not found.', 404);
  return { ...found, shot };
}

function keysFor(shot: VersionNode): ShotKeyframes {
  return shot.keyframes ??= { takes: [], selection: {} };
}

const NO_CAMERA = 'No camera is approved for this shot. Approve one first.';

/** Frames being made or waiting for it, as `project/shot/end`. A batch leaves them to the job that has them. */
const claimed = new Map<string, number>();

function batchPlan(project: FilmProject, sceneId: string, input: Batch) {
  const board = project.nodes[sceneId];
  if (board?.stage !== 'scene') fail('Scene not found.', 404);
  let skipped = 0;
  const panels = (board.shotList ?? []).filter(panel =>
    input.scope === 'selected' ? input.planIds?.includes(panel.id) : input.scope === 'all' || inCut(panel)
  ).map(panel => {
    const shot = planById(project, sceneId, panel.id)?.shot;
    const keys = shot?.keyframes;
    const requested: KeyframeEnd[] = input.which === 'both' || (!input.which && (keys?.endFrame ?? panel.endFrame) === 'wanted')
      ? ['start', 'end'] : [input.which ?? 'start'];
    const ends = requested.filter(which => {
      if (shot && cameraWithdrawn(project, shot)) return false;
      if (!shot || !keys) return true;
      const field = `${which}FrameId` as const;
      const selected = keys.takes.find(t => t.which === which && t.id === keys.selection[field]);
      const approved = keys.takes.find(t => t.which === which && t.id === keys.approval?.[field]);
      const fresh = (frame: typeof selected) => shotKeyframeFreshness(project, shot, frame, which) === 'fresh';
      return !((selected && basedOnImport(selected)) || (approved && basedOnImport(approved)) || fresh(approved) || (input.onlyMissing && fresh(selected)));
    });
    skipped += requested.length - ends.length;
    return { planId: panel.id, shotId: shot?.id, willCreateShot: !shot, ends };
  });
  return { panels, skipped };
}

export function registerShotKeyframeRoutes(server: FastifyInstance, deps: StoryboardRouteDeps) {
  const url = '/api/projects/:id/nodes/:shotId/keyframes';
  const sceneUrl = '/api/projects/:id/nodes/:sceneId/keyframes';
  async function load(id: string) {
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) fail('Project not found.', 404);
    return { project, projectRoot };
  }

  /** The project as it is once the shot takes over the newest approved camera, which it does when a frame is made. */
  function withNewestCamera(loaded: FilmProject, shotId: string) {
    const project = { ...loaded, nodes: { ...loaded.nodes, [shotId]: structuredClone(loaded.nodes[shotId]) } };
    const { shot } = target(project, shotId);
    if (shotRehearsalState(project, shot).kind === 'update_available') adoptRehearsal(project, shot);
    return project;
  }
  function nextComposition(loaded: FilmProject, shotId: string) {
    const project = withNewestCamera(loaded, shotId);
    const { shot } = target(project, shotId);
    return { start: resolveShotComposition(project, shot, 'start')?.path, end: resolveShotComposition(project, shot, 'end')?.path };
  }

  server.get<{ Params: Params }>(url + '/status', async ({ params }) => {
    const { project } = await load(params.id);
    const { shot } = target(project, params.shotId);
    return {
      approval: shotApprovalState(project, shot), rehearsal: shotRehearsalState(project, shot),
      composition: { start: resolveShotComposition(project, shot, 'start')?.path, end: resolveShotComposition(project, shot, 'end')?.path },
      ...(shotRehearsalState(project, shot).kind === 'update_available' ? { next: nextComposition(project, params.shotId) } : {}),
      takes: Object.fromEntries((shot.keyframes?.takes ?? []).map(t => [t.id, shotKeyframeFreshness(project, shot, t, t.which!)])),
    };
  });

  /** What a frame would be sent if it were made now, with words and pictures that are not saved yet. Writes nothing. */
  server.post<{ Params: Params }>(url + '/inputs', async ({ params, body }) => {
    const input = z.object({ which: whichSchema, providerId: z.string().min(1).max(80).optional(), refinement: frameRefinementSchema.optional() }).strict().parse(body);
    const { project: loaded } = await load(params.id);
    const project = withNewestCamera(loaded, params.shotId);
    const { shot, plan, planOwner } = target(project, params.shotId);
    const capabilities = input.providerId ? deps.imageRegistry.get(input.providerId).capabilities : undefined;
    const cut = framePromptCut(project, planOwner, plan, shot);
    const built = buildStoryboardFramePrompt({
      ...cut, which: input.which, panel: plan, style: 'cinematic_frame', keyframe: true,
      supportedAspectRatios: capabilities?.aspectRatios ?? [], aspectRatio: plan.aspectRatio, refinement: input.refinement,
      composition: resolveShotComposition(project, shot, input.which),
      ...(capabilities ? { referenceLimit: referenceLimit(capabilities) } : {}),
    });
    return {
      before: cut.before, pictures: built.pictures!, prompt: built.prompt, negative: built.negativePrompt,
      sections: built.sections.map(({ key, text }) => ({ key, text })),
    };
  });

  /** Frame-approval status of every Shot, for card badges. Exact rules need server-only hashing. */
  server.get<{ Params: { id: string } }>('/api/projects/:id/shot-approvals', async ({ params }) => {
    const { project } = await load(params.id);
    const approvals: Record<string, ReturnType<typeof shotApprovalState>['status']> = {};
    for (const node of Object.values(project.nodes)) {
      if (node.stage === 'shot') approvals[node.id] = shotApprovalState(project, node).status;
    }
    return { approvals, revision: project.revision ?? 0 };
  });

  server.post<{ Params: Params }>(url + '/select', async ({ params, body, headers }) => {
    const { which, frameId } = z.object({ which: whichSchema, frameId: z.string().min(1) }).strict().parse(body);
    const { project: loaded, projectRoot } = await load(params.id);
    const name = loaded.nodes[params.shotId]?.title ?? 'a shot';
    const project = await ProjectService.mutateProject(projectRoot, fresh => {
      const keys = keysFor(target(fresh, params.shotId).shot);
      if (!keys.takes.some(t => t.which === which && t.id === frameId)) fail('Choose a take for the requested end.');
      keys.selection[`${which}FrameId`] = frameId;
    }, asStep(headers, { label: `Picked another ${which} frame of ${name}` }));
    return { success: true, project };
  });

  server.post<{ Params: Params }>(url + '/end-intent', async ({ params, body, headers }) => {
    const { endFrame } = z.object({ endFrame: z.enum(['none', 'wanted']) }).strict().parse(body);
    const { project: loaded, projectRoot } = await load(params.id);
    const name = loaded.nodes[params.shotId]?.title ?? 'a shot';
    const project = await ProjectService.mutateProject(projectRoot, fresh => {
      const keys = keysFor(target(fresh, params.shotId).shot);
      keys.endFrame = endFrame;
      // A take must not end on a picture somebody took out.
      if (endFrame === 'none') delete keys.approval?.endFrameId;
    }, asStep(headers, { label: `${endFrame === 'wanted' ? 'Asked for' : 'Left out'} an end frame of ${name}` }));
    return { success: true, project };
  });

  server.post<{ Params: Params }>('/api/projects/:id/nodes/:shotId/keyframe-approval', async ({ params, body }, reply) => {
    const input = z.object({
      approved: z.boolean(), startFrameId: z.string().min(1).optional(), endFrameId: z.string().min(1).optional(),
      acknowledgeStyleConflict: z.boolean().optional(),
    }).strict().parse(body);
    const { project: loaded, projectRoot } = await load(params.id);
    const name = loaded.nodes[params.shotId]?.title ?? 'a shot';
    let conflict: ReturnType<typeof keyframeStyleGate> | undefined;
    const project = await ProjectService.mutateProject(projectRoot, fresh => {
      const { shot, plan, planOwner } = target(fresh, params.shotId);
      const keys = keysFor(shot);
      if (!input.approved) { delete keys.approval; return; }
      const { startFrameId, endFrameId } = input;
      if (!startFrameId || !keys.takes.some(t => t.which === 'start' && t.id === startFrameId)) fail('Choose a start keyframe.');
      if ((keys.endFrame === 'wanted' || endFrameId) && !keys.takes.some(t => t.which === 'end' && t.id === endFrameId)) fail('Choose an end keyframe.');
      const gate = keyframeStyleGate(fresh, shot.id);
      if (gate.conflicts.length && !input.acknowledgeStyleConflict) { conflict = gate; return false; }
      keys.approval = {
        startFrameId, endFrameId, approvedAt: new Date().toISOString(), planSignature: planSignature(fresh, planOwner, plan),
        rehearsalId: shot.sourceRehearsal?.id, ...madeWithCamera(shot.sourceRehearsal), styleConflictFingerprint: gate.conflicts.length ? gate.fingerprint : undefined,
        castSignature: shotCastSignature(fresh, shot),
      };
    }, { historyLabel: `${input.approved ? 'Approved the frame' : 'Withdrew the approval'} of ${name}` });
    if (conflict) return reply.code(409).send({ success: false, code: 'style_conflict', error: 'The project style contradicts itself.', needsDecision: conflict.conflicts, ...conflict });
    return { success: true, project, approval: project.nodes[params.shotId].keyframes?.approval ?? null };
  });

  server.post<{ Params: Params }>('/api/projects/:id/nodes/:shotId/keyframe-approval/keep', async ({ params }, reply) => {
    const { projectRoot } = await load(params.id);
    let rejection: string | undefined;
    const project = await ProjectService.mutateProject(projectRoot, fresh => {
      const { shot } = target(fresh, params.shotId);
      const approval = shot.keyframes?.approval;
      if (!approval) { rejection = 'Nothing is approved.'; return false; }
      const rehearsalState = shotRehearsalState(fresh, shot);
      if (rehearsalState.kind === 'outdated') { rejection = 'Approve the camera again first.'; return false; }
      if (rehearsalState.kind === 'update_available') {
        adoptRehearsal(fresh, shot);
      }
      approval.keptFor = shotFingerprint(fresh, shot.id);
      approval.castSignature = shotCastSignature(fresh, shot);
    }, { historyLabel: 'Kept keyframe approval' });
    if (rejection) return reply.code(409).send({ success: false, error: rejection });
    return { success: true, project, approval: project.nodes[params.shotId].keyframes?.approval ?? null };
  });

  server.register(async scoped => {
    scoped.addContentTypeParser('multipart/form-data', { parseAs: 'buffer' }, async (req: FastifyRequest, bytes: Buffer) => {
      const form = await new Response(new Uint8Array(bytes), { headers: { 'content-type': req.headers['content-type']! } }).formData();
      const file = form.get('file') ?? form.get('image');
      if (!file || typeof file === 'string') fail('Choose an image.', 400);
      return { which: form.get('which'), base64: Buffer.from(await file.arrayBuffer()).toString('base64') };
    });
    scoped.post<{ Params: Params }>(url + '/import', { bodyLimit: 17 * 1024 * 1024 }, async ({ params, body }) => {
      const { which, base64 } = z.object({ which: whichSchema, base64: z.string().min(1) }).strict().parse(body);
      const { project, projectRoot } = await load(params.id);
      const { shot, plan } = target(project, params.shotId);
      const bytes = Buffer.from(base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
      if (bytes.length > 12 * 1024 * 1024) fail('Frame image exceeds 12 MB.', 413);
      const fingerprint = shotFingerprint(project, shot.id);
      const frame = await persistStoryboardFrame({ projectRoot, nodeId: shot.id, planId: plan.id, bytes, source: 'imported',
        which, kind: 'keyframe', existingFrames: shot.keyframes?.takes, aspectRatio: plan.aspectRatio ?? project.aspectRatio });
      return { success: true, frame, mediaUrl: frame.mediaUrl, ...await updateShotFrame(projectRoot, shot.id, which, { frame, fingerprint }) };
    });
  });

  server.get<{ Params: SceneParams }>(sceneUrl + '/batch-preview', async ({ params, query }) => {
    const input = batch.extend({
      planIds: z.preprocess(v => typeof v === 'string' ? v.split(',') : v, batch.shape.planIds),
      onlyMissing: z.preprocess(v => v === 'false' ? false : v === 'true' ? true : v, batch.shape.onlyMissing),
    }).parse(query);
    const { project } = await load(params.id);
    return { panels: batchPlan(project, params.sceneId, input).panels };
  });

  async function enqueue(id: string, nodeId: string, input: Batch | z.infer<typeof generate> | z.infer<typeof change>) {
    const multiple = 'scope' in input;
    const key = JSON.stringify([id, nodeId, input.which, 'frameId' in input ? 'change' : 'make', input.requestId ?? ('frameId' in input ? nanoid() : input)]);
    const existing = findStoryboardJob(key);
    if (existing) return existing;
    const { project, projectRoot } = await load(id);
    let prepared: PreparedChange | undefined;
    if ('frameId' in input) {
      const { shot } = target(project, nodeId);
      const frame = shot.keyframes?.takes.find(t => t.id === input.frameId && t.which === input.which);
      const { frameId, direction, notes } = input;
      if (input.providerId === 'comfyui' && !(await listWorkflows(project)).some(workflow =>
        workflow && workflow.id === input.workflowId && workflow.kind === 'image' && workflow.reference)) fail('Choose a workflow that takes pictures.');
      prepared = await prepareChange(projectRoot, frame, { frameId, direction, notes },
        referenceLimit(deps.imageRegistry.get(input.providerId).capabilities), input.marked);
    } else if (!multiple) {
      const { shot } = target(project, nodeId);
      if (cameraWithdrawn(project, shot)) fail(NO_CAMERA);
      if (input.which === 'end' && !resolveShotComposition(project, shot, 'end')) {
        await updateShotFrame(projectRoot, shot.id, 'end', { error: END_ERROR });
        fail(END_ERROR);
      }
    }
    if (input.providerId === 'comfyui' && !input.workflowId) fail('Select a ComfyUI image workflow.', 400);
    resolveModelForProvider(deps.imageRegistry.get(input.providerId), input.modelId, 'explicit');
    const provider = await resolveProvider(deps, input.providerId);
    const snapshot = multiple ? await ProjectService.mutateProject(projectRoot, fresh => {
      const { panels } = batchPlan(fresh, nodeId, input);
      let changed = false;
      for (const row of panels) {
        const { shot, plan, planOwner } = planById(fresh, nodeId, row.planId)!;
        if (!shot) {
          createShot(fresh, planOwner, plan);
          changed = true;
          continue;
        }
        // A frame is drawn against the newest approved camera, never the one the Shot happened to hold.
        const rehearsal = row.ends.length ? shotRehearsalState(fresh, shot) : undefined;
        if (rehearsal?.kind !== 'update_available') continue;
        adoptRehearsal(fresh, shot);
        changed = true;
      }
      if (!changed) return false;
    }) : project;
    const concurrent = findStoryboardJob(key);
    if (concurrent) return concurrent;
    const { panels, skipped } = multiple ? batchPlan(snapshot, nodeId, input)
      : { panels: [{ shotId: nodeId, ends: [input.which] }], skipped: 0 };
    const claim = (shotId: string, which: KeyframeEnd) => `${id}/${shotId}/${which}`;
    const tasks = panels.flatMap(row => row.ends
      .filter(which => !multiple || !claimed.has(claim(row.shotId!, which)))
      .map(which => ({ ...target(snapshot, row.shotId!), which, fingerprint: shotFingerprint(snapshot, row.shotId!) })));
    const claims = tasks.map(task => claim(task.shot.id, task.which));
    for (const key of claims) claimed.set(key, (claimed.get(key) ?? 0) + 1);
    const now = new Date().toISOString();
    const { providerId, modelId, workflowId, style, aspectRatio } = input;
    const job: KeyframeJob = {
      id: 'sbj_' + nanoid(8), projectId: id, nodeId, kind: multiple ? 'keyframe-batch' : 'keyframe',
      status: 'queued', createdAt: now, updatedAt: now, traceId: currentTraceId(), requestId: input.requestId,
      changeOf: prepared?.frame.id, which: input.which, options: { providerId, modelId, workflowId, style, aspectRatio },
      counts: { skipped, failed: 0, completed: 0, stale: 0 },
      ...(multiple ? { items: [...new Set(tasks.map(task => task.plan.id))].map(planId => ({ nodeId, planId, status: 'queued' as const })) } : {}),
    };
    const run = async (signal: AbortSignal) => {
      for (const { shot, plan, planOwner, which, fingerprint } of tasks) {
        if (signal.aborted) return;
        const item = job.items?.find(entry => entry.planId === plan.id);
        if (item && item.status !== 'failed') item.status = 'running';
        emitJobChange(id);
        try {
          const frame = await generateFrame({
            projectRoot, project: snapshot, node: planOwner, panel: plan, provider,
            frameOptions: { ...job.options, change: prepared, keyframe: { shot, which, refinement:input.refinement ?? (input.direction ? {direction:input.direction}:undefined) }, signal },
          });
          if (signal.aborted) return;
          const { stale } = await updateShotFrame(projectRoot, shot.id, which, { frame, fingerprint, selected: shot.keyframes?.selection[`${which}FrameId`] ?? null });
          job.counts[stale ? 'stale' : 'completed']++;
          // The last of a shot's frames settles it, unless one failed.
          if (item && item.status !== 'failed' && tasks.filter(task => task.plan.id === plan.id).at(-1)?.which === which) item.status = 'done';
          if (!multiple) { job.frameId = frame.id; job.stale = stale; }
        } catch (error) {
          if (signal.aborted) return;
          job.counts.failed++;
          job.error = (error as Error).message;
          if (item) Object.assign(item, { status: 'failed', error: job.error });
          // The error kept with the shot speaks of a frame that is missing; a change that failed leaves its frame as it was.
          if (!prepared) await updateShotFrame(projectRoot, shot.id, which, { error: job.error }).catch(() => undefined);
          await recordFailedAttemptSafely(projectRoot, { attemptId: job.id + '-' + shot.id + '-' + which,
            kind: 'frame', nodeId: shot.id, ref: { planId: plan.id, which }, traceId: job.traceId,
            provider: providerId, error: job.error, target: which });
        }
        job.updatedAt = new Date().toISOString();
        emitJobChange(id);
      }
    };
    registerKeyframeJob(job, key, signal => run(signal).finally(() => {
      for (const key of claims) {
        const left = claimed.get(key)! - 1;
        if (left) claimed.set(key, left); else claimed.delete(key);
      }
    }));
    return job;
  }

  server.post<{ Params: Params }>('/api/projects/:id/nodes/:shotId/keyframes/change', { bodyLimit: 9 * 1024 * 1024 }, async ({ params, body }, reply) =>
    reply.code(202).send({ success: true, job: await enqueue(params.id, params.shotId, change.parse(body)) }));
  server.post<{ Params: Params }>(url, async ({ params, body }, reply) =>
    reply.code(202).send({ success: true, job: await enqueue(params.id, params.shotId, generate.parse(body)) }));
  server.post<{ Params: SceneParams }>(sceneUrl + '/batch', async ({ params, body }, reply) =>
    reply.code(202).send({ success: true, job: await enqueue(params.id, params.sceneId, batch.parse(body)) }));
}
