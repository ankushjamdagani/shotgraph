import { syncDownstreamAssetStaleness } from '../domain/assets.js';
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
  panelId: string;
  bytes: Buffer;
  source: StoryboardFrame['source'];
  providerId?: string;
  modelId?: string;
  workflowId?: string;
  style?: StoryboardFrame['style'];
  aspectRatio?: string;
  renderAspectRatio?: string;
  prompt?: string;
  promptHash?: string;
  panelSignature?: string;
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
    frame.compositionSource?.frameUrl === options.compositionSource?.frameUrl
  );
  if (duplicate) return duplicate;

  const nodeSegment = safeSegment(options.nodeId);
  const panelSegment = safeSegment(options.panelId);
  const relPath = path.posix.join(
    'assets',
    'storyboard',
    nodeSegment,
    panelSegment,
    `${contentHash.slice(0, 12)}.${format.ext}`,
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
  const frameId = `sbf_${nanoid(8)}`;
  const frame: StoryboardFrame = {
    id: frameId,
    mediaUrl: relPath,
    source: options.source,
    ...(options.providerId ? { providerId: options.providerId } : {}),
    ...(options.modelId ? { modelId: options.modelId } : {}),
    ...(options.workflowId ? { workflowId: options.workflowId } : {}),
    ...(options.style ? { style: options.style } : {}),
    ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
    ...(options.renderAspectRatio ? { renderAspectRatio: options.renderAspectRatio } : {}),
    ...(options.prompt ? { prompt: options.prompt } : {}),
    ...(options.promptHash ? { promptHash: options.promptHash } : {}),
    ...(options.styleHash ? { styleHash: options.styleHash } : {}),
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
    ref: { panelId: options.panelId, frameId },
    traceId: options.traceId,
    provider: options.providerId ?? options.source,
    restore: { frame },
  });
  return frame;
}

export interface UpdateStoryboardPanelOptions {
  frame?: StoryboardFrame;
  /** 'end' stores the frame as the panel's end keyframe and leaves the start `frame` untouched. */
  which?: 'start' | 'end';
  error?: string;
}

/**
 * Patch a single stored panel frame. Uses a fresh load + retry so concurrent panel
 * jobs (batch generation) don't clobber each other through stale revisions.
 */
export async function updateStoryboardPanelFrame(
  projectRoot: string,
  nodeId: string,
  panelId: string,
  options: UpdateStoryboardPanelOptions,
): Promise<FilmProject> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const project = await ProjectService.loadProject(projectRoot);
    const node = project.nodes[nodeId];
    if (!node || node.stage !== 'storyboard') {
      throw new ImagePipelineError('STORYBOARD_NOT_FOUND', 'Storyboard node not found.', 404);
    }
    const panels = node.storyboardPanels;
    const index = panels?.findIndex((panel) => panel.id === panelId) ?? -1;
    if (!panels || index < 0) {
      throw new ImagePipelineError('PANEL_NOT_FOUND', 'Storyboard panel not found.', 404);
    }
    const panel = panels[index]!;
    if (options.frame) {
      if (options.which === 'end') panel.endFrame = options.frame;
      else panel.frame = options.frame;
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
    : new Error('Could not update the storyboard panel.');
}
