/**
 * What the comparisons of phase 9 share (docs/superpowers/plans/2026-12-30-p9-model-tests.md).
 * Every call costs quota: without `--go` nothing real is called, and `--max-calls` is a hard stop.
 */
import { randomInt } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import type { PlacePlanStoredData } from '../../server/src/domain/placePlan.js';
import { runModelJson } from '../../server/src/runners/modelRunner.js';
import { PREVIS_STANCE_HEIGHT } from '../../server/src/domain/previs/motion.js';
import type { FilmProject } from '../../server/src/services/projectService.js';

export const FILMS = ['room', 'street', 'car', 'land'] as const;
export type FilmKey = typeof FILMS[number];
const TRIALS = path.resolve('.tmp-trials');
/** The films of the trial in phase 4: a location, its people, four shots, one rough set. */
const SOURCE = path.join(TRIALS, 'films2');
const value = (name: string) => process.argv[process.argv.indexOf(`--${name}`) + 1];
export const flag = (name: string) => process.argv.includes(`--${name}`);
export const real = flag('go');
/** How many runs go side by side. */
export const atOnce = (usual: number) => flag('at-once') ? Number(value('at-once')) : usual;
export const OUT = path.join(TRIALS, real ? 'p9' : 'p9-fake');
const maxCalls = flag('max-calls') ? Number(value('max-calls')) : 0;
if (real && !(maxCalls > 0)) throw new Error('Say how many calls are allowed: --max-calls <number>.');

let calls = 0, refused = false;
/** Counts a call before it is made, and refuses the one too many. */
export async function counted<T>(what: string, run: () => Promise<T>): Promise<T> {
  calls += 1;
  if (real && calls > maxCalls) throw new Error(`Stopped: ${maxCalls} calls are used up.`);
  const started = Date.now();
  let ok = false, why: string | undefined;
  try {
    const result = await run();
    ok = true;
    return result;
  } catch (error) {
    why = `${error instanceof Error ? error.message : error} ${String((error as { stderr?: string }).stderr ?? '').trim().slice(-600)}`;
    // Out of quota or signed out: every further run would fail as well.
    if (/CLI failed/.test(why)) refused = true;
    throw error;
  } finally {
    await fs.mkdir(OUT, { recursive: true });
    await fs.appendFile(path.join(OUT, 'calls.jsonl'), `${JSON.stringify({ what, ok, why, sec: Math.round((Date.now() - started) / 1000), at: new Date().toISOString() })}\n`);
  }
}

/** The model of a run, or `fake` in a dry one. */
export const model = (what: string, fake: () => Promise<unknown>, onCall?: () => void) =>
  ((prompt: string, engineOrOptions: unknown, given?: unknown) => {
    const options = (given ?? engineOrOptions) as { engine?: string; images?: string[] };
    onCall?.();
    return counted(what, () => real ? runModelJson(prompt, 'codex-cli', options as never) : fake());
  }) as never;

export const readJson = async <T>(file: string): Promise<T | undefined> => {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) as T; } catch { return undefined; }
};
export const writeJson = async (file: string, data: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2));
};

const copying = new Map<string, Promise<void>>();
/** A copy of a film in a folder of its own, made once. */
export async function filmIn(dir: string, from: string): Promise<FilmProject> {
  const file = path.join(dir, '.studio', 'project.json');
  const copy = async () => {
    if (await readJson(file)) return;
    await fs.cp(from, dir, { recursive: true });
    await writeJson(file, { ...await readJson<FilmProject>(file), projectRoot: dir });
  };
  if (!copying.has(dir)) copying.set(dir, copy());
  await copying.get(dir);
  return (await readJson<FilmProject>(file))!;
}
/** The film with its location's picture and its sketches. */
export const baseFilm = (key: FilmKey) => filmIn(path.join(OUT, 'films', key), path.join(SOURCE, key));

export function placeOf(project: FilmProject) {
  const asset = Object.values(project.assets ?? {}).find(({ builtPlaceId }) => builtPlaceId)!;
  const place = project.builtPlaces![asset.builtPlaceId!];
  return { asset, place };
}
export const placeFile = (project: FilmProject, versionId: string, name: string) =>
  path.join(project.projectRoot, 'assets/places', placeOf(project).place.id, 'versions', versionId, name);
export const readZipped = async <T>(file: string) => JSON.parse(gunzipSync(await fs.readFile(file)).toString('utf8')) as T;
export const planOf = (project: FilmProject) => readZipped<PlacePlanStoredData>(placeFile(project, placeOf(project).place.versionId, 'plan.json.gz'));

/** Runs a few at a time. One that fails is told, and the others go on. */
export async function each<T>(items: readonly T[], atOnce: number, name: (item: T) => string, run: (item: T) => Promise<void>) {
  const left = [...items];
  let failed = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let item = left.shift(); item !== undefined && !refused; item = left.shift()) {
      try { await run(item); console.log(`${name(item)}: done`); } catch (error) {
        failed += 1;
        console.log(`${name(item)}: FAILED ${error instanceof Error ? error.message.slice(0, 300) : error}`);
      }
    }
  }));
  if (refused) console.log('Stopped: Codex refuses. See calls.jsonl.');
  if (failed || refused) process.exitCode = 1;
}

/** Which of the two stands first, drawn once and kept, so that the judge cannot tell. */
export async function hiddenOrder(name: string): Promise<boolean> {
  const file = path.join(OUT, 'key.json');
  const key = await readJson<Record<string, boolean>>(file) ?? {};
  key[name] ??= randomInt(2) === 1;
  await writeJson(file, key);
  return key[name];
}

export interface Person { name: string; feet: [number, number, number]; height: number; stance?: keyof typeof PREVIS_STANCE_HEIGHT; facingDeg?: number; body?: 'person' | 'four_legs' }
const COLOURS = ['#c2412d', '#2d62c2', '#7a3fa8'];
/** The set with people in it, plainly: pictures of a set leave them out, and a camera cannot be judged without them. */
export function withPeople(source: Record<string, unknown>, people: Person[]): Record<string, unknown> {
  const materials: Record<string, unknown> = {};
  const nodes = [...people].sort((a, b) => a.name.localeCompare(b.name)).map(({ feet, height, stance = 'stand', facingDeg = 0, body }, index) => {
    const material = `person${index}`;
    materials[material] = { type: 'paint', color: COLOURS[index % COLOURS.length], rough: 0.9, wear: 0 };
    const box = (at: number[], size: number[]) => ({ type: 'box', at, size, bevel: 0, material });
    const tall = height * PREVIS_STANCE_HEIGHT[stance], head = height * 0.075;
    const children = body === 'four_legs' ? [box([0, height * 0.7, 0], [height * 0.4, height * 0.4, height * 1.3]), box([0, height * 0.95, height * 0.75], [height * 0.25, height * 0.3, height * 0.4])]
      : stance === 'lie' ? [box([0, 0.15, 0], [height * 0.25, 0.25, height])]
      : [
        box([0, tall * 0.42, 0], [height * 0.24, tall * 0.84, height * 0.13]),
        { type: 'sphere', at: [0, tall - head, 0], r: head, segments: 16, material },
        // The nose says which way they look.
        box([0, tall - head, head], [0.03, 0.03, 0.06]),
        ...(stance === 'sit' ? [box([0, tall * 0.36, height * 0.14], [height * 0.22, height * 0.08, height * 0.28])] : []),
      ];
    return { id: `person.${index}`, type: 'group', at: feet, rot: [0, facingDeg, 0], children };
  });
  return { ...source, materials: { ...source.materials as object, ...materials }, nodes: [...source.nodes as unknown[], ...nodes] };
}

export interface Row { label: string; pictures: string[]; note?: string }
/** One picture for the judge: a heading, the picture to compare with, and rows of pictures. */
export async function drawSheet(file: string, title: string, rows: Row[]) {
  const picture = async (source: string) => `data:image/${source.endsWith('.png') ? 'png' : 'jpeg'};base64,${(await fs.readFile(source)).toString('base64')}`;
  const escape = (text: string) => text.replace(/[&<>]/g, (sign) => `&#${sign.charCodeAt(0)};`);
  const html = await Promise.all(rows.map(async ({ label, pictures, note }) => `<h2>${escape(label)}</h2>${note ? `<p>${escape(note)}</p>` : ''}<div>${
    (await Promise.all(pictures.map(picture))).map((source) => `<img src="${source}">`).join('')}</div>`));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 2360, height: 800 } });
    await page.setContent(`<style>body{font:22px sans-serif;margin:20px;background:#fff}h1{font-size:30px;margin:0}h2{margin:18px 0 6px}p{margin:0 0 6px}div{display:flex;gap:8px;flex-wrap:wrap}img{height:255px}</style><h1>${escape(title)}</h1>${html.join('')}`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, fullPage: true });
  } finally { await browser.close(); }
}
