import { stableStringify } from '../domain/shotBundle.js';
import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { nameConflict } from '../domain/assetMentions.js';
import { assetReferenceUses } from '../domain/assetReferences.js';
import type { ScreenplayScene } from '../domain/screenplay.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { diffProject, isRecord, readPath, revertChanges, SNAPSHOTS, type ChangePath, type ProjectChange, type ValueChange } from './projectChanges.js';
import { camerasHere, countingCamera, madeSignature, removeCamera, shotLocation } from '../domain/shotCameras.js';
import { bindShot } from './shotCreation.js';
import { captureShotTreatment, markTreatmentChanges } from './directorSequence.js';
import { markShotTakes, markStoryReaders, ProjectService, propagateBriefChange, propagateIdeaStaleness, type FilmProject, type SaveOptions, type ShotCamera } from './projectService.js';
import { validateProject } from './projectValidation.js';
import { scriptSceneContentSignature } from './scriptSceneSync.js';

export type UndoDirection = 'undo' | 'redo';
/** What a step changed on purpose, where the project otherwise writes it by itself: the cut and the chosen variants, names, node places. */
export type StepOwns = 'cut' | 'title' | 'layout';
export interface StepInfo {
  label: string;
  detail?: string;
  /** The Script the step wrote in. */
  scriptId?: string;
  /** The cut the step edited or picked for. */
  cutId?: string;
  owns?: readonly StepOwns[];
  /** The Shots it made stay when something was made for them since. Everything else is still undone. */
  keepsShots?: boolean;
  /** The camera that was on screen when the step asked for another one. The job puts the new one in use only later. */
  cameraBefore?: { previsId: string; planId: string; cameraId: string };
}
interface UndoStep extends StepInfo {
  id: string;
  /** Set by the client when one action takes several saves. */
  stepId?: string;
  /** The one text the step typed in, while more typing may join it. */
  typing?: string;
  startedAt: number;
  at: number;
  bytes: number;
  commits: ProjectChange[][];
  /** The clips it was the first to edit, as it left them. */
  firstEdits?: Record<string, string>;
}
interface Stack { undo: UndoStep[]; redo: UndoStep[]; usedAt: number }

export const UNDO_STEPS = 200;
const UNDO_BYTES = 20 * 1024 * 1024;
const UNDO_STACKS = 50;
/** Typing in one text is one step until it stops this long, or has gone on for `TYPING_SPAN_MS`. */
export const TYPING_GAP_MS = 5_000;
export const TYPING_SPAN_MS = 60_000;

const stacks = new Map<string, Stack>();
const keyOf = (projectId: string, sessionId: string) => `${projectId}\n${sessionId}`;

function stackFor(projectId: string, sessionId: string): Stack {
  const key = keyOf(projectId, sessionId);
  let stack = stacks.get(key);
  if (!stack) {
    stack = { undo: [], redo: [], usedAt: 0 };
    stacks.set(key, stack);
    if (stacks.size > UNDO_STACKS) {
      const oldest = [...stacks].filter(([other]) => other !== key).sort(([, a], [, b]) => a.usedAt - b.usedAt)[0];
      stacks.delete(oldest[0]);
    }
  }
  stack.usedAt = Date.now();
  return stack;
}

/** After a jump in History the steps describe a project that is no longer there. */
export function forgetUndo(projectId: string): void {
  for (const key of stacks.keys()) if (key.startsWith(`${projectId}\n`)) stacks.delete(key);
}

export function undoState(projectId: string, sessionId: string) {
  const stack = stacks.get(keyOf(projectId, sessionId));
  const top = (direction: UndoDirection) => {
    const step = stack?.[direction].at(-1);
    return step && { id: step.id, label: step.label, ...(step.detail ? { detail: step.detail } : {}) };
  };
  return { undo: top('undo'), redo: top('redo') };
}

/** Never part of a step: identity, run state, traces, voice takes, and node places unless the step moved nodes. */
const ignored = (owns: readonly StepOwns[] = []) => (path: ChangePath): boolean => {
  const [root, , field, inner] = path;
  if (path.length === 1) {
    return ['id', 'projectRoot', 'revision', 'schemaVersion', 'draftId', 'exportHistory', 'aiActionModels', 'activePathNodeIds'].includes(root as string);
  }
  if (root !== 'nodes') return false;
  if (path.length === 3) return (field === 'position' && !owns.includes('layout')) || field === 'width' || field === 'metadata';
  if (field === 'artifacts' && inner === 'metadata') return path.length > 4 && path[4] !== 'aspectRatio';
  return inner === 'scenes' && path.at(-1) === 'voice';
};

const CUT_ROOTS = ['timelines', 'edges', 'variantChoices', 'sceneEdits', 'scriptCuts', 'activeWorkingCutId', 'activeSinkNodeId'];
const FOLLOWING_FIELDS = ['isStale', 'staleReason', 'updatedAt', 'title', 'titleSource'];
const isCutItem = (path: ChangePath) => path[0] === 'timelines' && path.length === 4 && (path[2] === 'sequence' || path[2] === 'layers');
const isFilmSource = (value: unknown) => isRecord(value) && 'filmTimelineSource' in value;

/** What the project notes about a cut to keep it filled. */
const CUT_NOTES = ['filmSources', 'filmEdited', 'filmAlternatives'];

/** Written by the project itself after an edit: warnings, scene titles, the cut and its stand-in pictures. */
function follows(change: ProjectChange, owns: readonly StepOwns[] = []): boolean {
  const { path } = change;
  const root = path[0] as string;
  if (CUT_ROOTS.includes(root)) return !owns.includes('cut') || (root === 'timelines' && path.length > 2 && CUT_NOTES.includes(path[2] as string));
  if (root === 'scenes') return path.length !== 2;
  if (root !== 'nodes' && root !== 'assets') return false;
  if (path.length === 2) return isFilmSource(change.before ?? change.after);
  return path.length === 3 && FOLLOWING_FIELDS.includes(path[2] as string) && !(path[2] === 'title' && owns.includes('title'));
}

/** Fields that are written in, letter by letter. */
const TEXTS = ['angle', 'synopsis', 'payoff', 'pitch', 'logLine', 'dramaticQuestion', 'formatNotes', 'sceneNotes', 'weather', 'prompt', 'extraDirection',
  'action', 'notes', 'label'];
const isText = (value: unknown) => value === undefined || typeof value === 'string';

/** The text a save typed in, when it did nothing else. */
export function typingTarget(changes: readonly ProjectChange[]): string | undefined {
  const targets = new Set<string>();
  for (const change of changes) {
    if (follows(change)) continue;
    const [root, id, field, inner, scene, part, element] = change.path;
    if (root === 'assets' && (field === 'coreDescription' || field === 'negativeGuards')) targets.add(`${id}/${field}`);
    else if (root === 'nodes' && field === 'artifacts' && inner === 'scenes' && isRecord(scene) && part) {
      // Taking a line away or changing what it is stands on its own, so the typing before it can still come back.
      if (part === 'elements' && !isRecord(element)) continue;
      if (part === 'elements' && change.path.length === 7 && change.kind === 'value' && change.before !== undefined) return undefined;
      targets.add(`${id}/${scene.id}/${isRecord(element) ? element.id : part === 'objective' ? part : 'heading'}`);
    } else if (root === 'nodes' && change.kind === 'value' && change.path.length > 2 && TEXTS.includes(change.path.at(-1) as string)
      && isText(change.before) && isText(change.after)) {
      // An idea keeps its pitch as its prompt too.
      const place = change.path.slice(1, -1).filter((step) => step !== 'artifacts').map((step) => (typeof step === 'string' ? step : step.id));
      targets.add([...place, change.path.at(-1) === 'prompt' ? 'pitch' : change.path.at(-1)].join('/'));
    } else return undefined;
  }
  return targets.size === 1 ? [...targets][0] : undefined;
}

type Json = Record<string, unknown>;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** What a save changed. Notes that only one side has would count as one change with everything in them. */
function changesBetween(before: FilmProject, after: FilmProject, owns?: readonly StepOwns[]): ProjectChange[] {
  const old = plain(before), now = plain(after);
  for (const id of Object.keys(old.nodes)) {
    if (!now.nodes[id]) continue;
    old.nodes[id].artifacts.metadata ??= {};
    now.nodes[id].artifacts.metadata ??= {};
  }
  return diffProject(old, now, ignored(owns));
}

/** The clips and layers of every cut that `now` counts as edited by the user and `old` does not. */
function editedSince(old: FilmProject, now: FilmProject) {
  return Object.entries(now.timelines).flatMap(([cutId, doc]) => (doc.filmEdited ?? [])
    .filter((id) => old.timelines[cutId] && !old.timelines[cutId].filmEdited?.includes(id))
    .map((id) => ({ cutId, id, key: `${cutId}/${id}`, item: stableStringify([...doc.sequence, ...doc.layers].find((item) => item.id === id)) })));
}
const firstEditsOf = (old: FilmProject, now: FilmProject) => Object.fromEntries(editedSince(old, now).map(({ key, item }) => [key, item]));

function trim(stack: Stack) {
  let bytes = stack.undo.reduce((sum, step) => sum + step.bytes, 0);
  while (stack.undo.length > UNDO_STEPS || (bytes > UNDO_BYTES && stack.undo.length > 1)) bytes -= stack.undo.shift()!.bytes;
}

/** A person or place made for the text that is saved right after it. */
const onlyNewAssets = (changes: readonly ProjectChange[]) => changes.every((change) =>
  follows(change) || (change.path[0] === 'assets' && change.path.length === 2 && change.kind === 'value' && change.before === undefined));

export function recordStep(sessionId: string, info: StepInfo, before: FilmProject, after: FilmProject, stepId?: string, now = Date.now()): void {
  const changes = changesBetween(before, after, info.owns);
  if (changes.every((change) => follows(change, info.owns))) return;
  const stack = stackFor(after.id, sessionId);
  const top = stack.undo.at(-1);
  const typing = typingTarget(changes);
  const bytes = JSON.stringify(changes).length;
  const sameAction = Boolean(top && stepId && top.stepId === stepId);
  const stillTyping = Boolean(top && typing && top.typing === typing && now - top.at <= TYPING_GAP_MS && now - top.startedAt <= TYPING_SPAN_MS);
  if (top && !stack.redo.length && (sameAction || stillTyping)) {
    const opening = top.commits.every(onlyNewAssets);
    if (sameAction && opening) top.typing = typing;
    top.commits.push(changes);
    top.firstEdits = { ...top.firstEdits, ...firstEditsOf(before, after) };
    for (const [cutId, cut] of Object.entries(after.timelines)) for (const item of [...cut.sequence, ...cut.layers]) {
      const key = `${cutId}/${item.id}`;
      if (top.firstEdits[key]) top.firstEdits[key] = stableStringify(item);
    }
    top.at = now;
    top.bytes += bytes;
    if (sameAction) Object.assign(top, opening ? info : {}, { owns: [...new Set([...(top.owns ?? []), ...(info.owns ?? [])])] });
    if (top.typing !== typing) top.typing = undefined;
  } else stack.undo.push({ ...info, id: nanoid(10), stepId, typing, startedAt: now, at: now, bytes, commits: [changes], firstEdits: firstEditsOf(before, after) });
  stack.redo = [];
  trim(stack);
}

type RequestHeaders = Record<string, string | string[] | undefined>;
export function undoSession(headers: RequestHeaders): string | undefined {
  const id = headers['x-studio-session'];
  return typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? id : undefined;
}

/** Save options that name an edit in History and make it a step the tab that asked for it can undo. */
export function asStep(headers: RequestHeaders, info: StepInfo): SaveOptions {
  const sessionId = undoSession(headers);
  const stepId = headers['x-studio-step'];
  return {
    historyLabel: info.label,
    ...(info.detail ? { historyDetail: info.detail } : {}),
    ...(sessionId ? {
      onCommitted: (before: FilmProject, after: FilmProject) =>
        recordStep(sessionId, info, before, after, typeof stepId === 'string' ? stepId.slice(0, 64) : undefined),
    } : {}),
  };
}

const refusal = (message: string) => Object.assign(new Error(message), { statusCode: 409 });

function without(value: unknown, keys: readonly string[]): unknown {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) : value;
}

/** A clip or layer the user placed or edited, unlike one the film made by itself. */
function isCutWork(project: FilmProject, cutId: string, itemId: string): boolean {
  const doc = project.timelines[cutId];
  return !doc?.filmSources?.includes(itemId) || Boolean(doc.filmEdited?.includes(itemId));
}

function untouched(project: FilmProject, step: StepInfo, change: ValueChange, current: unknown): boolean {
  const { path, after } = change;
  if (isShotCameras(change)) return sameApartFromPictures(change, asClicked(current, after), after);
  if (step.keepsShots && isShotNode(change) && Object.values(project.nodes).some((node) => node.parentId === path[1] || node.shotId === path[1])) return false;
  if (path[0] === 'timelines') {
    if (!isCutItem(path)) return isDeepStrictEqual(current, after);
    return isDeepStrictEqual(current, after) || !isCutWork(project, path[1] as string, (path[3] as { id: string }).id);
  }
  const skip = path[0] === 'scenes' ? ['order', 'name']
    : path.length === 2 ? ['isStale', 'staleReason', 'updatedAt', 'position', 'width', 'metadata'] : [];
  return sameApartFromPictures(change, without(current, skip), without(after, skip));
}

const isShotNode = ({ path, ...change }: ProjectChange) => path[0] === 'nodes' && path.length === 2 && change.kind === 'value'
  && isRecord(change.after) && change.after.stage === 'shot';

/** Pictures and clips of an approved camera arrive after it was approved. They come and go with it, and are nobody's edit. */
function withoutPictures(value: unknown, key?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutPictures(item));
  if (!isRecord(value)) return value;
  const kept = SNAPSHOTS.includes(key ?? '') ? without(value, ['frames', 'clips']) as Record<string, unknown> : value;
  return Object.fromEntries(Object.entries(kept).map(([name, entry]) => [name, withoutPictures(entry, name)]));
}
const sameApartFromPictures = ({ path }: ValueChange, a: unknown, b: unknown) => {
  const key = path.at(-1);
  const clean = (value: unknown) => withoutPictures(value, typeof key === 'string' ? key : undefined);
  return isDeepStrictEqual(clean(a), clean(b));
};

const camerasOf = (project: FilmProject) =>
  Object.values(project.nodes).flatMap((node) => Object.values(node.previsShots ?? {})).flatMap((shot) => shot.cameras);

const isShotCameras = ({ path }: ProjectChange) => path[0] === 'nodes' && path[2] === 'previsShots' && path.length > 3;
/** Which camera is on screen, and the last number given out. Looking at another camera since is not in the way of an undo. */
const isCameraPointer = (change: ProjectChange) => isShotCameras(change) && change.path.length === 5 && ['inUse', 'lastNumber'].includes(change.path[4] as string);

/** A camera only its job has worked on is still as the click that asked for it left it. */
function asClicked(value: unknown, after: unknown): unknown {
  if (!isRecord(value) || !isRecord(after)) return value;
  if (Array.isArray(value.cameras) && Array.isArray(after.cameras)) {
    const was = after.cameras as Json[];
    return { ...value, inUse: after.inUse, cameras: (value.cameras as Json[]).map((camera) => asClicked(camera, was.find(({ id }) => id === camera.id))) };
  }
  const byItsJob = value.making || (value.asMade && value.asMade === madeSignature(value as unknown as ShotCamera));
  return after.making && byItsJob ? after : value;
}

/** What a refusal is about, in the user's words. */
function nameOf(project: FilmProject, change: ProjectChange): string {
  const [root, id, , inner] = change.path;
  if (root === 'timelines' || root === 'sceneEdits') return 'the edit';
  if (CUT_ROOTS.includes(root as string)) return 'what is chosen';
  if (root === 'assets') return project.assets?.[id as string]?.name ?? 'a person, place or prop';
  if (root === 'nodes' && inner === 'scenes') {
    const scene = readPath(project, change.path.slice(0, 5));
    return isRecord(scene) && typeof scene.slugline === 'string' ? scene.slugline : 'the script';
  }
  return (root === 'nodes' && project.nodes[id as string]?.title) || 'the project';
}

/** Previs and shots made since from the words that now go away need another look, like after any script edit. */
function markMadeSince(before: FilmProject, project: FilmProject, commits: ProjectChange[][], skipped: ProjectChange[], looks: Record<string, string>) {
  const settled = new Set(commits.flat()
    .filter((change) => change.path[0] === 'nodes' && (change.path.length === 2 || change.path[2] === 'isStale') && !skipped.includes(change))
    .map((change) => change.path[1]));
  // The rest follows the same rules as an edit, except that what the step itself had marked is as it was before it.
  const marks = [...settled].flatMap((id) => (project.nodes[id as string] ? [{ node: project.nodes[id as string], isStale: project.nodes[id as string].isStale, staleReason: project.nodes[id as string].staleReason }] : []));
  markTreatmentChanges(project, looks);
  for (const node of Object.values(project.nodes)) {
    const was = before.nodes[node.id];
    if (!was) continue;
    if (node.stage === 'story') markStoryReaders(project, node, was);
    // Another story brings its own idea along.
    if (node.stage === 'ideation' && project.activeStoryId === before.activeStoryId) {
      propagateBriefChange(project, node.id, was.creativeBrief, node.creativeBrief);
      propagateIdeaStaleness(project, node.id, was.artifacts, was.prompt, node);
    }
    if (node.stage === 'shot') markShotTakes(project, node, was);
  }
  for (const { node, isStale, staleReason } of marks) {
    if (isStale === undefined) delete node.isStale; else node.isStale = isStale;
    if (staleReason === undefined) delete node.staleReason; else node.staleReason = staleReason;
  }
  for (const script of Object.values(project.nodes)) {
    if (script.stage !== 'script') continue;
    const old = new Map(((before.nodes[script.id]?.artifacts.scenes ?? []) as ScreenplayScene[]).map((scene) => [scene.id, scriptSceneContentSignature(scene)]));
    for (const scene of (script.artifacts.scenes ?? []) as ScreenplayScene[]) {
      if (!old.has(scene.id) || old.get(scene.id) === scriptSceneContentSignature(scene)) continue;
      const sceneIds = new Set(Object.values(project.nodes)
        .filter((node) => node.stage === 'scene' && node.parentId === script.id && node.artifacts.scriptSceneId === scene.id).map((node) => node.sceneId));
      for (const node of Object.values(project.nodes)) {
        if (!['scene', 'previs', 'shot'].includes(node.stage) || !node.sceneId || !sceneIds.has(node.sceneId)) continue;
        if (node.isStale || settled.has(node.id)) continue;
        node.isStale = true;
        node.staleReason = `Script changed: ${scene.slugline}`;
      }
    }
  }
}

export interface RunningWork { nodeId?: string; assetId?: string; assetIds?: string[] }

/**
 * Takes the tab's last step back, or does it again, on the newest project. Everything the step changed must still be as
 * the step left it; otherwise nothing is written and the 409 says what is in the way.
 */
export async function revertStep(projectRoot: string, projectId: string, input: {
  sessionId: string; direction: UndoDirection; stepId: string;
  /** Jobs that have not finished. */
  running: (project: FilmProject) => Promise<RunningWork[]>;
  /** Stops the job that was filling a camera the undo took away. */
  stopJob?: (jobId: string) => void;
}): Promise<FilmProject> {
  const { sessionId, direction, stepId } = input;
  const stack = stackFor(projectId, sessionId);
  const top = () => {
    // A jump in History dropped it while this waited for its turn.
    if (stacks.get(keyOf(projectId, sessionId)) !== stack) throw refusal('The project went back in History. There is nothing to undo from before.');
    const step = stack[direction].at(-1);
    if (step?.id !== stepId) throw refusal('Something else changed first. Look at the button, then try again.');
    return step;
  };
  const step = top();
  const stop = (why: string) => refusal(`Can’t ${direction} “${step.label}”: ${why} Nothing was changed.`);
  let before!: FilmProject, edited!: FilmProject;
  return ProjectService.mutateProject(projectRoot, async (project) => {
    top();
    before = structuredClone(project);
    edited = project;
    if (step.scriptId && project.activeScriptId !== step.scriptId) {
      throw stop(project.nodes[step.scriptId] ? `it belongs to “${project.nodes[step.scriptId].title}”. Switch to that script first.` : 'its script was deleted.');
    }
    if (step.cutId && project.activeWorkingCutId !== step.cutId) {
      throw stop(project.nodes[step.cutId] ? `it belongs to the cut “${project.nodes[step.cutId].title}”. Switch to that cut first.` : 'its cut was deleted.');
    }
    const looks = captureShotTreatment(project);
    const { conflicts, skipped } = revertChanges(project, step.commits, {
      yields: (change) => isCameraPointer(change) || (Boolean(step.keepsShots) && isShotNode(change)) || (follows(change, step.owns) && !(isCutItem(change.path) && change.kind === 'value' && change.before === undefined)),
      untouched: (change, current) => untouched(project, step, change, current),
      same: (change, current) => sameApartFromPictures(change, current, change.after),
    });
    if (conflicts.length) throw stop(`${nameOf(before, conflicts[0])} was changed since.`);
    if (step.keepsShots) for (const change of skipped) {
      const shot = isShotNode(change) && project.nodes[change.path[1] as string];
      if (shot) bindShot(project, shot);
    }
    for (const previs of Object.values(project.nodes)) for (const [planId, shot] of Object.entries(previs.previsShots ?? {})) {
      if (!shot.inUse || shot.cameras.some((camera) => camera.id === shot.inUse)) continue;
      const { cameraBefore } = step, locationId = shotLocation(project, previs, planId);
      const next = (direction === 'undo' && cameraBefore?.previsId === previs.id && cameraBefore.planId === planId
        && camerasHere(shot, locationId).find(({ id }) => id === cameraBefore.cameraId))
        || countingCamera({ ...shot, inUse: undefined }, locationId);
      if (next) shot.inUse = next.id; else delete shot.inUse;
    }
    // A shot that comes back does so without a camera that was still being made: its job stopped waiting for it.
    if (direction === 'undo') for (const previs of Object.values(project.nodes)) for (const [planId, shot] of Object.entries(previs.previsShots ?? {})) {
      for (const { id, making } of [...shot.cameras]) {
        if (making && !camerasOf(before).some((camera) => camera.id === id)) removeCamera(shot, id, shotLocation(project, previs, planId));
      }
    }
    // Doing the click again would bring back a camera whose job is gone.
    if (camerasOf(project).some((camera) => camera.making && !camerasOf(before).some(({ id }) => id === camera.id))) {
      throw stop('the camera was not finished. Make it again from the plan.');
    }
    // A clip that someone edited after this step stays theirs. Without its mark the film would fill it again.
    for (const { cutId, id, key, item } of editedSince(project, before)) {
      if (step.firstEdits?.[key] !== item) project.timelines[cutId].filmEdited = [...project.timelines[cutId].filmEdited ?? [], id];
    }

    const goneNodes = Object.keys(before.nodes).filter((id) => !project.nodes[id]);
    const goneAssets = Object.keys(before.assets ?? {}).filter((id) => !project.assets?.[id]);
    if (goneNodes.length || goneAssets.length) {
      if ((await input.running(before)).some((job) => goneNodes.includes(job.nodeId ?? '') || goneAssets.some((id) => job.assetId === id || job.assetIds?.includes(id)))) {
        throw stop('something is still being made for it.');
      }
    }
    for (const id of goneAssets) {
      const used = assetReferenceUses(project, id).length || Object.values(project.nodes).some((node) => node.assetBindings?.some((binding) => binding.assetId === id));
      if (used) throw stop(`${before.assets![id].name} is used elsewhere now.`);
    }
    for (const [id, asset] of Object.entries(project.assets ?? {})) {
      const was = before.assets?.[id];
      const looks = new Set(asset.variants.map((variant) => variant.id));
      const lost = was?.variants.find((variant) => !looks.has(variant.id) && (asset.defaultVariantId === variant.id
        || asset.variants.some((other) => other.generation?.referenceVariantId === variant.id)
        || Object.values(project.nodes).some((node) => node.assetBindings?.some((binding) => binding.assetId === id && binding.variantId === variant.id))));
      if (lost) throw stop(`the look ${lost.label} of ${asset.name} is used now.`);
      const taken = nameConflict(project.assets!, asset);
      if (taken && !(was && nameConflict(before.assets!, was))) throw stop(`“${taken.alias}” means ${taken.name} now.`);
    }
    for (const node of Object.values(project.nodes)) {
      if (!before.nodes[node.id] && node.metadata.status === 'generating') node.metadata = { ...node.metadata, status: 'idle' };
    }
    markMadeSince(before, project, step.commits, skipped, looks);
    syncDownstreamAssetStaleness(project);
    try { validateProject(project); } catch { throw stop('later changes depend on it.'); }
  }, {
    historyLabel: `${direction === 'undo' ? 'Undid' : 'Redid'}: ${step.label}`,
    historyDetail: step.detail,
    // Runs once the cut has followed the script and before anything is written.
    beforePersist: async () => {
      const declared = new Set(step.commits.flat().filter((change) => change.kind === 'value' && change.before === undefined).map((change) => JSON.stringify(change.path)));
      for (const [cutId, doc] of Object.entries(before.timelines)) {
        // A whole cut that goes away has been compared as a whole.
        if (declared.has(JSON.stringify(['timelines', cutId]))) continue;
        for (const list of ['sequence', 'layers'] as const) {
          const left = new Set((edited.timelines[cutId]?.[list] ?? []).map((item) => item.id));
          for (const item of doc[list]) {
            if (left.has(item.id) || declared.has(JSON.stringify(['timelines', cutId, list, { id: item.id }]))) continue;
            if (isCutWork(before, cutId, item.id)) throw stop('the edit was changed since.');
          }
        }
      }
      const lost = Object.values(before.nodes).find((node) => !edited.nodes[node.id] && !isFilmSource(node) && !declared.has(JSON.stringify(['nodes', node.id])));
      if (lost) throw stop(`${lost.title} was added since.`);
    },
    onCommitted: (_existing, saved) => {
      const making = (project: FilmProject) => camerasOf(project).flatMap((camera) => camera.making ?? []);
      const left = making(saved);
      for (const jobId of making(before)) if (!left.includes(jobId)) input.stopJob?.(jobId);
      const changes = changesBetween(before, saved, step.owns);
      stack[direction].pop();
      const now = Date.now();
      stack[direction === 'undo' ? 'redo' : 'undo'].push({
        label: step.label, detail: step.detail, scriptId: step.scriptId, cutId: step.cutId, owns: step.owns, keepsShots: step.keepsShots,
        id: nanoid(10), startedAt: now, at: now, bytes: JSON.stringify(changes).length, commits: [changes], firstEdits: firstEditsOf(before, saved),
      });
    },
  });
}
