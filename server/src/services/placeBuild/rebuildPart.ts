import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { nanoid } from 'nanoid';
import { placeFiles } from '../../domain/builtPlace.js';
import type { PlacePlanStoredData } from '../../domain/placePlan.js';
import { ATTR, withSpan } from '../../observability/trace.js';
import { runCodexFolder } from '../../runners/codexRunner.js';
import {
  bakePlaceVersion,
  buildContactSheet,
  resolveRuntimeDir,
  saveBuiltPlace,
  validatePlaceSource,
  type BakedPlaceManifest,
  type BakedPlaceVersionResult,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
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
import {
  copyRuntimeFiles,
  createPlaceWorkDir,
  readExpectedJsonFile,
  removePlaceWorkDir,
} from './workDir.js';

export const PLACE_REBUILD_MAX_ATTEMPTS = 3;
export const PLACE_REBUILD_TIMEOUT_MS = 20 * 60 * 1000;

export interface RebuildPlacePartOptions {
  placeId: string;
  zoneId: string;
  ask: string;
  engine?: string;
  model?: string;
  jobId?: string;
  signal?: AbortSignal;
  onPhase?: (phase: string) => void;
  runFolder?: typeof runCodexFolder;
  bakePlace?: typeof bakePlaceVersion;
  makeSheet?: typeof buildContactSheet;
  savePlace?: (project: FilmProject, opts: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const err = new Error('Part rebuild cancelled');
  err.name = 'AbortError';
  throw err;
}

/**
 * The new version uses the saved files of every other part. Making them again gives the same picture but not always
 * the same bytes, for example after an app update, and a locked part must not change at all.
 */
export function keepOtherParts(
  baked: BakedPlaceVersionResult,
  old: BakedPlaceManifest,
  zoneId: string,
): BakedPlaceVersionResult {
  const oldZones = new Map(old.zones.map((zone) => [zone.id, zone]));
  if (baked.zones.length !== oldZones.size || baked.zones.some((zone) => !oldZones.has(zone.id))) {
    throw new Error(`Rebuilding "${zoneId}" unexpectedly changed the list of parts. Nothing was saved.`);
  }
  const from = (id: unknown) => (id === zoneId ? baked.manifest : old);
  const zones = baked.manifest.zones.map((zone) => (zone.id === zoneId ? zone : oldZones.get(zone.id)!));
  const lights = zones.flatMap((zone) => from(zone.id).lights.filter((light) => light.zone === zone.id));
  const sum = (key: 'draws' | 'triangles' | 'bytes') => zones.reduce((total, zone) => total + zone.cost[key], 0);
  return {
    ...baked,
    zones: baked.zones.map((zone) => {
      if (zone.id === zoneId) return zone;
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

export async function rebuildPlacePart(
  project: FilmProject,
  options: RebuildPlacePartOptions,
): Promise<SaveBuiltPlaceResult> {
  throwIfAborted(options.signal);
  const place = project.builtPlaces?.[options.placeId];
  if (!place) {
    throw Object.assign(new Error(`Built place "${options.placeId}" not found`), { statusCode: 404 });
  }
  const currentVersion = place.versions.find((v) => v.id === place.versionId);
  if (!currentVersion || currentVersion.kind === 'plan') {
    throw Object.assign(new Error('Build the place in detail before rebuilding a part.'), { statusCode: 400 });
  }
  if ((place.locked ?? []).includes(options.zoneId)) {
    throw Object.assign(new Error(`Part "${options.zoneId}" is locked.`), { statusCode: 409 });
  }

  const files = placeFiles(options.placeId, place.versionId);
  const manifestRaw = await fs.readFile(containedPath(project.projectRoot, files.manifest), 'utf8');
  const oldManifest = JSON.parse(manifestRaw) as BakedPlaceManifest;
  const oldZone = oldManifest.zones.find((z) => z.id === options.zoneId);
  if (!oldZone) {
    throw Object.assign(new Error(`Unknown part "${options.zoneId}".`), { statusCode: 404 });
  }
  assertFiniteBounds(`old zone "${options.zoneId}"`, oldZone.bounds);

  const sourceGz = await fs.readFile(containedPath(project.projectRoot, files.source));
  const currentSource = validatePlaceSource(JSON.parse(gunzipSync(sourceGz).toString('utf8')));

  let planData: PlacePlanStoredData | undefined;
  try {
    const planGz = await fs.readFile(containedPath(project.projectRoot, files.plan));
    planData = JSON.parse(gunzipSync(planGz).toString('utf8')) as PlacePlanStoredData;
  } catch {
    planData = undefined;
  }

  let brief = `# Place: ${place.name}\n`;
  let fullViews = oldManifest.views;
  if (planData?.plan && planData?.input) {
    const artifacts = buildSiteArtifacts(planData.input, planData.plan);
    brief = artifacts.brief;
    fullViews = artifacts.site as unknown as Record<string, unknown>;
  }
  const { standIns: _standIns, about: _about, ...siteForModel } = fullViews;

  const runFolder = options.runFolder ?? runCodexFolder;
  const bakePlace = options.bakePlace ?? bakePlaceVersion;
  const makeSheet = options.makeSheet ?? buildContactSheet;
  const savePlace = options.savePlace ?? saveBuiltPlace;

  const linkedAssetIds = Object.values(project.assets ?? {})
    .filter((a) => a.category === 'environment' && a.builtPlaceId === options.placeId)
    .map((a) => a.id);

  const jobKey = options.jobId ?? `part_${nanoid(8)}`;
  const workDir = await createPlaceWorkDir(project.projectRoot, jobKey);

  return withSpan(
    'place.rebuildPart',
    'stage',
    {
      [ATTR.projectId]: project.id,
      [ATTR.projectRoot]: project.projectRoot,
      [ATTR.action]: 'place.rebuildPart',
    },
    async () => {
      try {
        await copyRuntimeFiles(resolveRuntimeDir(), workDir);
        await fs.writeFile(path.join(workDir, 'brief.md'), brief, 'utf8');
        await fs.writeFile(path.join(workDir, 'site.json'), JSON.stringify(siteForModel, null, 2) + '\n', 'utf8');
        await fs.writeFile(path.join(workDir, 'source.json'), JSON.stringify(currentSource, null, 2) + '\n', 'utf8');

        options.onPhase?.('Rendering current views');
        const currentRender = await bakePlace({
          source: currentSource,
          views: fullViews,
          signal: options.signal,
          renderViews: true,
        });

        const rendersDir = path.join(workDir, '.renders');
        await fs.mkdir(rendersDir, { recursive: true });
        const viewJpegs = currentRender.viewJpegs ?? {};
        const orderedPaths: string[] = [];
        for (const [key, buf] of Object.entries(viewJpegs)) {
          const imgPath = path.join(rendersDir, `${key}.jpg`);
          await fs.writeFile(imgPath, buf);
          orderedPaths.push(imgPath);
        }

        const images: string[] = [];
        if (orderedPaths.length > 0) {
          const sheetPath = path.join(rendersDir, 'sheet.jpg');
          await makeSheet(orderedPaths, sheetPath, options.signal);
          images.push(sheetPath);
          const largeKeys = Array.isArray(siteForModel.large) ? (siteForModel.large as string[]) : [];
          for (const key of largeKeys) {
            if (viewJpegs[key]) {
              images.push(path.join(rendersDir, `${key}.jpg`));
            }
          }
        }

        const budget = remainingZoneBudget(oldManifest.cost, oldZone.cost);
        const lockedZones = place.locked ?? [];

        let sessionId: string | undefined;
        let lastError = 'No valid proposal was produced.';

        for (let attempt = 1; attempt <= PLACE_REBUILD_MAX_ATTEMPTS; attempt += 1) {
          throwIfAborted(options.signal);
          options.onPhase?.(
            attempt === 1
              ? `Rebuilding ${options.zoneId}`
              : `Fixing ${options.zoneId} (${attempt} of ${PLACE_REBUILD_MAX_ATTEMPTS})`,
          );

          const prompt =
            attempt === 1
              ? buildZonePrompt({
                  zone: options.zoneId,
                  ask: options.ask.trim(),
                  bounds: oldZone.bounds,
                  budget,
                })
              : buildZoneRetryPrompt(lastError);

          const res = await runFolder(prompt, {
            cwd: workDir,
            images: attempt === 1 ? images : undefined,
            sessionId,
            model: options.model,
            signal: options.signal,
            timeoutMs: PLACE_REBUILD_TIMEOUT_MS,
          });
          if (res.sessionId) sessionId = res.sessionId;

          throwIfAborted(options.signal);
          options.onPhase?.(`Checking ${options.zoneId}`);

          let nextSource: Record<string, unknown>;
          try {
            const rawProp = await readExpectedJsonFile(workDir, 'proposal.json', MAX_PROPOSAL_BYTES);
            const prepared = validateAndPrepareProposal(currentSource, lockedZones, rawProp);
            if (prepared.zone !== options.zoneId) {
              throw new Error(`Proposal zone "${prepared.zone}" does not match "${options.zoneId}"`);
            }
            nextSource = validatePlaceSource(prepared.nextSource);
          } catch (err) {
            lastError = err instanceof Error ? err.message : 'Invalid proposal.json';
            continue;
          }

          let baked;
          try {
            baked = await bakePlace({
              source: nextSource,
              views: fullViews,
              signal: options.signal,
            });
          } catch (err) {
            throwIfAborted(options.signal);
            if (err instanceof Error && err.name === 'AbortError') throw err;
            lastError = err instanceof Error ? err.message : 'Failed to bake proposal';
            continue;
          }

          const newZoneManifest = baked.manifest.zones.find((z) => z.id === options.zoneId);
          if (!newZoneManifest) {
            lastError = `Baked output is missing zone "${options.zoneId}"`;
            continue;
          }

          try {
            checkBoundsLimit(options.zoneId, oldZone.bounds, newZoneManifest.bounds, 0.5);
          } catch (err) {
            lastError = err instanceof Error ? err.message : 'Bounds exceeded';
            continue;
          }

          const budgetCheck = checkProposalBudget(baked.manifest.cost, oldManifest.cost, {
            zoneId: options.zoneId,
            oldZoneCost: oldZone.cost,
            newZoneCost: newZoneManifest.cost,
          });
          if (!budgetCheck.ok) {
            lastError = `Budget exceeded: ${budgetCheck.violations.join('; ')}`;
            continue;
          }

          return await savePlace(project, {
            name: place.name,
            placeId: options.placeId,
            note: options.ask.trim(),
            assetIds: linkedAssetIds,
            source: nextSource,
            views: fullViews,
            kind: 'detail',
            planData,
            baked: keepOtherParts(baked, oldManifest, options.zoneId),
            signal: options.signal,
            onPhase: options.onPhase,
          });
        }

        throw new Error(`Could not rebuild "${options.zoneId}": ${lastError}`);
      } finally {
        await removePlaceWorkDir(workDir);
      }
    },
  );
}
