import { resolvePlan } from '../../../../../server/src/domain/shotPlan';
import { currentGenerationRehearsal } from '../../../../../server/src/services/rehearsalContext';
import type { FilmProject, VersionNode } from '../../../types';
import { describeJob, isActiveProjectJob, type ProjectJob } from '../../activity/projectJobs';

export type NodeState = 'empty' | 'draft' | 'approved' | 'stale' | 'running' | 'failed';

export interface NodeNextAction {
  label: string;
  nodeId: string;
  tab?: string;
}

/** Frame-approval status the server computes per Shot (`GET /api/projects/:id/shot-approvals`). */
export type ShotApproval = 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';

/** Project-wide lookups computed once per render, not once per node. */
export interface NodeStatusContext {
  /** Usable takes by Shot id (see `indexShotTakes`). */
  takesByShot?: ReadonlyMap<string, VersionNode[]>;
  /** Server frame-approval status by Shot id; absent while loading. */
  shotApprovals?: Readonly<Record<string, ShotApproval>>;
}

export interface NodeStatus {
  state: NodeState;
  label: string;
  detail?: string;
  next?: NodeNextAction;
}

function firstLine(value?: string): string | undefined {
  if (!value) return undefined;
  const line = value.split(/\r?\n/).find((entry) => entry.trim().length > 0)?.trim();
  return line || undefined;
}

/** True when a value holds anything a person authored: text, a list entry or a nested field. */
function hasValue(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number' || typeof value === 'boolean') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object' && depth < 3) {
    return Object.values(value).some((entry) => hasValue(entry, depth + 1));
  }
  return false;
}

function hasAuthoredContent(node: VersionNode): boolean {
  return Boolean(node.prompt?.trim())
    || hasValue(node.artifacts)
    || hasValue(node.treatment)
    || Boolean(node.moodboard?.length)
    || Boolean(node.styleFrames?.length)
    || Boolean(node.shotList?.length)
    || Boolean(node.soundItems?.length);
}

/** Non-archived video take nodes belonging to a Shot that have rendered media. */
export function usableShotTakes(project: FilmProject, shotNodeId: string): VersionNode[] {
  return Object.values(project.nodes ?? {}).filter(
    (take) =>
      take.parentId === shotNodeId &&
      take.stage === 'footage' &&
      !take.videoTakeArchived &&
      Boolean(take.artifacts?.mediaUrl),
  );
}

/** Usable takes of every Shot in one pass over the project. */
export function indexShotTakes(project: FilmProject): Map<string, VersionNode[]> {
  const index = new Map<string, VersionNode[]>();
  for (const take of Object.values(project.nodes ?? {})) {
    if (!take.parentId || take.stage !== 'footage' || take.videoTakeArchived || !take.artifacts?.mediaUrl) continue;
    const list = index.get(take.parentId);
    if (list) list.push(take);
    else index.set(take.parentId, [take]);
  }
  return index;
}

/** The job a card should report: an active one first, else the newest finished one unless its result is already a node. */
export function jobForNode(project: FilmProject, jobs: readonly ProjectJob[], nodeId: string): ProjectJob | undefined {
  const own = jobs.filter((job) => job.nodeId === nodeId);
  const active = own.find(isActiveProjectJob);
  if (active) return active;
  const latest = own.reduce<ProjectJob | undefined>(
    (newest, job) => (!newest || (job.updatedAt ?? job.startedAt) > (newest.updatedAt ?? newest.startedAt) ? job : newest),
    undefined,
  );
  return latest && !project.nodes['node_comfy_' + latest.id] ? latest : undefined;
}

/** Derive the single canonical status badge, detail, and next action for a graph node. */
export function nodeStatus(project: FilmProject, node: VersionNode, job?: ProjectJob, context: NodeStatusContext = {}): NodeStatus {
  if (
    (job && isActiveProjectJob(job)) ||
    node.status === 'generating' ||
    node.metadata?.status === 'generating'
  ) {
    return {
      state: 'running',
      label: 'Running',
      ...(job ? { detail: describeJob(job) } : {}),
    };
  }

  if (
    job?.status === 'failed' ||
    node.status === 'error' ||
    node.metadata?.status === 'error'
  ) {
    const detail = firstLine(job?.error) ?? firstLine(node.metadata?.errorLog);
    return {
      state: 'failed',
      label: 'Failed',
      ...(detail ? { detail } : {}),
    };
  }

  if (node.stage === 'previs') {
    // One Previs holds every shot of its Scene: it is approved when every shot plan has a current rehearsal.
    const plans = project.nodes[node.parentId ?? '']?.shotList ?? [];
    const approvedIds = Object.entries(node.previsShots ?? {}).filter(([, shot]) => shot.approvedRehearsal).map(([planId]) => planId);
    const current = approvedIds.filter(planId => currentGenerationRehearsal(project, node, planId));
    if (node.isStale || current.length < approvedIds.length) {
      return {
        state: 'stale',
        label: 'Stale',
        ...(node.staleReason ? { detail: node.staleReason } : {}),
        next: { label: 'Review changes', nodeId: node.id, tab: 'spline' },
      };
    }
    if (plans.length > 0 && plans.every(plan => current.includes(plan.id))) {
      return { state: 'approved', label: 'Approved' };
    }
    return {
      state: 'draft',
      label: 'Draft',
      ...(plans.length > 0 ? { detail: `${current.length} of ${plans.length} shots approved` } : {}),
      next: { label: 'Approve rehearsal', nodeId: node.id, tab: 'spline' },
    };
  }

  if (node.stage === 'shot') {
    const resolved = resolvePlan(project.nodes, node.id);
    const previs = resolved?.previs;
    const rehearsal = currentGenerationRehearsal(project, previs, resolved?.plan.id);
    const ready = Boolean(rehearsal && rehearsal.id === node.sourceRehearsal?.id);
    if (!ready) {
      return {
        state: 'stale',
        label: 'Stale',
        ...(node.staleReason ? { detail: node.staleReason } : {}),
        ...(previs ? { next: { label: 'Review Previs', nodeId: previs.id } } : {}),
      };
    }
    if (node.isStale) {
      return {
        state: 'stale',
        label: 'Stale',
        ...(node.staleReason ? { detail: node.staleReason } : {}),
      };
    }

    const takes = context.takesByShot?.get(node.id) ?? usableShotTakes(project, node.id);
    if (takes.some((take) => take.id === node.preferredVideoTakeId)) {
      return { state: 'approved', label: 'Approved' };
    }
    if (takes.length > 0) {
      return {
        state: 'draft',
        label: 'Draft',
        next: { label: 'Choose a take', nodeId: node.id, tab: 'takes' },
      };
    }

    if ((node.keyframes?.takes ?? []).length === 0) {
      return {
        state: 'draft',
        label: 'Draft',
        next: { label: 'Generate keyframe', nodeId: node.id, tab: 'frames' },
      };
    }
    // The server's verdict when loaded; before that, a recorded approval counts.
    const approval: ShotApproval = context.shotApprovals?.[node.id] ?? (node.keyframes?.approval ? 'approved' : 'none');
    if (approval === 'stale' || approval === 'reconfirm') {
      return {
        state: 'stale',
        label: 'Stale',
        detail: 'Frame inputs changed since approval',
        next: { label: 'Re-approve frames', nodeId: node.id, tab: 'frames' },
      };
    }
    if (approval !== 'approved') {
      return {
        state: 'draft',
        label: 'Draft',
        next: { label: 'Approve frames', nodeId: node.id, tab: 'frames' },
      };
    }
    return {
      state: 'draft',
      label: 'Draft',
      next: { label: 'Generate take', nodeId: node.id, tab: 'generate' },
    };
  }

  if (node.stage === 'scene' && node.orphaned) {
    return {
      state: 'stale',
      label: 'Orphan',
      detail: node.staleReason || 'Script scene deleted',
      next: { label: 'Delete or re-link…', nodeId: node.id },
    };
  }

  if (node.isStale) {
    return {
      state: 'stale',
      label: 'Stale',
      ...(node.staleReason ? { detail: node.staleReason } : {}),
      ...(node.stage === 'story' ? { next: { label: 'Review idea change', nodeId: node.id } } : {}),
    };
  }

  if (node.stage === 'treatment') {
    const hasApprovedStyleFrames = (node.styleFrames ?? []).some((frame) => frame.approved);
    const authored = hasAuthoredContent(node);
    const base = authored
      ? ({ state: 'draft', label: 'Draft' } as const)
      : ({ state: 'empty', label: 'Empty' } as const);
    return hasApprovedStyleFrames
      ? base
      : { ...base, next: { label: 'Generate style frames', nodeId: node.id } };
  }

  return hasAuthoredContent(node)
    ? { state: 'draft', label: 'Draft' }
    : { state: 'empty', label: 'Empty' };
}
