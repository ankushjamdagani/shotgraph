import path from 'node:path';
import type { FilmProject } from './projectService.js';

/**
 * Where a project-relative file path is referenced from inside `project.json`.
 * `soft` refs are history lists (storyboard `frameTakes`) that a delete may prune; every other ref means the
 * file is in use and must not be deleted.
 */
export interface MediaRef {
  /** JSON path inside the project document, e.g. `nodes.n1.artifacts.mediaUrl`. */
  field: string;
  nodeId?: string;
  assetId?: string;
  timelineId?: string;
  soft: boolean;
}

const SKIPPED_KEYS = new Set(['projectRoot', 'prompt', 'negativePrompt', 'textContent', 'notes', 'description', 'transcriptSnapshot', 'madeFrom']);
const PATH_LIKE = /^[^\s:?#]+\/[^\s:?#]*[^\s/:?#]$/;

function candidatePath(value: string): string | undefined {
  if (value.length > 1000 || path.isAbsolute(value) || !PATH_LIKE.test(value)) return undefined;
  const normalized = path.posix.normalize(value).replace(/^\.\/+/, '');
  if (normalized === '..' || normalized.startsWith('../')) return undefined;
  return normalized;
}

/**
 * Deep walk of every string in the project document that could name a project file. Robust to new fields:
 * no schema knowledge beyond the owner (node / asset / timeline) and the soft `frameTakes` history list.
 * Callers look up the paths they care about; strings that are not files simply never match.
 */
export function collectMediaReferences(project: FilmProject): Map<string, MediaRef[]> {
  const refs = new Map<string, MediaRef[]>();
  const walk = (value: unknown, segments: string[], soft: boolean) => {
    if (typeof value === 'string') {
      const relPath = candidatePath(value);
      if (!relPath) return;
      const [root, ownerId] = segments;
      const ref: MediaRef = {
        field: segments.join('.'),
        ...(root === 'nodes' ? { nodeId: ownerId } : {}),
        ...(root === 'assets' ? { assetId: ownerId } : {}),
        ...(root === 'timelines' ? { timelineId: ownerId } : {}),
        soft,
      };
      const list = refs.get(relPath);
      if (list) list.push(ref); else refs.set(relPath, [ref]);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, [...segments, String(index)], soft));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (SKIPPED_KEYS.has(key)) continue;
        if (key === 'takes' && segments.at(-1) === 'keyframes' && Array.isArray(child)) {
          const keys = project.nodes[segments[1]]?.keyframes;
          const protectedIds = [keys?.selection.startFrameId, keys?.selection.endFrameId, keys?.approval?.startFrameId, keys?.approval?.endFrameId];
          child.forEach((frame, i) => walk(frame, [...segments, key, String(i)], !protectedIds.includes(frame.id)));
          continue;
        }
        walk(child, [...segments, key], soft || key === 'frameTakes');
      }
    }
  };
  const { projectRoot: _root, ...document } = project as FilmProject & Record<string, unknown>;
  walk(document, [], false);
  return refs;
}

/** References that keep `relPath` in use (non-soft), optionally ignoring refs owned by `exceptNodeId`. */
export function hardReferences(refs: Map<string, MediaRef[]>, relPath: string, exceptNodeId?: string): MediaRef[] {
  return (refs.get(relPath) ?? []).filter(ref => !ref.soft && (!exceptNodeId || ref.nodeId !== exceptNodeId));
}
