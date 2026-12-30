import fs from 'node:fs/promises';
import path from 'node:path';
import { placeFiles } from '../../domain/builtPlace.js';
import type { PlacePlan } from '../../domain/placePlan.js';
import { approvedCamerasAt, keyOfTarget, setCameraKey } from '../../domain/setCameras.js';
import { lookAtSavedPlace, type ShapeIds, type ViewAnswer } from '../builtPlaces.js';
import { cameraToCheck, type CameraToCheck } from '../cameraApproval.js';
import { atomicWrite, containedPath, serialized } from '../fileSafety.js';
import type { FilmProject } from '../projectService.js';
import { readGeometry, recheckCameras, setRecord } from '../recheckCameras.js';
import { cameraMoments, leadToSee, personAt, walkers, type CameraProblem } from '../shotCamera/check.js';
import { isDoor, setThingName } from '../shotCamera/ownership.js';
import { viewKey, viewQuestion } from './viewQuestion.js';

/** Real ground is uneven, and shoes have soles. */
const IN_THE_AIR = 0.2;
/** Below this it is ground, a road or a mat. */
const RISES = 0.3;

/** The same kinds of problems as against the plan's boxes, now from the shapes that are drawn. */
export function viewProblems({ layout, trajectory, plan, durationSec }: CameraToCheck, set: PlacePlan, answer: ViewAnswer): CameraProblem[] {
  const { even, all } = cameraMoments(trajectory, durationSec);
  const planned = new Map(set.objects.map((object) => [object.id, object]));
  const objectOf = (ids: ShapeIds) => ids.map((id) => planned.get(id)).find(Boolean);
  const nameOf = (ids: ShapeIds) => setThingName(objectOf(ids) ?? { ...set.objects[0], id: ids[0] ?? 'set' });
  // Ground, roads and what one passes through, such as the crown of a tree.
  const solid = (ids: ShapeIds) => objectOf(ids)?.solid !== false;
  const problems: CameraProblem[] = [];

  const said = new Set<string>();
  answer.path.forEach((shapes, i) => {
    for (const ids of shapes) {
      const object = objectOf(ids), what = nameOf(ids);
      if (said.has(what) || (!solid(ids) && object && object.center[1] + object.size[1] / 2 <= RISES)) continue;
      said.add(what);
      // Between the leaves of a tree one can film, but its trunk is drawn as well. The user has to tell.
      problems.push({ severity: solid(ids) ? 'block' : 'warn', code: 'camera.in_solid', what, atSec: all[i] });
    }
  });

  walkers(layout).forEach((person, index) => {
    const walk = answer.walks[index] ?? [];
    const inAir = walk.flatMap((moment, i) => {
      const feet = personAt(person, even[i], durationSec).feet[1];
      return moment && feet > IN_THE_AIR && (moment.drop === null || moment.drop > IN_THE_AIR) ? [even[i]] : [];
    });
    // Somebody who jumps is in the air for a moment only.
    if (inAir.length > even.length / 4) problems.push({ severity: 'warn', code: 'feet.in_air', who: person.name, atSec: inAir[0] });
    const at = walk.findIndex((moment) => moment?.through.some((ids) => solid(ids) && !ids.some((id) => isDoor({ ...set.objects[0], id, what: planned.get(id)?.what ?? id }))));
    if (at >= 0) problems.push({ severity: 'warn', code: 'path.through_wall', who: person.name, what: nameOf(walk[at]!.through.find(solid)!), atSec: even[at] });
  });

  const toSee = leadToSee(layout, plan, even, durationSec);
  if (toSee) {
    const { lead, person, moments } = toSee;
    // A thing of the set that is filmed cannot hide itself.
    const others = (shapes: ShapeIds[]) => person ? shapes : shapes.filter((ids) => nameOf(ids) !== lead.name);
    const hidden = moments.flatMap((atSec, i) => {
      const cover = (answer.sights[i] ?? []).map((shapes) => others(shapes)[0]);
      return cover.length && cover.every(Boolean) ? [{ atSec, what: nameOf(cover[0]) }] : [];
    });
    if (hidden.length > moments.length / 2) problems.push({ severity: 'warn', code: 'lead.hidden', who: lead.name, ...hidden[0] });
  }
  return problems;
}

/** Looks at these cameras in the drawn shapes, unless that was done before, and saves the answers with the version. Gives them by `viewKey`. */
export async function drawnProblems(project: FilmProject, placeId: string, versionId: string, set: PlacePlan, cameras: readonly CameraToCheck[], { signal, onStart, look = lookAtSavedPlace }: {
  signal?: AbortSignal; onStart?: () => void; look?: typeof lookAtSavedPlace;
} = {}): Promise<Record<string, CameraProblem[]>> {
  return serialized(`check-cameras:${project.projectRoot}:${placeId}`, async () => {
    const known = await readGeometry(project.projectRoot, placeId, versionId);
    const open = new Map(cameras.map((held) => [viewKey(held), held]).filter(([key]) => !known[key as string]) as Array<[string, CameraToCheck]>);
    if (!open.size) return known;
    onStart?.();
    const answers = await look({ projectRoot: project.projectRoot, placeId, versionId, signal, cameras: [...open].map(([id, held]) => ({ id, ...viewQuestion(held) })) });
    const found = Object.fromEntries(answers.flatMap((answer) => {
      const held = open.get(answer.id);
      return held ? [[answer.id, viewProblems(held, set, answer)]] : [];
    }));
    const all = { ...known, ...found };
    const file = containedPath(project.projectRoot, placeFiles(placeId, versionId).cameras);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, `${JSON.stringify(all, null, 2)}\n`);
    return all;
  });
}

/** Holds the approved cameras nobody has an answer for against the drawn shapes of the detailed set. */
export async function checkDrawnCameras(project: FilmProject, placeId: string, options: Parameters<typeof drawnProblems>[5] = {}): Promise<void> {
  const record = await setRecord(project, placeId);
  const set = record?.plans[record.versionId];
  if (!record || !set) return;
  const open = new Set(recheckCameras(project, placeId, record).filter(({ fit }) => fit.fit === 'unchecked').map(setCameraKey));
  const cameras = approvedCamerasAt(project, placeId).filter((target) => open.has(keyOfTarget(target))).flatMap((target) => cameraToCheck(project, target) ?? []);
  await drawnProblems(project, placeId, record.versionId, set, cameras, options);
}
