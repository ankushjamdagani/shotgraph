import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { PLACE_BUDGET, type BuiltPlaceCost } from '../../domain/builtPlace.js';
import { containedPath } from '../fileSafety.js';
import { locationPictures } from '../placePlan/plan.js';
import { readPlacePlan } from '../placePlan/store.js';
import { ATTR, withSpan } from '../../observability/trace.js';
import { runCodexFolder } from '../../runners/codexRunner.js';
import {
  bakePlaceVersion,
  buildContactSheet,
  checkPlaceBudget,
  resolveRuntimeDir,
  saveBuiltPlace,
  validatePlaceSource,
  type BakedPlaceVersionResult,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
} from '../builtPlaces.js';
import { buildSiteArtifacts } from '../placePlan/site.js';
import type { FilmProject } from '../projectService.js';
import {
  buildFirstPrompt,
  buildFixOnlyPrompt,
  buildNextPrompt,
  type RoundReport,
  type ZoneCostSummary,
} from './prompts.js';
import {
  copyRuntimeFiles,
  createPlaceWorkDir,
  readExpectedJsonFile,
  removePlaceWorkDir,
} from './workDir.js';

export const PLACE_BUILD_ROUND_TIMEOUT_MS = 20 * 60 * 1000;
export const PLACE_BUILD_MAX_FIX_ROUNDS = 2;

export interface BuildPlaceDetailOptions {
  placeId: string;
  rounds?: number;
  engine?: string;
  model?: string;
  jobId?: string;
  /** On trial (`scripts/model-tests`): the first round sees the location's picture. */
  useLocationPicture?: boolean;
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
  const err = new Error('Place build cancelled');
  err.name = 'AbortError';
  throw err;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === 'AbortError';
}

function findDuplicateIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) dups.add(id);
    seen.add(id);
  }
  return [...dups];
}

function buildTopZones(baked: BakedPlaceVersionResult): ZoneCostSummary[] {
  return [...baked.manifest.zones]
    .sort((a, b) => {
      if (b.cost.draws !== a.cost.draws) return b.cost.draws - a.cost.draws;
      if (b.cost.triangles !== a.cost.triangles) return b.cost.triangles - a.cost.triangles;
      return b.cost.bytes - a.cost.bytes;
    })
    .slice(0, 10)
    .map((z) => ({
      id: z.id,
      draws: z.cost.draws,
      triangles: z.cost.triangles,
      compressedMB: Number((z.cost.bytes / 1_000_000).toFixed(2)),
      lights: z.cost.lights,
    }));
}

function makeEmptyReport(errors: string[]): RoundReport {
  return {
    ok: false,
    errors,
    missingIds: [],
    duplicateIds: [],
    cost: {
      draws: { value: 0, limit: PLACE_BUDGET.draws },
      triangles: { value: 0, limit: PLACE_BUDGET.triangles },
      compressedMB: { value: 0, limit: Number((PLACE_BUDGET.bytes / 1_000_000).toFixed(2)) },
      lights: { value: 0, limit: PLACE_BUDGET.lights },
    },
    topZones: [],
  };
}

function makeRoundReport(
  baked: BakedPlaceVersionResult,
  requiredIds: readonly string[],
): { report: RoundReport; overBudget: boolean; violations: string[]; cost: BuiltPlaceCost } {
  const presentSet = new Set(baked.ids);
  const missingIds = requiredIds.filter((id) => !presentSet.has(id));
  const duplicateIds = findDuplicateIds(baked.ids);
  const cost = baked.manifest.cost;
  const budgetCheck = checkPlaceBudget(cost);
  const overBudget = !budgetCheck.ok;
  const ok = missingIds.length === 0 && duplicateIds.length === 0 && budgetCheck.ok;

  return {
    report: {
      ok,
      errors: [],
      missingIds,
      duplicateIds,
      cost: {
        draws: { value: cost.draws, limit: PLACE_BUDGET.draws },
        triangles: { value: cost.triangles, limit: PLACE_BUDGET.triangles },
        compressedMB: {
          value: Number((cost.bytes / 1_000_000).toFixed(2)),
          limit: Number((PLACE_BUDGET.bytes / 1_000_000).toFixed(2)),
        },
        lights: { value: cost.lights, limit: PLACE_BUDGET.lights },
      },
      topZones: buildTopZones(baked),
    },
    overBudget,
    violations: budgetCheck.violations,
    cost,
  };
}

export async function buildPlaceDetail(
  project: FilmProject,
  options: BuildPlaceDetailOptions,
): Promise<SaveBuiltPlaceResult> {
  throwIfAborted(options.signal);
  const place = project.builtPlaces?.[options.placeId];
  if (!place) {
    throw Object.assign(new Error(`Built place "${options.placeId}" not found`), { statusCode: 404 });
  }

  const planData = await readPlacePlan(project.projectRoot, options.placeId, place.versionId);
  if (!planData?.input) {
    throw Object.assign(new Error('This 3D set has no plan to build from.'), { statusCode: 400 });
  }

  const rounds = Math.max(1, Math.min(4, Math.floor(options.rounds ?? 4)));
  const runFolder = options.runFolder ?? runCodexFolder;
  const bakePlace = options.bakePlace ?? bakePlaceVersion;
  const makeSheet = options.makeSheet ?? buildContactSheet;
  const savePlace = options.savePlace ?? saveBuiltPlace;

  const { site: fullSite, brief } = buildSiteArtifacts(planData.input, planData.plan);
  const { standIns: _standIns, about: _about, ...siteForModel } = fullSite;

  const viewLabels = [
    ...Object.keys(fullSite.scouts),
    ...fullSite.trackTimes.map((t) => `track ${t.toFixed(2)} s`),
  ];

  const linkedAssetIds = Object.values(project.assets ?? {})
    .filter((a) => a.category === 'environment' && a.builtPlaceId === options.placeId)
    .map((a) => a.id);

  const pictures = options.useLocationPicture
    ? locationPictures(project, linkedAssetIds).map((picture) => containedPath(project.projectRoot, picture)) : [];

  const jobKey = options.jobId ?? `build_${nanoid(8)}`;
  const workDir = await createPlaceWorkDir(project.projectRoot, jobKey);

  return withSpan(
    'place.build',
    'stage',
    {
      [ATTR.projectId]: project.id,
      [ATTR.projectRoot]: project.projectRoot,
      [ATTR.action]: 'place.build',
    },
    async () => {
      try {
        await copyRuntimeFiles(resolveRuntimeDir(), workDir);
        await fs.writeFile(path.join(workDir, 'brief.md'), brief, 'utf8');
        await fs.writeFile(path.join(workDir, 'site.json'), JSON.stringify(siteForModel, null, 2) + '\n', 'utf8');

        let sessionId: string | undefined;
        let lastGood: { round: number; source: Record<string, unknown>; baked: BakedPlaceVersionResult } | null = null;
        const getLastGood = () => lastGood;
        let lastRoundGood = false;
        let lastReport: RoundReport = makeEmptyReport([]);
        let lastOverBudget = false;
        let lastViolations: string[] = [];
        let lastCost: BuiltPlaceCost | undefined;
        let lastImages: string[] = [];
        let stopNote: string | undefined;

        const evaluateRound = async (roundNum: number, phaseLabel: string) => {
          throwIfAborted(options.signal);
          options.onPhase?.(phaseLabel);

          let source: Record<string, unknown>;
          try {
            const raw = await readExpectedJsonFile(workDir, 'world.json');
            source = validatePlaceSource(raw);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'world.json is unreadable';
            lastReport = makeEmptyReport([msg]);
            lastOverBudget = false;
            lastViolations = [];
            lastCost = undefined;
            lastImages = [];
            lastRoundGood = false;
            await fs.writeFile(path.join(workDir, 'report.json'), JSON.stringify(lastReport, null, 2) + '\n', 'utf8');
            return;
          }

          let baked: BakedPlaceVersionResult;
          try {
            baked = await bakePlace({
              source,
              views: fullSite,
              signal: options.signal,
              renderViews: true,
            });
          } catch (err) {
            if (isAbortError(err, options.signal)) throw err;
            const msg = err instanceof Error ? err.message : 'Failed to render world.json';
            lastReport = makeEmptyReport([msg]);
            lastOverBudget = false;
            lastViolations = [];
            lastCost = undefined;
            lastImages = [];
            lastRoundGood = false;
            await fs.writeFile(path.join(workDir, 'report.json'), JSON.stringify(lastReport, null, 2) + '\n', 'utf8');
            return;
          }

          const roundImagesDir = path.join(workDir, '.renders', `round-${roundNum}`);
          await fs.mkdir(roundImagesDir, { recursive: true });
          const viewJpegs = baked.viewJpegs ?? {};
          const orderedPaths: string[] = [];
          for (const [key, buf] of Object.entries(viewJpegs)) {
            const imgPath = path.join(roundImagesDir, `${key}.jpg`);
            await fs.writeFile(imgPath, buf);
            orderedPaths.push(imgPath);
          }

          const nextImages: string[] = [];
          if (orderedPaths.length > 0) {
            const sheetPath = path.join(roundImagesDir, 'sheet.jpg');
            await makeSheet(orderedPaths, sheetPath, options.signal);
            nextImages.push(sheetPath);
            for (const largeKey of fullSite.large) {
              const largePath = path.join(roundImagesDir, `${largeKey}.jpg`);
              if (viewJpegs[largeKey]) {
                nextImages.push(largePath);
              }
            }
          }
          lastImages = nextImages;

          const evaluated = makeRoundReport(baked, fullSite.ids);
          lastReport = evaluated.report;
          lastOverBudget = evaluated.overBudget;
          lastViolations = evaluated.violations;
          lastCost = evaluated.cost;
          lastRoundGood = evaluated.report.ok;
          await fs.writeFile(path.join(workDir, 'report.json'), JSON.stringify(lastReport, null, 2) + '\n', 'utf8');

          if (evaluated.report.ok) {
            lastGood = { round: roundNum, source, baked };
          }
        };

        for (let round = 1; round <= rounds; round += 1) {
          throwIfAborted(options.signal);
          options.onPhase?.(`Building, round ${round} of ${rounds}`);

          const prompt =
            round === 1
              ? buildFirstPrompt(rounds, pictures.length > 0)
              : buildNextPrompt({
                  round,
                  totalRounds: rounds,
                  views: viewLabels,
                  large: fullSite.large,
                  report: lastReport,
                  overBudget: lastOverBudget,
                  cost: lastCost,
                });

          try {
            const res = await runFolder(prompt, {
              cwd: workDir,
              images: round > 1 ? lastImages : pictures.length ? pictures : undefined,
              sessionId,
              model: options.model,
              signal: options.signal,
              timeoutMs: PLACE_BUILD_ROUND_TIMEOUT_MS,
            });
            if (res.sessionId) sessionId = res.sessionId;
          } catch (err) {
            if (isAbortError(err, options.signal)) throw err;
            const prevGood = getLastGood();
            if (prevGood) {
              const reason = err instanceof Error ? err.message : 'Model failed';
              stopNote = `Stopped after round ${prevGood.round}: ${reason}`;
              break;
            }
            throw err;
          }

          await evaluateRound(round, `Looking at the pictures, round ${round} of ${rounds}`);
        }

        if (!stopNote && !lastRoundGood) {
          for (let fix = 1; fix <= PLACE_BUILD_MAX_FIX_ROUNDS; fix += 1) {
            throwIfAborted(options.signal);
            const roundNum = rounds + fix;
            options.onPhase?.(`Fixing issues, attempt ${fix} of ${PLACE_BUILD_MAX_FIX_ROUNDS}`);

            const prompt = buildFixOnlyPrompt({
              report: lastReport,
              overBudget: lastOverBudget,
              cost: lastCost,
            });

            try {
              const res = await runFolder(prompt, {
                cwd: workDir,
                images: lastImages.length > 0 ? lastImages : undefined,
                sessionId,
                model: options.model,
                signal: options.signal,
                timeoutMs: PLACE_BUILD_ROUND_TIMEOUT_MS,
              });
              if (res.sessionId) sessionId = res.sessionId;
            } catch (err) {
              if (isAbortError(err, options.signal)) throw err;
              const prevGood = getLastGood();
              if (prevGood) {
                const reason = err instanceof Error ? err.message : 'Model failed';
                stopNote = `Stopped after round ${prevGood.round}: ${reason}`;
                break;
              }
              throw err;
            }

            await evaluateRound(roundNum, `Looking at the pictures`);
            if (lastRoundGood) break;
          }
        }

        throwIfAborted(options.signal);

        if (!lastGood) {
          if (lastReport.errors.length > 0) {
            throw new Error(`Build failed: ${lastReport.errors.slice(0, 3).join('; ')}`);
          }
          const problems: string[] = [];
          if (lastViolations.length > 0) problems.push(`over budget (${lastViolations.join(', ')})`);
          if (lastReport.missingIds.length > 0) problems.push(`missing ids: ${lastReport.missingIds.slice(0, 5).join(', ')}`);
          if (lastReport.duplicateIds.length > 0) problems.push(`duplicate ids: ${lastReport.duplicateIds.slice(0, 5).join(', ')}`);
          throw new Error(`Build failed: ${problems.join('; ') || 'did not pass checks'}`);
        }

        if (!stopNote && !lastRoundGood) {
          stopNote = `Saved round ${getLastGood()?.round}: later rounds did not pass the checks`;
        }

        return await savePlace(project, {
          name: place.name,
          placeId: options.placeId,
          note: stopNote,
          assetIds: linkedAssetIds,
          expected: { versionId: place.versionId, assets: Object.fromEntries(linkedAssetIds.map((id) => [id, options.placeId])) },
          source: lastGood.source,
          views: fullSite,
          kind: 'detail',
          planData,
          baked: lastGood.baked,
          signal: options.signal,
          onPhase: options.onPhase,
        });
      } finally {
        await removePlaceWorkDir(workDir);
      }
    },
  );
}
