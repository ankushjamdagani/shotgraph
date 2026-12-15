import { expect, it } from 'vitest';
import { frameFreshness, keyframeApprovalFreshness } from '../../src/services/frameFreshness.js';
import { buildStoryboardFramePrompt, resolveKeyframeComposition } from '../../src/services/storyboardFramePrompt.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import type { StoryboardFrame } from '../../src/domain/storyboard.js';
import { shotProject } from '../helpers/shotProject.js';

function fixture() {
  const project = shotProject();
  const board = project.nodes.board_1;
  const panel = board.storyboardPanels![0];
  const previs = project.nodes.previs_1;
  const approved = previs.approvedRehearsal!;
  previs.shotContextOverrides = { ...approved.camera };
  approved.context = resolveRehearsalContext(project, board, panel, '16:9', previs);
  function generate(which: 'start' | 'end'): StoryboardFrame {
    const composition = resolveKeyframeComposition(project, board, panel, which);
    expect(composition?.which).toBe(which);
    const { panelSignature, promptHash } = buildStoryboardFramePrompt({
      project, node: board, panel, composition, style: 'storyboard_sketch', supportedAspectRatios: [],
    });
    return { id: which, which, mediaUrl: which + '.png', createdAt: 'today', source: 'generated', panelSignature, promptHash };
  }
  return { project, board, panel, generate };
}

it('distinguishes missing, imported, changed signature, absent or changed prompt hash and fresh frames', () => {
  const { project, board, panel, generate } = fixture();
  const check = (frame?: StoryboardFrame) => frameFreshness(project, board, panel, frame, 'start', {});
  const frame = generate('start');
  expect(check()).toBe('missing');
  expect(check({ ...frame, source: 'imported', promptHash: undefined })).toBe('imported');
  expect(check({ ...frame, panelSignature: 'old' })).toBe('stale');
  expect(check({ ...frame, promptHash: undefined })).toBe('stale');
  expect(check({ ...frame, promptHash: 'old' })).toBe('stale');
  expect(check(frame)).toBe('fresh');
});

it('evaluates both approved takes independently from the working pick', () => {
  const { project, board, panel, generate } = fixture();
  const check = () => keyframeApprovalFreshness(project, board, panel);
  panel.keyframeApproval = undefined;
  expect(check()).toBeUndefined();
  panel.frameTakes = [generate('start'), generate('end')];
  panel.keyframeApproval = { startFrameId: 'start', endFrameId: 'end', approvedAt: 'today' };
  expect(check()).toEqual({ startFrameId: 'start', start: 'fresh', endFrameId: 'end', end: 'fresh' });
  panel.frameTakes.shift();
  expect(check()).toMatchObject({ start: 'missing', end: 'fresh' });
  panel.keyframeApproval.startFrameId = 'end';
  expect(check()?.start).toBe('missing');
});
