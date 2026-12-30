/**
 * Does a sketch make a better camera? Ten shots, each with a camera set up with and without its sketch in the same set.
 *   npx tsx scripts/model-tests/compare-framings.ts [--go --max-calls 40]
 * The sheets name the cameras A and B. `key.json` says which had the sketch: open it when all are judged.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { PlacePlan } from '../../server/src/domain/placePlan.js';
import { effectiveOptics } from '../../server/src/domain/previs/camera.js';
import { previsStanceAtMark, samplePrevisObject } from '../../server/src/domain/previs/motion.js';
import { createRehearsalTrajectory } from '../../server/src/domain/previs/trajectory.js';
import { cameraInUseOf } from '../../server/src/domain/shotCameras.js';
import { shotLayout } from '../../server/src/domain/shotSet.js';
import { bakePlaceVersion } from '../../server/src/services/builtPlaces.js';
import { planBoxes } from '../../server/src/services/placePlan/boxes.js';
import { planShotCamera, type ShotCameraResult } from '../../server/src/services/shotCamera/plan.js';
import { atOnce, baseFilm, drawSheet, each, hiddenOrder, model, OUT, placeOf, planOf, readJson, withPeople, writeJson, type FilmKey } from './shared.js';
import { SKETCHED_SHOTS } from './shots.js';

interface Run { film: FilmKey; shot: string; sketched: boolean }
interface Result { made?: ShotCameraResult; attempts: number; blocking?: number; error?: string; earlier?: Array<{ attempts: number; error?: string }> }
type Vec3 = [number, number, number];
const name = ({ shot, sketched }: Run) => `${shot}-${sketched ? 'with' : 'without'}`;
const resultFile = (run: Run) => path.join(OUT, 'framings', `${name(run)}.json`);
const viewFile = (run: Run, at: number) => path.join(OUT, 'framings', `${name(run)}-${at}.jpg`);
const ASPECT = 16 / 9;

/** The shot at its start and its end, with its people, and everything else it brings as boxes. */
async function draw(run: Run, { layout, path: keys }: ShotCameraResult, set: PlacePlan) {
  const project = await baseFilm(run.film);
  const previs = Object.values(project.nodes).find((node) => node.stage === 'previs' && node.previsShots?.[run.shot])!;
  const camera = cameraInUseOf(project, previs, run.shot)!, settings = camera.camera!, seconds = camera.plannedDurationSec ?? 4;
  const trajectory = createRehearsalTrajectory(settings.cameraMovement as never, seconds, settings.lensFocalLength, undefined, undefined, settings.shotType, layout, ASPECT,
    effectiveOptics(project.camera, settings.cameraBody, ASPECT, settings.lensFocalLength), keys);
  for (const at of [0, 1]) {
    const lens = new PerspectiveCamera(50, ASPECT);
    trajectory.evaluate(at * seconds, lens);
    const pose = {
      position: lens.position.toArray() as Vec3, target: lens.position.clone().addScaledVector(lens.getWorldDirection(new Vector3()), 3).toArray() as Vec3,
      mm: 36 / ASPECT / 2 / Math.tan(MathUtils.degToRad(lens.fov) / 2),
    };
    const boxes = planBoxes(set) as { nodes: unknown[]; materials: Record<string, unknown> };
    layout.objects.filter(({ kind }) => kind !== 'actor').forEach((object, index) => {
      const { position, yaw } = samplePrevisObject(object, at);
      boxes.materials[`own${index}`] = { type: 'paint', color: object.color, rough: 0.9, wear: 0 };
      boxes.nodes.push({ id: `own.${index}`, type: 'group', at: position.toArray(), rot: [0, MathUtils.radToDeg(yaw), 0], children: [{ type: 'box', at: [0, 0, 0], size: object.size, bevel: 0, material: `own${index}` }] });
    });
    const people = layout.objects.filter(({ kind }) => kind === 'actor').map((person) => {
      const { position, yaw } = samplePrevisObject(person, at);
      return { name: person.name, height: person.size[1], feet: [position.x, Math.max(0, position.y - person.size[1] / 2), position.z] as Vec3,
        facingDeg: MathUtils.radToDeg(yaw), stance: previsStanceAtMark(person, at), ...(person.body ? { body: person.body } : {}) };
    });
    const { viewJpegs = {} } = await bakePlaceVersion({ source: withPeople(boxes, people), renderViews: true, views: {
      ids: [], scouts: { shot: pose }, track: [{ t: 0, ...pose }], trackTimes: [0], still: 'shot',
    } });
    await fs.writeFile(viewFile(run, at), viewJpegs['scout-shot']);
  }
}

async function make(run: Run) {
  const done = await readJson<Result>(resultFile(run));
  const drawn = await Promise.all([0, 1].map((at) => fs.access(viewFile(run, at)).then(() => true, () => false)));
  if (done?.made && drawn.every(Boolean)) return;
  const project = await baseFilm(run.film), { place } = placeOf(project), { input, plan } = await planOf(project);
  const previs = Object.values(project.nodes).find((node) => node.stage === 'previs' && node.previsShots?.[run.shot])!;
  previs.modelEngine = 'codex-cli';
  const sketch = await readJson<{ path: string }>(path.join(OUT, 'sketches', `${run.shot}.json`));
  if (!sketch) throw new Error('The shot has no sketch yet: run make-pictures.ts.');
  // An answer is paid for once: what went wrong after it is only drawn again.
  if (done?.made) return draw(run, done.made, plan);
  const result: Result = { attempts: 0, ...(done ? { earlier: [...done.earlier ?? [], { attempts: done.attempts, error: done.error }] } : {}) };
  try {
    const made = await planShotCamera({
      project, projectRoot: project.projectRoot, previsId: previs.id, planId: run.shot, set: plan, placeId: place.id, input,
      ...(run.sketched ? { framing: { path: sketch.path, engine: 'codex-cli' as const } } : {}),
      callModel: model(`camera ${name(run)}`, async () => {
        const layout = shotLayout(project, previs, project.nodes[previs.parentId!].shotList!, run.shot), tested = plan.shots.find(({ id }) => id === run.shot)!.camera[0];
        return { ...layout, needsFromSet: [], sketchedCamera: [{ at: 0, position: tested.position, target: tested.target }] };
      }, () => { result.attempts += 1; }),
    });
    result.made = made;
    result.blocking = made.problems.filter(({ severity }) => severity === 'block').length;
  } catch (error) {
    result.error = error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` ${error.cause.message}` : ''}` : String(error);
    throw error;
  } finally { await writeJson(resultFile(run), result); }
  await draw(run, result.made!, plan);
}

const runs = SKETCHED_SHOTS.flatMap((entry) => [true, false].map((sketched): Run => ({ ...entry, sketched })));
await each(runs, atOnce(4), name, make);
for (const { film, shot } of SKETCHED_SHOTS) {
  const [sketched, plain] = [true, false].map((with_): Run => ({ film, shot, sketched: with_ }));
  if (!(await readJson<Result>(resultFile(sketched)))?.made || !(await readJson<Result>(resultFile(plain)))?.made) { console.log(`${shot}: no sheet, a camera is missing`); continue; }
  const [a, b] = await hiddenOrder(`camera ${shot}`) ? [sketched, plain] : [plain, sketched];
  const project = await baseFilm(film), plan = Object.values(project.nodes).flatMap(({ shotList }) => shotList ?? []).find(({ id }) => id === shot)!;
  await drawSheet(path.join(OUT, 'judge', `camera-${shot}.png`), `${plan.label}: ${plan.action}`, [
    { label: 'The sketch', pictures: [path.join(project.projectRoot, (await readJson<{ path: string }>(path.join(OUT, 'sketches', `${shot}.json`)))!.path)] },
    { label: 'Camera A: start and end', pictures: [viewFile(a, 0), viewFile(a, 1)] }, { label: 'Camera B: start and end', pictures: [viewFile(b, 0), viewFile(b, 1)] },
  ]);
}
const results = await Promise.all(runs.map(async (run) => ({ ...run, ...await readJson<Result>(resultFile(run)) })));
await writeJson(path.join(OUT, 'framings.json'), results.map(({ made, ...rest }) => ({ ...rest, followsSketch: made?.sketched, problems: made?.problems })));
console.log(`${results.filter(({ made }) => made).length} of ${runs.length} cameras, ${results.reduce((sum, { attempts }) => sum + (attempts ?? 0), 0)} calls`);
process.exit();
