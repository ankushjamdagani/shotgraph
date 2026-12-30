import { previsAt, cameraChanges, shotLayout, withItemIds, withPlace } from '../domain/shotSet.js';
import { activePrevis } from '../domain/activeChoices.js';
import { planById } from '../domain/shotPlan.js';
import { effectivePlan } from '../domain/reframe.js';
import { rehearsalDuration } from '../domain/shotRehearsal.js';
import { effectiveOptics } from '../domain/previs/camera.js';
import { inCut, shotViewpointSubject, type ShotPlan } from '../domain/storyboard.js';
import { addCamera, approvedCameraOf, cameraInUseOf, fillCamera, isUntouched, planFacts, removeCamera, shotCameraOf, shotLocation } from '../domain/shotCameras.js';
import { skippedShotWords, type CameraReason } from '../domain/cameraReasons.js';
import { sceneSettingFacts } from '../domain/sceneSetting.js';
import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { assetsAtPlace, castSignature, planCast, resolveNodeAssets, shotPlaceId } from '../domain/assets.js';
import { effectiveTreatmentTrace, filmCameraApproach } from '../domain/treatment.js';
import { locateSections, type PromptSource } from '../domain/promptProvenance.js';
import { rehearsalPanelAspectRatio, seedPrevisShot } from '../domain/rehearsalIntent.js';
import { needsNoCamera, shotSpecFromPanel } from '../domain/shotSpec.js';
import { generateDraftWithLineage } from '../observability/draftLineage.js';
import {
  applyNodeSaveAttribution,
  resolveAppliedDraftEntries,
  type ResolvedDraftAttribution,
} from '../observability/lineage.js';
import {
  ATTR,
  currentTraceId,
  recordError,
  recordEvent,
  recordInput,
  recordPrompt,
  withSpan,
} from '../observability/trace.js';
import { runModelJson } from '../runners/modelRunner.js';
import { resolveOllamaModel } from '../runners/ollamaRunner.js';
import { effectiveTreatment } from './directorSequence.js';
import type { GenerationCache } from './generationCache.js';
import { generationBudget } from './generationPolicy.js';
import { emitJobChange } from './jobEvents.js';
import {
  completePrevisCamera,
  constrainPrevisToSpec, correctCreatureKinds,
  normalizeGeneratedPrevis,
  previsContinuityObjects, previsSubjectKey, sceneStageSchema, type PrevisObject,
  type PrevisLayout,
} from './previsLayout.js';
import { ProjectService, type FilmProject, type ShotCamera, type VersionNode } from './projectService.js';
import { LAYOUT_RULES, panelSpecInput } from './shotCamera/prompt.js';
import { planShotCamera } from './shotCamera/plan.js';
import { keepsItsCamera, putCameraInSet, setOfShot } from './placeShot.js';
import { makeSet, missingSets, waitForSet, type SetAnswer, type SetPlanner } from './setForShots.js';
import { ensurePrevisShot, ensureScenePrevis } from './scenePrevisNode.js';
export { ensurePrevisShot, ensureScenePrevis };
import { resolveRehearsalContext } from './rehearsalContext.js';

const languageEngine = z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']);

export type PrevisBatchPanelStatus = 'queued' | 'waiting_for_set' | 'running' | 'done' | 'skipped' | 'failed';

export interface PrevisBatchPanelState {
  planId: string;
  status: PrevisBatchPanelStatus;
  reason?: string;
  previsId?: string;
  /** The camera this job was asked to fill. */
  cameraId?: string;
}

export type PrevisBatchJobStatus = 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';

export interface PrevisBatchJob {
  id: string;
  projectId: string;
  nodeId: string;
  status: PrevisBatchJobStatus;
  panels: PrevisBatchPanelState[];
  traceId?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export type PrevisLayoutGenerator = (options: {
  project: FilmProject;
  projectRoot: string;
  nodeId: string;
  planId?: string;
  /** The camera to make, when not the one in use. */
  cameraId?: string;
}) => Promise<{ layout: PrevisLayout; traceId?: string; draftId?: string }>;

const activePrevisBatchJobs = new Map<string, PrevisBatchJob>();
const jobPromises = new Map<string, Promise<void>>();
const jobControllers = new Map<string, AbortController>();

function nowIso(): string {
  return new Date().toISOString();
}

/** Saves the Previs set, or with `planId` that shot's own blocking. */
export function applyPrevisBlocking(
  project: FilmProject,
  nodeId: string,
  options: {
    blocking: PrevisLayout;
    planId?: string;
    /** Which of the shot's cameras, when not the one in use. */
    cameraId?: string;
    /** The place whose set this is, when not the scene's own. */
    locationId?: string;
    appliedDrafts?: ResolvedDraftAttribution[];
    requestTraceId?: string;
  },
): VersionNode {
  const node = project.nodes[nodeId];
  if (node?.stage !== 'previs') throw Object.assign(new Error('Previs not found.'), { statusCode: 404 });
  const shot = !options.planId ? undefined
    : options.cameraId ? shotCameraOf(project, node, options.planId, options.cameraId) : cameraInUseOf(project, node, options.planId);
  if (options.planId && !shot) throw Object.assign(new Error('This shot is not in the Previs.'), { statusCode: 404 });
  const plans = project.nodes[node.parentId ?? '']?.shotList;
  const stored = options.planId ? shotLayout(project, node, plans, options.planId, shot?.id) : previsAt(node, options.locationId).previsBlocking;
  const changesContent = !isDeepStrictEqual(stored, options.blocking);
  if (shot && options.planId) {
    shot.changes = cameraChanges(project, node, plans, options.planId, shot, options.blocking);
    // Someone who has a place by now is no longer missing one.
    const unplaced = shot.unplaced?.filter(({ name }) => !options.blocking.objects.some((object) =>
      [object.name, project.assets?.[object.subjectId ?? '']?.name].some((other) => other && previsSubjectKey(other) === previsSubjectKey(name))));
    if (unplaced?.length) shot.unplaced = unplaced;
    else delete shot.unplaced;
  } else Object.assign(node, withPlace(node, options.locationId, { previsBlocking: withItemIds(options.blocking, stored) }));
  applyNodeSaveAttribution(node, {
    appliedDrafts: options.appliedDrafts,
    changesContent,
    requestTraceId: options.requestTraceId ?? currentTraceId(),
  });
  return node;
}

const matchesSubject = (a: PrevisObject, b: PrevisObject) =>
  a.subjectId && b.subjectId ? a.subjectId === b.subjectId :
    a.name === b.name || Boolean(previsSubjectKey(a.name) && previsSubjectKey(a.name) === previsSubjectKey(b.name));

export function stageSeeds(scene: PrevisLayout | undefined, shot: PrevisLayout | undefined, previous: PrevisObject[]) {
  const seeds = [...(shot?.objects ?? [])];
  for (const object of scene?.objects ?? []) {
    if (seeds.some(seed => matchesSubject(seed, object))) continue;
    const last = previous.find(item => matchesSubject(item, object));
    const position = last?.motion?.at(-1)?.position ?? last?.endPosition ?? last?.position
      ?? object.marks?.[0]?.position ?? object.position;
    seeds.push({ ...object, position });
  }
  return seeds;
}

export function seedGeneratedShot(raw: unknown, seeds: PrevisObject[], previous: PrevisObject[]) {
  if (!raw || typeof raw !== 'object' || !('objects' in raw) || !Array.isArray(raw.objects)) return raw;
  // A single-subject camera may still need the off-screen gaze target on stage.
  const objects = [...raw.objects];
  for (const item of objects) {
    if (typeof item?.name !== 'string') continue;
    const target = seeds.find(seed => matchesSubject(seed, item))?.lookAt;
    if (!target || objects.some(other => other?.name === target)) continue;
    const standIn = seeds.find(seed => seed.name === target);
    if (standIn) objects.push(standIn);
  }
  return { ...raw, objects: objects.map(item => {
    if (typeof item?.name !== 'string') return item;
    const seed = seeds.find(other => matchesSubject(other, item));
    const last = previous.find(other => matchesSubject(other, item));
    const position = seed?.motion?.[0]?.position ?? seed?.position ?? last?.motion?.at(-1)?.position ?? last?.endPosition ?? last?.position;
    if (!position) return item;
    const lookAt = seed?.lookAt ?? item.lookAt;
    return {
      ...item, position,
      ...(lookAt ? { lookAt } : {}),
      ...(Array.isArray(item.motion) ? { motion: item.motion.map((mark: unknown, i: number) =>
        i || !mark || typeof mark !== 'object' ? mark : { ...mark, position }) } : {}),
    };
  }) };
}

export async function generatePrevisLayout(options: {
  project: FilmProject;
  projectRoot: string;
  /** The Scene's Previs. */
  nodeId: string;
  /** The shot to block. Without it the layout is the Previs set (static stand-ins and marks). */
  planId?: string;
  /** The camera to make, when not the one in use. */
  cameraId?: string;
  /** The place to set up, when not the scene's own. */
  locationId?: string;
  generationCache: GenerationCache;
}): Promise<{ layout: PrevisLayout; traceId?: string; draftId?: string }> {
  const { project, projectRoot, nodeId, generationCache } = options;
  const previsNode = project.nodes[nodeId];
  if (previsNode?.stage !== 'previs') throw Object.assign(new Error('Previs node not found.'), { statusCode: 404 });
  if (!options.planId) {
    const node = project.nodes[previsNode.parentId ?? ''];
    if (node?.stage !== 'scene') throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
    const engine = languageEngine.safeParse(previsNode.modelEngine);
    if (!engine.success) throw Object.assign(new Error('Choose a model on the Previs card.'), { statusCode: 400 });
    const model = engine.data === 'ollama' ? await resolveOllamaModel(previsNode.modelName) : previsNode.modelName;
    const script = project.nodes[node.parentId ?? '']?.artifacts.scenes?.find(scene => scene.id === node.artifacts.scriptSceneId);
    const place = project.assets?.[options.locationId ?? '']?.name;
    const here = (node.shotList ?? []).filter(plan => inCut(plan) && plan.locationId === options.locationId);
    const prompt = [
      'Plan a shared scene stage. Return JSON only, {objects, axis?:{a,b}}. No camera, endPosition, motion or path.',
      'Use up to 40 objects with unique name, optional subjectId, kind (actor, vehicle, bird, prop, wall, door, table, chair, building, road, bridge or barrier), shape (box, sphere or cylinder), color (#RRGGBB), position [x,y,z] and size [width,height,length] in metres, Y up.',
      'Give movers marks [{label,position}] starting with their entry. Set lookAt to another exact name for gaze. Set axis a and b to the two principal names at least 0.5 m apart on XZ when applicable.',
      JSON.stringify({
        scope: 'scene', title: node.title, staging: node.prompt, text: node.artifacts.textContent,
        ...(place ? { place: `Build only ${place}. Other shots of this scene happen elsewhere.`, shotsHere: here.map(plan => plan.action) } : {}),
        setting: sceneSettingFacts(project, node.id, options.locationId), continuity: node.artifacts.continuity,
        script, cast: project.nodes[project.activeStoryId ?? '']?.artifacts.characters,
        assets: assetsAtPlace(project, node.id, resolveNodeAssets(project, node.id), options.locationId).map(({ asset, variant }) => ({
          name: asset.name, description: asset.coreDescription, variant: variant.promptDelta,
        })),
      }),
    ].join('\n');
    const parse = (raw: unknown) => sceneStageSchema.parse(normalizeGeneratedPrevis(raw));
    const result = await generateDraftWithLineage(generationCache, {
      scope: project.id, task: 'previs-layout-raw-v1', inputs: [nodeId, engine.data, model, prompt],
      projectRoot, project, nodeId,
      generate: async () => parse(await runModelJson(prompt, engine.data, {
        cwd: projectRoot, model: model || undefined, timeoutMs: generationBudget('previs', engine.data),
      })),
    });
    const traceId = currentTraceId();
    return { layout: sceneStageSchema.parse(result.value), traceId, draftId: traceId };
  }
  const engine = languageEngine.safeParse(previsNode.modelEngine);
  if (!engine.success) {
    throw Object.assign(new Error('Choose a model on the Previs card.'), { statusCode: 400 });
  }
  const { planOwner: board, plan: panel } = planById(project, nodeId, options.planId) ?? {};
  if (!board || !panel) {
    throw Object.assign(new Error('Choose a saved shot plan before suggesting blocking.'), {
      statusCode: 422,
    });
  }
  // The shot's camera, duration and own blocking; the set and model settings come from the Previs.
  const shotRecord = options.cameraId ? shotCameraOf(project, previsNode, panel.id, options.cameraId) : cameraInUseOf(project, previsNode, panel.id);
  const node = {
    ...previsNode,
    shotContextOverrides: shotRecord?.camera,
    plannedDurationSec: rehearsalDuration(panel, shotRecord),
    previsBlocking: shotLayout(project, previsNode, board.shotList, panel.id, shotRecord?.id),
  };

  const aspectRatio = rehearsalPanelAspectRatio(
    panel,
    (node.shotContextOverrides?.aspectRatio as string | undefined) ??
      board.artifacts.metadata?.aspectRatio,
    project.aspectRatio,
  );
  const { panel: intent, scene, assets, gate, projection } = resolveRehearsalContext(
    project,
    board,
    panel,
    aspectRatio,
    previsNode,
    shotRecord?.id,
  );
  const sceneLayout = previsAt(previsNode, panel.locationId).previsBlocking;
  const panels = board.shotList ?? [];
  const earlier = panels.slice(0, Math.max(0, panels.findIndex(item => item.id === panel.id)))
    .filter(item => item.locationId === panel.locationId && inCut(item) && (!panel.coverageGroupId || item.coverageGroupId !== panel.coverageGroupId)).reverse();
  const previous = previsContinuityObjects(earlier.map(item => {
    return shotLayout(project, previsNode, panels, item.id);
  }));
  const sceneMarks = shotRecord?.changes ? node.previsBlocking?.objects ?? [] : stageSeeds(sceneLayout, undefined, previous);
  const continuity = previsContinuityObjects([{ objects: previous }, sceneLayout]);
  const move = node.shotContextOverrides?.cameraMovement as string | undefined;
  // What each subject is, in the film's words: cast roles, asset descriptions and the panels' action.
  const activeStory = project.nodes[project.activeStoryId ?? ''];
  const creatureDescriptions = [
    ...(activeStory?.artifacts?.characters ?? []).map((character: { name: string; role?: string }) => `${character.name}: ${character.role ?? ''}`),
    ...assets.map(({ name, coreDescription }) => `${name}: ${coreDescription ?? ''}`),
    panel.action,
    ...(board.shotList ?? []).filter(inCut).map((item) => item.action),
  ];
  const subjects = assets.map(({ name, coreDescription, variantDescription }) => ({
    name,
    coreDescription,
    variantDescription,
  }));
  const effective = effectivePlan(panel, shotRecord?.camera, node.plannedDurationSec);
  const spec = shotSpecFromPanel(effective, {
    aperture: node.shotContextOverrides?.aperture,
    viewpointSubject: shotViewpointSubject(project.assets, effective),
  });
  const directionInput = {
    // Binding: the camera is post-processed onto these and approval is blocked when the layout disagrees.
    panelSpec: panelSpecInput(spec, projection),
    action: intent.action,
    composition: intent.composition,
    look: intent.look,
    lookTarget: intent.lookTarget,
    travel: intent.travel,
    camera: { ...node.shotContextOverrides, aspectRatio, gate, projection },
    durationSec: node.plannedDurationSec,
    scene: {
      title: scene.title,
      environment: scene.environment,
      axis: sceneLayout?.axis,
      continuity: scene.continuity,
    },
    direction: effectiveTreatment(project, node),
    filmCameraApproach: filmCameraApproach(project, node),
    subjects,
    sceneMarks,
    continuity: continuity
      .slice(0, 40)
      .map(({ name, subjectId, kind, position, size, facingDeg, color, motion, endPosition, marks, lookAt }) => ({
        name,
        subjectId,
        kind,
        position: motion?.at(-1)?.position ?? endPosition ?? position,
        marks, lookAt,
        size,
        facingDeg,
        color,
      })),
  };
  const clipStrings = (_: string, value: unknown) =>
    typeof value === 'string' ? value.slice(0, 600) : value;
  const direction = JSON.stringify(directionInput, clipStrings);
  await withSpan(
    'context.resolve previs-layout',
    'context',
    {
      [ATTR.planId]: panel.id,
      'studio.scene_node.id': board.id,
    },
    (span) =>
      recordInput(
        {
          panelIntent: intent,
          scene,
          subjects,
          sceneMarksFrom: shotRecord?.changes ? `previsShots.${panel.id}.changes` : sceneLayout ? 'previsBlocking' : undefined,
          continuityFromPanels: earlier
            .filter((item) => item.id !== panel.id && previsNode.previsShots?.[item.id])
            .map((item) => ({ planId: item.id, previsId: nodeId })),
          direction: effectiveTreatmentTrace(project, node),
        },
        span,
      ),
  );

  const prompt = [
    'Plan a storyboard rehearsal. Return only JSON with objects (up to 40) and a camera plan.',
    'Object fields: name, optional stable subjectId, kind (actor, vehicle, bird, building, road, bridge, barrier, table, chair, door, wall or prop; actor is any person or walking animal such as a cat, dog or horse; bird is only a bird or other flying creature; prop is only an inanimate object), shape (box, sphere or cylinder), color (#RRGGBB), position [x,y,z], size [width,height,length] in meters before rotation.',
    'Use real-world scale, Y up and facingDeg measured about Y, with 0 facing +Z and 90 facing +X. Every dimension must be between 0.01 and 600 meters, and positions within ±600 meters.',
    'Vehicles move at real speed: 100 km/h is 28 m/s, 200 km/h is 56 m/s, so a 4 second shot at 200 km/h covers about 220 m. For driving shots lay a road (or bridge) along the direction of travel that is long enough for the whole move, typically 3.5 m per lane, 0.1 m thick, centred at y=0.05, and place vehicles on it. Use barrier for jersey barriers and guard rails. Roads draw their own lane lines, so never add lane-dash objects.',
    'Use one vehicle object for each exterior car. The renderer supplies the body, cabin, wheels and lights. Use actor only for people. For a cockpit interior, place a person and the visible interior objects.',
    LAYOUT_RULES.birds,
    'Use building for city buildings and towers: size [width, height, depth], centred at y = height / 2. The renderer draws floors, windows and a roof parapet. Lay out streets, canyons and rooftops at real scale (storeys about 3.2 m, a street canyon 15 to 30 m wide) and keep landmarks where continuity puts them.',
    'Reuse stable subject IDs, dimensions, scene landmarks and screen direction from continuity. Start at sceneMarks.position (already advanced from prior panels), else the continuity endpoint. Preserve lookAt and include its target. Choose turns, speeds and stops for this panel. Keep only objects essential to recognizing the action, its scale or the intended occlusion.',
    LAYOUT_RULES.motion,
    LAYOUT_RULES.camera,
    LAYOUT_RULES.action_camera,
    'Keep the set sparse. Prioritize recognizable silhouettes and the objects actors interact with.',
    LAYOUT_RULES.spec,
    'The following is creative input for the layout:',
    direction,
  ].join('\n');

  const panelPath = (field: string) => ({
    stage: 'scene',
    nodeId: board.id,
    path: `shotList[${panel.id}].${field}`,
  });
  const memberSources: Record<keyof typeof directionInput, PromptSource> = {
    panelSpec: panelPath('shotSize,lens,movement,look,lookTarget,travel,duration,transition'),
    action: panelPath('action'),
    composition: panelPath('notes'),
    look: panelPath('look'),
    lookTarget: panelPath('lookTarget'),
    travel: panelPath('travel'),
    camera: {
      stage: 'previs',
      nodeId,
      path: `previsShots.${panel.id}.camera + aspectRatio(panel/board/project)`,
    },
    durationSec: { stage: 'previs', nodeId, path: `previsShots.${panel.id}.plannedDurationSec` },
    scene: {
      stage: 'scene',
      nodeId: board.id ?? undefined,
      path: 'resolveRehearsalContext(scene): title, environment, blocking, continuity',
    },
    direction: {
      stage: 'treatment',
      nodeId,
      path: 'effectiveTreatment(previs)',
      note: 'per-field winners in context.resolve previs-layout',
    },
    filmCameraApproach: { stage: 'ideation', path: 'filmCameraApproach(project)' },
    subjects: {
      stage: 'asset',
      path: 'resolveRehearsalContext(assets)',
      assetIds: assets.map((asset) => asset.id).filter(Boolean) as string[],
    },
    sceneMarks: {
      stage: 'previs',
      nodeId,
      path: shotRecord?.changes ? `previsShots.${panel.id}.changes` : 'previsBlocking.objects',
    },
    continuity: {
      stage: 'previs',
      path: 'previsContinuityObjects(scene layout + sibling panel rehearsals)',
      note: 'up to 40 objects',
    },
  };
  const previsSections = locateSections(prompt, [
    {
      key: 'instructions',
      text: prompt.slice(0, prompt.indexOf('\nThe following is creative input')),
      source: {
        stage: 'system',
        path: 'previs-layout instructions',
      },
    },
    ...Object.entries(directionInput)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({
        key: `input.${key}`,
        text: `${JSON.stringify(key)}:${JSON.stringify(value, clipStrings)}`,
        source: memberSources[key as keyof typeof directionInput],
      })),
  ]);
  await withSpan(
    'prompt.assemble previs-layout',
    'prompt',
    { [ATTR.nodeId]: nodeId, [ATTR.planId]: panel.id },
    (span) => recordPrompt({ prompt, sections: previsSections }, span),
  );

  try {
    const model =
      engine.data === 'ollama' ? await resolveOllamaModel(node.modelName) : node.modelName;
    const parse = (raw: unknown) =>
      constrainPrevisToSpec(
        completePrevisCamera(
          correctCreatureKinds(normalizeGeneratedPrevis(seedGeneratedShot(raw, sceneMarks, previous), continuity), creatureDescriptions),
          [panel.notes, panel.movement, spec.viewpoint === 'pov' && 'POV']
            .filter(Boolean)
            .join('. '),
          move,
          panel.action,
        ),
        spec,
      );
    const result = await generateDraftWithLineage(generationCache, {
      scope: project.id,
      task: 'previs-layout-raw-v1',
      inputs: [nodeId, engine.data, model, prompt],
      projectRoot,
      project,
      nodeId,
      generate: async () => {
        const runOptions = {
          cwd: projectRoot,
          model: model || undefined,
          timeoutMs: generationBudget('previs', engine.data),
        };
        const generated = await runModelJson(prompt, engine.data, runOptions);
        try {
          parse(generated);
          return generated;
        } catch (error) {
          if (!(error instanceof z.ZodError)) throw error;
          const issues = error.issues
            .map((issue) => issue.path.join('.') + ' ' + issue.message)
            .join('\n');
          recordEvent('previs.layout.retry', { issues });
          const corrected = await runModelJson(
            prompt + '\nCorrect these validation errors from the last attempt:\n' + issues,
            engine.data,
            runOptions,
          );
          parse(corrected);
          return corrected;
        }
      },
    });
    const traceId = currentTraceId();
    return {
      layout: parse(result.value),
      ...(traceId ? { traceId, draftId: traceId } : {}),
    };
  } catch (error) {
    recordError(error);
    throw Object.assign(
      new Error(error instanceof Error ? error.message : 'Could not generate a 3D layout.'),
      { statusCode: 502, traceId: currentTraceId() },
    );
  }
}

/** Where a shot plays and which version of a 3D set stands there now, if any. */
export function locatedSet(project: FilmProject, board: VersionNode, panel: ShotPlan) {
  const locationId = shotPlaceId(project, board, panel);
  const placeId = locationId && project.assets?.[locationId]?.builtPlaceId;
  return { locationId, placeId, versionId: placeId ? project.builtPlaces?.[placeId]?.versionId : undefined };
}

function previsPanelBasis(
  project: FilmProject,
  sceneNodeId: string,
  planId: string,
  previsId: string,
) {
  const board = project.nodes[sceneNodeId];
  const panel = board?.shotList?.find((item) => item.id === planId);
  const previs = project.nodes[previsId];
  if (!board || !panel || !previs || previs.stage !== 'previs' || previs.parentId !== sceneNodeId) {
    return undefined;
  }
  const scene = board;
  const shot = cameraInUseOf(project, previs, planId);
  return {
    panel: {
      id: panel.id,
      action: panel.action,
      shotType: panel.shotType,
      lens: panel.lens,
      movement: panel.movement,
      look: panel.look,
      lookTarget: panel.lookTarget,
      travel: panel.travel,
      notes: panel.notes,
      duration: panel.duration,
      aspectRatio: panel.aspectRatio,
      reference: panel.reference,
      referenceAssetId: panel.referenceAssetId,
      referenceVariantId: panel.referenceVariantId,
      subjectAssetIds: panel.subjectAssetIds,
      locationId: panel.locationId,
      needsNoCamera: needsNoCamera(panel),
    },
    cast: castSignature(planCast(project, board, panel, previs)),
    ...effectiveOptics(project.camera, shot?.camera?.cameraBody,
      rehearsalPanelAspectRatio(panel, shot?.camera?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio),
      effectivePlan(panel, shot?.camera).lens?.trim()),
    previs: {
      id: previs.id,
      parentId: previs.parentId,
      modelEngine: previs.modelEngine,
      modelName: previs.modelName,
      camera: shot?.camera,
      plannedDurationSec: shot?.plannedDurationSec,
      previsBlocking: shotLayout(project, previs, board.shotList, planId, shot?.id),
    },
    set: locatedSet(project, board, panel),
    owner: {
      id: board.id,
      aspectRatio: board.artifacts?.metadata?.aspectRatio,
    },
    scene: scene
      ? {
          environment: scene.artifacts?.environment,
          continuity: scene.artifacts?.continuity,
        }
      : undefined,
  };
}

/** The model that makes the sets. */
export interface MakeSets { engine?: string; model?: string }

/**
 * Starts the sets the job's shots lack, one after another, and answers for each of those shots when its set is there.
 * One that fails holds back only its own shots.
 */
async function startMissingSets(
  job: PrevisBatchJob, options: { projectRoot: string; pinned?: string; overwrite: boolean; makeSets?: MakeSets; planSet?: SetPlanner }, signal?: AbortSignal,
): Promise<Map<string, Promise<SetAnswer>>> {
  const answers = new Map<string, Promise<SetAnswer>>();
  if (!options.makeSets) return answers;
  const load = () => ProjectService.loadProject(options.projectRoot, { trackOpened: false });
  let queue: Promise<unknown> = Promise.resolve();
  for (const missing of await setsToMake(await load(), job.nodeId, job.panels.map(({ planId }) => planId), options)) {
    const answer = queue.then(async (): Promise<SetAnswer> => {
      if (signal?.aborted) return { cancelled: true };
      try {
        const set = await makeSet(await load(), missing.locationId, options.makeSets, options.planSet);
        return await waitForSet(job.projectId, set.id, job.id, signal);
      } catch (error) {
        return { failed: error instanceof Error ? error.message : 'The 3D set was not made.' };
      }
    });
    queue = answer;
    for (const panel of job.panels) {
      if (!missing.planIds.includes(panel.planId)) continue;
      panel.status = 'waiting_for_set';
      answers.set(panel.planId, answer);
    }
  }
  job.updatedAt = nowIso();
  emitJobChange(job.projectId);
  return answers;
}

/** The sets that setting up these shots would make: only for shots that would get a camera. */
export function setsToMake(project: FilmProject, sceneId: string, planIds: readonly string[], options: { pinned?: string; overwrite?: boolean } = {}) {
  const scene = project.nodes[sceneId];
  const previs = options.pinned ? project.nodes[options.pinned] : activePrevis(project, sceneId);
  return missingSets(project, scene, planIds.filter((planId) => !keepsItsCamera(project, previs, planId, Boolean(options.overwrite))));
}

async function runPrevisBatchJob(
  job: PrevisBatchJob,
  options: {
    projectRoot: string;
    /** The Previs that was active when the batch was asked for. */
    pinned?: string;
    overwrite: boolean;
    aspectRatio?: string;
    planCamera: typeof planShotCamera;
    makeSets?: MakeSets;
    planSet?: SetPlanner;
  },
): Promise<void> {
  await withSpan(
    'previs.batch',
    'job',
    { [ATTR.nodeId]: job.nodeId, 'studio.job.id': job.id },
    async () => {
      job.traceId = job.traceId ?? currentTraceId();
      job.status = 'running';
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
      const signal = jobControllers.get(job.id)?.signal;

      // The Previs chosen when the batch started, or the one it made: choosing another one meanwhile does not redirect it.
      let { pinned } = options;

      const setOf = await startMissingSets(job, options, signal);
      // Shots whose set is there do not wait for the sets of others.
      const order = [...job.panels.filter(({ planId }) => !setOf.has(planId)), ...job.panels.filter(({ planId }) => setOf.has(planId))];
      for (const panelState of order) {
        const answer = signal?.aborted ? undefined : await setOf.get(panelState.planId);
        if (signal?.aborted) {
          panelState.status = 'skipped';
          panelState.reason = 'cancelled';
          continue;
        }
        if (answer && 'failed' in answer) {
          panelState.status = 'failed';
          panelState.reason = answer.failed;
          job.updatedAt = nowIso();
          emitJobChange(job.projectId);
          continue;
        }
        await withSpan(
          'previs.batch.panel',
          'stage',
          { [ATTR.nodeId]: job.nodeId, [ATTR.planId]: panelState.planId },
          async () => {
            panelState.status = 'running';
            job.updatedAt = nowIso();

            try {
              let previsId: string | undefined;
              let skipReason: CameraReason | undefined;

              // Nobody invents scenery: a shot is filmed in the set of its place, or left alone.
              const before = await ProjectService.loadProject(options.projectRoot, { trackOpened: false });
              const boardBefore = before.nodes[job.nodeId];
              const panelBefore = boardBefore?.shotList?.find((p) => p.id === panelState.planId);
              const located = boardBefore && panelBefore && locatedSet(before, boardBefore, panelBefore);
              const set = located && (await setOfShot(before, boardBefore, panelBefore));

              const linkedProject = await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.shotList?.find(
                    (p) => p.id === panelState.planId,
                  );
                  if (!freshBoard || !freshPanel) {
                    skipReason = 'panel.removed';
                    return false;
                  }
                  if (pinned && !fresh.nodes[pinned]) {
                    skipReason = 'panel.removed';
                    return false;
                  }
                  if (needsNoCamera(freshPanel)) {
                    skipReason = 'spec.skips_previs';
                    return false;
                  }
                  if (!isDeepStrictEqual(located, locatedSet(fresh, freshBoard, freshPanel))) {
                    skipReason = 'panel.changed';
                    return false;
                  }
                  const existing = pinned ? fresh.nodes[pinned] : activePrevis(fresh, freshBoard.id);
                  const record = cameraInUseOf(fresh, existing, freshPanel.id);
                  if (existing) previsId = existing.id;
                  if (approvedCameraOf(fresh, existing, freshPanel.id)) {
                    skipReason = 'camera.approved';
                    return false;
                  }
                  skipReason = keepsItsCamera(fresh, existing, freshPanel.id, options.overwrite)
                    ?? (set?.plan ? undefined : set ? 'set.no_plan' : located?.locationId ? 'set.missing' : 'place.missing');
                  if (skipReason || (existing && record)) return false;
                  const previs = existing ?? ensureScenePrevis(fresh, freshBoard).node;
                  ensurePrevisShot(fresh, previs, freshBoard, freshPanel, { aspectRatio: options.aspectRatio });
                  previsId = previs.id;
                },
                { historyLabel: 'Added shot to Previs' },
              );

              if (previsId) {
                panelState.previsId = previsId;
                pinned = previsId;
              }
              if (skipReason) {
                panelState.status = 'skipped';
                panelState.reason = skipReason;
                job.updatedAt = nowIso();
                return;
              }
              if (!previsId || !set?.plan) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              const basis = previsPanelBasis(linkedProject, job.nodeId, panelState.planId, previsId);
              if (!basis) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              /** A camera somebody worked on is never replaced: making it again adds one, as the plan says. */
              const target = (project: FilmProject): { camera: ShotCamera; added: boolean } => {
                const board = project.nodes[job.nodeId], panel = board.shotList!.find((p) => p.id === panelState.planId)!;
                const previs = project.nodes[previsId!], record = cameraInUseOf(project, previs, panel.id)!;
                if (isUntouched(record, panel)) return { camera: record, added: false };
                return { added: true, camera: addCamera(previs.previsShots![panel.id], {
                  ...seedPrevisShot(panel, options.aspectRatio ?? board.artifacts?.metadata?.aspectRatio, project.aspectRatio),
                  locationId: record.locationId, madeFor: planFacts(panel),
                }) };
              };
              // Planned with the size, lens, move and length of the camera that will be saved, on a copy that has it already.
              const planned = structuredClone(linkedProject);
              const { camera: { id: plannedId }, added } = target(planned);

              // Generate outside the project save lock.
              const made = await options.planCamera({
                project: planned, projectRoot: options.projectRoot, previsId, planId: panelState.planId, cameraId: plannedId,
                set: set.plan, input: set.input, placeId: set.placeId, signal,
              });
              const resolvedDrafts = made.traceId
                ? await resolveAppliedDraftEntries(options.projectRoot, [made.traceId], 'previs-layout')
                : undefined;

              let commitOutcome:
                | 'committed'
                | 'panel.removed'
                | 'panel.changed'
                | 'camera.approved'
                | 'cancelled'
                | 'already.has_changes' = 'committed';

              await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.shotList?.find(
                    (p) => p.id === panelState.planId,
                  );
                  const freshPrevis = fresh.nodes[previsId!];
                  if (!freshBoard || !freshPanel) {
                    commitOutcome = 'panel.removed';
                    return false;
                  }
                  const freshRecord = cameraInUseOf(fresh, freshPrevis, freshPanel.id);
                  if (
                    !freshPrevis ||
                    freshPrevis.stage !== 'previs' ||
                    freshPrevis.parentId !== freshBoard.id ||
                    !freshRecord
                  ) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  const latestBasis = previsPanelBasis(
                    fresh,
                    job.nodeId,
                    panelState.planId,
                    previsId!,
                  );
                  if (!latestBasis || !isDeepStrictEqual(basis, latestBasis)) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  if (approvedCameraOf(fresh, freshPrevis, freshPanel.id)) {
                    commitOutcome = 'camera.approved';
                    return false;
                  }
                  if (signal?.aborted) {
                    commitOutcome = 'cancelled';
                    return false;
                  }
                  if (freshRecord.changes && !options.overwrite) {
                    commitOutcome = 'already.has_changes';
                    return false;
                  }
                  if (isUntouched(freshRecord, freshPanel) === added) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  const { camera } = target(fresh);
                  putCameraInSet(fresh, previsId!, freshPanel.id, camera.id, set, made, resolvedDrafts);
                },
                { historyLabel: 'Set up a camera in its 3D set' },
              );

              if (commitOutcome === 'committed') {
                panelState.status = 'done';
              } else {
                panelState.status = 'skipped';
                panelState.reason = commitOutcome;
              }
            } catch (error) {
              if (signal?.aborted) {
                panelState.status = 'skipped';
                panelState.reason = 'cancelled';
                return;
              }
              panelState.status = 'failed';
              panelState.reason =
                error instanceof Error ? error.message : 'Could not set up the camera.';
            } finally {
              job.updatedAt = nowIso();
            }
          },
        );
      }

      if (signal?.aborted) {
        job.status = 'cancelled';
        job.updatedAt = nowIso();
        emitJobChange(job.projectId);
        return;
      }
      const anyFailed = job.panels.some((p) => p.status === 'failed');
      const anyDone = job.panels.some((p) => p.status === 'done');
      job.status = anyFailed && !anyDone ? 'failed' : 'complete';
      if (job.status === 'failed') {
        job.error = job.panels.find((p) => p.status === 'failed')?.reason ?? 'Previs batch failed.';
      }
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
    },
  );
}

const newPrevisJobId = () => `pbj_${nanoid(10)}`;

/** Jobs whose camera is being saved and that start right after. Nobody may take that camera for a lost one. */
const reservedJobs = new Set<string>();
/** An id for a camera's job, before the camera is saved with it. Give it back when saving fails. */
export function reserveCameraJob(): { jobId: string; release: () => void } {
  const jobId = newPrevisJobId();
  reservedJobs.add(jobId);
  return { jobId, release: () => void reservedJobs.delete(jobId) };
}

/** Whether a batch is setting this shot up, or has it in its queue. */
export function isShotBeingSetUp(projectId: string, sceneId: string, planId: string, previsId: string): boolean {
  return [...activePrevisBatchJobs.values()].some((job) => job.projectId === projectId && job.nodeId === sceneId
    && (job.status === 'queued' || job.status === 'running')
    && job.panels.some((panel) => panel.planId === planId && (!panel.previsId || panel.previsId === previsId) && ['queued', 'waiting_for_set', 'running'].includes(panel.status)));
}

/** Whether a camera that waits for its job still has one. After a restart of the server it has not. */
export function isPrevisJobRunning(jobId: string): boolean {
  const status = activePrevisBatchJobs.get(jobId)?.status;
  return reservedJobs.has(jobId) || status === 'queued' || status === 'running';
}

/**
 * Makes one camera from its plan. The click has already added it, marked with this job (`making`). It is filled when
 * the job is done, and taken out again when the job fails or is cancelled.
 */
export function startCameraJob(options: {
  project: FilmProject;
  projectRoot: string;
  jobId: string;
  previsId: string;
  planId: string;
  cameraId: string;
  /** Another pick made meanwhile stays in use. */
  inUseAtClick: string | undefined;
  /** Nothing is made when the set has gone by the time the job starts. */
  onlyInSet?: boolean;
  /** The side and height to keep, from a camera that was set up without the set. */
  keep?: Parameters<typeof planShotCamera>[0]['keep'];
  planCamera?: typeof planShotCamera;
}): PrevisBatchJob {
  const { project, projectRoot, jobId, previsId, planId, cameraId } = options;
  const job: PrevisBatchJob = {
    id: jobId, projectId: project.id, nodeId: project.nodes[previsId].parentId!, status: 'running',
    panels: [{ planId, previsId, cameraId, status: 'running' }],
    traceId: currentTraceId(), createdAt: nowIso(), updatedAt: nowIso(),
  };
  const controller = new AbortController();
  activePrevisBatchJobs.set(jobId, job);
  reservedJobs.delete(jobId);
  jobControllers.set(jobId, controller);
  emitJobChange(job.projectId);
  const cancelled = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
  cancelled.catch(() => {});
  /** The camera, while it still waits for this job. */
  const waiting = (fresh: FilmProject) => {
    const previs = fresh.nodes[previsId], shot = previs?.previsShots?.[planId];
    const camera = shot?.cameras.find(({ id, making }) => id === cameraId && making === jobId);
    return camera && shot ? { previs, shot, camera } : undefined;
  };

  const make = async () => {
    const start = await ProjectService.loadProject(projectRoot, { trackOpened: false });
    const { planOwner: scene, plan } = planById(start, previsId, planId) ?? {};
    if (!scene || !plan) throw new Error('The shot was removed.');
    const set = await setOfShot(start, scene, plan);
    if (!set && options.onlyInSet) throw new Error('cancelled');
    const { locationId } = locatedSet(start, scene, plan);
    if (!set) throw new Error(skippedShotWords(locationId ? 'set.missing' : 'place.missing', start.assets?.[locationId ?? '']?.name));
    if (!set.plan) throw new Error(skippedShotWords('set.no_plan', start.builtPlaces?.[set.placeId]?.name));
    const made = await (options.planCamera ?? planShotCamera)({
      project: start, projectRoot, previsId, planId, cameraId, set: set.plan, input: set.input, placeId: set.placeId, signal: controller.signal, keep: options.keep,
    });
    const appliedDrafts = made.traceId ? await resolveAppliedDraftEntries(projectRoot, [made.traceId], 'previs-layout') : undefined;
    return (fresh: FilmProject, { shot }: NonNullable<ReturnType<typeof waiting>>) => {
      const now = locatedSet(fresh, fresh.nodes[scene.id], planById(fresh, previsId, planId)!.plan);
      if (now.placeId !== set.placeId || now.versionId !== set.versionId) {
        throw new Error(skippedShotWords('set.changed', fresh.builtPlaces?.[set.placeId]?.name));
      }
      putCameraInSet(fresh, previsId, planId, cameraId, set, made, appliedDrafts);
      fillCamera(shot, cameraId, {}, options.inUseAtClick);
    };
  };

  const run = withSpan('previs.camera', 'job', { [ATTR.nodeId]: previsId, [ATTR.planId]: planId, 'studio.job.id': jobId }, async () => {
    const [panel] = job.panels;
    try {
      const fill = await Promise.race([make(), cancelled]);
      let filled = false;
      await ProjectService.mutateProject(projectRoot, (fresh) => {
        const found = waiting(fresh);
        if (!found || controller.signal.aborted) return false;
        // What was made was measured against the set of the place the shot was at.
        if (found.camera.locationId !== shotLocation(fresh, found.previs, planId)) {
          throw new Error('The shot moved to another place while its camera was being made. Make it again from the plan.');
        }
        fill(fresh, found);
        filled = true;
      }, { historyLabel: 'Made a camera from the plan' });
      if (!filled) throw new Error('cancelled');
      panel.status = 'done';
      job.status = 'complete';
    } catch (error) {
      await ProjectService.mutateProject(projectRoot, (fresh) => {
        const found = waiting(fresh);
        if (!found) return false;
        removeCamera(found.shot, cameraId, shotLocation(fresh, found.previs, planId));
      }, { historyLabel: 'Took out a camera that was not made' }).catch((failure) => recordError(failure));
      if (controller.signal.aborted || (error instanceof Error && error.message === 'cancelled')) {
        panel.status = 'skipped';
        panel.reason = 'cancelled';
        job.status = 'cancelled';
      } else {
        recordError(error);
        panel.status = 'failed';
        panel.reason = job.error = error instanceof Error ? error.message : 'Could not make the camera.';
        job.status = 'failed';
      }
    } finally {
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
    }
  });
  jobPromises.set(jobId, run);
  void run.finally(() => {
    jobPromises.delete(jobId);
    jobControllers.delete(jobId);
  });
  return job;
}

export function startPrevisBatchJob(options: {
  project: FilmProject;
  projectRoot: string;
  nodeId: string;
  planIds?: string[];
  overwrite?: boolean;
  aspectRatio?: string;
  planCamera?: typeof planShotCamera;
  /** Makes the 3D sets these shots lack first. Only when the user was told which. */
  makeSets?: MakeSets;
  planSet?: SetPlanner;
}): PrevisBatchJob {
  const board = options.project.nodes[options.nodeId];
  if (!board || board.stage !== 'scene') {
    throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
  }

  const savedPanels = (board.shotList ?? []).filter(inCut);
  const requestedIds = options.planIds?.length
    ? Array.from(new Set(options.planIds)).filter(id => !board.shotList?.some(panel => panel.id === id && !inCut(panel)))
    : savedPanels.map((p) => p.id);

  const job: PrevisBatchJob = {
    id: newPrevisJobId(),
    projectId: options.project.id,
    nodeId: options.nodeId,
    status: 'queued',
    panels: requestedIds.map((planId) => {
      const previs = activePrevis(options.project, board.id);
      return {
        planId,
        status: 'queued',
        ...(previs ? { previsId: previs.id } : {}),
      };
    }),
    traceId: currentTraceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  activePrevisBatchJobs.set(job.id, job);
  jobControllers.set(job.id, new AbortController());
  emitJobChange(job.projectId);
  const runPromise = runPrevisBatchJob(job, {
    projectRoot: options.projectRoot,
    pinned: activePrevis(options.project, board.id)?.id,
    overwrite: Boolean(options.overwrite),
    aspectRatio: options.aspectRatio,
    planCamera: options.planCamera ?? planShotCamera,
    makeSets: options.makeSets,
    planSet: options.planSet,
  });
  jobPromises.set(job.id, runPromise);
  void runPromise.finally(() => {
    jobPromises.delete(job.id);
    jobControllers.delete(job.id);
  });
  return job;
}

export function getPrevisBatchJob(jobId: string): PrevisBatchJob | undefined {
  return activePrevisBatchJobs.get(jobId);
}

export function getActivePrevisBatchJob(
  projectId: string,
  nodeId: string,
): PrevisBatchJob | undefined {
  let latest: PrevisBatchJob | undefined;
  for (const job of activePrevisBatchJobs.values()) {
    if (
      job.projectId === projectId &&
      job.nodeId === nodeId &&
      (job.status === 'queued' || job.status === 'running')
    ) {
      if (!latest || job.createdAt > latest.createdAt) {
        latest = job;
      }
    }
  }
  return latest;
}

export async function waitForPrevisBatchJob(jobId: string): Promise<PrevisBatchJob | undefined> {
  await jobPromises.get(jobId);
  return activePrevisBatchJobs.get(jobId);
}

export function listPrevisBatchJobs(projectId: string): PrevisBatchJob[] {
  const result: PrevisBatchJob[] = [];
  for (const job of activePrevisBatchJobs.values()) {
    if (job.projectId === projectId) result.push(job);
  }
  return result;
}

export function cancelPrevisBatchJob(projectId: string, jobId: string): PrevisBatchJob | undefined {
  const job = activePrevisBatchJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  if (job.status !== 'queued' && job.status !== 'running') return job;
  jobControllers.get(jobId)?.abort();
  job.status = 'cancelled';
  job.updatedAt = nowIso();
  for (const panel of job.panels) {
    if (panel.status === 'queued') {
      panel.status = 'skipped';
      panel.reason = 'cancelled';
    }
  }
  emitJobChange(projectId);
  return job;
}

export function clearPrevisBatchJobs(): void {
  activePrevisBatchJobs.clear();
  jobPromises.clear();
  jobControllers.clear();
}
