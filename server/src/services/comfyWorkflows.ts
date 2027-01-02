import { cameraViewpointSubject, effectivePlan } from '../domain/reframe.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { viewpointWords } from '../domain/storyboard.js';
import { shotRehearsalState } from './shotRehearsalState.js';
import { shotApprovalState } from './frameFreshness.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import { getAIProviders } from './aiProviders.js';
import { ATTR, currentTraceId, recordInput, recordPrompt, setAttrs, withSpan } from '../observability/trace.js';
import { requireProviderAccess } from './providerPreferences.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import { resolveNodeAssets, type InputAssetSnapshot } from '../domain/assets.js';
import { computeAssetSnapshots } from './assetStaleness.js';
import { effectiveShotAspectRatio } from '../domain/aspectRatio.js';
import { resolveCreativePlan, buildPlatformPromptsFromPlan, creativePlanFieldSources, type ShotType } from '../domain/creativePlan.js';
import { locateSections } from '../domain/promptProvenance.js';
import { rationalFrameRate } from '../domain/timebase.js';
import { takeCannot, takeRows, type TakePicture, type TakeRequest, type TakeRowKey } from '../domain/takeRequest.js';
import { selectedShotPerformance, shotGenerationBrief, type ShotGenerationBrief } from './shotGenerationBrief.js';
import { rehearsalCameraWords, rehearsalMotion, resolveGenerationAssets } from './rehearsalContext.js';
import { effectiveBrief } from '../domain/creativeBrief.js';
import { effectiveTreatment } from './directorSequence.js';
import { approvedKeyframes, generatedAgainst } from '../domain/shotBundleReadiness.js';
import { formatActionMarkPromptLine, sortActionMarks } from '../domain/generationTiming.js';
import { ComfyClient, ComfyRefusal } from './comfyClient.js';
import { atomicWrite, containedPath } from './fileSafety.js';
import { unsentShotInputs } from '../domain/takeInputs.js';
import { emitJobChange } from './jobEvents.js';
import { recordFailedAttemptSafely, recordGenerationSafely } from './generationLedger.js';
import type { FilmProject } from './projectService.js';

const node = z.object({ class_type: z.string().min(1), inputs: z.record(z.unknown()) }).passthrough();
const binding = z.object({ nodeId: z.string().min(1), input: z.string().min(1) }).strict();
const parameterBindings = [
  'prompt', 'negativePrompt', 'reference', 'endReference', 'motionReference', 'cleanMotionReference',
  'seed', 'width', 'height', 'frames', 'fps', 'durationSec',
] as const;

export const workflowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['image', 'video']),
  workflow: z.record(node),
  prompt: binding,
  negativePrompt: binding.optional(),
  reference: binding.optional(),
  endReference: binding.optional(),
  motionReference: binding.optional(),
  cleanMotionReference: binding.optional(),
  seed: binding.optional(),
  width: binding.optional(),
  height: binding.optional(),
  frames: binding.optional(),
  fps: binding.optional(),
  durationSec: binding.optional(),
  outputNodeId: z.string().min(1),
}).strict().superRefine((value, context) => {
  for (const field of parameterBindings) {
    const map = value[field];
    if (map && !Object.hasOwn(value.workflow[map.nodeId]?.inputs ?? {}, map.input)) {
      context.addIssue({ code: 'custom', path: [field], message: `Map "${field}" to an existing workflow input.` });
    }
  }
  if (!Object.hasOwn(value.workflow, value.outputNodeId)) {
    context.addIssue({ code: 'custom', path: ['outputNodeId'], message: 'Select an existing workflow output node.' });
  }
});

export type Workflow = z.infer<typeof workflowSchema> & { id: string };
export interface WorkflowCapabilities {
  supported: string[];
  unsupported: string[];
  appliedParameters: Record<string, number | string>;
  unsupportedReasons: string[];
}

export type MediaJobNote = { atSec: number; text: string };
export type MediaJobAsked = {
  note?: string;
  notes?: MediaJobNote[];
  leaveOut?: string;
  after?: string;
};

export type MediaJob = {
  id: string;
  nodeId: string;
  /** Trace of the request that started the job; the generated take links back to it. */
  traceId?: string;
  workflowId: string;
  prompt: string;
  negativePrompt?: string;
  reference?: string;
  endReference?: string;
  motionReference?: string;
  cleanMotionReference?: string;
  seed?: number;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed';
  startedAt: number;
  /** When its media arrived here. */
  finishedAt?: number;
  endpoint?: string;
  phase?: 'queued' | 'running' | 'unknown';
  promptId?: string;
  media?: string;
  error?: string;
  cancellationRequested?: boolean;
  generatedAgainst?: ReturnType<typeof generatedAgainst>;
  shotPlan?: string;
  assetSnapshots?: InputAssetSnapshot[];
  styleHash?: string;
  brief?: ShotGenerationBrief;
  referenceHash?: string;
  endReferenceHash?: string;
  motionReferenceHash?: string;
  cleanMotionReferenceHash?: string;
  rehearsal?: import('./projectService.js').RehearsalSnapshot;
  appliedParameters?: Record<string, number | string>;
  unsupportedSettings?: string[];
  /** What it was sent, in parts a person can read. */
  request?: TakeRequest;
  asked?: MediaJobAsked;
  /** The same for all takes asked with one press. */
  group?: string;
  /** Its take was saved once. A deleted take does not come back by itself. */
  saved?: boolean;
};

async function client(endpoint?: string) { return new ComfyClient(endpoint ?? (await getAIProviders()).comfyEndpoint); }
function directory(project: FilmProject) { return join(project.projectRoot, '.studio', 'comfy'); }
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
async function writeJson(file: string, value: unknown) {
  await atomicWrite(file, JSON.stringify(value));
}

export async function saveWorkflow(project: FilmProject, input: z.infer<typeof workflowSchema>) {
  const nodeTypes = await (await client()).inspect();
  for (const entry of Object.values(input.workflow)) {
    if (!Object.hasOwn(nodeTypes, entry.class_type)) throw new Error(`ComfyUI node is unavailable: ${entry.class_type}`);
  }
  const saved = { ...input, id: hash(input) };
  const folder = directory(project);
  await mkdir(folder, { recursive: true });
  const file = join(folder, 'workflow-' + saved.id + '.json');
  await writeJson(file, saved);
  return saved;
}

export async function listWorkflows(project: FilmProject) {
  const base = directory(project);
  let files: string[];
  try { files = await readdir(base); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(files.filter((file) => /^workflow-[a-f0-9]{64}\.json$/.test(file))
    .map((file) => readJson<Workflow>(join(base, file))));
}

const pending = new Map<string, Promise<MediaJob | undefined>>();
const fileFor = (project: FilmProject, id: string) =>
  join(directory(project), 'job-' + z.string().regex(/^[a-f0-9]{64}$/).parse(id) + '.json');

type MediaJobInput = {
  nodeId: string;
  workflowId: string;
  prompt?: string;
  reference?: string;
  seed?: number;
  fresh?: boolean;
  reviewId?: string;
  /** What this one video should do differently. It is part of the prompt and is not kept on the Shot. */
  note?: string;
  notes?: MediaJobNote[];
  leaveOut?: string;
  after?: string;
  group?: string;
};

const UNKNOWN_SUBMISSION = 'Submission status is unknown. Check the ComfyUI queue before starting another job.';

function normalizeTakeNotes(notes?: readonly MediaJobNote[]): MediaJobNote[] {
  if (!notes?.length) return [];
  return [...notes]
    .map((entry) => ({ atSec: entry.atSec, text: entry.text.trim() }))
    .filter((entry) => entry.text.length > 0)
    .sort((left, right) => left.atSec - right.atSec);
}

function mergeNegativePrompt(base: string, extra?: string): string {
  if (!extra?.trim()) return base;
  const parts = base.split(',').map((item) => item.trim()).filter(Boolean);
  const seen = new Set(parts.map((item) => item.toLowerCase()));
  for (const item of (extra ?? '').split(',').map((part) => part.trim()).filter(Boolean)) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      parts.push(item);
    }
  }
  return parts.join(', ');
}

export function resolveNodeCreativePlan(project: FilmProject, nodeId: string, promptOverride?: string, note?: string, notes?: readonly MediaJobNote[]) {
  return planWithParts(project, nodeId, promptOverride, note, notes)?.plan;
}

/** The plan, and the parts its concept was joined from. */
function planWithParts(project: FilmProject, nodeId: string, promptOverride?: string, note?: string, notes?: readonly MediaJobNote[]) {
  const target = project.nodes[nodeId];
  if (!target) return undefined;
  const scene = project.scenes.find((item) => item.id === target.sceneId);
  const direction = effectiveTreatment(project, target);
  const rehearsal = target.stage === 'shot' ? target.sourceRehearsal : undefined;
  const overrides = rehearsal ? {
    ...rehearsal.camera,
    lightingStyle: target.shotContextOverrides?.lightingStyle,
    haze: target.shotContextOverrides?.haze,
  } : target.shotContextOverrides ?? {};
  const assets = resolveGenerationAssets(project, target);
  const sceneContext = rehearsal?.context?.scene;
  const durationSec = rehearsal?.durationSec ?? target.plannedDurationSec ?? scene?.targetDurationSec ?? 4;
  const aspectRatio = effectiveShotAspectRatio(rehearsal?.aspectRatio ?? overrides.aspectRatio, project.aspectRatio);
  const brief = shotGenerationBrief(project, nodeId);
  const performance = selectedShotPerformance(brief);
  // Motion in words (screen direction, toward/away from camera): video models cannot use coordinates or metres.
  const movingStandIns = rehearsalMotion(rehearsal).map(({ name, words }) => `${name} moves ${words}`);
  const directionText = performance.map(beat => `${beat.kind}: ${beat.text}${beat.detail ? ` (${beat.detail})` : ''}`);
  const baseAction = target.stage === 'shot'
    ? (brief?.action || target.prompt || target.title)
    : (promptOverride?.trim() || target.prompt || target.title);
  const extraDirection = target.stage === 'shot' ? target.extraDirection?.trim() : undefined;
  const lines = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join('\n');
  const sortedNotes = normalizeTakeNotes(notes);
  const parts: Partial<Record<TakeRowKey, string>> = {
    action: baseAction,
    every: extraDirection,
    this: note?.trim(),
    notes: sortedNotes.length
      ? lines(
          'What was wrong in the take before, and what it should be:',
          ...sortedNotes.map((entry) => `At ${Number(entry.atSec.toFixed(2))} s: ${entry.text}`),
        )
      : undefined,
    scene: lines(
      brief?.scene?.objective && `Scene objective: ${brief.scene.objective}`,
      sceneContext?.environment?.location && `Setting: ${sceneContext.environment.location}`,
      sceneContext?.environment?.timeAndWeather && `Time and weather: ${sceneContext.environment.timeAndWeather}`,
      sceneContext?.environment?.practicals && `Practical lights in the set: ${sceneContext.environment.practicals}`,
    ),
    moves: lines(movingStandIns.length > 0 && `Movement across the shot: ${movingStandIns.join('; ')}.`),
    heard: lines(
      directionText.length > 0 && `Performance, in order: ${directionText.join(' / ')}`,
      ...sortActionMarks(rehearsal?.actionMarks ?? []).map(formatActionMarkPromptLine),
    ),
  };
  const shotConcept = lines(...Object.values(parts));
  const foundPlan = target.stage === 'shot' ? resolvePlan(project, target.id) : undefined;
  const effective = foundPlan ? effectivePlan(foundPlan.plan, overrides) : undefined;
  const viewpoint = effective
    ? viewpointWords(effective, cameraViewpointSubject(project.assets, effective, rehearsal?.blocking))
    : overrides.seenFrom && overrides.seenFrom !== 'straight'
      ? viewpointWords({ seenFrom: overrides.seenFrom })
      : undefined;
  return { parts, plan: resolveCreativePlan({
    shotConcept,
    targetPlatform: 'comfyui',
    aspectRatio,
    durationSec,
    fps: rehearsal?.fps ?? project.fps,
    shotType: (overrides.shotType as ShotType | undefined) ?? 'medium_shot',
    viewpoint,
    lensFocalLength: overrides.lensFocalLength,
    cameraBody: overrides.cameraBody,
    aperture: overrides.aperture,
    shutterAngle: overrides.shutterAngle,
    ...(rehearsal ? rehearsalCameraWords(rehearsal) : { cameraElevation: overrides.elevation }),
    cameraMovement: overrides.cameraMovement,
    motionSpeed: overrides.motionSpeed,
    lightingStyle: overrides.lightingStyle,
    haze: overrides.haze,
    continuityContext: [
      overrides.continuityNotes,
      rehearsal?.context?.panel.travel && `Panel travel: ${rehearsal.context.panel.travel}`,
      rehearsal?.context?.panel.lookTarget && `Look target: ${rehearsal.context.panel.lookTarget}`,
      rehearsal?.context?.panel.look && `Panel look: ${rehearsal.context.panel.look}`,
      sceneContext?.continuity?.enteringState && `Entering: ${sceneContext.continuity.enteringState}`,
      sceneContext?.continuity?.exitingState && `Exiting: ${sceneContext.continuity.exitingState}`,
    ].filter(Boolean).join(' / ') || undefined,
    continuitySnapshot: target.continuitySnapshot ?? project.continuityLedger?.entries?.[target.id],
    assets,
    direction,
    styleTokens: project.styleTokens,
    styleGuideMd: project.styleMarkdown,
    brief: effectiveBrief(project, target),
  }) };
}

export function mediaGenerationPlan(project: FilmProject, nodeId: string) {
  const target = project.nodes[nodeId];
  if (!target) return undefined;
  const plan = resolveNodeCreativePlan(project, nodeId);
  if (!plan) return undefined;
  return JSON.stringify({
    brief: plan.shotConcept,
    styleHash: computeStyleHash(project.styleTokens),
    duration: plan.durationSec.value,
    fps: plan.fps.value,
    aspectRatio: plan.aspectRatio.value,
    camera: target.shotContextOverrides,
    rehearsalId: target.sourceRehearsal?.id,
    generatedAgainst: generatedAgainst(target),
    performance: selectedShotPerformance(shotGenerationBrief(project, nodeId)),
    direction: plan.treatment,
    continuity: plan.continuityContext,
    assets: plan.assets.map((a) => ({
      id: a.id,
      description: a.coreDescription,
      variant: a.variantDescription,
      media: a.mediaUrl,
    })),
  });
}

export function describeWorkflowCapabilities(
  workflow: Workflow,
  project: FilmProject,
  nodeId: string,
  resolvedPlan = resolveNodeCreativePlan(project, nodeId),
): WorkflowCapabilities {
  const supported: string[] = ['prompt'];
  const unsupported: string[] = [];
  const unsupportedReasons: string[] = [];
  const appliedParameters: Record<string, number | string> = {};

  const width = resolvedPlan?.dimensions.width ?? 1080;
  const height = resolvedPlan?.dimensions.height ?? 1920;
  const fps = resolvedPlan?.fps.value ?? project.fps ?? 30;
  const durationSec = resolvedPlan?.durationSec.value ?? 4;
  const frames = Math.max(1, Math.round(durationSec * rationalFrameRate(fps).exactFps));

  if (workflow.negativePrompt) supported.push('negativePrompt');
  else {
    unsupported.push('negativePrompt');
    unsupportedReasons.push('Negative prompt is not bound; negative guards are not injected into a workflow node.');
  }
  if (workflow.reference) supported.push('reference');
  if (workflow.seed) supported.push('seed');

  if (workflow.width) {
    supported.push('width');
    appliedParameters.width = width;
  } else {
    unsupported.push('width');
    unsupportedReasons.push(`Width (${width}px) is not bound to this workflow.`);
  }
  if (workflow.height) {
    supported.push('height');
    appliedParameters.height = height;
  } else {
    unsupported.push('height');
    unsupportedReasons.push(`Height (${height}px) is not bound to this workflow.`);
  }
  if (workflow.kind === 'video') {
    if (workflow.frames) {
      supported.push('frames');
      appliedParameters.frames = frames;
    } else {
      unsupported.push('frames');
      unsupportedReasons.push(`Frame count (${frames} frames) is not bound; workflow uses its static node default.`);
    }
    if (workflow.fps) {
      supported.push('fps');
      appliedParameters.fps = fps;
    } else {
      unsupported.push('fps');
      unsupportedReasons.push(`FPS (${fps}) is not bound; workflow uses its static node default.`);
    }
    if (workflow.durationSec) {
      supported.push('durationSec');
      appliedParameters.durationSec = durationSec;
    } else {
      unsupported.push('durationSec');
    }
    if (workflow.endReference) supported.push('endReference');
    else unsupported.push('endReference');
    if (workflow.motionReference) supported.push('motionReference');
    else unsupported.push('motionReference');
    if (workflow.cleanMotionReference) supported.push('cleanMotionReference');
    else unsupported.push('cleanMotionReference');
    const shot = project.nodes[nodeId];
    if (shot) unsupportedReasons.push(...unsentShotInputs(workflow, shot));
  }

  return { supported, unsupported, appliedParameters, unsupportedReasons };
}

async function readBoundInputFile(
  projectRoot: string,
  relativePath: string,
  options: {
    extensions: readonly string[];
    maxBytes: number;
    typeError: string;
    sizeError: string;
    missingError?: string;
  },
) {
  const resolvedPath = await realpath(containedPath(projectRoot, relativePath)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && options.missingError) {
      throw Object.assign(new Error(options.missingError), { statusCode: 409 });
    }
    throw error;
  });
  containedPath(await realpath(projectRoot), resolvedPath);
  if (!options.extensions.includes(extname(resolvedPath).toLowerCase())) {
    throw new Error(options.typeError);
  }
  const info = await stat(resolvedPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && options.missingError) {
      throw Object.assign(new Error(options.missingError), { statusCode: 409 });
    }
    throw error;
  });
  if (info.size > options.maxBytes) throw new Error(options.sizeError);
  const bytes = await readFile(resolvedPath);
  const fileHash = createHash('sha256').update(bytes).digest('hex');
  return { path: resolvedPath, bytes, hash: fileHash };
}

async function prepareMediaJob(project: FilmProject, input: MediaJobInput) {
  const workflow = (await listWorkflows(project)).find((item) => item?.id === input.workflowId);
  const target = project.nodes[input.nodeId];
  if (!workflow || !target || (workflow.kind === 'video' && target.stage !== 'shot')) {
    throw new Error('Select a compatible workflow for this node.');
  }
  if (workflow.kind === 'video') {
    // The Shot's camera comes from its approved rehearsal: a stale or newer rehearsal must be settled first.
    const rehearsal = shotRehearsalState(project, target).kind;
    if (rehearsal === 'outdated') throw Object.assign(new Error('The scene changed since this shot was rehearsed. Approve it again in the Previs.'), { statusCode: 409 });
    if (rehearsal === 'update_available') throw Object.assign(new Error('A newer rehearsal is approved. Update the Shot from it first.'), { statusCode: 409 });
    if (shotApprovalState(project, target).status !== 'approved') {
      throw Object.assign(new Error('Approve current keyframes before generating video.'), { statusCode: 409 });
    }
  }
  if (input.after !== undefined) {
    const afterTake = project.nodes[input.after];
    if (!afterTake || afterTake.stage !== 'footage' || (afterTake.shotId !== input.nodeId && afterTake.parentId !== input.nodeId)) {
      throw Object.assign(new Error('Choose a take of this shot.'), { statusCode: 422 });
    }
  }
  await requireProviderAccess('workflow:' + workflow.id, workflow.kind === 'image' ? 'Image' : 'Video');
  const panelReference = target.stage === 'shot' ? approvedKeyframes(target)?.start.mediaUrl : undefined;
  const inheritedReference = typeof panelReference === 'string' && panelReference.startsWith('assets/') ? panelReference : undefined;
  const reference = workflow.reference ? input.reference || inheritedReference : undefined;
  if (workflow.reference && !reference) throw new Error('Select a project reference image.');

  const { plan, parts } = planWithParts(project, input.nodeId, target.stage === 'shot' ? undefined : input.prompt, input.note, input.notes)!;
  const { active, sections: planSections } = buildPlatformPromptsFromPlan(plan, plan.shotConcept);
  const prompt = active.prompt;
  const promptSections = locateSections(prompt, planSections);
  const planFieldSources = creativePlanFieldSources(plan);
  const negativePrompt = mergeNegativePrompt(active.negativePrompt ?? plan.combinedNegativeGuards.join(', '), input.leaveOut);
  const capabilities = describeWorkflowCapabilities(workflow, project, input.nodeId, plan);

  const referenceFile = reference
    ? await readBoundInputFile(project.projectRoot, reference, {
        extensions: ['.png', '.jpg', '.jpeg', '.webp'],
        maxBytes: 32 * 1024 * 1024,
        typeError: 'Choose a PNG, JPEG, or WebP reference image.',
        sizeError: 'Reference image exceeds 32 MB.',
      })
    : undefined;

  let endReference: string | undefined;
  let endReferenceFile: Awaited<ReturnType<typeof readBoundInputFile>> | undefined;
  let motionReference: string | undefined;
  let motionReferenceFile: Awaited<ReturnType<typeof readBoundInputFile>> | undefined;
  let cleanMotionReference: string | undefined;
  let cleanMotionReferenceFile: Awaited<ReturnType<typeof readBoundInputFile>> | undefined;

  if (workflow.kind === 'video') {
    if (workflow.endReference) {
      endReference = approvedKeyframes(target)?.end?.mediaUrl;
      if (!endReference) {
        throw Object.assign(new Error('Approve an end keyframe first, or use a workflow without an end frame.'), { statusCode: 409 });
      }
      endReferenceFile = await readBoundInputFile(project.projectRoot, endReference, {
        extensions: ['.png', '.jpg', '.jpeg', '.webp'],
        maxBytes: 32 * 1024 * 1024,
        typeError: 'Choose a PNG, JPEG, or WebP end frame image.',
        sizeError: 'End frame image exceeds 32 MB.',
        missingError: 'Approve an end keyframe first, or use a workflow without an end frame.',
      });
    }
    if (workflow.motionReference) {
      motionReference = target.sourceRehearsal?.clips?.standInsUrl;
      if (!motionReference) {
        throw Object.assign(new Error("Capture this shot's move clip in Previs first."), { statusCode: 409 });
      }
      motionReferenceFile = await readBoundInputFile(project.projectRoot, motionReference, {
        extensions: ['.mp4'],
        maxBytes: 64 * 1024 * 1024,
        typeError: 'Choose an MP4 move clip.',
        sizeError: 'Move clip exceeds 64 MB.',
        missingError: "Capture this shot's move clip in Previs first.",
      });
    }
    if (workflow.cleanMotionReference) {
      cleanMotionReference = target.sourceRehearsal?.clips?.cleanUrl;
      if (!cleanMotionReference) {
        throw Object.assign(new Error("Capture this shot's move clip in Previs first."), { statusCode: 409 });
      }
      cleanMotionReferenceFile = await readBoundInputFile(project.projectRoot, cleanMotionReference, {
        extensions: ['.mp4'],
        maxBytes: 64 * 1024 * 1024,
        typeError: 'Choose an MP4 move clip.',
        sizeError: 'Move clip exceeds 64 MB.',
        missingError: "Capture this shot's move clip in Previs first.",
      });
    }
  }

  const seed = input.seed ?? 0;
  // A seed somebody typed is used, for another take too.
  const newSeed = input.fresh && workflow.seed && input.seed === undefined ? Math.floor(Math.random() * 2 ** 32) : seed;
  const { comfyEndpoint } = await getAIProviders();
  const shotPlan = mediaGenerationPlan(project, input.nodeId);
  const styleHash = computeStyleHash(project.styleTokens);
  const intent = [
    input.nodeId,
    workflow.id,
    comfyEndpoint,
    prompt,
    negativePrompt,
    capabilities.appliedParameters,
    referenceFile?.hash,
    endReferenceFile?.hash,
    motionReferenceFile?.hash,
    cleanMotionReferenceFile?.hash,
    shotPlan,
    styleHash,
  ];
  const reviewId = hash([...intent, workflow.seed ? seed : undefined]);
  if (input.reviewId && reviewId !== input.reviewId) {
    throw Object.assign(new Error('Generation inputs changed. Review the Shot again.'), { statusCode: 409 });
  }
  const id = input.fresh ? hash([reviewId, newSeed, randomUUID()]) : reviewId;
  const sectionText = (test: (key: string) => boolean, between = ', ') => planSections.filter(({ key }) => test(key)).map(({ text }) => text).join(between);
  const pictures = ([
    ['frame', reference === inheritedReference ? reference : undefined],
    ['other', reference === inheritedReference ? undefined : reference],
    ['end', endReference],
    ['move', motionReference],
    ['move_clean', cleanMotionReference],
  ] as const).flatMap(([role, path]): TakePicture[] => path ? [{ role, path }] : []);
  const request: TakeRequest = {
    model: workflow.name,
    seed: workflow.seed ? newSeed : undefined,
    pictures,
    cannot: takeCannot({ unsupported: capabilities.unsupported, negative: negativePrompt, notes: workflow.kind === 'video' ? unsentShotInputs(workflow, target) : [] }),
    rows: takeRows({
      ...parts,
      people: sectionText((key) => key.startsWith('asset.'), '; '),
      camera: sectionText((key) => ['shotType', 'cameraMovement', 'opticsAndLighting'].includes(key)),
      look: sectionText((key) => key.startsWith('treatment.')),
      continuity: sectionText((key) => key === 'continuity'),
      negative: workflow.negativePrompt ? negativePrompt : undefined,
      length: workflow.durationSec || workflow.frames ? `${Number(plan.durationSec.value.toFixed(2))} s` : undefined,
    }),
  };
  const sortedNotes = normalizeTakeNotes(input.notes);
  const trimmedNote = input.note?.trim() || undefined;
  const trimmedLeaveOut = input.leaveOut?.trim() || undefined;
  const askedObj: MediaJobAsked = {
    ...(trimmedNote ? { note: trimmedNote } : {}),
    ...(sortedNotes.length ? { notes: sortedNotes } : {}),
    ...(trimmedLeaveOut ? { leaveOut: trimmedLeaveOut } : {}),
    ...(input.after ? { after: input.after } : {}),
  };
  const asked = Object.keys(askedObj).length ? askedObj : undefined;
  const group = input.group?.trim() || undefined;
  return {
    id,
    workflow,
    prompt,
    negativePrompt,
    capabilities,
    referenceBytes: referenceFile?.bytes,
    referencePath: referenceFile?.path,
    referenceHash: referenceFile?.hash,
    reference,
    endReferenceBytes: endReferenceFile?.bytes,
    endReferencePath: endReferenceFile?.path,
    endReferenceHash: endReferenceFile?.hash,
    endReference,
    motionReferenceBytes: motionReferenceFile?.bytes,
    motionReferencePath: motionReferenceFile?.path,
    motionReferenceHash: motionReferenceFile?.hash,
    motionReference,
    cleanMotionReferenceBytes: cleanMotionReferenceFile?.bytes,
    cleanMotionReferencePath: cleanMotionReferenceFile?.path,
    cleanMotionReferenceHash: cleanMotionReferenceFile?.hash,
    cleanMotionReference,
    newSeed,
    comfyEndpoint,
    shotPlan,
    styleHash,
    promptSections,
    planFieldSources,
    request,
    asked,
    group,
  };
}

export async function inspectMediaJob(project: FilmProject, input: MediaJobInput) {
  const { id, workflow, prompt, negativePrompt, capabilities, reference, request } = await prepareMediaJob(project, { ...input, fresh: false, reviewId: undefined });
  const job = await readJson<MediaJob>(fileFor(project, id));
  const cached = job?.status === 'complete' && job.media &&
    await stat(containedPath(project.projectRoot, job.media)).then(file => file.isFile(), () => false);
  return {
    reviewId: id,
    workflowName: workflow.name,
    prompt,
    negativePrompt,
    reference,
    seed: workflow.seed ? input.seed ?? 0 : undefined,
    appliedParameters: capabilities.appliedParameters,
    supportedBindings: capabilities.supported,
    unsupportedSettings: capabilities.unsupportedReasons,
    request: { ...request, seed: workflow.seed ? input.seed : undefined },
    cachedJob: cached ? job : undefined,
  };
}

export async function startMediaJob(project: FilmProject, input: MediaJobInput) {
  const {
    id, workflow, prompt, negativePrompt, capabilities,
    referenceBytes, referencePath, referenceHash, reference,
    endReferenceBytes, endReferencePath, endReferenceHash, endReference,
    motionReferenceBytes, motionReferencePath, motionReferenceHash, motionReference,
    cleanMotionReferenceBytes, cleanMotionReferencePath, cleanMotionReferenceHash, cleanMotionReference,
    newSeed, comfyEndpoint, shotPlan, styleHash, request, asked, group,
  } =
    await withSpan('prompt.assemble media-job', 'prompt', { [ATTR.nodeId]: input.nodeId, 'studio.workflow.id': input.workflowId }, async span => {
      const prepared = await prepareMediaJob(project, input);
      recordInput({ input, shotPlan: prepared.shotPlan, workflowId: prepared.workflow.id }, span);
      recordPrompt({ prompt: prepared.prompt, negative: prepared.negativePrompt, sections: prepared.promptSections, references: prepared.reference ? [prepared.reference] : [] }, span);
      setAttrs({ [ATTR.contextSources]: prepared.planFieldSources }, span);
      return prepared;
    });
  const path = fileFor(project, id);
  const existingPending = pending.get(path);
  if (existingPending) {
    const result = await existingPending;
    if (result) return result;
  }
  const run = (async (): Promise<MediaJob> => {
    const existing = await readJson<MediaJob>(path);
    if (existing && existing.status !== 'failed') {
      if (existing.status !== 'complete' || (existing.media &&
        await stat(containedPath(project.projectRoot, existing.media)).then((file) => file.isFile(), () => false))) {
        return existing;
      }
    }
    const job: MediaJob = {
      id,
      nodeId: input.nodeId,
      workflowId: workflow.id,
      prompt,
      negativePrompt: workflow.negativePrompt ? negativePrompt : undefined,
      reference,
      endReference,
      motionReference,
      cleanMotionReference,
      seed: workflow.seed ? newSeed : undefined,
      status: 'preparing',
      startedAt: Date.now(),
      traceId: currentTraceId(),
      endpoint: comfyEndpoint,
      shotPlan,
      styleHash,
      referenceHash,
      endReferenceHash,
      motionReferenceHash,
      cleanMotionReferenceHash,
      assetSnapshots: computeAssetSnapshots(resolveNodeAssets(project, input.nodeId), styleHash),
      brief: shotGenerationBrief(project, input.nodeId),
      generatedAgainst: generatedAgainst(project.nodes[input.nodeId]),
      rehearsal: structuredClone(project.nodes[input.nodeId]?.sourceRehearsal),
      appliedParameters: capabilities.appliedParameters,
      unsupportedSettings: capabilities.unsupportedReasons,
      request,
      ...(asked ? { asked } : {}),
      ...(group ? { group } : {}),
    };
    await writeJson(path, job);
    emitJobChange(project.id);
    const comfy = await client(job.endpoint);
    const graph = structuredClone(workflow.workflow);
    const set = (map: z.infer<typeof binding>, value: unknown) => { graph[map.nodeId].inputs[map.input] = value; };
    try {
      set(workflow.prompt, prompt);
      if (workflow.negativePrompt) set(workflow.negativePrompt, negativePrompt);
      if (workflow.seed) set(workflow.seed, newSeed);
      if (workflow.width && capabilities.appliedParameters.width !== undefined) {
        set(workflow.width, capabilities.appliedParameters.width);
      }
      if (workflow.height && capabilities.appliedParameters.height !== undefined) {
        set(workflow.height, capabilities.appliedParameters.height);
      }
      if (workflow.frames && capabilities.appliedParameters.frames !== undefined) {
        set(workflow.frames, capabilities.appliedParameters.frames);
      }
      if (workflow.fps && capabilities.appliedParameters.fps !== undefined) {
        set(workflow.fps, capabilities.appliedParameters.fps);
      }
      if (workflow.durationSec && capabilities.appliedParameters.durationSec !== undefined) {
        set(workflow.durationSec, capabilities.appliedParameters.durationSec);
      }
      if (workflow.reference && referenceBytes && referencePath) {
        const filename = await comfy.uploadInput(new Blob([new Uint8Array(referenceBytes)]), id + extname(referencePath));
        set(workflow.reference, filename);
      }
      if (workflow.endReference && endReferenceBytes && endReferencePath) {
        const filename = await comfy.uploadInput(new Blob([new Uint8Array(endReferenceBytes)]), `${id}-end${extname(endReferencePath)}`);
        set(workflow.endReference, filename);
      }
      if (workflow.motionReference && motionReferenceBytes && motionReferencePath) {
        const filename = await comfy.uploadInput(new Blob([new Uint8Array(motionReferenceBytes)]), `${id}-motion${extname(motionReferencePath)}`);
        set(workflow.motionReference, filename);
      }
      if (workflow.cleanMotionReference && cleanMotionReferenceBytes && cleanMotionReferencePath) {
        const filename = await comfy.uploadInput(new Blob([new Uint8Array(cleanMotionReferenceBytes)]), `${id}-clean-motion${extname(cleanMotionReferencePath)}`);
        set(workflow.cleanMotionReference, filename);
      }
      job.status = 'submitting';
      await writeJson(path, job);
      job.promptId = await comfy.submit(graph, randomUUID());
      job.status = 'waiting';
    } catch (error) {
      // A request that was turned down is not in the queue. Any other failure may have come after it got there.
      if (job.status !== 'submitting' || (error instanceof ComfyRefusal && error.status < 500)) job.status = 'failed';
      job.error = job.status === 'submitting'
        ? UNKNOWN_SUBMISSION
        : error instanceof Error ? error.message : 'Could not prepare the request.';
    }
    await writeJson(path, job);
    if (job.status === 'failed' && job.error) {
      await recordFailedAttemptSafely(project.projectRoot, {
        attemptId: job.id,
        kind: workflow.kind === 'image' ? 'image' : 'shotVideo',
        nodeId: job.nodeId,
        traceId: job.traceId,
        provider: 'comfyui',
        error: job.error,
        target: job.nodeId,
      });
    }
    emitJobChange(project.id);
    return job;
  })();
  pending.set(path, run);
  try { return await run; }
  finally { pending.delete(path); }
}

export async function listMediaJobs(project: FilmProject) {
  const root = directory(project);
  const files = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const jobs = await Promise.all(files.filter((file) => /^job-[a-f0-9]{64}\.json$/.test(file))
    .map((file) => readJson<MediaJob>(join(root, file))));
  return jobs.filter((job): job is MediaJob => !!job)
    .sort((left, right) => right.startedAt - left.startedAt);
}

export async function markMediaJobSaved(project: FilmProject, id: string) {
  const path = fileFor(project, id);
  const job = await readJson<MediaJob>(path);
  if (job && !job.saved) await writeJson(path, { ...job, saved: true });
}

export async function latestMediaJob(project: FilmProject, nodeId: string) {
  return (await listMediaJobs(project)).find(job => job.nodeId === nodeId);
}

export async function requestJobCancellation(project: FilmProject, id: string, requiredStage?: 'shot') {
  const path = fileFor(project, id);
  while (pending.has(path)) await pending.get(path);
  const write = (async () => {
    const job = await readJson<MediaJob>(path);
    if (requiredStage && (!job || project.nodes[job.nodeId]?.stage !== requiredStage)) return undefined;
    if (!job || job.status !== 'waiting') return job;
    job.cancellationRequested = true;
    await writeJson(path, job);
    emitJobChange(project.id);
    return job;
  })();
  pending.set(path, write);
  try { return await write; }
  finally { pending.delete(path); }
}

export interface RunComfyImageWorkflowInput {
  projectRoot: string;
  workflow: Workflow;
  prompt: string;
  negativePrompt?: string;
  referencePath?: string;
  seed?: number;
  aspectRatio?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface RunComfyImageWorkflowResult {
  bytes: Buffer;
  mimeType: string;
  seed?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Long-edge-normalized dimensions for workflows that bind width/height. */
export function imageDimensionsForAspect(
  aspectRatio: string | undefined,
  longEdge = 1024,
): { width: number; height: number } | undefined {
  if (!aspectRatio) return undefined;
  const match = aspectRatio.trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const ratioWidth = Number(match[1]);
  const ratioHeight = Number(match[2]);
  if (!ratioWidth || !ratioHeight) return undefined;
  const round = (value: number) => Math.max(256, Math.round(value / 64) * 64);
  return ratioWidth >= ratioHeight
    ? { width: longEdge, height: round((longEdge * ratioHeight) / ratioWidth) }
    : { width: round((longEdge * ratioWidth) / ratioHeight), height: longEdge };
}

/**
 * Run a project image workflow without a graph node. Used by the generic image
 * provider route (Asset Studio) where only the project + workflow are known.
 */
export async function runComfyImageWorkflow(
  input: RunComfyImageWorkflowInput,
): Promise<RunComfyImageWorkflowResult> {
  if (input.workflow.kind !== 'image') {
    throw new Error('Select an image workflow for image generation.');
  }
  await requireProviderAccess('workflow:' + input.workflow.id, 'Image');
  const { comfyEndpoint } = await getAIProviders();
  const comfy = new ComfyClient(comfyEndpoint);
  const graph = structuredClone(input.workflow.workflow);
  const set = (map: z.infer<typeof binding>, value: unknown) => {
    graph[map.nodeId].inputs[map.input] = value;
  };

  set(input.workflow.prompt, input.prompt);
  if (input.workflow.negativePrompt) {
    set(input.workflow.negativePrompt, input.negativePrompt ?? '');
  }
  if (input.workflow.seed && typeof input.seed === 'number') {
    set(input.workflow.seed, input.seed);
  }
  const dimensions = imageDimensionsForAspect(input.aspectRatio);
  if (dimensions) {
    if (input.workflow.width) set(input.workflow.width, dimensions.width);
    if (input.workflow.height) set(input.workflow.height, dimensions.height);
  }

  if (input.workflow.reference) {
    if (!input.referencePath) {
      throw new Error('This ComfyUI workflow needs a reference image.');
    }
    const absolute = await realpath(containedPath(input.projectRoot, input.referencePath));
    containedPath(await realpath(input.projectRoot), absolute);
    const extension = extname(absolute).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extension)) {
      throw new Error('Choose a PNG, JPEG, or WebP reference image.');
    }
    const bytes = await readFile(absolute);
    if (bytes.byteLength > 32 * 1024 * 1024) throw new Error('Reference image exceeds 32 MB.');
    const uploaded = await comfy.uploadInput(
      new Blob([new Uint8Array(bytes)]),
      `${randomUUID()}${extension}`,
      input.signal,
    );
    set(input.workflow.reference, uploaded);
  }

  const promptId = await comfy.submit(graph, randomUUID(), input.signal);
  const deadline = Date.now() + (input.timeoutMs ?? 10 * 60_000);
  for (;;) {
    if (input.signal?.aborted) throw new Error('ComfyUI generation was cancelled.');
    const result = await comfy.history(promptId, input.signal);
    if (result) {
      if (result.status.status_str === 'error') {
        throw new Error('ComfyUI could not complete this workflow.');
      }
      if (result.status.completed) {
        const outputs = result.outputs[input.workflow.outputNodeId] ?? {};
        const candidates = Object.values(outputs).flatMap((value) => Array.isArray(value) ? value : []);
        const output = candidates.find((candidate) =>
          candidate?.type === 'output' &&
          typeof candidate.filename === 'string' &&
          ['.png', '.webp', '.jpg', '.jpeg'].includes(extname(candidate.filename).toLowerCase()),
        );
        if (!output) throw new Error('The mapped output node did not produce a supported image.');
        const response = await comfy.view(output, input.signal);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.byteLength) throw new Error('ComfyUI returned an empty image.');
        if (buffer.byteLength > 256 * 1024 * 1024) throw new Error('Generated image exceeds 256 MB.');
        const extension = extname(output.filename).toLowerCase();
        const mimeType = extension === '.jpg' || extension === '.jpeg'
          ? 'image/jpeg'
          : extension === '.webp' ? 'image/webp' : 'image/png';
        return { bytes: buffer, mimeType, seed: input.seed };
      }
    }
    if (Date.now() >= deadline) throw new Error('ComfyUI did not finish within the generation window.');
    await sleep(1000);
  }
}

export async function getMediaJob(project: FilmProject, id: string) {
  const path = fileFor(project, id);
  const current = pending.get(path);
  if (current) {
    const job = await current;
    if (!job) throw Object.assign(new Error('Generation job not found.'), { statusCode: 404 });
    return job;
  }
  const poll = (async () => {
    const job = await readJson<MediaJob>(path);
    if (job?.status === 'preparing') {
      job.status = 'failed';
      job.error = 'The service restarted before this job was submitted. Generate again to retry.';
      await writeJson(path, job);
    }
    // Nobody is sending it any more, and whether it got there is not known.
    if (job?.status === 'submitting' && !job.error) {
      job.error = UNKNOWN_SUBMISSION;
      await writeJson(path, job);
    }
    if (!job?.promptId || job.status !== 'waiting') return job;
    const workflow = (await listWorkflows(project)).find((item) => item?.id === job.workflowId);
    if (!workflow) return job;
    const comfy = await client(job.endpoint);
    const result = await comfy.history(job.promptId);
    if (!result) {
      job.phase = await comfy.queuePosition(job.promptId);
      return job;
    }
    if (result.status.status_str === 'error') {
      job.status = 'failed';
      job.error = 'ComfyUI could not complete this workflow.';
    } else if (result.status.completed) {
      const outputs = result.outputs[workflow.outputNodeId] ?? {};
      const candidates = Object.values(outputs).flatMap((value) => Array.isArray(value) ? value : []);
      const extensions = workflow.kind === 'image' ? ['.png', '.webp', '.jpg', '.jpeg'] : ['.mp4', '.webm', '.mov'];
      const output = candidates.find((candidate) => candidate?.type === 'output' &&
        typeof candidate.filename === 'string' && extensions.includes(extname(candidate.filename).toLowerCase()));
      if (!output) {
        job.status = 'failed';
        job.error = 'The mapped output node did not produce a supported file.';
      } else {
        const response = await comfy.view(output);
        if (!response.body) throw new Error('ComfyUI returned an empty download.');
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          size += chunk.byteLength;
          if (size > 256 * 1024 * 1024) throw new Error('Generated file exceeds 256 MB.');
          chunks.push(chunk);
        }
        if (!size) throw new Error('ComfyUI returned an empty download.');
        const bytes = Buffer.concat(chunks);
        const relative = 'assets/generated/' + id + extname(basename(output.filename)).toLowerCase();
        const destination = containedPath(project.projectRoot, relative);
        await mkdir(join(project.projectRoot, 'assets', 'generated'), { recursive: true });
        containedPath(await realpath(project.projectRoot), await realpath(join(project.projectRoot, 'assets', 'generated')));
        const staging = destination + '.' + randomUUID();
        await writeFile(staging, bytes, { flag: 'wx' });
        await rename(staging, destination);
        await recordGenerationSafely(project.projectRoot, {
          path: relative,
          kind: workflow.kind === 'image' ? 'image' : 'shotVideo',
          nodeId: job.nodeId,
          ref: { takeId: 'node_comfy_' + job.id },
          traceId: job.traceId,
          provider: 'comfyui',
        });
        job.media = relative;
        job.status = 'complete';
        job.finishedAt = Date.now();
      }
    }
    await writeJson(path, job);
    if (job.status === 'failed' && job.error) {
      await recordFailedAttemptSafely(project.projectRoot, {
        attemptId: job.id,
        kind: 'shotVideo',
        nodeId: job.nodeId,
        traceId: job.traceId,
        provider: 'comfyui',
        error: job.error,
        target: job.nodeId,
      });
    }
    emitJobChange(project.id);
    return job;
  })();
  const entry = poll.then((job) => {
    if (!job) throw Object.assign(new Error('Generation job not found.'), { statusCode: 404 });
    return job;
  });
  pending.set(path, entry);
  try { return await entry; }
  finally { pending.delete(path); }
}
