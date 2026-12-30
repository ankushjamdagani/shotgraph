import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { placeIdSchema } from '../domain/builtPlace.js';
import { approvedCamerasAt, keyOfTarget, setCameraKey } from '../domain/setCameras.js';
import { setChanges, setChangeSentence } from '../domain/setChanges.js';
import { keepCamera, mayKeep } from '../domain/shotRehearsal.js';
import { recheckCameras, setRecord } from '../services/recheckCameras.js';
import { checkDrawnCameras } from '../services/placeBuild/checkViews.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { asStep } from '../services/projectUndo.js';

export interface SetCameraRouteDeps {
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

const BASE = '/api/projects/:id/built-places/:placeId';
export const CHECK_CAMERAS_ROUTE = `${BASE}/check-cameras`;
const fail = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
/** `cameras` are named by their `setCameraKey`. */
const keepBody = z.object({ versionId: placeIdSchema, cameras: z.array(z.string().min(1)).min(1).max(500), revision: z.number().int().nonnegative().optional() }).strict();

/** The approved cameras in a 3D set after it changed: which still fit, which need a look. */
export function registerSetCameraRoutes(server: FastifyInstance, deps: SetCameraRouteDeps): void {
  async function find(params: unknown) {
    const { id, placeId } = params as { id: string; placeId: string };
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) throw fail('Project not found', 404);
    const record = await setRecord(project, placeId);
    if (!record) throw fail('3D set not found', 404);
    return { project, placeId, record };
  }

  async function list(params: unknown) {
    const { project, placeId, record } = await find(params);
    const { versionId, plans } = record;
    const cameras = recheckCameras(project, placeId, record);
    // Cameras can stem from several versions. The sentence tells what changed for most of them.
    const versions = cameras.flatMap(({ from, fit }) => from && from !== versionId && fit.fit !== 'made_without_set' ? [from] : []);
    const from = versions.sort((a, b) => versions.filter((v) => v === b).length - versions.filter((v) => v === a).length)[0];
    const before = from && plans[from], after = plans[versionId];
    return { versionId, cameras, changes: before && after ? setChangeSentence(setChanges(before, after)) : '' };
  }

  server.get(`${BASE}/cameras`, (req) => list(req.params));

  /** Holds the unchecked cameras against the real shapes of a detailed set. It saves nothing in the project. */
  server.post(CHECK_CAMERAS_ROUTE, async (req) => {
    const { project, placeId } = await find(req.params);
    await checkDrawnCameras(project, placeId);
    return list(req.params);
  });

  /** Accepts the set as it is now for the cameras that still fit. Nothing else about them is accepted. */
  server.post(`${BASE}/keep-cameras`, async (req, reply) => {
    const { versionId: seen, cameras: wanted } = keepBody.parse(req.body);
    const { project, placeId, record } = await find(req.params);
    if (seen !== record.versionId) return reply.code(422).send({ error: 'The 3D set changed again. Look at the list once more.' });
    const fits = new Set(recheckCameras(project, placeId, record).filter(({ fit }) => fit.fit === 'fits').map(setCameraKey));
    const keep = approvedCamerasAt(project, placeId).filter((target) => {
      const key = keyOfTarget(target);
      return wanted.includes(key) && fits.has(key) && mayKeep(project, target.previs, target.plan.id, target.camera).ok;
    });
    if (!keep.length) return reply.code(422).send({ error: 'None of these cameras still fits. Open them to see why.' });
    for (const { previs, plan, camera } of keep) keepCamera(project, previs, plan.id, camera);
    await ProjectService.saveProject(project, undefined, asStep(req.headers, {
      label: `Kept ${keep.length} ${keep.length === 1 ? 'camera' : 'cameras'} in ${project.builtPlaces![placeId].name}`,
    }));
    return { success: true, project, kept: keep.map(keyOfTarget) };
  });
}
