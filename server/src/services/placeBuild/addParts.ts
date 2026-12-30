import { nanoid } from 'nanoid';
import type { BuiltPlaceCost } from '../../domain/builtPlace.js';
import type { PlacePlan, PlacePlanObject } from '../../domain/placePlan.js';
import { ATTR, withSpan } from '../../observability/trace.js';
import { runCodexFolder } from '../../runners/codexRunner.js';
import { bakePlaceVersion, buildContactSheet, saveBuiltPlace, type SaveBuiltPlaceResult } from '../builtPlaces.js';
import { planBoxes } from '../placePlan/boxes.js';
import { designPlan, setNote, type PlanBuiltPlaceOptions } from '../placePlan/plan.js';
import type { FilmProject } from '../projectService.js';
import { buildZone, describePlace, keepOtherParts, prepareZoneWork, readDetailVersion, throwIfAborted, type ZoneTools } from './buildZone.js';
import { checkProposalBudget, expandNodeIds, remainingZoneBudget } from './proposal.js';
import { createPlaceWorkDir, removePlaceWorkDir } from './workDir.js';

type Source = Record<string, unknown>;
interface NewPart { id: string; objects: PlacePlanObject[] }

/** The new things by the area they belong to. Each area becomes a part of its own, beside those that are there. */
export function newParts(source: Source, before: PlacePlan, after: PlacePlan): NewPart[] {
  const known = new Set(before.objects.map(({ id }) => id));
  const added = after.objects.filter(({ id }) => !known.has(id));
  const taken = new Set([...expandNodeIds(source), ...added.map(({ id }) => id)].map((id) => id.toLowerCase()));
  const parts = new Map<string, NewPart>();
  for (const object of added) {
    const slug = object.part.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'part';
    let part = parts.get(slug);
    if (!part) {
      let id = `added.${slug}`;
      for (let n = 2; taken.has(id); n += 1) id = `added.${slug}-${n}`;
      taken.add(id);
      part = { id, objects: [] };
      parts.set(slug, part);
    }
    part.objects.push(object);
  }
  return [...parts.values()];
}

/** The place with its new parts as plain boxes, where the plan puts them. */
export function withPlainParts(source: Source, plan: PlacePlan, parts: readonly NewPart[]): Source {
  const next = structuredClone(source);
  for (const { id, objects } of parts) {
    const boxes = planBoxes({ ...plan, objects });
    const own = (name: string) => `${id}.${name}`;
    const nodes = boxes.nodes as Array<{ children: Array<{ material: string }> }>;
    const used = new Set(nodes.flatMap(({ children }) => children.map(({ material }) => material)));
    next.materials = {
      ...next.materials as object,
      ...Object.fromEntries(Object.entries(boxes.materials as object).filter(([name]) => used.has(name)).map(([name, material]) => [own(name), material])),
    };
    next.nodes = [...next.nodes as unknown[], {
      id, type: 'group',
      children: nodes.map((node) => ({ ...node, children: node.children.map((child) => ({ ...child, material: own(child.material) })) })),
    }];
  }
  return next;
}

/** What one part may cost, so that those after it get the same. */
function shareOf(total: BuiltPlaceCost, zone: BuiltPlaceCost, waiting: number): BuiltPlaceCost {
  const left = remainingZoneBudget(total, zone);
  const share = (key: keyof BuiltPlaceCost) => zone[key] + Math.max(0, Math.floor((left[key] - zone[key]) / waiting));
  return { draws: share('draws'), triangles: share('triangles'), bytes: share('bytes'), lights: share('lights') };
}

/** Adds what a detailed set lacks. Its other parts keep their saved files, and everything is saved in one version or not at all. */
export async function extendDetailedPlace(project: FilmProject, options: PlanBuiltPlaceOptions & Partial<ZoneTools> & { jobId?: string }): Promise<SaveBuiltPlaceResult> {
  const { signal, onPhase } = options;
  const placeId = options.placeId!;
  const place = project.builtPlaces?.[placeId];
  if (!place || !options.previousPlan) throw new Error('This 3D set has no plan to extend.');
  const { manifest: old, source } = await readDetailVersion(project, placeId, place.versionId);
  const tools: ZoneTools = {
    runFolder: options.runFolder ?? runCodexFolder,
    bakePlace: options.bakePlace ?? bakePlaceVersion,
    makeSheet: options.makeSheet ?? buildContactSheet,
  };

  return withSpan('place.extend', 'stage', {
    [ATTR.projectId]: project.id, [ATTR.projectRoot]: project.projectRoot, [ATTR.action]: 'place.extend',
  }, async () => {
    const planData = await designPlan(project, options);
    const parts = newParts(source, options.previousPlan!, planData.plan);
    let next = withPlainParts(source, planData.plan, parts);
    const { brief, views } = describePlace(place.name, old, planData);
    const workDir = await createPlaceWorkDir(project.projectRoot, options.jobId ?? `add_${nanoid(8)}`);
    try {
      onPhase?.('Placing the new parts');
      const { images, rendered } = await prepareZoneWork(workDir, { source: next, views, brief, tools, signal });
      let baked = rendered;
      const room = checkProposalBudget(baked.manifest.cost, old.cost);
      if (!room.ok) throw new Error(`This 3D set has no room for more: ${room.violations.join('; ')}. Nothing was changed.`);

      for (const [at, { id, objects }] of parts.entries()) {
        throwIfAborted(signal);
        const cost = baked.manifest.zones.find((zone) => zone.id === id)?.cost;
        ({ source: next, baked } = await buildZone({
          workDir, zoneId: id, source: next, views, before: baked.manifest, lockedZones: place.locked ?? [], images, tools, signal, onPhase,
          ask: `It is new here and stands as plain boxes so far. Make it a finished part of this place, in the style of the parts around it. It holds: ${objects.map((object) => `\`${object.id}\` (${object.what})`).join('; ')}. Each keeps its id, its place and its size.`,
          ...(cost ? { budget: shareOf(baked.manifest.cost, cost, parts.length - at) } : {}),
          words: `Adding ${objects[0].part}${parts.length > 1 ? ` (${at + 1} of ${parts.length})` : ''}`,
        }));
      }
      return await (options.savePlace ?? saveBuiltPlace)(project, {
        name: place.name, placeId, note: setNote(options), assetIds: options.assetIds, expected: options.expected,
        source: next, views, kind: 'detail', planData, baked: keepOtherParts(baked, old, parts.map(({ id }) => id)), signal, onPhase,
      });
    } finally {
      await removePlaceWorkDir(workDir);
    }
  });
}
