import { inCut, shotPlanSchema, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { shotSpecFromPanel } from '../../../../../../server/src/domain/shotSpec';
import type { VersionNode } from '../../../../types';
import type { KeyframesStatusResponse } from '../ShotFramesPanel';

export function planDuration(plans: ShotPlan[]) {
  return plans.filter(inCut).reduce((sum, plan) => sum + (plan.duration ?? 4), 0);
}

export function planStatus(plan: ShotPlan, shot?: VersionNode, rehearsal?: 'approved' | 'stale', status?: KeyframesStatusResponse) {
  const spec = !plan.shotSize?.trim() || !plan.action.trim() ? 'draft'
    : !shotPlanSchema.safeParse(plan).success || shotSpecFromPanel(plan).unparsed.length ? 'invalid' : 'ready';
  const kind = status?.rehearsal.kind;
  const previs = rehearsal ?? (kind === 'outdated' || kind === 'update_available' ? 'stale'
    : kind === 'adopted' || shot?.sourceRehearsal ? 'approved' : shot ? 'unrehearsed' : 'none');
  const keys = shot?.keyframes;
  const approval = status?.approval.status ?? (keys?.approval ? 'approved' : 'none');
  const missingEnd = (keys?.endFrame ?? plan.endFrame) === 'wanted' && !keys?.approval?.endFrameId;
  const frames = ['stale', 'reconfirm', 'invalid'].includes(approval) ? 'stale'
    : approval === 'incomplete' || missingEnd ? 'incomplete'
    : approval === 'approved' ? 'approved'
    : keys?.takes.length ? 'working' : 'none';
  return { spec, previs, frames };
}
