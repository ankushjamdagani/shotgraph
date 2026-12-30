import fs from 'node:fs/promises';
import path from 'node:path';
import { PerspectiveCamera } from 'three';
import { placeFiles } from '../../domain/builtPlace.js';
import type { PlacePlan } from '../../domain/placePlan.js';
import { approvedCamerasAt } from '../../domain/setCameras.js';
import { lookAtSavedPlace, type ShapeIds, type ViewAnswer, type ViewQuestion } from '../builtPlaces.js';
import { cameraToCheck, type CameraToCheck } from '../cameraApproval.js';
import { atomicWrite, containedPath, serialized } from '../fileSafety.js';
import type { FilmProject } from '../projectService.js';
import { readGeometry, recheckCameras, setRecord } from '../recheckCameras.js';
import { cameraMoments, leadToSee, personAt, walkers, type CameraProblem } from '../shotCamera/check.js';
import { isDoor, setThingName } from '../shotCamera/ownership.js';

/** Real ground is uneven, and shoes have soles. */
const IN_THE_AIR = 0.2;

/** What to look at for one camera, as points in the set. */
export function viewQuestion(id: string, { layout, trajectory, plan, durationSec }: CameraToCheck): ViewQuestion {
  const { even, all } = cameraMoments(trajectory, durationSec);
  const lens = new PerspectiveCamera();
  const cameraAt = (time: number) => {
    trajectory.evaluate(time, lens);
    return lens.position.toArray() as number[];
  };
  const toSee = leadToSee(layout, plan, even, durationSec);
  return {
    id,
    path: all.map(cameraAt),
    sights: toSee?.moments.map((time) => ({ from: cameraAt(time), to: toSee.pointsAt(time) })) ?? [],
    walks: walkers(layout).map((person) => even.map((time) => {
      const { position, feet, upright } = personAt(person, time, durationSec);
      return upright ? { position, feet } : null;
    })),
  };
}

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
    for (const what of shapes.filter(solid).map(nameOf)) {
      if (said.has(what)) continue;
      said.add(what);
      problems.push({ severity: 'block', code: 'camera.in_solid', what, atSec: all[i] });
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

/** Holds the approved cameras nobody has an answer for against the drawn shapes of the detailed set, and saves the answers with the version. */
export async function checkDrawnCameras(project: FilmProject, placeId: string, { signal, onStart, look = lookAtSavedPlace }: {
  signal?: AbortSignal; onStart?: () => void; look?: typeof lookAtSavedPlace;
} = {}): Promise<void> {
  await serialized(`check-cameras:${project.projectRoot}:${placeId}`, async () => {
    const record = await setRecord(project, placeId);
    const set = record?.plans[record.versionId];
    if (!record || !set) return;
    const { versionId } = record;
    const open = new Set(recheckCameras(project, placeId, versionId, record.plans, record.geometry)
      .filter(({ fit }) => fit.fit === 'unchecked').map(({ previsId, cameraId }) => `${previsId}:${cameraId}`));
    const cameras = approvedCamerasAt(project, placeId).filter(({ previs, camera }) => open.has(`${previs.id}:${camera.id}`)).flatMap((target) => {
      const held = cameraToCheck(project, target), id = target.camera.approvedRehearsal?.id;
      return held && id ? [{ id, held }] : [];
    });
    if (!cameras.length) return;
    onStart?.();
    const answers = await look({ projectRoot: project.projectRoot, placeId, versionId, signal, cameras: cameras.map(({ id, held }) => viewQuestion(id, held)) });
    const found = Object.fromEntries(cameras.flatMap(({ id, held }) => {
      const answer = answers.find((entry) => entry.id === id);
      return answer ? [[id, viewProblems(held, set, answer)]] : [];
    }));
    const file = containedPath(project.projectRoot, placeFiles(placeId, versionId).cameras);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, `${JSON.stringify({ ...await readGeometry(project.projectRoot, placeId, versionId), ...found }, null, 2)}\n`);
  });
}
