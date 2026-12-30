import { nanoid } from 'nanoid';
import { readPlacePlan } from '../placePlan/store.js';
import { ATTR, withSpan } from '../../observability/trace.js';
import { runCodexFolder } from '../../runners/codexRunner.js';
import {
  bakePlaceVersion,
  buildContactSheet,
  saveBuiltPlace,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
} from '../builtPlaces.js';
import type { FilmProject } from '../projectService.js';
import { buildZone, describePlace, keepOtherParts, prepareZoneWork, readDetailVersion, throwIfAborted, type ZoneTools } from './buildZone.js';
import { createPlaceWorkDir, removePlaceWorkDir } from './workDir.js';

export interface RebuildPlacePartOptions extends Partial<ZoneTools> {
  placeId: string;
  zoneId: string;
  ask: string;
  engine?: string;
  model?: string;
  jobId?: string;
  signal?: AbortSignal;
  onPhase?: (phase: string) => void;
  savePlace?: (project: FilmProject, opts: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
}

export async function rebuildPlacePart(
  project: FilmProject,
  options: RebuildPlacePartOptions,
): Promise<SaveBuiltPlaceResult> {
  throwIfAborted(options.signal);
  const { placeId, zoneId, signal, onPhase } = options;
  const place = project.builtPlaces?.[placeId];
  if (!place) {
    throw Object.assign(new Error(`Built place "${placeId}" not found`), { statusCode: 404 });
  }
  const currentVersion = place.versions.find((v) => v.id === place.versionId);
  if (!currentVersion || currentVersion.kind === 'plan') {
    throw Object.assign(new Error('Build the place in detail before rebuilding a part.'), { statusCode: 400 });
  }
  if ((place.locked ?? []).includes(zoneId)) {
    throw Object.assign(new Error(`Part "${zoneId}" is locked.`), { statusCode: 409 });
  }

  const { manifest: oldManifest, source } = await readDetailVersion(project, placeId, place.versionId);
  if (!oldManifest.zones.some(({ id }) => id === zoneId)) {
    throw Object.assign(new Error(`Unknown part "${zoneId}".`), { statusCode: 404 });
  }
  const planData = await readPlacePlan(project.projectRoot, placeId, place.versionId);
  const { brief, views } = describePlace(place.name, oldManifest, planData);
  const tools: ZoneTools = {
    runFolder: options.runFolder ?? runCodexFolder,
    bakePlace: options.bakePlace ?? bakePlaceVersion,
    makeSheet: options.makeSheet ?? buildContactSheet,
  };
  const linkedAssetIds = Object.values(project.assets ?? {})
    .filter((a) => a.category === 'environment' && a.builtPlaceId === placeId)
    .map((a) => a.id);
  const workDir = await createPlaceWorkDir(project.projectRoot, options.jobId ?? `part_${nanoid(8)}`);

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
        onPhase?.('Rendering current views');
        const { images } = await prepareZoneWork(workDir, { source, views, brief, tools, signal });
        const next = await buildZone({
          workDir, zoneId, ask: options.ask.trim(), source, views, before: oldManifest, lockedZones: place.locked ?? [],
          images, tools, model: options.model, words: `Rebuilding ${zoneId}`, signal, onPhase,
        });
        return await (options.savePlace ?? saveBuiltPlace)(project, {
          name: place.name,
          placeId,
          note: options.ask.trim(),
          assetIds: linkedAssetIds,
          expected: { versionId: place.versionId, assets: Object.fromEntries(linkedAssetIds.map((id) => [id, placeId])) },
          source: next.source,
          views,
          kind: 'detail',
          planData,
          baked: keepOtherParts(next.baked, oldManifest, [zoneId]),
          signal,
          onPhase,
        });
      } finally {
        await removePlaceWorkDir(workDir);
      }
    },
  );
}
