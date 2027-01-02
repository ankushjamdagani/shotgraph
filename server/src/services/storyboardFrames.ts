import { shotFingerprint } from '../domain/shotBundleReadiness.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { LineageRef } from '../domain/lineageRef.js';
import type { StoryboardFrame } from '../domain/storyboard.js';
import { containedPath } from './fileSafety.js';
import { recordGenerationSafely } from './generationLedger.js';
import {
  ImagePipelineError,
  detectImageFormat,
  readImageDimensions,
} from './imageMediaPipeline.js';
import { ProjectService, type FilmProject } from './projectService.js';
import { stampTrace } from '../observability/lineage.js';

export interface PersistStoryboardFrameOptions {
  projectRoot: string;
  nodeId: string;
  planId: string;
  bytes: Buffer;
  source: StoryboardFrame['source'];
  providerId?: string;
  modelId?: string;
  workflowId?: string;
  style?: StoryboardFrame['style'];
  aspectRatio?: string;
  renderAspectRatio?: string;
  prompt?: string;
  negativePrompt?: string;
  promptHash?: string;
  madeInSec?: number;
  changedFrom?: StoryboardFrame['changedFrom'];
  refinement?: StoryboardFrame['refinement'];
  panelSignature?: string;
  madeFrom?: StoryboardFrame['madeFrom'];
  styleHash?: string;
  seed?: number;
  traceId?: string;
  /** Graph context captured for this generation; a different context makes a new frame even for identical bytes. */
  lineage?: LineageRef;
  kind?: StoryboardFrame['kind'];
  which?: StoryboardFrame['which'];
  compositionSource?: StoryboardFrame['compositionSource'];
  /** Existing takes, used to dedupe identical bytes and avoid orphaning files. */
  existingFrames?: StoryboardFrame[];
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function persistStoryboardFrame(
  options: PersistStoryboardFrameOptions,
): Promise<StoryboardFrame> {
  const format = detectImageFormat(options.bytes);
  if (!format) {
    throw new ImagePipelineError('INVALID_IMAGE', 'Unsupported or corrupted image format.', 400);
  }
  const contentHash = createHash('sha256').update(options.bytes).digest('hex');

  const duplicate = options.existingFrames?.find((frame) =>
    !options.changedFrom && !frame.changedFrom &&
    frame.contentHash === contentHash &&
    frame.source === options.source &&
    frame.providerId === options.providerId &&
    frame.modelId === options.modelId &&
    frame.workflowId === options.workflowId &&
    frame.promptHash === options.promptHash &&
    frame.panelSignature === options.panelSignature &&
    frame.styleHash === options.styleHash &&
    frame.aspectRatio === options.aspectRatio &&
    frame.seed === options.seed &&
    frame.lineage?.snapshot === options.lineage?.snapshot &&
    frame.kind === options.kind &&
    frame.which === options.which &&
    frame.compositionSource?.rehearsalId === options.compositionSource?.rehearsalId &&
    frame.compositionSource?.frameUrl === options.compositionSource?.frameUrl
  );
  if (duplicate) return duplicate;

  const frameId = `sbf_${nanoid(8)}`;
  const nodeSegment = safeSegment(options.nodeId);
  const panelSegment = safeSegment(options.planId);
  const relPath = path.posix.join(
    'assets',
    'storyboard',
    nodeSegment,
    panelSegment,
    // Ledger entries are keyed by path. Identical pixels can belong to different ends or rehearsals.
    options.which ? `${options.which}-${frameId}.${format.ext}` : `${contentHash.slice(0, 12)}.${format.ext}`,
  );
  const absPath = containedPath(options.projectRoot, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });

  try {
    await fs.access(absPath);
  } catch {
    const tmpPath = `${absPath}.${randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, options.bytes, { flag: 'wx' });
    await fs.rename(tmpPath, absPath);
  }

  const { width, height } = readImageDimensions(options.bytes, format.ext);
  const frame: StoryboardFrame = {
    id: frameId,
    mediaUrl: relPath,
    source: options.source,
    madeInSec: options.madeInSec,
    changedFrom: options.changedFrom,
    ...(options.providerId ? { providerId: options.providerId } : {}),
    ...(options.modelId ? { modelId: options.modelId } : {}),
    ...(options.workflowId ? { workflowId: options.workflowId } : {}),
    ...(options.style ? { style: options.style } : {}),
    ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
    ...(options.renderAspectRatio ? { renderAspectRatio: options.renderAspectRatio } : {}),
    ...(options.prompt ? { prompt: options.prompt } : {}),
    ...(options.negativePrompt ? { negativePrompt: options.negativePrompt } : {}),
    ...(options.refinement ? {refinement:options.refinement}:{}),
    ...(options.promptHash ? { promptHash: options.promptHash } : {}),
    ...(options.styleHash ? { styleHash: options.styleHash } : {}),
    ...(options.madeFrom ? { madeFrom: options.madeFrom } : {}),
    ...(options.panelSignature ? { panelSignature: options.panelSignature } : {}),
    ...(typeof options.seed === 'number' ? { seed: options.seed } : {}),
    ...(options.traceId ? { traceId: options.traceId } : {}),
    contentHash,
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    createdAt: new Date().toISOString(),
    ...(options.lineage ? { lineage: options.lineage } : {}),
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.which ? { which: options.which } : {}),
    ...(options.compositionSource ? { compositionSource: options.compositionSource } : {}),
  };
  await recordGenerationSafely(options.projectRoot, {
    path: relPath,
    kind: 'frame',
    nodeId: options.nodeId,
    ref: { planId: options.planId, frameId, which: options.which },
    traceId: options.traceId,
    provider: options.providerId ?? options.source,
    restore: { frame },
  });
  return frame;
}

export interface UpdateShotPlanOptions {
  frame?: StoryboardFrame;
  error?: string;
}

/**
 * Patch a single stored panel frame. Uses a fresh load + retry so concurrent panel
 * jobs (batch generation) don't clobber each other through stale revisions.
 */
export async function updateShotPlanFrame(
  projectRoot: string,
  nodeId: string,
  planId: string,
  options: UpdateShotPlanOptions,
): Promise<FilmProject> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const project = await ProjectService.loadProject(projectRoot);
    const node = project.nodes[nodeId];
    if (!node || node.stage !== 'scene') {
      throw new ImagePipelineError('STORYBOARD_NOT_FOUND', 'Scene not found.', 404);
    }
    const panels = node.shotList;
    const index = panels?.findIndex((panel) => panel.id === planId) ?? -1;
    if (!panels || index < 0) {
      throw new ImagePipelineError('PANEL_NOT_FOUND', 'Shot plan not found.', 404);
    }
    const panel = panels[index]!;
    if (options.frame) {
      panel.frame = options.frame;
      (node.sketchSelections ??= {})[planId] = options.frame.id;
      const takes = panel.frameTakes ?? [];
      panel.frameTakes = takes.some((take) => take.id === options.frame!.id)
        ? takes
        : [...takes, options.frame];
      delete panel.frameError;
      syncDownstreamAssetStaleness(project);
      stampTrace(node, options.frame.traceId, { action: 'storyboard.frame.generate' });
    } else if (options.error) {
      panel.frameError = options.error;
    }
    try {
      await ProjectService.saveProject(project);
      return project;
    } catch (error) {
      lastError = error;
      const status = (error as { statusCode?: number }).statusCode;
      if (status !== 409) throw error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Could not update the shot plan.');
}

export { shotFingerprint };

// mutateProject serializes the reload and commit under the project write lock.
export async function updateShotFrame(root: string, shotId: string, which: 'start' | 'end',
  result: { frame: StoryboardFrame; fingerprint: string; selected?: string | null } | { error: string }) {
  let stale = false;
  const project = await ProjectService.mutateProject(root, fresh => {
    const shot = fresh.nodes[shotId];
    if (shot?.stage !== 'shot') throw Object.assign(new Error('Shot not found.'), { statusCode: 404 });
    const keys: NonNullable<typeof shot.keyframes> = shot.keyframes ??= { takes: [], selection: {} };
    if ('error' in result) {
      keys.errors = { ...keys.errors, [which]: result.error };
      return;
    }
    const { frame } = result;
    stale = shotFingerprint(fresh, shotId) !== result.fingerprint;
    if (!keys.takes.some(item => item.id === frame.id)) keys.takes.push(frame);
    const field = `${which}FrameId` as const;
    if (!stale && (result.selected === undefined || result.selected === (keys.selection[field] ?? null))) {
      keys.selection[field] = frame.id;
    }
    if (keys.errors) delete keys.errors[which];
    stampTrace(shot, frame.traceId, { action: 'shot.keyframe.generate' });
    syncDownstreamAssetStaleness(fresh);
  });
  return { project, stale };
}
