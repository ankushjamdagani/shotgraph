import { describe, expect, it } from 'vitest';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { VersionNode } from '../../../../types';
import type { KeyframesStatusResponse } from '../ShotFramesPanel';
import { planDuration, planStatus } from './planStatus';

function makePlan(overrides: Partial<ShotPlan> = {}): ShotPlan {
  return {
    id: 'plan-1',
    action: 'Mara crosses to the window.',
    notes: '',
    shotType: 'MS',
    ...overrides,
  };
}

function makeShot(overrides: Partial<VersionNode> = {}): VersionNode {
  return {
    id: 'shot-1',
    parentId: null,
    stage: 'shot',
    title: 'Shot 1',
    versionLabel: 'v1',
    position: { x: 0, y: 0 },
    prompt: '',
    artifacts: {},
    modelEngine: 'external',
    metadata: { createdAt: '2026-01-01T00:00:00.000Z', status: 'ready' },
    ...overrides,
  };
}

function makeStatus(overrides: Partial<KeyframesStatusResponse> = {}): KeyframesStatusResponse {
  return {
    approval: { status: 'none', reasons: [] },
    takes: {},
    composition: {},
    rehearsal: { kind: 'unrehearsed' },
    ...overrides,
  };
}

describe('planStatus', () => {
  it('derives draft and ready spec states', () => {
    expect(planStatus(makePlan({ action: '' })).spec).toBe('draft');
    expect(planStatus(makePlan({ shotType: undefined })).spec).toBe('draft');
    expect(planStatus(makePlan()).spec).toBe('ready');
  });

  it('derives previs none, unrehearsed, approved, and stale states', () => {
    const plan = makePlan();
    expect(planStatus(plan).previs).toBe('none');
    expect(planStatus(plan, makeShot()).previs).toBe('unrehearsed');
    expect(
      planStatus(
        plan,
        makeShot({ sourceRehearsal: { id: 'reh-1', durationSec: 4, fps: 24, aspectRatio: '16:9', camera: {} } as any }),
      ).previs,
    ).toBe('approved');
    expect(planStatus(plan, makeShot(), undefined, makeStatus({ rehearsal: { kind: 'adopted' } })).previs).toBe('approved');
    expect(planStatus(plan, makeShot(), undefined, makeStatus({ rehearsal: { kind: 'outdated' } })).previs).toBe('stale');
    expect(planStatus(plan, makeShot(), 'stale').previs).toBe('stale');
    expect(planStatus(plan, makeShot(), 'approved').previs).toBe('approved');
  });

  it('derives frames none, working, approved, stale, and incomplete states', () => {
    const plan = makePlan();
    expect(planStatus(plan).frames).toBe('none');
    expect(
      planStatus(
        plan,
        makeShot({
          keyframes: {
            takes: [{ id: 't1', mediaUrl: '/t1.png', source: 'generated', createdAt: '2026-01-01T00:00:00.000Z', kind: 'keyframe', which: 'start' }],
            selection: {},
          },
        }),
      ).frames,
    ).toBe('working');
    expect(
      planStatus(
        plan,
        makeShot({
          keyframes: {
            takes: [],
            selection: {},
            approval: { startFrameId: 't1', approvedAt: '2026-01-01T00:00:00.000Z' },
          },
        }),
        undefined,
        makeStatus({ approval: { status: 'approved', reasons: [] } }),
      ).frames,
    ).toBe('approved');
    expect(
      planStatus(plan, makeShot(), undefined, makeStatus({ approval: { status: 'stale', reasons: [] } })).frames,
    ).toBe('stale');
    expect(
      planStatus(
        makePlan({ endFrame: 'wanted' }),
        makeShot({
          keyframes: {
            takes: [],
            selection: {},
            approval: { startFrameId: 't1', approvedAt: '2026-01-01T00:00:00.000Z' },
          },
        }),
        undefined,
        makeStatus({ approval: { status: 'approved', reasons: [] } }),
      ).frames,
    ).toBe('incomplete');
  });
});

describe('planDuration', () => {
  it('counts only inCut plans and defaults duration to 4 seconds', () => {
    const plans: ShotPlan[] = [
      makePlan({ id: 'p1', duration: undefined }),
      makePlan({ id: 'p2', duration: 6, coverageGroupId: 'g1', coverageDefault: true }),
      makePlan({ id: 'p3', duration: 10, coverageGroupId: 'g1' }),
    ];
    expect(planDuration(plans)).toBe(10);
  });
});
