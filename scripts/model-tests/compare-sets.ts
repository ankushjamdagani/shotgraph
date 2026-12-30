/**
 * Does the location's picture make a better 3D set? Two sets with and two without it, for four locations.
 *   npx tsx scripts/model-tests/compare-sets.ts [--go --max-calls 40]           rough sets: layout and cameras
 *   npx tsx scripts/model-tests/compare-sets.ts --detail [--go --max-calls 24]  one pair each, built in detail: looks
 * The sheets name the sets A and B. `key.json` says which had the picture: open it when all are judged.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { interpolateVec3Keys } from '../../server/places-runtime/shot.js';
import type { PlacePlanStoredData } from '../../server/src/domain/placePlan.js';
import { resolveAssetVariant } from '../../server/src/domain/assets.js';
import { runCodexFolder } from '../../server/src/runners/codexRunner.js';
import { bakePlaceVersion } from '../../server/src/services/builtPlaces.js';
import { buildPlaceDetail } from '../../server/src/services/placeBuild/buildDetail.js';
import { planBoxes } from '../../server/src/services/placePlan/boxes.js';
import { planBuiltPlace } from '../../server/src/services/placePlan/plan.js';
import { buildSiteArtifacts } from '../../server/src/services/placePlan/site.js';
import { atOnce, baseFilm, counted, drawSheet, each, FILMS, filmIn, flag, hiddenOrder, model, OUT, placeFile, placeOf, planOf, readJson, readZipped, real, withPeople, writeJson, type FilmKey } from './shared.js';

const detail = flag('detail');
const ROUNDS = 2;
interface Run { key: FilmKey; pictured: boolean; pair: number }
interface Result { attempts: number; sec: number; error?: string; versionId?: string; earlier?: Array<{ attempts: number; error?: string }> }
const name = ({ key, pictured, pair }: Run) => `${key}-${pair}-${pictured ? 'with' : 'without'}`;
const folder = (run: Run) => path.join(OUT, 'sets', name(run));
const resultFile = (run: Run) => path.join(folder(run), detail ? 'detail.json' : 'result.json');
const viewFile = (run: Run, view: string) => path.join(folder(run), detail ? 'views-detail' : 'views', `${view}.jpg`);
const film = async (run: Run) => filmIn(folder(run), (await baseFilm(run.key)).projectRoot);

async function draw(run: Run, versionId: string) {
  const project = await film(run);
  const { input, plan } = await readZipped<PlacePlanStoredData>(placeFile(project, versionId, 'plan.json.gz'));
  const source = await readZipped<Record<string, unknown>>(placeFile(project, versionId, 'source.json.gz')), { site } = buildSiteArtifacts(input, plan);
  // Rough ceilings hide a room from above.
  const open = detail ? source : planBoxes({ ...plan, objects: plan.objects.filter(({ center, size }) => center[1] - size[1] / 2 < 2.1) });
  const heights = new Map(plan.performers.map((person) => [person.name, person]));
  await fs.mkdir(path.dirname(viewFile(run, 'x')), { recursive: true });
  // In the order of the script, as the sheet names them, whatever the plan's own order is.
  const shots = input.scenes.flatMap((scene) => scene.shots ?? []).map(({ id }) => plan.shots.find((shot) => shot.id === id)!);
  for (const [view, camera] of Object.entries(site.scouts).filter(([view]) => view === 'high' || view.startsWith('shot-'))) {
    const shot = shots[Number(view.split('-')[1]) - 1], end = shot?.camera.at(-1)!.t;
    const people = (shot?.marks ?? []).map(({ name: who, keys }) => {
      const [from, to] = [keys.at(-2), keys.at(-1)!];
      return { name: who, feet: interpolateVec3Keys(keys, end), height: heights.get(who)!.height, stance: to.stance, body: heights.get(who)!.body,
        // The plan does not say which way people face: the way they walk, else the camera.
        facingDeg: from && Math.hypot(to.position[0] - from.position[0], to.position[2] - from.position[2]) > 0.3
          ? Math.atan2(to.position[0] - from.position[0], to.position[2] - from.position[2]) * 180 / Math.PI
          : Math.atan2(camera.position[0] - to.position[0], camera.position[2] - to.position[2]) * 180 / Math.PI };
    });
    const { viewJpegs = {} } = await bakePlaceVersion({ source: shot ? withPeople(source, people) : open, renderViews: true,
      views: { ids: [], scouts: { [view]: camera }, track: [{ t: 0, ...camera }], trackTimes: [0], still: view } });
    await fs.writeFile(viewFile(run, `scout-${view}`), viewJpegs[`scout-${view}`]);
  }
}

async function make(run: Run) {
  const done = await readJson<Result>(resultFile(run));
  const drawn = await fs.access(viewFile(run, 'scout-shot-4')).then(() => true, () => false);
  if (done?.versionId && drawn) return;
  // Asked of the film itself, before it is copied for this run.
  if (!resolveAssetVariant(placeOf(await baseFilm(run.key)).asset).media) throw new Error('The location has no picture yet: run make-pictures.ts.');
  const project = await film(run);
  const { asset, place } = placeOf(project);
  // A set is paid for once: what went wrong after it is only drawn again.
  if (done?.versionId) return draw(run, done.versionId);
  const result: Result = { attempts: 0, sec: 0, ...(done ? { earlier: [...done.earlier ?? [], { attempts: done.attempts, error: done.error }] } : {}) }, started = Date.now();
  try {
    if (detail) {
      if (!(await readJson<Result>(path.join(folder(run), 'result.json')))?.versionId) throw new Error('There is no rough set to build.');
      const made = await buildPlaceDetail(project, {
        placeId: place.id, rounds: ROUNDS, useLocationPicture: run.pictured,
        runFolder: (prompt, options) => {
          result.attempts += 1;
          return counted(`detail ${name(run)}`, async () => {
            if (real) return runCodexFolder(prompt, options);
            const { plan } = await planOf(project);
            await fs.writeFile(path.join(options.cwd, 'world.json'), JSON.stringify(planBoxes(plan)));
            return { text: '', sessionId: 'fake' };
          });
        },
      });
      result.versionId = made.versionId;
    } else {
      const made = await planBuiltPlace(project, {
        assetIds: [asset.id], engine: 'codex-cli', useLocationPicture: run.pictured,
        callModel: model(`set ${name(run)}`, async () => (await planOf(await baseFilm(run.key))).plan, () => { result.attempts += 1; }),
      });
      result.versionId = made.versionId;
    }
  } catch (error) {
    result.error = error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` ${error.cause.message}` : ''}` : String(error);
    throw error;
  } finally {
    result.sec = Math.round((Date.now() - started) / 1000);
    await writeJson(resultFile(run), result);
  }
  await draw(run, result.versionId!);
}

const pairs = detail ? [1] : [1, 2];
// Both kinds take turns, so that a slow hour or a used-up quota hits both.
const runs = pairs.flatMap((pair) => FILMS.flatMap((key) => [true, false].map((pictured): Run => ({ key, pictured, pair }))));
await each(runs, atOnce(detail ? 2 : 4), name, make);

for (const key of FILMS) {
  const project = await baseFilm(key), { asset } = placeOf(project);
  for (const pair of pairs) {
    const [withPicture, without] = [true, false].map((pictured): Run => ({ key, pictured, pair }));
    const [a, b] = await hiddenOrder(`set ${key} ${pair}${detail ? ' detail' : ''}`) ? [withPicture, without] : [without, withPicture];
    const views = async (run: Run) => {
      const files = ['scout-high', 'scout-shot-1', 'scout-shot-2', 'scout-shot-3', 'scout-shot-4'].map((view) => viewFile(run, view));
      return (await Promise.all(files.map((file) => fs.access(file).then(() => true, () => false)))).every(Boolean) ? files : [];
    };
    const [first, second] = await Promise.all([views(a), views(b)]);
    if (!first.length || !second.length) { console.log(`${key} ${pair}: no sheet, a set is missing`); continue; }
    await drawSheet(path.join(OUT, 'judge', `${detail ? 'detailed' : 'rough'}-set-${key}-${pair}.png`), `${asset.name}, pair ${pair}`, [
      { label: 'The picture of the location', pictures: [path.join(project.projectRoot, resolveAssetVariant(asset).media!.mediaUrl!)] },
      { label: 'Set A: from above, then the four shots', pictures: first }, { label: 'Set B', pictures: second },
    ]);
  }
}
const results = await Promise.all(runs.map(async (run) => ({ ...run, ...await readJson<Result>(resultFile(run)) })));
await writeJson(path.join(OUT, detail ? 'details.json' : 'sets.json'), results);
// Only sums, and not by kind: that would tell the judge.
console.log(`${results.filter(({ versionId }) => versionId).length} of ${runs.length} sets, ${results.reduce((sum, { attempts = 0 }) => sum + attempts, 0)} calls`);
process.exit();
