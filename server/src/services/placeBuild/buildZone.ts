import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { placeFiles, type BuiltPlaceCost } from '../../domain/builtPlace.js';
import type { PlacePlanStoredData } from '../../domain/placePlan.js';
import type { runCodexFolder } from '../../runners/codexRunner.js';
import {
  resolveRuntimeDir,
  validatePlaceSource,
  type bakePlaceVersion,
  type BakedPlaceManifest,
  type BakedPlaceVersionResult,
  type buildContactSheet,
} from '../builtPlaces.js';
import { containedPath } from '../fileSafety.js';
import { buildSiteArtifacts } from '../placePlan/site.js';
import type { FilmProject } from '../projectService.js';
import { buildZonePrompt, buildZoneRetryPrompt } from './prompts.js';
import {
  assertFiniteBounds,
  checkBoundsLimit,
  checkProposalBudget,
  MAX_PROPOSAL_BYTES,
  remainingZoneBudget,
  validateAndPrepareProposal,
} from './proposal.js';
import { copyRuntimeFiles, readExpectedJsonFile } from './workDir.js';

export const ZONE_MAX_ATTEMPTS = 3;
export const ZONE_TIMEOUT_MS = 20 * 60 * 1000;

/** The programs a build runs, replaced in tests. */
export interface ZoneTools {
  runFolder: typeof runCodexFolder;
  bakePlace: typeof bakePlaceVersion;
  makeSheet: typeof buildContactSheet;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw Object.assign(new Error('Building the part was cancelled'), { name: 'AbortError' });
}

/**
 * The new version uses the saved files of every part that was not made now. Making them again gives the same picture but
 * not always the same bytes, for example after an app update, and a locked part must not change at all.
 */
export function keepOtherParts(
  baked: BakedPlaceVersionResult,
  old: BakedPlaceManifest,
  /** Parts that were built now. Those the set did not have yet are new in it. */
  made: readonly string[],
): BakedPlaceVersionResult {
  const oldZones = new Map(old.zones.map((zone) => [zone.id, zone]));
  const expected = new Set([...oldZones.keys(), ...made]);
  if (baked.zones.length !== expected.size || baked.zones.some((zone) => !expected.has(zone.id))) {
    throw new Error(`Building ${made.map((id) => `"${id}"`).join(', ')} unexpectedly changed the list of parts. Nothing was saved.`);
  }
  const isMade = (id: unknown) => made.includes(id as string);
  const from = (id: unknown) => (isMade(id) ? baked.manifest : old);
  const zones = baked.manifest.zones.map((zone) => (isMade(zone.id) ? zone : oldZones.get(zone.id)!));
  const lights = zones.flatMap((zone) => from(zone.id).lights.filter((light) => light.zone === zone.id));
  const sum = (key: 'draws' | 'triangles' | 'bytes') => zones.reduce((total, zone) => total + zone.cost[key], 0);
  return {
    ...baked,
    zones: baked.zones.map((zone) => {
      if (isMade(zone.id)) return zone;
      const { sha256, cost } = oldZones.get(zone.id)!;
      return { ...zone, sha256, cost };
    }),
    manifest: {
      ...baked.manifest,
      zones,
      lights,
      materials: Object.fromEntries(zones.map((zone) => [zone.id, from(zone.id).materials[zone.id]])),
      cost: { draws: sum('draws'), triangles: sum('triangles'), bytes: sum('bytes'), lights: lights.length },
    },
  };
}

/** The saved description and measurements of the version in use. */
export async function readDetailVersion(project: FilmProject, placeId: string, versionId: string) {
  const files = placeFiles(placeId, versionId);
  const manifest = JSON.parse(await fs.readFile(containedPath(project.projectRoot, files.manifest), 'utf8')) as BakedPlaceManifest;
  const source = validatePlaceSource(JSON.parse(gunzipSync(await fs.readFile(containedPath(project.projectRoot, files.source))).toString('utf8')));
  return { manifest, source };
}

/** What a place is, in words and as cameras. A place that was brought in as a model has no plan to tell it from. */
export function describePlace(name: string, manifest: BakedPlaceManifest, planData?: PlacePlanStoredData): { brief: string; views: Record<string, unknown> } {
  if (!planData?.input) return { brief: `# Place: ${name}\n`, views: manifest.views };
  const { brief, site } = buildSiteArtifacts(planData.input, planData.plan);
  return { brief, views: site as unknown as Record<string, unknown> };
}

/** Lays out what the model reads, with pictures of the place as it is now. */
export async function prepareZoneWork(workDir: string, { source, views, brief, tools, signal }: {
  source: Record<string, unknown>; views: Record<string, unknown>; brief: string; tools: ZoneTools; signal?: AbortSignal;
}): Promise<{ images: string[]; rendered: BakedPlaceVersionResult }> {
  const { standIns: _standIns, about: _about, ...siteForModel } = views;
  await copyRuntimeFiles(resolveRuntimeDir(), workDir);
  await fs.writeFile(path.join(workDir, 'brief.md'), brief, 'utf8');
  await fs.writeFile(path.join(workDir, 'site.json'), JSON.stringify(siteForModel, null, 2) + '\n', 'utf8');

  const rendered = await tools.bakePlace({ source, views, signal, renderViews: true });
  const rendersDir = path.join(workDir, '.renders');
  await fs.mkdir(rendersDir, { recursive: true });
  const viewJpegs = rendered.viewJpegs ?? {};
  const orderedPaths: string[] = [];
  for (const [key, buf] of Object.entries(viewJpegs)) {
    const imgPath = path.join(rendersDir, `${key}.jpg`);
    await fs.writeFile(imgPath, buf);
    orderedPaths.push(imgPath);
  }
  const images: string[] = [];
  if (orderedPaths.length > 0) {
    const sheetPath = path.join(rendersDir, 'sheet.jpg');
    await tools.makeSheet(orderedPaths, sheetPath, signal);
    images.push(sheetPath);
    const largeKeys = Array.isArray(siteForModel.large) ? (siteForModel.large as string[]) : [];
    for (const key of largeKeys) if (viewJpegs[key]) images.push(path.join(rendersDir, `${key}.jpg`));
  }
  return { images, rendered };
}

/**
 * Has the model make one part, until it stays within its bounds and budget. `before` holds the measurements of `source`,
 * in which the part already stands, finished or as plain boxes. Saves nothing.
 */
export async function buildZone({ workDir, zoneId, ask, source, views, before, budget, lockedZones, images, tools, model, words, signal, onPhase }: {
  workDir: string; zoneId: string; ask: string;
  source: Record<string, unknown>; views: Record<string, unknown>;
  before: BakedPlaceManifest;
  /** Its share of the place's budget. Without one it may use all that is left. */
  budget?: BuiltPlaceCost;
  lockedZones: readonly string[]; images: string[]; tools: ZoneTools; model?: string;
  /** What the job says it is doing, such as "Rebuilding shed". */
  words: string;
  signal?: AbortSignal; onPhase?: (phase: string) => void;
}): Promise<{ source: Record<string, unknown>; baked: BakedPlaceVersionResult }> {
  const oldZone = before.zones.find(({ id }) => id === zoneId);
  if (!oldZone) throw Object.assign(new Error(`Unknown part "${zoneId}".`), { statusCode: 404 });
  assertFiniteBounds(`old zone "${zoneId}"`, oldZone.bounds);
  await fs.writeFile(path.join(workDir, 'source.json'), JSON.stringify(source, null, 2) + '\n', 'utf8');
  // A part made before in this folder must not pass for this one.
  await fs.rm(path.join(workDir, 'proposal.json'), { force: true });

  let sessionId: string | undefined;
  let lastError = 'No valid proposal was produced.';
  for (let attempt = 1; attempt <= ZONE_MAX_ATTEMPTS; attempt += 1) {
    throwIfAborted(signal);
    onPhase?.(attempt === 1 ? words : `Fixing ${zoneId} (${attempt} of ${ZONE_MAX_ATTEMPTS})`);
    const prompt = attempt === 1
      ? buildZonePrompt({ zone: zoneId, ask, bounds: oldZone.bounds, budget: budget ?? remainingZoneBudget(before.cost, oldZone.cost) })
      : buildZoneRetryPrompt(lastError);
    const res = await tools.runFolder(prompt, {
      cwd: workDir,
      images: attempt === 1 ? images : undefined,
      sessionId,
      model,
      signal,
      timeoutMs: ZONE_TIMEOUT_MS,
    });
    if (res.sessionId) sessionId = res.sessionId;

    throwIfAborted(signal);
    onPhase?.(`Checking ${zoneId}`);
    try {
      const prepared = validateAndPrepareProposal(source, lockedZones, await readExpectedJsonFile(workDir, 'proposal.json', MAX_PROPOSAL_BYTES));
      if (prepared.zone !== zoneId) throw new Error(`Proposal zone "${prepared.zone}" does not match "${zoneId}"`);
      const nextSource = validatePlaceSource(prepared.nextSource);
      const baked = await tools.bakePlace({ source: nextSource, views, signal });
      const newZone = baked.manifest.zones.find(({ id }) => id === zoneId);
      if (!newZone) throw new Error(`Baked output is missing zone "${zoneId}"`);
      checkBoundsLimit(zoneId, oldZone.bounds, newZone.bounds, 0.5);
      const { ok, violations } = checkProposalBudget(baked.manifest.cost, before.cost, { zoneId, oldZoneCost: oldZone.cost, newZoneCost: newZone.cost });
      if (!ok) throw new Error(`Budget exceeded: ${violations.join('; ')}`);
      return { source: nextSource, baked };
    } catch (err) {
      throwIfAborted(signal);
      if (err instanceof Error && err.name === 'AbortError') throw err;
      lastError = err instanceof Error ? err.message : 'Invalid proposal.json';
    }
  }
  throw new Error(`Could not build "${zoneId}": ${lastError}`);
}
