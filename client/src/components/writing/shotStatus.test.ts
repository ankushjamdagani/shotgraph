import { describe, expect, it } from 'vitest';
import type { SceneShotEntry } from './pipelineFlowModel';
import { shotBadge, shotStatus } from './shotStatus';

const shot = (over: Record<string, unknown> = {}) =>
  ({
    plan: { id: 'a', action: 'Door opens', notes: '' },
    status: { state: 'draft', label: 'Draft' },
    rehearsalState: 'none',
    bestLayer: 'slate',
    hasFrames: false,
    ...over,
    dots: { sketch: false, previs: false, keyframe: false, take: false, ...(over.dots as object) },
  }) as unknown as SceneShotEntry;
const undescribed = { id: 'a', action: ' ', notes: '' };

describe('shotStatus', () => {
  it.each([
    ['Describe', 'plan', { plan: undescribed }],
    ['Describe', 'plan', { plan: undescribed, rehearsalState: 'draft' }],
    ['Set up camera', 'plan', {}],
    ['Setting up the camera', 'previs', { cameraJob: { state: 'working' } }],
    ['No camera', 'plan', { cameraJob: { state: 'failed', error: 'No answer.' } }],
    ['Check camera', 'previs', { rehearsalState: 'draft' }],
    ['Make a frame', 'shots', { rehearsalState: 'approved' }],
    ['Make a frame', 'shots', { plan: { id: 'a', action: 'Ring', noCamera: true } }],
    ['Approve frame', 'shots', { rehearsalState: 'approved', hasFrames: true }],
    ['Making the frame', 'shots', { rehearsalState: 'approved', frameJob: { state: 'working' } }],
    ['No frame', 'shots', { rehearsalState: 'approved', frameJob: { state: 'failed' } }],
    ['Making the take', 'shots', { hasFrames: true, dots: { keyframe: true }, takeJob: { state: 'working' } }],
    ['No take', 'shots', { hasFrames: true, dots: { keyframe: true }, takeJob: { state: 'failed' } }],
    ['Make a take', 'shots', { rehearsalState: 'approved', hasFrames: true, dots: { keyframe: true } }],
    ['Pick a take', 'shots', { hasFrames: true, dots: { keyframe: true, take: true } }],
    ['Done', 'shots', { bestLayer: 'take', dots: { take: true } }],
    ['Needs a look', 'previs', { rehearsalState: 'stale', bestLayer: 'take', dots: { take: true } }],
    ['Needs a look', 'shots', { status: { state: 'stale' }, shotNode: { sourceRehearsal: { id: 'r' } } }],
    ['Needs a look', 'shots', { bestLayer: 'take', dots: { keyframe: true, take: true }, behind: 'frame' }],
    ['Working', 'shots', { status: { state: 'running' } }],
    ['Failed', 'shots', { status: { state: 'failed' } }],
  ])('%s, on the %s step', (label, step, over) => {
    expect(shotStatus(shot(over))).toMatchObject({ label, step });
  });

  it('says nothing about progress just because a Shot exists', () => {
    const made = shot({ plan: undescribed, shotNode: { id: 's', isStale: true }, status: { state: 'stale', label: 'Stale' } });
    expect(shotStatus(made).label).toBe('Describe');
  });
});

describe('shotBadge', () => {
  it.each([
    [null, { bestLayer: 'take', dots: { take: true } }],
    ['Pick a take', { dots: { take: true, keyframe: true } }],
    ['Keyframe', { bestLayer: 'keyframe', hasFrames: true }],
    ['Not approved', { hasFrames: true, rehearsalState: 'approved' }],
    ['Camera', { rehearsalState: 'approved' }],
    ['Check camera', { rehearsalState: 'draft' }],
    ['Sketch', {}],
    ['Needs a look', { rehearsalState: 'stale', bestLayer: 'take' }],
    ['No frame', { frameJob: { state: 'failed' } }],
  ] as const)('shows %s', (label, over) => {
    expect(shotBadge(shot(over), false)).toBe(label);
  });

  it('puts a draft still ahead of the sketch', () => {
    expect(shotBadge(shot({ bestLayer: 'sketch' }), true)).toBe('Check camera');
  });
});
