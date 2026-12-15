import { effectiveOptics } from '../domain/previs/camera.js';
import { inCut } from '../domain/storyboard.js';
import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { resolveNodeAssets } from '../domain/assets.js';
import { effectiveDirectionTrace, filmCameraApproach } from '../domain/direction.js';
import { DEFAULT_PREVIS_DETAIL, type PrevisDetailLevel } from '../domain/previsDetail.js';
import { locateSections, type PromptSource } from '../domain/promptProvenance.js';
import {
  rehearsalPanelAspectRatio,
  rehearsalPanelIntent,
  storyboardRehearsalCamera,
} from '../domain/rehearsalIntent.js';
import type { StoryboardPanel } from '../domain/storyboard.js';
import { canSkipPrevis, lookMeaning, travelMeaning, shotSpecFromPanel, specAperture } from '../domain/shotSpec.js';
import { initializeVariantIdentity, selectedPanelPrevis, storyboardPanelForPrevis } from '../domain/variantFamilies.js';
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
import { effectiveDirection, placeDirectorChild } from './directorSequence.js';
import type { GenerationCache } from './generationCache.js';
import { generationBudget } from './generationPolicy.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { emitJobChange } from './jobEvents.js';
import {
  completePrevisCamera,
  constrainPrevisToSpec, correctCreatureKinds,
  normalizeGeneratedPrevis,
  previsContinuityObjects, previsSubjectKey, sceneStageSchema, type PrevisObject,
  type PrevisLayout,
} from './previsLayout.js';
import { ProjectService, type FilmProject, type VersionNode } from './projectService.js';
import { rehearsalAction, resolveRehearsalContext } from './rehearsalContext.js';

const languageEngine = z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']);

export type PrevisBatchPanelStatus = 'queued' | 'running' | 'done' | 'skipped' | 'failed';

export interface PrevisBatchPanelState {
  panelId: string;
  status: PrevisBatchPanelStatus;
  reason?: string;
  previsId?: string;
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
  detailLevel?: PrevisDetailLevel;
}) => Promise<{ layout: PrevisLayout; traceId?: string; draftId?: string }>;

const activePrevisBatchJobs = new Map<string, PrevisBatchJob>();
const jobPromises = new Map<string, Promise<void>>();
const jobControllers = new Map<string, AbortController>();

function nowIso(): string {
  return new Date().toISOString();
}

export function createOrReusePanelPrevis(
  project: FilmProject,
  board: VersionNode,
  panel: StoryboardPanel,
  options: {
    id?: string;
    position?: { x: number; y: number };
    aspectRatio?: string;
    modelEngine?: string;
    modelName?: string;
    versionLabel?: string;
    title?: string;
    plannedDurationSec?: number;
    shotContextOverrides?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
  } = {},
): { node: VersionNode; created: boolean } {
  const existing = panel.linkedPrevisId ? project.nodes[panel.linkedPrevisId] : undefined;
  if (existing?.stage === 'previs' && existing.parentId === board.id) {
    return { node: existing, created: false };
  }

  const nodeId = options.id || `node_previs_${nanoid(6)}`;
  const panelRatio = rehearsalPanelAspectRatio(
    panel,
    (options.shotContextOverrides?.aspectRatio as string | undefined) ??
      options.aspectRatio ??
      board.artifacts?.metadata?.aspectRatio,
    project.aspectRatio,
  );
  const panelIntent = rehearsalPanelIntent(panel, panelRatio, {
    boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
  });
  const panelCamera = {
    ...(options.shotContextOverrides ?? {}),
    ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
    ...storyboardRehearsalCamera(panel),
    aspectRatio: panelRatio,
  };
  const panelIndex = board.storyboardPanels?.findIndex((item) => item.id === panel.id) ?? 0;

  const newNode: VersionNode = {
    id: nodeId,
    parentId: board.id,
    sceneId: board.sceneId,
    stage: 'previs',
    type: 'previs.threejs',
    ...getDefaultPortsForType('previs.threejs'),
    plannedDurationSec:
      panel.duration ??
      (typeof options.plannedDurationSec === 'number' && options.plannedDurationSec > 0
        ? options.plannedDurationSec
        : 4),
    shotContextOverrides: panelCamera,
    versionLabel: options.versionLabel || 'v1.0',
    title: options.title || panel.label || `Panel ${panelIndex + 1}`,
    modelEngine: (options.modelEngine || 'antigravity-cli') as VersionNode['modelEngine'],
    modelName: options.modelName,
    prompt: rehearsalAction(panelIntent),
    position: options.position ?? placeDirectorChild(project, 'previs', board),
    artifacts: {
      metadata: {
        storyboardPanelId: panel.id,
        ...(panelIntent.referenceUrl ? { referenceUrl: panelIntent.referenceUrl } : {}),
      },
    },
    metadata: {
      createdAt: nowIso(),
      status: 'idle',
      ...(options.metadata ?? {}),
    },
  };

  panel.linkedPrevisId = nodeId;
  project.nodes[nodeId] = newNode;
  initializeVariantIdentity(project.nodes, nodeId);
  return { node: project.nodes[nodeId], created: true };
}

export function applyPrevisBlocking(
  project: FilmProject,
  nodeId: string,
  options: {
    blocking: PrevisLayout;
    appliedDrafts?: ResolvedDraftAttribution[];
    requestTraceId?: string;
  },
): VersionNode {
  const node = project.nodes[nodeId];
  if (!node || (node.stage !== 'scene' && node.stage !== 'previs')) {
    throw Object.assign(new Error('Scene or Previs not found.'), { statusCode: 404 });
  }
  const changesContent = !isDeepStrictEqual(node.previsBlocking ?? null, options.blocking);
  node.previsBlocking = options.blocking;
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
  nodeId: string;
  detailLevel?: PrevisDetailLevel;
  scope?: 'scene' | 'shot';
  generationCache: GenerationCache;
}): Promise<{ layout: PrevisLayout; traceId?: string; draftId?: string }> {
  const { project, projectRoot, nodeId, generationCache } = options;
  const node = project.nodes[nodeId];
  if (options.scope === 'scene') {
    if (node?.stage !== 'scene') throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
    const engine = languageEngine.safeParse(node.modelEngine);
    if (!engine.success) throw Object.assign(new Error('Choose a model on the Scene card.'), { statusCode: 400 });
    const model = engine.data === 'ollama' ? await resolveOllamaModel(node.modelName) : node.modelName;
    const script = project.nodes[node.parentId ?? '']?.artifacts.scenes?.find(scene => scene.id === node.artifacts.scriptSceneId);
    const prompt = [
      'Plan a shared scene stage. Return JSON only, {objects, axis?:{a,b}}. No camera, endPosition, motion or path.',
      'Use up to 40 objects with unique name, optional subjectId, kind (actor, vehicle, bird, prop, wall, door, table, chair, building, road, bridge or barrier), shape (box, sphere or cylinder), color (#RRGGBB), position [x,y,z] and size [width,height,length] in metres, Y up.',
      'Give movers marks [{label,position}] starting with their entry. Set lookAt to another exact name for gaze. Set axis a and b to the two principal names at least 0.5 m apart on XZ when applicable.',
      JSON.stringify({
        scope: 'scene', title: node.title, staging: node.prompt, text: node.artifacts.textContent,
        environment: node.artifacts.environment, blocking: node.artifacts.blocking, continuity: node.artifacts.continuity,
        script, cast: project.nodes[project.activeStoryId ?? '']?.artifacts.characters,
        assets: resolveNodeAssets(project, nodeId).map(({ asset, variant }) => ({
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
  if (!node || (node.stage !== 'previs' && node.type !== 'previs.threejs')) {
    throw Object.assign(new Error('Previs node not found.'), { statusCode: 404 });
  }
  const engine = languageEngine.safeParse(node.modelEngine);
  if (!engine.success) {
    throw Object.assign(new Error('Choose a model on the Previs card.'), { statusCode: 400 });
  }
  const board = project.nodes[node.parentId ?? ''];
  const panel = storyboardPanelForPrevis(project.nodes, node);
  if (!board || !panel) {
    throw Object.assign(new Error('Link a storyboard panel before suggesting blocking.'), {
      statusCode: 422,
    });
  }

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
    node,
  );
  const detailLevel = options.detailLevel ?? node.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL;
  const sceneLayout = project.nodes[board.parentId ?? '']?.previsBlocking;
  const panels = board.storyboardPanels ?? [];
  const earlier = panels.slice(0, Math.max(0, panels.findIndex(item => item.id === panel.id)))
    .filter(item => inCut(item) && (!panel.coverageGroupId || item.coverageGroupId !== panel.coverageGroupId)).reverse();
  const choices = project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'];
  const previous = previsContinuityObjects(earlier.map(item => {
    const rehearsal = selectedPanelPrevis(project.nodes, item, choices);
    return rehearsal?.previsBlocking ?? rehearsal?.approvedRehearsal?.blocking;
  }));
  const sceneMarks = stageSeeds(sceneLayout, node.previsBlocking, previous);
  const continuity = previsContinuityObjects([{ objects: previous }, sceneLayout]);
  const move = node.shotContextOverrides?.cameraMovement as string | undefined;
  // What each subject is, in the film's words: cast roles, asset descriptions and the panels' action.
  const activeStory = project.nodes[project.activeStoryId ?? ''];
  const creatureDescriptions = [
    ...(activeStory?.artifacts?.characters ?? []).map((character: { name: string; role?: string }) => `${character.name}: ${character.role ?? ''}`),
    ...assets.map(({ name, coreDescription }) => `${name}: ${coreDescription ?? ''}`),
    panel.beat,
    ...(board.storyboardPanels ?? []).filter(inCut).map((item) => item.beat),
  ];
  const subjects = assets.map(({ name, coreDescription, variantDescription }) => ({
    name,
    coreDescription,
    variantDescription,
  }));
  const spec = shotSpecFromPanel(panel, {
    lens: node.shotContextOverrides?.lensFocalLength,
    aperture: node.shotContextOverrides?.aperture,
  });
  const directionInput = {
    // Binding: the camera is post-processed onto these and approval is blocked when the layout disagrees.
    panelSpec: {
      shotSize: spec.shotSize, viewpoint: spec.viewpoint, viewpointSubject: spec.viewpointSubject, projection,
      lensMm: spec.lensMm,
      aperture: specAperture(spec),
      movement: spec.movement,
      look: spec.look,
      lookTarget: spec.lookTarget,
      travel: spec.travel,
      travelMeaning: spec.travel ? travelMeaning(spec.travel) : undefined,
      lookMeaning: spec.look ? lookMeaning(spec.look) : undefined,
      durationSec: spec.durationSec,
      transition: spec.transition,
    },
    action: intent.beat,
    composition: intent.composition,
    look: intent.look,
    lookTarget: intent.lookTarget,
    travel: intent.travel,
    dialogueCue: intent.dialogueCue,
    camera: { ...node.shotContextOverrides, aspectRatio, gate, projection },
    durationSec: node.plannedDurationSec,
    scene: {
      title: scene.title,
      environment: scene.environment,
      blocking: scene.blocking,
      axis: sceneLayout?.axis,
      continuity: scene.continuity,
    },
    direction: effectiveDirection(project, node),
    filmCameraApproach: filmCameraApproach(project),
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
      [ATTR.panelId]: panel.id,
      'studio.storyboard.id': board.id,
      'studio.scene_node.id': board.parentId,
    },
    (span) =>
      recordInput(
        {
          panelIntent: intent,
          scene,
          subjects,
          sceneMarksFrom: node.previsBlocking
            ? nodeId
            : sceneLayout
              ? board.parentId
              : undefined,
          continuityFromPanels: earlier
            .filter((item) => item.id !== panel.id && item.linkedPrevisId)
            .map((item) => ({ panelId: item.id, previsId: item.linkedPrevisId })),
          direction: effectiveDirectionTrace(project, node),
          detailLevel,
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
    "Use bird for every bird (including chicks in a nest). Its size is [wingspan, body height, body length]: a house sparrow is about [0.23, 0.08, 0.15], a pigeon [0.65, 0.18, 0.32], a hawk [1.1, 0.25, 0.5], a chick [0.08, 0.06, 0.08]. The renderer supplies body, head, beak, tail and wings, flaps or glides them, and turns, pitches and banks the bird along its path, so its position is its body centre. Birds fly at real speed (a sparrow 8 to 12 m/s, a stooping hawk 25 to 40 m/s) along curved 3D paths: give flights 4 to 12 marks that change height and weave around obstacles, never through them. A perched bird sits on its perch (body centre about half its height above the surface). Stage a strike, snatch or near miss at true distance: at the moment of the strike the attacker passes within one or two of its own body lengths of its target (a hawk's talons within about 1 m of the sparrow), not metres away.",
    'Use building for city buildings and towers: size [width, height, depth], centred at y = height / 2. The renderer draws floors, windows and a roof parapet. Lay out streets, canyons and rooftops at real scale (storeys about 3.2 m, a street canyon 15 to 30 m wide) and keep landmarks where continuity puts them.',
    'Reuse stable subject IDs, dimensions, scene landmarks and screen direction from continuity. Start at sceneMarks.position (already advanced from prior panels), else the continuity endpoint. Preserve lookAt and include its target. Choose turns, speeds and stops for this panel. Keep only objects essential to recognizing the action, its scale or the intended occlusion.',
    'Give each moving object motion with 2 to 12 ordered marks {at, position, facingDeg?, easing?}. at is a fraction from 0 through 1. Start at 0; time each reveal, turn, stop or hold deliberately. Easing into each mark is linear, ease_in, ease_out, ease_in_out or hold. Avoid starting and stopping every subject together. Static objects omit motion and endPosition.',
    'Camera: subjects (1 to 4 exact object names), angle (overhead, high, eye or low), side (front, rear, left, right, front_three_quarter or rear_three_quarter), optional anchor (center, head, front, rear or tail_light), follow (boolean). Use shot notes to choose the side, height and precise subject or part. For reveals keep the object that hides the subject, choose a stationary camera and include reveal {subject, at} with the exact revealed object name and the normalized time it should come into view.',
    "Optional action camera: mount (front_bumper, hood, roof, rear_bumper, side, wheel, under or interior) rigs the camera to the first subject, which must be a moving vehicle; a second subject becomes what the rig aims at (for example the car being chased). mount pov is a head-mounted camera on the first subject (any moving bird, person or vehicle): it looks where the subject travels, pitches into climbs and dives and banks with it; a second subject ahead of it becomes what it looks at. Use pov for POV, head-mounted, helmet or creature-cam notes, and make the first subject's path carry the shot (its curve is the camera move). roll is a dutch angle in degrees (-60 to 60). shake (0 to 1) adds operator or engine vibration. Use these when the notes ask for car rigs, dutch angles, impacts or handheld energy.",
    detailLevel === 'blocking'
      ? 'Keep the set sparse. Prioritize recognizable silhouettes and the objects actors interact with.'
      : 'Add meaningful set geometry for the composition and action, especially occluders and spatial landmarks.',
    'The panelSpec in the input is binding, not a suggestion. shotSize sets how much of the frame the subject fills (an Insert or ECU frames exactly one subject, the single object or body part the beat is about; do not list several). lensMm and gate set the field of view. Stage viewpointSubject by name as the POV wearer or the foreground shoulder for ots, alongside the lead. travel describes movement independently of look and lookTarget (while running screen-right she looks back screen-left). Use motion marks for travel and facingDeg for gaze toward lookTarget. look is in screen terms: R->L means the subject looks toward screen-left, L->R toward screen-right, to_camera into the lens; stage the subject facing so the camera can honour it. Do not choose a camera that contradicts the panelSpec; the camera is corrected to it afterwards.',
    'The following is creative input for the layout:',
    direction,
  ].join('\n');

  const panelPath = (field: string) => ({
    stage: 'storyboard',
    nodeId: board.id,
    path: `storyboardPanels[${panel.id}].${field}`,
  });
  const memberSources: Record<keyof typeof directionInput, PromptSource> = {
    panelSpec: panelPath('shotSize,lens,movement,look,lookTarget,travel,duration,transition'),
    action: panelPath('beat'),
    composition: panelPath('notes'),
    look: panelPath('look'),
    lookTarget: panelPath('lookTarget'),
    travel: panelPath('travel'),
    dialogueCue: panelPath('dialogueCue'),
    camera: {
      stage: 'previs',
      nodeId,
      path: 'shotContextOverrides + aspectRatio(panel/board/project)',
    },
    durationSec: { stage: 'previs', nodeId, path: 'plannedDurationSec' },
    scene: {
      stage: 'scene',
      nodeId: board.parentId ?? undefined,
      path: 'resolveRehearsalContext(scene): title, environment, blocking, continuity',
    },
    direction: {
      stage: 'direction',
      nodeId,
      path: 'effectiveDirection(previs)',
      note: 'per-field winners in context.resolve previs-layout',
    },
    filmCameraApproach: { stage: 'ideation', path: 'filmCameraApproach(project)' },
    subjects: {
      stage: 'asset',
      path: 'resolveRehearsalContext(assets)',
      assetIds: assets.map((asset) => asset.id).filter(Boolean) as string[],
    },
    sceneMarks: {
      stage: node.previsBlocking ? 'previs' : 'scene',
      nodeId: node.previsBlocking ? nodeId : board.parentId ?? undefined,
      path: 'previsBlocking.objects',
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
        note: `detailLevel=${detailLevel}`,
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
    { [ATTR.nodeId]: nodeId, [ATTR.panelId]: panel.id },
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
          panel.beat,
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

function previsPanelBasis(
  project: FilmProject,
  boardId: string,
  panelId: string,
  previsId: string,
) {
  const board = project.nodes[boardId];
  const panel = board?.storyboardPanels?.find((item) => item.id === panelId);
  const previs = project.nodes[previsId];
  if (!board || !panel || !previs || previs.stage !== 'previs' || previs.parentId !== boardId) {
    return undefined;
  }
  const scene = board.parentId ? project.nodes[board.parentId] : undefined;
  return {
    panel: {
      id: panel.id,
      beat: panel.beat,
      shotSize: panel.shotSize, viewpoint: panel.viewpoint, viewpointSubject: panel.viewpointSubject,
      lens: panel.lens,
      movement: panel.movement,
      dialogueCue: panel.dialogueCue,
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
      linkedPrevisId: panel.linkedPrevisId,
    },
    ...effectiveOptics(project.camera, previs.shotContextOverrides?.cameraBody,
      rehearsalPanelAspectRatio(panel, previs.shotContextOverrides?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio),
      panel.lens?.trim() || previs.shotContextOverrides?.lensFocalLength),
    previs: {
      id: previs.id,
      parentId: previs.parentId,
      modelEngine: previs.modelEngine,
      modelName: previs.modelName,
      previsDetailLevel: previs.previsDetailLevel,
      shotContextOverrides: previs.shotContextOverrides,
      plannedDurationSec: previs.plannedDurationSec,
    },
    board: {
      parentId: board.parentId,
      aspectRatio: board.artifacts?.metadata?.aspectRatio,
    },
    scene: scene
      ? {
          environment: scene.artifacts?.environment,
          blocking: scene.artifacts?.blocking,
          continuity: scene.artifacts?.continuity,
          previsBlocking: scene.previsBlocking,
        }
      : undefined,
  };
}

async function runPrevisBatchJob(
  job: PrevisBatchJob,
  options: {
    projectRoot: string;
    overwrite: boolean;
    detailLevel?: PrevisDetailLevel;
    aspectRatio?: string;
    generateLayout: PrevisLayoutGenerator;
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

      for (const panelState of job.panels) {
        if (signal?.aborted) {
          panelState.status = 'skipped';
          panelState.reason = 'cancelled';
          continue;
        }
        await withSpan(
          'previs.batch.panel',
          'stage',
          { [ATTR.nodeId]: job.nodeId, [ATTR.panelId]: panelState.panelId },
          async () => {
            panelState.status = 'running';
            job.updatedAt = nowIso();

            try {
              let previsId: string | undefined;
              let skipReason: string | undefined;

              const linkedProject = await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.storyboardPanels?.find(
                    (p) => p.id === panelState.panelId,
                  );
                  if (!freshBoard || !freshPanel) {
                    skipReason = 'panel.removed';
                    return false;
                  }
                  const existing = freshPanel.linkedPrevisId
                    ? fresh.nodes[freshPanel.linkedPrevisId]
                    : undefined;
                  if (existing?.stage === 'previs' && existing.parentId === freshBoard.id) {
                    previsId = existing.id;
                    if (existing.previsBlocking && !options.overwrite) {
                      skipReason = 'already.has_blocking';
                    }
                    return false;
                  }
                  // A static Insert or ECU needs no rehearsal: its keyframe comes straight from the spec and assets.
                  if (canSkipPrevis(shotSpecFromPanel(freshPanel))) {
                    skipReason = 'spec.skips_previs';
                    return false;
                  }
                  const created = createOrReusePanelPrevis(fresh, freshBoard, freshPanel, {
                    aspectRatio: options.aspectRatio,
                  });
                  previsId = created.node.id;
                },
                { historyLabel: 'Created panel Previs' },
              );

              if (previsId) panelState.previsId = previsId;
              if (skipReason) {
                panelState.status = 'skipped';
                panelState.reason = skipReason;
                job.updatedAt = nowIso();
                return;
              }
              if (!previsId) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              const basis = previsPanelBasis(linkedProject, job.nodeId, panelState.panelId, previsId);
              if (!basis) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              // Generate outside the project save lock.
              const generated = await options.generateLayout({
                project: linkedProject,
                projectRoot: options.projectRoot,
                nodeId: previsId,
                detailLevel: options.detailLevel,
              });
              const draftId = generated.draftId ?? generated.traceId;
              const resolvedDrafts = draftId
                ? await resolveAppliedDraftEntries(options.projectRoot, [draftId], 'previs-layout')
                : undefined;

              let commitOutcome:
                | 'committed'
                | 'panel.removed'
                | 'panel.changed'
                | 'already.has_blocking' = 'committed';

              await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.storyboardPanels?.find(
                    (p) => p.id === panelState.panelId,
                  );
                  const freshPrevis = fresh.nodes[previsId!];
                  if (!freshBoard || !freshPanel) {
                    commitOutcome = 'panel.removed';
                    return false;
                  }
                  if (
                    !freshPrevis ||
                    freshPrevis.stage !== 'previs' ||
                    freshPrevis.parentId !== freshBoard.id ||
                    freshPanel.linkedPrevisId !== previsId
                  ) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  const latestBasis = previsPanelBasis(
                    fresh,
                    job.nodeId,
                    panelState.panelId,
                    previsId!,
                  );
                  if (!latestBasis || !isDeepStrictEqual(basis, latestBasis)) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  if (freshPrevis.previsBlocking && !options.overwrite) {
                    commitOutcome = 'already.has_blocking';
                    return false;
                  }
                  applyPrevisBlocking(fresh, previsId!, {
                    blocking: generated.layout,
                    appliedDrafts: resolvedDrafts,
                    requestTraceId: generated.traceId ?? currentTraceId(),
                  });
                },
                { historyLabel: 'Updated shot blocking' },
              );

              if (commitOutcome === 'committed') {
                panelState.status = 'done';
              } else {
                panelState.status = 'skipped';
                panelState.reason = commitOutcome;
              }
            } catch (error) {
              panelState.status = 'failed';
              panelState.reason =
                error instanceof Error ? error.message : 'Could not suggest blocking.';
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

export function startPrevisBatchJob(options: {
  project: FilmProject;
  projectRoot: string;
  nodeId: string;
  panelIds?: string[];
  overwrite?: boolean;
  detailLevel?: PrevisDetailLevel;
  aspectRatio?: string;
  generateLayout: PrevisLayoutGenerator;
}): PrevisBatchJob {
  const board = options.project.nodes[options.nodeId];
  if (!board || board.stage !== 'storyboard') {
    throw Object.assign(new Error('Storyboard node not found.'), { statusCode: 404 });
  }

  const savedPanels = (board.storyboardPanels ?? []).filter(inCut);
  const requestedIds = options.panelIds?.length
    ? Array.from(new Set(options.panelIds)).filter(id => !board.storyboardPanels?.some(panel => panel.id === id && !inCut(panel)))
    : savedPanels.map((p) => p.id);

  const job: PrevisBatchJob = {
    id: `pbj_${nanoid(10)}`,
    projectId: options.project.id,
    nodeId: options.nodeId,
    status: 'queued',
    panels: requestedIds.map((panelId) => {
      const saved = savedPanels.find((p) => p.id === panelId);
      return {
        panelId,
        status: 'queued',
        ...(saved?.linkedPrevisId ? { previsId: saved.linkedPrevisId } : {}),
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
    overwrite: Boolean(options.overwrite),
    detailLevel: options.detailLevel,
    aspectRatio: options.aspectRatio,
    generateLayout: options.generateLayout,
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
