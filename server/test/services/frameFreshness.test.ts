import { cameraOf } from '../helpers/cameras.js';
import { planSignature, shotFingerprint } from '../../src/domain/shotBundleReadiness.js';
import { takeFlag } from '../../src/domain/takeFreshness.js';
import { expect, it } from 'vitest';
import { shotKeyframeFreshness, shotApprovalState } from '../../src/services/frameFreshness.js';
import { continuityReferenceFrames, buildStoryboardFramePrompt, resolveShotComposition } from '../../src/services/storyboardFramePrompt.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import type { StoryboardFrame } from '../../src/domain/storyboard.js';
import { shotProject } from '../helpers/shotProject.js';

function fixture() {
  const project = shotProject();
  const board = project.nodes.board_1;
  const panel = board.shotList![0];
  const previs = project.nodes.previs_1;
  const approved = cameraOf(previs.previsShots!.panel_1).approvedRehearsal!;
  cameraOf(previs.previsShots!.panel_1).camera = { ...approved.camera };
  approved.context = resolveRehearsalContext(project, board, panel, '16:9', previs);
  function generate(which: 'start' | 'end'): StoryboardFrame {
    const composition = resolveShotComposition(project, project.nodes.shot_1, which);
    expect(composition?.which).toBe(which);
    const { panelSignature, promptHash } = buildStoryboardFramePrompt({
      project, node: board, panel, composition, style: 'storyboard_sketch', supportedAspectRatios: [],
    });
    return { id: which, which, kind: 'keyframe', compositionSource: { ...composition!, kind: 'previs', frameUrl: composition!.path }, mediaUrl: which + '.png', createdAt: 'today', source: 'generated', panelSignature, promptHash };
  }
  return { project, board, panel, generate };
}

it('distinguishes missing, imported, changed signature, absent or changed prompt hash and fresh frames', () => {
  const { project, generate } = fixture();
  const check = (frame?: StoryboardFrame) => shotKeyframeFreshness(project, project.nodes.shot_1, frame, 'start');
  const frame = generate('start');
  expect(check()).toBe('missing');
  expect(check({ ...frame, source: 'imported', promptHash: undefined })).toBe('imported');
  expect(check({ ...frame, panelSignature: 'old' })).toBe('stale');
  expect(check({ ...frame, promptHash: undefined })).toBe('stale');
  expect(check({ ...frame, promptHash: 'old' })).toBe('stale');
  expect(check(frame)).toBe('fresh');
});

it('evaluates both approved takes independently from the working pick', () => {
  const { project, generate } = fixture();
  const keys = project.nodes.shot_1.keyframes!;
  const check = () => shotApprovalState(project, project.nodes.shot_1);
  keys.approval = undefined;
  expect(check().status).toBe('none');
  keys.takes = [generate('start'), generate('end')];
  keys.approval = { startFrameId: 'start', endFrameId: 'end', approvedAt: 'today' };
  expect(check()).toEqual({ status: 'approved', reasons: [], start: 'fresh', end: 'fresh' });
  keys.takes.shift();
  expect(check()).toMatchObject({ start: 'missing', end: 'fresh' });
  keys.approval.startFrameId = 'end';
  expect(check()?.start).toBe('missing');
});

it('distinguishes incomplete, invalid, stale and reconfirmation of imported artwork', () => {
  const { project, panel, board, generate } = fixture();
  const shot = project.nodes.shot_1;
  const keys = shot.keyframes!;
  const state = () => shotApprovalState(project, shot);
  keys.endFrame = 'wanted';
  expect(state().status).toBe('incomplete');
  keys.approval!.endFrameId = 'end';
  expect(state().status).toBe('invalid');
  keys.takes.push({ ...generate('end'), promptHash: 'old' });
  expect(state().status).toBe('incomplete');
  keys.endFrame = 'none';
  expect(state().status).toBe('stale');
  delete keys.approval!.endFrameId;
  panel.label = 'New name';
  expect(state().status).toBe('approved');
  keys.takes[0].compositionSource = undefined;
  expect(state()).toMatchObject({ status: 'stale', reasons: ['Rehearsal adopted after this frame was drawn'] });
  keys.takes[0].source = 'imported';
  keys.approval!.planSignature = planSignature(project, board, panel);
  keys.approval!.rehearsalId = shot.sourceRehearsal!.id;
  expect(state().status).toBe('approved');
  panel.action += ' A change';
  expect(state().status).toBe('reconfirm');
  keys.approval!.planSignature = planSignature(project, board, panel);
  shot.sourceRehearsal!.id = 'new';
  expect(state().status).toBe('reconfirm');
  keys.approval!.rehearsalId = 'new';
  keys.approval!.styleConflictFingerprint = 'old';
  expect(state().status).toBe('reconfirm');
});

it('uses approved neighbour pictures for continuity and only falls back to sketches for sketch requests', () => {
  const { project, board, panel } = fixture();
  panel.frame = { id: 'sketch', source: 'imported', createdAt: 'today', mediaUrl: 'assets/sketch.png' };
  const next = { id: 'next', action: 'Continue', notes: '' };
  board.shotList!.push(next);
  const refs = (keyframe: boolean) => continuityReferenceFrames(project, board, next, 'storyboard_sketch', keyframe);
  const keys = project.nodes.shot_1.keyframes!;
  expect(refs(true)).toEqual([keys.takes[0].mediaUrl]);
  expect(refs(false)).toEqual([keys.takes[0].mediaUrl]);
  delete keys.approval;
  expect(refs(true)).toEqual([]);
  expect(refs(false)).toEqual(['assets/sketch.png']);
});

it('allows keptFor to keep stale or reconfirm approvals, but never invalid, missing-end, or style-conflict', () => {
  const { project, panel, generate } = fixture();
  const shot = project.nodes.shot_1;
  const keys = shot.keyframes!;
  keys.takes = [generate('start')];
  keys.approval = { startFrameId: 'start', approvedAt: 'today' };

  panel.action += ' Changed';
  expect(shotApprovalState(project, shot).status).toBe('stale');

  keys.approval.keptFor = shotFingerprint(project, shot.id);
  expect(shotApprovalState(project, shot).status).toBe('approved');

  // Wanted end frame missing stays incomplete even with keptFor
  keys.endFrame = 'wanted';
  expect(shotApprovalState(project, shot).status).toBe('incomplete');
  keys.endFrame = 'none';

  // Style conflict still applies
  const prevTokens = project.styleTokens;
  project.styleTokens = { negativeConstraints: ['warm'] };
  keys.approval.styleConflictFingerprint = 'old';
  expect(shotApprovalState(project, shot).status).toBe('reconfirm');
  delete keys.approval.styleConflictFingerprint;
  project.styleTokens = prevTokens;
  expect(shotApprovalState(project, shot).status).toBe('approved');

  // Invalid (missing frame) never becomes approved
  keys.takes = [];
  expect(shotApprovalState(project, shot).status).toBe('invalid');
});

it('flags generated takes when frames or camera change, and respects keptAgainst', () => {
  const project = shotProject();
  const shot = project.nodes.shot_1;
  const take = {
    ...shot,
    id: 'take_1',
    stage: 'footage' as const,
    parentId: 'shot_1',
    shotId: 'shot_1',
    generatedAgainst: { startFrameId: 'frame_start', rehearsalId: 'rehearsal_1' },
  };
  expect(takeFlag(shot, take)).toBe('current');
  expect(takeFlag(shot, { ...take, generatedAgainst: undefined })).toBe('imported');

  shot.sourceRehearsal!.id = 'rehearsal_2';
  expect(takeFlag(shot, take)).toBe('camera_changed');
  take.keptAgainst = { startFrameId: 'frame_start', rehearsalId: 'rehearsal_2' };
  expect(takeFlag(shot, take)).toBe('current');

  shot.keyframes!.approval!.startFrameId = 'frame_2';
  expect(takeFlag(shot, take)).toBe('frame_changed');
});
