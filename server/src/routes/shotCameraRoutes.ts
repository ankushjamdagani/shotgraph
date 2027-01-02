import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { cameraBodySchema } from '../domain/cameraPackage.js';
import { actionMarkSchema, invalidActionMarks, sortActionMarks } from '../domain/generationTiming.js';
import { reframe } from '../domain/reframe.js';
import { seedPrevisShot } from '../domain/rehearsalIntent.js';
import { stableStringify } from '../domain/shotBundle.js';
import { addCamera, camerasBeingMade, camerasHere, isUntouched, notInSet, planFacts, removeCamera, setVersionSeen, shotLocation } from '../domain/shotCameras.js';
import { shotBuiltPlace } from '../domain/placeStaging.js';
import { keepCamera, mayKeep, snapshotChange } from '../domain/shotRehearsal.js';
import { cameraChanges, shotLayout, withPlace } from '../domain/shotSet.js';
import { approveCamera, cameraPathSchema, cameraToCheck, checkAgainstSet, type ApprovalRefusal } from '../services/cameraApproval.js';
import { saveShotLayout, isPrevisJobRunning, isShotBeingSetUp, reserveCameraJob, startCameraJob, locatedSet } from '../services/previsBatch.js';
import { readGeometry, setFit, setRecord } from '../services/recheckCameras.js';
import { drawnProblems } from '../services/placeBuild/checkViews.js';
import { viewKey } from '../services/placeBuild/viewQuestion.js';
import { cameraProblemWords, type CameraProblem } from '../services/shotCamera/check.js';
import { cameraFitWords } from '../services/shotCamera/fitWords.js';
import { planOfCamera, setOfShot } from '../services/placeShot.js';
import { lightRigSchema } from '../domain/scene.js';
import { SETS_MISSING, skippedShotWords } from '../domain/cameraReasons.js';
import { layoutByHand } from '../services/cameraByHand.js';
import { needsNoCamera } from '../domain/shotSpec.js';
import { previsLayoutSchema } from '../services/previsLayout.js';
import { ProjectService, type FilmProject, type ShotCamera } from '../services/projectService.js';
import { asStep, type StepInfo } from '../services/projectUndo.js';
import { ensurePrevisShot } from '../services/scenePrevisNode.js';
import { takesPictures } from '../runners/modelRunner.js';
import { currentTraceId } from '../observability/trace.js';

export interface ShotCameraRouteDeps {
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
}

/** Stands for the camera in use, or for the first one, which is then made from the plan. */
export const IN_USE = 'in-use';

const BASE = '/api/projects/:id/nodes/:previsId/shots/:planId';
/** It decides by the layout an edit started from, so the general check of the project's revision leaves it out. */
export const CAMERA_BLOCKING_ROUTE = `${BASE}/cameras/:cameraId/blocking`;

const fail = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
const revision = z.number().int().nonnegative();

type Params = { id: string; previsId: string; planId: string; cameraId?: string };

export function registerShotCameraRoutes(server: FastifyInstance, deps: ShotCameraRouteDeps): void {
  async function find(req: FastifyRequest, asked?: number) {
    const { id, previsId, planId, cameraId } = req.params as Params;
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const previs = project?.nodes[previsId];
    const scene = project?.nodes[previs?.parentId ?? ''];
    const plan = scene?.shotList?.find(entry => entry.id === planId);
    if (!project || previs?.stage !== 'previs' || !scene || !plan) throw fail('Shot plan not found in this Previs.', 404);
    if (asked !== undefined && asked !== (project.revision ?? 0)) throw fail('The project changed. Reopen the camera before saving.', 409);
    const shot = previs.previsShots?.[planId];
    // Left behind when the server stopped before its job was done.
    for (const { id: lost, making } of shot?.cameras ?? []) {
      if (making && !isPrevisJobRunning(making)) removeCamera(shot!, lost, shotLocation(project, previs, planId));
    }
    const locationId = shotLocation(project, previs, planId);
    const placeName = (place: string) => project.assets?.[place]?.name ?? 'another place';
    const name = plan.label || 'a shot';
    const save = (label: string, info: Partial<StepInfo> = {}) =>
      ProjectService.saveProject(project, asStep(req.headers, { label, detail: scene.title, ...info }));
    return { project, projectRoot, previs, scene, plan, planId, cameraId, shot, locationId, placeName, name, save };
  }

  /** A camera of the shot that can be worked on now: not one still being made, and not one of another place. */
  async function findCamera(req: FastifyRequest, asked?: number) {
    const found = await find(req, asked);
    const { project, previs, scene, plan, cameraId, locationId, placeName } = found;
    if (cameraId === IN_USE) return { ...found, ...ensurePrevisShot(project, previs, scene, plan) };
    const { shot } = found;
    const camera = shot?.cameras.find(entry => entry.id === cameraId);
    if (!shot || !camera) throw fail('This camera is gone.', 404);
    if (camera.making) throw fail(`Camera ${camera.number} is still being made.`, 422);
    if (!camerasHere(shot, locationId).includes(camera)) {
      throw fail(`Camera ${camera.number} was made for ${placeName(camera.locationId)}. Move the shot back there to use it.`, 422);
    }
    return { ...found, shot, camera };
  }

  /**
   * What the drawn shapes of a detailed set say about a camera as it is saved now. It takes a moment the first time, so the
   * project is read again after it.
   */
  async function lookedAt(req: FastifyRequest) {
    for (let attempt = 0; ; attempt += 1) {
      const found = await findCamera(req);
      const { project, previs, plan, camera } = found;
      const place = shotBuiltPlace(project, previs, plan, camera.id);
      const set = await planOfCamera(project, previs, plan, camera.id);
      const detailed = place && project.builtPlaces?.[place.placeId]?.versions.find(({ id }) => id === place.versionId)?.kind === 'detail';
      let held;
      try {
        held = detailed && set && !notInSet(project, previs, plan.id, camera) ? cameraToCheck(project, found) : undefined;
      } catch {
        // It cannot be filmed as it is saved. Approval says why.
      }
      if (!place || !set || !held) return { ...found, set, drawn: [] };
      const known = (await readGeometry(project.projectRoot, place.placeId, place.versionId))[viewKey(held)];
      if (known) return { ...found, set, drawn: known };
      // Somebody keeps changing it, or the browser that looks is not there.
      if (attempt >= 2) return { ...found, set, drawn: undefined };
      await drawnProblems(project, place.placeId, place.versionId, set, [held]).catch((error: unknown) => {
        req.log.warn({ err: error }, 'A camera could not be held against the drawn 3D set.');
        attempt = 2;
      });
    }
  }
  const drawnInTheWay = (drawn: CameraProblem[] | undefined) => {
    const reasons = drawn?.filter(({ severity }) => severity === 'block').map((problem) => ({ ...problem, message: cameraProblemWords(problem) })) ?? [];
    return reasons.length ? { error: 'The camera runs into its 3D set.', reasons: reasons.map(({ message }) => message), issues: reasons } : undefined;
  };

  const cameraName = (camera: ShotCamera, name: string) => `camera ${camera.number} of ${name}`;

  server.post(`${BASE}/cameras`, async (req, reply) => {
    const input = z.union([
      z.object({ copyOf: z.string().min(1), revision: revision.optional() }).strict(),
      z.object({
        fromPlan: z.literal(true), revision: revision.optional(),
        /** A camera whose size, side, height, lens, move and length the new one keeps. */
        like: z.string().min(1).optional(),
        /** The sketch of the shot whose framing the new one takes over, and the model that looks at it. */
        framing: z.object({ sketchId: z.string().min(1), engine: z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']), model: z.string().min(1).optional() }).strict().optional(),
      }).strict(),
      // For somebody who places everything: the cast stands there already, and no model is asked.
      z.object({ byHand: z.literal(true), revision: revision.optional() }).strict(),
      // For somebody who only opens Camera: a shot in a set that has no camera yet gets its first one.
      z.object({ ifNone: z.literal(true) }).strict(),
    ]).parse(req.body);
    if ('ifNone' in input) {
      const { project, projectRoot, previs, scene, plan, planId } = await find(req);
      const set = needsNoCamera(plan) ? undefined : await setOfShot(project, scene, plan);
      if (set && !set.plan) {
        const { locationId = '' } = locatedSet(project, scene, plan);
        return reply.code(409).send({
          error: skippedShotWords('set.no_plan', project.builtPlaces?.[set.placeId]?.name), code: SETS_MISSING,
          needsDecision: [{ locationId, name: project.assets?.[locationId]?.name ?? 'this place' }],
        });
      }
      if (!set?.plan) return { success: true, project };
      const { jobId, release } = reserveCameraJob();
      let made: { cameraId: string; inUseAtClick: string | undefined } | undefined;
      try {
        // Looking and adding are one write, so two of these at once make one camera.
        const saved = await ProjectService.mutateProject(projectRoot, (fresh) => {
          const freshPrevis = fresh.nodes[previs.id], freshScene = fresh.nodes[scene.id];
          const freshPlan = freshScene?.shotList?.find(entry => entry.id === planId);
          if (!freshPrevis || !freshPlan || needsNoCamera(freshPlan) || isShotBeingSetUp(fresh.id, scene.id, planId, previs.id)) return false;
          // The set was read before this write, and may have gone or changed since.
          const now = locatedSet(fresh, freshScene, freshPlan);
          if (now.placeId !== set.placeId || now.versionId !== set.versionId) return false;
          const locationId = shotLocation(fresh, freshPrevis, planId);
          const shot = (freshPrevis.previsShots ??= {})[planId] ??= { cameras: [], lastNumber: 0 };
          if (camerasBeingMade(shot, locationId).some(({ making }) => isPrevisJobRunning(making!))) return false;
          const here = camerasHere(shot, locationId);
          // One that was only looked at is still as the plan made it, so it is the one to set up.
          if (here.some(entry => !isUntouched(entry, freshPlan))) return false;
          const seed = {
            ...seedPrevisShot(freshPlan, freshScene.artifacts.metadata?.aspectRatio, fresh.aspectRatio), locationId, madeFor: planFacts(freshPlan), making: jobId,
          };
          // Nobody worked on the one that is there, but it may be from an older plan, or from before the scene had a location.
          const camera = here.length ? Object.assign(here.at(-1)!, seed) : addCamera(shot, seed);
          made = { cameraId: camera.id, inUseAtClick: shot.inUse };
        }, { historyLabel: `Started the first camera of ${plan.label || 'a shot'}` });
        if (!made) return { success: true, project: saved };
        const job = startCameraJob({ project: saved, projectRoot, jobId, previsId: previs.id, planId, ...made, onlyInSet: true });
        return { success: true, project: saved, cameraId: made.cameraId, job };
      } finally {
        release();
      }
    }
    if ('byHand' in input) {
      const { project, previs, scene, plan, planId, locationId, name, save } = await find(req, input.revision);
      const set = await setOfShot(project, scene, plan);
      if (set && !set.plan) throw fail(skippedShotWords('set.no_plan', project.builtPlaces?.[set.placeId]?.name), 422);
      const shot = (previs.previsShots ??= {})[planId] ??= { cameras: [], lastNumber: 0 };
      const last = camerasHere(shot, locationId).at(-1);
      // Somebody worked on one meanwhile, for example in another window.
      if (last && !isUntouched(last, plan)) return { success: true, project, cameraId: last.id };
      const start = { ...seedPrevisShot(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio), locationId, madeFor: planFacts(plan),
        ...(set ? { stagedIn: { placeId: set.placeId, versionId: set.versionId } } : { floor: true as const }) };
      const camera = last ? Object.assign(last, start) : addCamera(shot, start);
      shot.inUse = camera.id;
      plan.noCamera = false;
      const layout = layoutByHand(project, previs, scene, plan, camera, set?.plan);
      if (layout) camera.changes = cameraChanges(project, previs, scene.shotList, planId, camera, layout);
      await save(`Set up ${cameraName(camera, name)} by hand`);
      return { success: true, project, cameraId: camera.id };
    }
    if ('fromPlan' in input) {
      const { project, projectRoot, previs, scene, plan, planId, locationId, name, save } = await find(req, input.revision);
      const shot = (previs.previsShots ??= {})[planId] ??= { cameras: [], lastNumber: 0 };
      if (camerasBeingMade(shot, locationId).length) throw fail('A camera is already being made for this shot.', 422);
      const like = input.like === undefined ? undefined : camerasHere(shot, locationId).find(({ id }) => id === input.like);
      if (input.like !== undefined && !like) throw fail('This camera is gone.', 404);
      const sketch = input.framing && [plan.frame, ...(plan.frameTakes ?? [])].find((frame) => frame?.id === input.framing!.sketchId);
      if (input.framing) {
        if (!sketch?.mediaUrl) throw fail('This sketch is gone.', 404);
        if (!takesPictures(input.framing.engine)) throw fail('This model takes no pictures. Choose Codex.', 422);
        const set = await setOfShot(project, scene, plan);
        if (!set?.plan) throw fail(skippedShotWords(set ? 'set.no_plan' : 'set.missing', project.assets?.[locationId]?.name), 422);
      }
      const kept = like && shotLayout(project, previs, scene.shotList, planId, like.id)?.camera;
      const seed = seedPrevisShot(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
      if (like) {
        // Where it stood means nothing in the set.
        const { path: _path, cameraOffset: _camera, targetOffset: _target, ...settings } = structuredClone(like.camera ?? {});
        Object.assign(seed, { camera: { ...seed.camera, ...settings }, plannedDurationSec: like.plannedDurationSec ?? seed.plannedDurationSec });
      }
      const { jobId, release } = reserveCameraJob(), inUseAtClick = shot.inUse;
      const camera = addCamera(shot, { ...seed, locationId, madeFor: planFacts(plan), making: jobId });
      plan.noCamera = false;
      try {
        await save(`Made ${cameraName(camera, name)} from ${sketch ? 'its sketch' : 'the plan'}`, inUseAtClick ? { cameraBefore: { previsId: previs.id, planId, cameraId: inUseAtClick } } : {});
        const job = startCameraJob({ project, projectRoot, jobId, previsId: previs.id, planId, cameraId: camera.id, inUseAtClick,
          ...(kept ? { keep: { side: kept.side, angle: kept.angle } } : {}),
          ...(sketch?.mediaUrl ? { framing: { path: sketch.mediaUrl, engine: input.framing!.engine, model: input.framing!.model } } : {}) });
        return { success: true, project, cameraId: camera.id, job };
      } finally {
        release();
      }
    }
    (req.params as Params).cameraId = input.copyOf;
    const { project, shot, camera: source, name, save } = await findCamera(req, input.revision);
    const { id: _id, number: _number, approvedRehearsal: _approved, asMade: _asMade, ...settings } = structuredClone(source);
    const camera = addCamera(shot, settings);
    await save(`Added ${cameraName(camera, name)}`);
    return { success: true, project, cameraId: camera.id };
  });

  server.post(`${BASE}/cameras/:cameraId/use`, async (req) => {
    const { project, shot, camera, name, save } = await findCamera(req);
    if (shot.inUse !== camera.id) {
      shot.inUse = camera.id;
      await save(`Changed to ${cameraName(camera, name)}`);
    }
    return { success: true, project, cameraId: camera.id };
  });

  server.patch(`${BASE}/cameras/:cameraId`, async (req, reply) => {
    const input = z.object({
      revision,
      camera: z.object({ path: cameraPathSchema.optional(), cameraBody: cameraBodySchema.nullish().transform(value => value ?? undefined) }).passthrough().optional(),
      plannedDurationSec: z.number().finite().positive().max(300).optional(),
      actionMarks: z.array(actionMarkSchema).max(40).optional(),
      /** Someone without a place whom this shot does without. */
      leaveOut: z.string().optional(),
    }).strict().parse(req.body);
    const { project, previs, scene, plan, planId, camera, name, save } = await findCamera(req, input.revision);
    const duration = input.plannedDurationSec ?? camera.plannedDurationSec;
    if (input.actionMarks && typeof duration === 'number' && invalidActionMarks(input.actionMarks, duration).length > 0) {
      return reply.code(422).send({ error: `Action marks must fall within the ${duration.toFixed(2)}s shot.` });
    }
    if (input.camera) {
      const { cameraBody, ...settings } = input.camera;
      const before = camera.camera ?? seedPrevisShot(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio).camera;
      camera.camera = { ...settings, ...(cameraBody ? { cameraBody } : {}) } as NonNullable<ShotCamera['camera']>;
      const layout = shotLayout(project, previs, scene.shotList, planId, camera.id);
      if (layout?.camera) {
        const framing = reframe(layout, plan, before, camera.camera, project.assets);
        if (framing !== layout.camera) {
          camera.changes = cameraChanges(project, previs, scene.shotList, planId, camera, { ...layout, camera: framing });
        }
      }
    }
    if (input.plannedDurationSec !== undefined) camera.plannedDurationSec = input.plannedDurationSec;
    if (input.actionMarks) camera.actionMarks = sortActionMarks(input.actionMarks);
    if (input.leaveOut) {
      camera.unplaced = camera.unplaced?.filter((person) => person.name !== input.leaveOut);
      if (!camera.unplaced?.length) delete camera.unplaced;
    }
    await save(`Changed ${cameraName(camera, name)}`);
    return { success: true, project, cameraId: camera.id };
  });

  /** Light for this camera alone. Null gives it the light of every shot at its place again, which `place` changes in the same step. */
  server.put(`${BASE}/cameras/:cameraId/light`, async (req) => {
    const input = z.object({ lightRig: lightRigSchema.nullable(), place: lightRigSchema.nullable().optional() }).strict().parse(req.body);
    const { project, previs, plan, camera, name, save } = await findCamera(req);
    if (input.place !== undefined) Object.assign(previs, withPlace(previs, plan.locationId, { lightRig: input.place ?? undefined }));
    if (input.lightRig) camera.lightRig = input.lightRig;
    else delete camera.lightRig;
    await save(`Changed the light of ${cameraName(camera, name)}`);
    return { success: true, project, cameraId: camera.id };
  });

  server.put(CAMERA_BLOCKING_ROUTE, async (req, reply) => {
    const input = z.object({
      blocking: previsLayoutSchema,
      revision,
      /** The layout the edit started from. Other writes raise the revision too, so this decides whether it still fits. */
      base: previsLayoutSchema.nullable().optional(),
    }).strict().parse(req.body);
    const { project, previs, scene, planId, camera, name, save } = await findCamera(req);
    const stored = shotLayout(project, previs, scene.shotList, planId, camera.id);
    const untouched = input.base !== undefined && stableStringify(stored ?? null) === stableStringify(input.base);
    if (input.revision !== (project.revision ?? 0) && !untouched) {
      return reply.code(409).send({ error: 'The project changed. Reopen blocking before saving.' });
    }
    saveShotLayout(project, previs.id, { blocking: input.blocking, planId, cameraId: camera.id, requestTraceId: currentTraceId() });
    await save(`Moved people or things in ${name}`);
    return { success: true, project, cameraId: camera.id };
  });

  server.delete(`${BASE}/cameras/:cameraId`, async (req, reply) => {
    const { project, shot, locationId, cameraId, name, save } = await find(req);
    const camera = shot?.cameras.find(entry => entry.id === cameraId);
    if (!shot || !camera) return reply.code(404).send({ error: 'This camera is gone.' });
    if (camera.making) return reply.code(422).send({ error: `Camera ${camera.number} is still being made. Cancel it first.` });
    if (shot.approved === camera.id) return reply.code(422).send({ error: 'Take back approval first.' });
    removeCamera(shot, camera.id, locationId);
    await save(`Deleted ${cameraName(camera, name)}`);
    return { success: true, project };
  });

  // Approving a camera locks its framing and timing. The first approval of a shot creates its Shot node.
  server.post(`${BASE}/cameras/:cameraId/approve`, async (req, reply) => {
    const found = await lookedAt(req);
    const { project, camera, name, save, drawn } = found;
    const inTheWay = drawnInTheWay(drawn);
    if (inTheWay) return reply.code(422).send(inTheWay);
    try {
      const { shotId, warnings, first } = approveCamera(project, found);
      await save(first ? `Approved ${cameraName(camera, name)} and created its Shot` : `Approved ${cameraName(camera, name)}`, { keepsShots: true });
      return { success: true, project, warnings, shotId, cameraId: camera.id };
    } catch (error) {
      const { details } = error as ApprovalRefusal;
      if (!details) throw error;
      return reply.code(422).send(details);
    }
  });

  /** The snapshot, frames and takes stay, but nothing new is made from them until a camera is approved again. */
  server.post(`${BASE}/unapprove`, async (req) => {
    const { project, shot, name, save } = await find(req);
    if (shot?.approved) {
      delete shot.approved;
      await save(`Took back the approval of ${name}`);
    }
    return { success: true, project };
  });

  server.post(`${BASE}/cameras/:cameraId/keep`, async (req, reply) => {
    const found = await lookedAt(req);
    const { project, previs, plan, planId, shot, camera, name, save, drawn } = found;
    const may = mayKeep(project, previs, planId, camera);
    if (!may.ok) return reply.code(422).send({ error: may.reason });
    // A plan that changed can be accepted from here. A set that changed only if the camera still fits it.
    const place = camera.approvedRehearsal && shotBuiltPlace(project, previs, plan, camera.id);
    if (place && place.versionId !== setVersionSeen(camera) && snapshotChange(project, previs, planId, camera) !== 'current') {
      const fit = setFit(project, place.placeId, found, (await setRecord(project, place.placeId, camera))!);
      if (fit.fit !== 'fits') return reply.code(422).send({ error: `The 3D set changed. ${cameraFitWords(fit)} Look at it and approve it again.` });
    }
    // Keeping the approved camera makes its approval count again, so the set gets the same say as on approval.
    if (shot.approved === camera.id) {
      const inTheWay = drawnInTheWay(drawn);
      if (inTheWay) return reply.code(422).send(inTheWay);
      try {
        checkAgainstSet(project, found);
      } catch (error) {
        const { details } = error as ApprovalRefusal;
        if (!details) throw error;
        return reply.code(422).send(details);
      }
    }
    keepCamera(project, previs, planId, camera);
    await save(`Kept ${cameraName(camera, name)}`);
    return { success: true, project, cameraId: camera.id };
  });
}
