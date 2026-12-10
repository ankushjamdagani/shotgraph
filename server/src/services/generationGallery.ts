import fs from 'node:fs/promises';
import { stampTrace } from '../observability/lineage.js';
import { readRatingsSnapshot, outputRatingKey, type RatedOutput, type RatingValue } from '../observability/ratingLog.js';
import { resolveProjectOutput } from '../observability/ratings.js';
import { currentTraceId } from '../observability/trace.js';
import { storyboardFrameSchema } from '../domain/storyboard.js';
import { containedPath, moveFilesToTrash } from './fileSafety.js';
import { pathBytes, readLedger, tombstoneGenerations, type GenerationEntry, type GenerationKind, type GenerationRef } from './generationLedger.js';
import { collectMediaReferences, hardReferences, type MediaRef } from './mediaReferences.js';
import { ProjectService, type FilmProject, type VersionNode } from './projectService.js';
import { invalidateProjectStorage, inferGeneration, walkProjectFiles } from './projectStorage.js';
import { selectVoiceTake } from './voiceRelationships.js';

/** Gallery rows: ledger entries joined with file state, references, owner node and rating, plus unrecorded files. */

const UNRECORDED_PREFIX = 'unrecorded:';

export interface GenerationRow {
  id: string;
  path: string;
  kind: GenerationKind;
  recorded: boolean;
  exists: boolean;
  bytes: number;
  mime?: string;
  createdAt: string;
  traceId?: string;
  provider?: string;
  ref?: GenerationRef;
  owner?: { nodeId: string; title: string; stage: string; sceneId?: string; sceneName?: string; sceneOrder?: number };
  /** References that keep the file in use; deleting is refused while any exist. */
  inUse: MediaRef[];
  /** The node currently points at this generation. */
  current: boolean;
  /** "Use this" can repoint the owner to this generation. */
  canUse: boolean;
  rating?: { output: RatedOutput; value?: RatingValue };
}

const httpError = (statusCode: number, message: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { statusCode, ...extra });

function soundTakes(node: VersionNode) {
  return [
    ...(node.audioSpec ? [{ spec: node.audioSpec }] : []),
    ...(node.soundItems ?? []).map(item => ({ spec: item.spec })),
  ].flatMap(({ spec }) => spec.takes.map(take => ({ spec, take })));
}

function lineTake(node: VersionNode | undefined, takeId?: string) {
  for (const line of node?.voiceController?.lines ?? []) {
    const take = line.takes.find(item => item.id === takeId);
    if (take) return { line, take };
  }
  return undefined;
}

/** Whether `entry` is the node's current output, and whether it can become current. */
function pointerState(project: FilmProject, entry: Pick<GenerationRow, 'kind' | 'path' | 'ref'> & { nodeId?: string; restore?: Record<string, unknown> }) {
  const node = entry.nodeId ? project.nodes[entry.nodeId] : undefined;
  const takeId = entry.ref?.takeId;
  switch (entry.kind) {
    case 'frame': {
      const panel = node?.storyboardPanels?.find(item => item.id === entry.ref?.panelId);
      if (!panel) return { current: false, canUse: false };
      const inTakes = panel.frameTakes?.some(frame => frame.mediaUrl === entry.path);
      return { current: panel.frame?.mediaUrl === entry.path, canUse: Boolean(inTakes || entry.restore?.frame) };
    }
    case 'motionRender':
    case 'export':
      return { current: node?.artifacts.mediaUrl === entry.path, canUse: Boolean(node && entry.restore) };
    case 'shotVideo': {
      const take = takeId ? project.nodes[takeId] : undefined;
      const shot = take?.parentId ? project.nodes[take.parentId] : undefined;
      const usable = Boolean(take && shot?.stage === 'shot' && take.stage === 'footage' && !take.videoTakeArchived && take.artifacts.mediaUrl === entry.path);
      return { current: usable && shot?.preferredVideoTakeId === takeId, canUse: usable };
    }
    case 'voiceTake': {
      if (entry.ref?.lineId) {
        const found = lineTake(node, takeId);
        return { current: Boolean(found && found.line.selectedTakeId === takeId), canUse: Boolean(found && found.take.audioUrl === entry.path) };
      }
      const take = takeId ? project.nodes[takeId] : undefined;
      const usable = Boolean(take && take.parentId === entry.nodeId && take.artifacts.audioUrl === entry.path);
      return { current: usable && node?.voiceController?.selectedTakeId === takeId, canUse: usable };
    }
    case 'soundTake': {
      const found = node ? soundTakes(node).find(item => item.take.id === takeId) : undefined;
      return { current: Boolean(found && found.spec.selectedTakeId === takeId), canUse: Boolean(found && found.take.audioUrl === entry.path) };
    }
    default:
      return { current: false, canUse: false };
  }
}

/** Rating target for kinds whose output has its own rating identity (see `RATING_OUTPUT_KINDS`). */
function ratingOutput(project: FilmProject, entry: { kind: GenerationKind; nodeId?: string; ref?: GenerationRef }): Pick<RatedOutput, 'kind' | 'id'> | undefined {
  const takeId = entry.ref?.takeId;
  switch (entry.kind) {
    case 'frame': return entry.ref?.frameId ? { kind: 'frame', id: entry.ref.frameId } : undefined;
    case 'shotVideo': return takeId ? { kind: 'take', id: takeId } : undefined;
    case 'voiceTake': return takeId ? (entry.ref?.lineId ? { kind: 'voiceTake', id: takeId } : { kind: 'node', id: takeId }) : undefined;
    case 'soundTake': return takeId ? { kind: 'soundTake', id: takeId } : undefined;
    // Overlay and Foley renders each create their own node, so the node rating is the output's rating.
    case 'overlay':
    case 'foley': return entry.nodeId && project.nodes[entry.nodeId] ? { kind: 'node', id: entry.nodeId } : undefined;
    default: return undefined;
  }
}

function owner(project: FilmProject, nodeId: string | undefined, refs: MediaRef[]) {
  const id = nodeId && project.nodes[nodeId] ? nodeId : refs.find(ref => ref.nodeId && project.nodes[ref.nodeId])?.nodeId;
  const node = id ? project.nodes[id] : undefined;
  if (!node) return undefined;
  const scene = project.scenes.find(item => item.id === node.sceneId);
  return {
    nodeId: node.id, title: node.title, stage: node.stage,
    ...(node.sceneId ? { sceneId: node.sceneId } : {}),
    ...(scene ? { sceneName: scene.name, sceneOrder: scene.order } : {}),
  };
}

export async function listGenerations(project: FilmProject): Promise<GenerationRow[]> {
  const root = project.projectRoot;
  const [ledger, files, ratings] = await Promise.all([readLedger(root), walkProjectFiles(root), readRatingsSnapshot(root)]);
  const refs = collectMediaReferences(project);
  const recordedPaths = new Set(ledger.map(entry => entry.path));
  const isRecorded = (relPath: string) => recordedPaths.has(relPath) || ledger.some(entry => relPath.startsWith(entry.path + '/'));

  const unrecorded = new Map<string, { kind: GenerationKind; bytes: number; mtimeMs: number }>();
  for (const file of files) {
    const inferred = inferGeneration(file.path);
    if (!inferred || isRecorded(file.path) || isRecorded(inferred.path)) continue;
    const current = unrecorded.get(inferred.path);
    unrecorded.set(inferred.path, { kind: inferred.kind, bytes: (current?.bytes ?? 0) + file.bytes, mtimeMs: Math.max(current?.mtimeMs ?? 0, file.mtimeMs) });
  }

  const rowFor = (entry: { id: string; path: string; kind: GenerationKind; recorded: boolean; exists: boolean; bytes: number; mime?: string; createdAt: string; traceId?: string; provider?: string; nodeId?: string; ref?: GenerationRef; restore?: Record<string, unknown> }): GenerationRow => {
    const inUse = hardReferences(refs, entry.path);
    const state = entry.recorded ? pointerState(project, entry) : { current: false, canUse: false };
    const target = entry.recorded ? ratingOutput(project, entry) : undefined;
    let rating: GenerationRow['rating'];
    if (target) {
      try {
        const resolved = resolveProjectOutput(project, target.kind, target.id);
        const traceId = entry.traceId && resolved.hasTrace(entry.traceId) ? entry.traceId : resolved.traceId;
        if (traceId) rating = { output: { ...target, traceId }, ...(ratings.ratings[outputRatingKey(target)] ? { value: ratings.ratings[outputRatingKey(target)]!.value } : {}) };
      } catch { /* The output record was removed; the file is shown without a rating. */ }
    }
    const ownerInfo = owner(project, entry.nodeId, inUse);
    return {
      id: entry.id, path: entry.path, kind: entry.kind, recorded: entry.recorded, exists: entry.exists, bytes: entry.bytes,
      ...(entry.mime ? { mime: entry.mime } : {}), createdAt: entry.createdAt,
      ...(entry.traceId ? { traceId: entry.traceId } : {}), ...(entry.provider ? { provider: entry.provider } : {}),
      ...(entry.ref ? { ref: entry.ref } : {}), ...(ownerInfo ? { owner: ownerInfo } : {}),
      inUse, current: state.current || (!entry.recorded && inUse.length > 0), canUse: state.canUse && !state.current && entry.exists,
      ...(rating ? { rating } : {}),
    };
  };

  const rows: GenerationRow[] = [];
  for (const entry of ledger) {
    const absolute = containedPath(root, entry.path);
    const exists = await fs.access(absolute).then(() => true, () => false);
    rows.push(rowFor({ ...entry, recorded: true, exists, bytes: exists ? await pathBytes(absolute) : 0 }));
  }
  for (const [relPath, file] of unrecorded) {
    rows.push(rowFor({ id: UNRECORDED_PREFIX + relPath, path: relPath, kind: file.kind, recorded: false, exists: true, bytes: file.bytes, createdAt: new Date(file.mtimeMs).toISOString() }));
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function applyUse(project: FilmProject, entry: GenerationEntry): VersionNode {
  const node = entry.nodeId ? project.nodes[entry.nodeId] : undefined;
  if (!node) throw httpError(404, 'The node that made this generation no longer exists.');
  const takeId = entry.ref?.takeId;
  switch (entry.kind) {
    case 'frame': {
      const panel = node.storyboardPanels?.find(item => item.id === entry.ref?.panelId);
      if (!panel) throw httpError(404, 'The storyboard panel for this frame no longer exists.');
      // Several takes can share one file (same bytes, different context): prefer the take this entry recorded.
      let frame = panel.frameTakes?.find(item => item.id === entry.ref?.frameId && item.mediaUrl === entry.path)
        ?? panel.frameTakes?.find(item => item.mediaUrl === entry.path);
      if (!frame) {
        const parsed = storyboardFrameSchema.safeParse(entry.restore?.frame);
        if (!parsed.success) throw httpError(422, 'This frame cannot be restored to the panel.');
        frame = parsed.data;
        panel.frameTakes = [...(panel.frameTakes ?? []), frame];
      }
      panel.frame = frame;
      delete panel.frameError;
      return node;
    }
    case 'motionRender':
    case 'export': {
      if (!entry.restore) throw httpError(422, 'This render has no recorded settings to restore.');
      const restore = entry.restore as { video?: Record<string, unknown> };
      node.artifacts = {
        ...node.artifacts,
        mediaUrl: entry.path,
        metadata: { ...node.artifacts.metadata, ...entry.restore, video: restore.video ? { ...restore.video, mediaUrl: entry.path } : undefined },
      };
      return node;
    }
    case 'shotVideo': {
      const take = takeId ? project.nodes[takeId] : undefined;
      const shot = take?.parentId ? project.nodes[take.parentId] : undefined;
      if (!take || !shot || shot.stage !== 'shot' || take.stage !== 'footage' || take.videoTakeArchived || take.artifacts.mediaUrl !== entry.path) {
        throw httpError(422, 'Choose a rendered take from this Shot.');
      }
      shot.preferredVideoTakeId = take.id;
      return shot;
    }
    case 'voiceTake': {
      if (entry.ref?.lineId) {
        const found = lineTake(node, takeId);
        if (!found || found.take.audioUrl !== entry.path) throw httpError(422, 'This voice take was removed from its line.');
        found.line.selectedTakeId = found.take.id;
        return node;
      }
      if (!takeId) throw httpError(422, 'This voice take cannot be selected.');
      selectVoiceTake(project, node.id, takeId);
      return node;
    }
    case 'soundTake': {
      const found = soundTakes(node).find(item => item.take.id === takeId);
      if (!found || found.take.audioUrl !== entry.path) throw httpError(422, 'This sound take was removed from its node.');
      found.spec.selectedTakeId = found.take.id;
      return node;
    }
    default:
      throw httpError(422, 'This kind of generation cannot be used directly.');
  }
}

/** Repoint the owner of a generation to it. Revision-checked; stamps a manual-edit trace entry. */
export async function useGeneration(projectRoot: string, id: string, revision: number): Promise<FilmProject> {
  const entry = (await readLedger(projectRoot)).find(item => item.id === id);
  if (!entry) throw httpError(404, 'Generation not found.');
  await fs.access(containedPath(projectRoot, entry.path)).catch(() => { throw httpError(410, 'The generated file is missing.'); });
  return ProjectService.mutateProject(projectRoot, (project) => {
    if ((project.revision ?? 0) !== revision) throw httpError(409, 'Project changed. Reload before using this generation.');
    const changed = applyUse(project, entry);
    stampTrace(changed, currentTraceId(), { action: 'generations.use', kind: 'manual-edit' });
  }, { historyLabel: 'Used generation from gallery', historyDetail: entry.path });
}

export interface DeleteResult { deleted: string[]; failed: Array<{ id: string; error: string }>; project: FilmProject }

/**
 * Move generations to the system Trash. Inside the project lock: refuses (409, with referrers) when any file is in
 * use, prunes soft storyboard `frameTakes` references, trashes, then tombstones the ledger rows.
 */
export async function deleteGenerations(projectRoot: string, ids: string[]): Promise<DeleteResult> {
  const result: Omit<DeleteResult, 'project'> = { deleted: [], failed: [] };
  const trashedLedgerIds: string[] = [];
  let unrecordedTrashed = false;
  const project = await ProjectService.mutateProject(projectRoot, async (project) => {
    const ledger = await readLedger(projectRoot);
    const targets = ids.map((id) => {
      if (id.startsWith(UNRECORDED_PREFIX)) {
        const relPath = id.slice(UNRECORDED_PREFIX.length);
        const inferred = inferGeneration(relPath);
        if (!inferred || inferred.path !== relPath) throw httpError(400, `"${relPath}" is not a generated file.`);
        return { id, path: relPath, ledgerId: undefined as string | undefined };
      }
      const entry = ledger.find(item => item.id === id);
      if (!entry) throw httpError(404, `Generation "${id}" not found.`);
      return { id, path: entry.path, ledgerId: entry.id };
    });
    const refs = collectMediaReferences(project);
    const blocked = targets.map(target => ({ id: target.id, path: target.path, referrers: hardReferences(refs, target.path) })).filter(item => item.referrers.length);
    if (blocked.length) throw httpError(409, `${blocked.length === 1 ? 'This generation is' : `${blocked.length} generations are`} still in use. Switch away from ${blocked.length === 1 ? 'it' : 'them'} first.`, { blocked });

    const trashedPaths = new Set<string>();
    const present: typeof targets = [];
    for (const target of targets) {
      if (await fs.access(containedPath(projectRoot, target.path)).then(() => true, () => false)) present.push(target);
      else trashedPaths.add(target.path); // Already gone: only the ledger row remains to clear.
    }
    const outcomes = await moveFilesToTrash(present.map(target => containedPath(projectRoot, target.path)));
    present.forEach((target, index) => {
      const error = outcomes[index]?.error;
      if (error) result.failed.push({ id: target.id, error: error.message });
      else trashedPaths.add(target.path);
    });
    for (const target of targets) {
      if (!trashedPaths.has(target.path)) continue;
      result.deleted.push(target.id);
      if (target.ledgerId) trashedLedgerIds.push(target.ledgerId); else unrecordedTrashed = true;
    }
    let pruned = false;
    for (const node of Object.values(project.nodes)) {
      for (const panel of node.storyboardPanels ?? []) {
        const kept = panel.frameTakes?.filter(frame => !trashedPaths.has(frame.mediaUrl));
        if (kept && kept.length !== panel.frameTakes!.length) { panel.frameTakes = kept; pruned = true; }
      }
    }
    return pruned;
  }, { historyLabel: 'Moved generations to Trash' });
  await tombstoneGenerations(projectRoot, trashedLedgerIds);
  if (unrecordedTrashed) invalidateProjectStorage(projectRoot);
  if (!result.deleted.length && result.failed.length) throw httpError(500, result.failed[0]!.error);
  return { ...result, project };
}
