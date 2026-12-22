import { describe, expect, it } from 'vitest';
import { shootStep, type ShootStepInput } from './shootStep';

const base: ShootStepInput = {
  source: 'ai',
  hasStartFrame: false,
  startApproved: false,
  endWanted: false,
  hasEndFrame: false,
  endApproved: false,
  hasTakes: false,
  selectedTakeIsCode: false,
  workingFrame: false,
  workingTake: false,
  rehearsalKind: 'adopted',
  approvalStatus: 'none',
};

describe('shootStep', () => {
  it('offers Generate frame and Import a frame when there is no start frame', () => {
    expect(shootStep(base).action).toEqual({
      kind: 'generate_frame',
      which: 'start',
      label: 'Generate frame',
      secondaryLabel: 'Import a frame',
      useModelPicker: 'image',
    });
  });

  it('offers Approve frame and Generate another frame when start frame is not approved', () => {
    expect(shootStep({ ...base, hasStartFrame: true }).action).toEqual({
      kind: 'approve_frame',
      which: 'start',
      label: 'Approve frame',
      secondaryLabel: 'Generate another frame',
      useModelPicker: 'image',
    });
  });

  it('walks through the same two steps for the end frame when wanted', () => {
    const startOk: ShootStepInput = { ...base, hasStartFrame: true, startApproved: true, endWanted: true, approvalStatus: 'incomplete' };
    expect(shootStep(startOk).action).toMatchObject({ kind: 'generate_frame', which: 'end', label: 'Generate frame' });
    expect(shootStep({ ...startOk, hasEndFrame: true }).action).toMatchObject({ kind: 'approve_frame', which: 'end', label: 'Approve frames' });
    expect(shootStep({ ...startOk, startApproved: false }).action).toMatchObject({ kind: 'generate_frame', which: 'end' });
  });

  it('offers Generate take when approved with no takes, and Generate another take when a take exists', () => {
    const approved: ShootStepInput = { ...base, hasStartFrame: true, startApproved: true, approvalStatus: 'approved' };
    expect(shootStep(approved).action).toMatchObject({ kind: 'generate_take', label: 'Generate take', fresh: false });
    expect(shootStep({ ...approved, hasTakes: true }).action).toMatchObject({
      kind: 'generate_another_take',
      label: 'Generate another take',
      fresh: true,
    });
  });

  it('shows working states for frame and take with elapsed time and cancel', () => {
    expect(shootStep({ ...base, workingFrame: true }).action).toEqual({
      kind: 'working_frame',
      label: 'Generating frame…',
      canCancel: false,
    });
    expect(shootStep({ ...base, workingTake: true, takeElapsedSec: 42, canCancelTake: true }).action).toEqual({
      kind: 'working_take',
      label: 'Generating take… 0:42',
      canCancel: true,
    });
  });

  it('handles code animation and import sources', () => {
    expect(shootStep({ ...base, source: 'code' }).action).toEqual({ kind: 'create_code', label: 'Create code animation' });
    expect(shootStep({ ...base, source: 'code', selectedTakeIsCode: true }).action).toEqual({
      kind: 'open_code',
      label: 'Open code animation',
    });
    expect(shootStep({ ...base, source: 'import' }).action).toEqual({ kind: 'choose_file', label: 'Choose a file' });
  });

  it('surfaces flags in priority order (outdated rehearsal, frame camera, frame plan, take frame, take camera) and blocks Generate take while frame is flagged', () => {
    const approvedWithTake: ShootStepInput = {
      ...base,
      hasStartFrame: true,
      startApproved: true,
      hasTakes: true,
      approvalStatus: 'approved',
    };

    const outdated = shootStep({
      ...approvedWithTake,
      rehearsalKind: 'outdated',
      takeFlag: 'camera_changed',
    });
    expect(outdated.flag).toEqual({
      kind: 'rehearsal_outdated',
      message: 'The scene changed since this camera was approved.',
      actionLabel: 'Open Previs',
    });
    expect(outdated.disabledByFlag).toBe(true);

    const frameCam = shootStep({
      ...approvedWithTake,
      rehearsalKind: 'update_available',
      approvalStatus: 'stale',
      takeFlag: 'frame_changed',
    });
    expect(frameCam.flag?.kind).toBe('frame_camera');
    expect(frameCam.flag?.message).toBe('The camera changed after this frame.');
    expect(frameCam.disabledByFlag).toBe(true);

    const framePlan = shootStep({
      ...approvedWithTake,
      approvalStatus: 'stale',
      takeFlag: 'camera_changed',
    });
    expect(framePlan.flag?.kind).toBe('frame_plan');
    expect(framePlan.flag?.message).toBe('The plan changed after this frame.');
    expect(framePlan.disabledByFlag).toBe(true);

    const takeFrame = shootStep({ ...approvedWithTake, takeFlag: 'frame_changed' });
    expect(takeFrame.flag?.kind).toBe('take_frame');
    expect(takeFrame.flag?.message).toBe('The frame changed after this take.');
    expect(takeFrame.disabledByFlag).toBe(false);

    const takeCamera = shootStep({ ...approvedWithTake, takeFlag: 'camera_changed' });
    expect(takeCamera.flag?.kind).toBe('take_camera');
    expect(takeCamera.flag?.message).toBe('The camera changed after this take.');
    expect(takeCamera.disabledByFlag).toBe(false);
  });
});
