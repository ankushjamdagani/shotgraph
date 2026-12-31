/**
 * Does the location's picture make a detailed 3D set look better? Four locations, two pairs each. Both sets of a pair
 * are built from the same rough set, so only the picture differs.
 *   npx tsx scripts/model-tests/compare-details.ts [--go --max-calls 34] [--at-once 4] [--skip land-2] [--draw-only]
 * Every pair is on two sheets, with its sides swapped. `key-detail.json` says which side had the picture: open it when
 * all are judged. A pair counts only if both answers name the same set.
 */
import { randomInt } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { resolveAssetVariant } from '../../server/src/domain/assets.js';
import type { PlacePlanStoredData } from '../../server/src/domain/placePlan.js';
import { runCodexFolder } from '../../server/src/runners/codexRunner.js';
import { bakePlaceVersion } from '../../server/src/services/builtPlaces.js';
import { buildPlaceDetail } from '../../server/src/services/placeBuild/buildDetail.js';
import { planBoxes } from '../../server/src/services/placePlan/boxes.js';
import { buildSiteArtifacts } from '../../server/src/services/placePlan/site.js';
import { atOnce, counted, each, FILMS, filmIn, OUT, placeFile, placeOf, planOf, readJson, readZipped, real, writeJson, type FilmKey } from './shared.js';

/** What the user agreed to, over all runs of this script. */
const ALLOWED = 34;
const ROUNDS = 2;
const VIEWS = ['shot-1', 'shot-2', 'shot-3', 'shot-4', 'reverse', 'high'];
const DIR = path.join(OUT, 'detail');
/** Rough sets made from words alone, so that neither side starts with the picture's layout. */
const ROUGH = path.resolve('.tmp-trials/p9/sets');

interface Run { key: FilmKey; pair: number; pictured: boolean }
interface Result { attempts: number; sec: number; error?: string; versionId?: string; note?: string; cost?: unknown }
const name = ({ key, pair, pictured }: Run) => `${key}-${pair}-${pictured ? 'with' : 'without'}`;
const folder = (run: Run) => path.join(DIR, name(run));
const viewFile = (run: Run, view: string) => path.join(folder(run), 'views', `${view}.jpg`);
const film = (run: Run) => filmIn(folder(run), path.join(ROUGH, `${run.key}-${run.pair}-without`));
const roughPicture = async (run: Run) => {
  const root = path.join(ROUGH, `${run.key}-${run.pair}-without`);
  const project = (await readJson<Awaited<ReturnType<typeof film>>>(path.join(root, '.studio/project.json')))!;
  return path.join(root, resolveAssetVariant(placeOf(project).asset).media!.mediaUrl!);
};
const exists = (file: string) => fs.access(file).then(() => true, () => false);

const TAKE_LOOK = 'Take materials, colours, wear, light, period and the kind of building from it. Positions, sizes and ids come from brief.md and site.json alone. Build no people.';
const FIRST = `\n\nThe attached picture shows this place as the film sees it. ${TAKE_LOOK}`;
const LATER = `\n\nThe first attached picture is again the place as the film sees it; the others are your set. Compare them, and correct what looks different. ${TAKE_LOOK}`;

const before = (await fs.readFile(path.join(OUT, 'calls.jsonl'), 'utf8').catch(() => '')).split('\n').filter((line) => line.includes('"what":"detail ')).length;
let made = 0;

async function draw(run: Run, versionId: string) {
  const project = await film(run);
  const { input, plan } = await readZipped<PlacePlanStoredData>(placeFile(project, versionId, 'plan.json.gz'));
  const source = await readZipped<Record<string, unknown>>(placeFile(project, versionId, 'source.json.gz'));
  const { viewJpegs = {} } = await bakePlaceVersion({ source, renderViews: true, views: buildSiteArtifacts(input, plan).site });
  await fs.mkdir(path.join(folder(run), 'views'), { recursive: true });
  for (const view of VIEWS) await fs.writeFile(viewFile(run, view), viewJpegs[`scout-${view}`]);
}

async function make(run: Run) {
  const file = path.join(folder(run), 'detail.json'), done = await readJson<Result>(file);
  if (done?.versionId) {
    if (!await exists(viewFile(run, VIEWS.at(-1)!))) await draw(run, done.versionId);
    return;
  }
  const project = await film(run), { asset, place } = placeOf(project), picture = await roughPicture(run);
  // Codex can read around its folder: the side without the picture must not find it there.
  if (!run.pictured) await fs.rm(path.join(project.projectRoot, resolveAssetVariant(asset).media!.mediaUrl!), { force: true });
  const result: Result = { attempts: done?.attempts ?? 0, sec: 0 }, started = Date.now();
  let round = 0, good = false;
  try {
    const saved = await buildPlaceDetail(project, {
      placeId: place.id, rounds: ROUNDS,
      runFolder: async (prompt, options) => {
        good ||= Boolean((await readJson<{ ok?: boolean }>(path.join(options.cwd, 'report.json')))?.ok);
        round += 1;
        // Calls are few: a set that passed once is kept rather than repaired.
        if (round > ROUNDS && good) throw new Error('a later round did not pass');
        if (real && before + made >= ALLOWED) throw new Error(`Stopped: all ${ALLOWED} calls are used.`);
        made += 1;
        result.attempts += 1;
        const given = run.pictured
          ? { prompt: prompt + (round === 1 ? FIRST : LATER), images: [picture, ...options.images ?? []] } : { prompt, images: options.images };
        return counted(`detail ${name(run)}`, async () => {
          if (real) return runCodexFolder(given.prompt, { ...options, images: given.images });
          await fs.appendFile(path.join(folder(run), 'asked.txt'), `ROUND ${round} images: ${given.images?.map((image) => path.basename(image)).join(', ')}\n…${given.prompt.slice(-420)}\n\n`);
          await fs.writeFile(path.join(options.cwd, 'world.json'), JSON.stringify(planBoxes((await planOf(project)).plan)));
          return { text: '', sessionId: 'fake' };
        });
      },
    });
    result.versionId = saved.versionId;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    result.sec = Math.round((Date.now() - started) / 1000);
    await writeJson(file, result);
  }
  await draw(run, result.versionId!);
}

const runs = [1, 2].flatMap((pair) => FILMS.flatMap((key) => [true, false].map((pictured): Run => ({ key, pair, pictured }))));
// One pair of every location first: if the calls run out, whole pairs are missing and not halves.
const skipped = process.argv[process.argv.indexOf('--skip') + 1];
const wanted = await Promise.all(runs.map(async (run) => !name(run).startsWith(`${skipped}-`)
  // Sets that are built are only drawn again: no calls.
  && (!process.argv.includes('--draw-only') || Boolean((await readJson<Result>(path.join(folder(run), 'detail.json')))?.versionId))));
await each(runs.filter((_, i) => wanted[i]), atOnce(4), name, make);

interface Sheet { key: FilmKey; pair: number; pictureIsA: boolean }
const shuffled = <T>(list: T[]) => list.map((item) => ({ item, at: randomInt(1e9) })).sort((a, b) => a.at - b.at).map(({ item }) => item);
const complete: Array<Omit<Sheet, 'pictureIsA'>> = [];
for (const { key, pair, pictured } of runs) {
  if (!pictured) continue;
  const both = [true, false].map((side): Run => ({ key, pair, pictured: side }));
  if ((await Promise.all(both.map((run) => exists(viewFile(run, VIEWS.at(-1)!))))).every(Boolean)) complete.push({ key, pair });
}
const all = complete.length === runs.length / 2;
if (all || process.argv.includes('--sheets')) {
  const keyFile = path.join(DIR, 'key-detail.json');
  let sheets = await readJson<Sheet[]>(keyFile);
  if (!sheets) {
    const first = shuffled(complete).map((pair): Sheet => ({ ...pair, pictureIsA: randomInt(2) === 1 }));
    // The second showing comes after every pair was seen once.
    sheets = [...first, ...shuffled(first).map((sheet) => ({ ...sheet, pictureIsA: !sheet.pictureIsA }))];
    await writeJson(keyFile, sheets);
  }
  const data = async (file: string) => `data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${(await fs.readFile(file)).toString('base64')}`;
  await fs.mkdir(path.join(DIR, 'sheets'), { recursive: true });
  const browser = await chromium.launch();
  for (const [index, { key, pair, pictureIsA }] of sheets.entries()) {
    const run = (pictured: boolean): Run => ({ key, pair, pictured });
    const rows = await Promise.all(VIEWS.map(async (view) => `<img src="${await data(viewFile(run(pictureIsA), view))}"><img src="${await data(viewFile(run(!pictureIsA), view))}">`));
    const page = await browser.newPage({ viewport: { width: 1640, height: 900 } });
    await page.setContent(`<style>body{font:28px sans-serif;margin:20px;background:#fff}h1{font-size:34px;margin:0 0 12px}.p{width:800px;display:block;margin:0 auto 16px}div{display:grid;grid-template-columns:1fr 1fr;gap:10px}div img{width:100%}b{text-align:center;font-size:34px}</style>
      <h1>Sheet ${index + 1}: the place</h1><img class="p" src="${await data(await roughPicture(run(true)))}"><div><b>A</b><b>B</b>${rows.join('')}</div>`);
    await page.screenshot({ path: path.join(DIR, 'sheets', `sheet-${String(index + 1).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 85, fullPage: true });
    await page.close();
  }
  await browser.close();
}
console.log(`${complete.length} of ${runs.length / 2} pairs, ${before + made} calls in all`);
process.exit();
