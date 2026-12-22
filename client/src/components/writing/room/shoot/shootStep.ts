export type ShootSource = 'ai' | 'code' | 'import';

export type ShootFlag =
  | { kind: 'rehearsal_outdated'; message: string; actionLabel: 'Open Previs' }
  | { kind: 'frame_camera'; message: string; canKeep: true; redoKind: 'frame' }
  | { kind: 'frame_plan'; message: string; canKeep: true; redoKind: 'frame' }
  | { kind: 'take_frame'; message: string; canKeep: true; redoKind: 'take' }
  | { kind: 'take_camera'; message: string; canKeep: true; redoKind: 'take' };

export type ShootMainAction =
  | { kind: 'generate_frame'; which: 'start' | 'end'; label: 'Generate frame'; secondaryLabel: 'Import a frame'; useModelPicker: 'image' }
  | { kind: 'approve_frame'; which: 'start' | 'end'; label: 'Approve frame' | 'Approve frames'; secondaryLabel: 'Generate another frame'; useModelPicker: 'image' }
  | { kind: 'generate_take'; label: 'Generate take'; fresh: false; useModelPicker: 'video' }
  | { kind: 'generate_another_take'; label: 'Generate another take'; fresh: true; useModelPicker: 'video' }
  | { kind: 'working_frame'; label: 'Generating frame…'; canCancel: false }
  | { kind: 'working_take'; label: string; canCancel: boolean }
  | { kind: 'create_code'; label: 'Create code animation' }
  | { kind: 'open_code'; label: 'Open code animation' }
  | { kind: 'choose_file'; label: 'Choose a file' };

export interface ShootStepInput {
  source: ShootSource;
  hasStartFrame: boolean;
  startApproved: boolean;
  endWanted: boolean;
  hasEndFrame: boolean;
  endApproved: boolean;
  hasTakes: boolean;
  selectedTakeIsCode: boolean;
  workingFrame: boolean;
  workingTake: boolean;
  takeElapsedSec?: number;
  canCancelTake?: boolean;
  rehearsalKind: 'unrehearsed' | 'adopted' | 'update_available' | 'outdated';
  approvalStatus: 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';
  approvalReasons?: string[];
  takeFlag?: 'current' | 'frame_changed' | 'camera_changed' | 'imported';
}

export interface ShootStepResult {
  flag?: ShootFlag;
  action: ShootMainAction;
  disabledByFlag?: boolean;
}

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function resolveShootFlag(input: ShootStepInput): ShootFlag | undefined {
  if (input.rehearsalKind === 'outdated') {
    return {
      kind: 'rehearsal_outdated',
      message: 'The scene changed since this camera was approved.',
      actionLabel: 'Open Previs',
    };
  }

  const frameFlagged = input.approvalStatus === 'stale' || input.approvalStatus === 'reconfirm';
  if (frameFlagged || (input.startApproved && input.rehearsalKind === 'update_available')) {
    const cameraChanged =
      input.rehearsalKind === 'update_available' ||
      input.approvalReasons?.some((r) => /rehearsal/i.test(r));
    if (cameraChanged) {
      return {
        kind: 'frame_camera',
        message: 'The camera changed after this frame.',
        canKeep: true,
        redoKind: 'frame',
      };
    }
    return {
      kind: 'frame_plan',
      message: 'The plan changed after this frame.',
      canKeep: true,
      redoKind: 'frame',
    };
  }

  if (input.takeFlag === 'frame_changed') {
    return {
      kind: 'take_frame',
      message: 'The frame changed after this take.',
      canKeep: true,
      redoKind: 'take',
    };
  }

  if (input.takeFlag === 'camera_changed') {
    return {
      kind: 'take_camera',
      message: 'The camera changed after this take.',
      canKeep: true,
      redoKind: 'take',
    };
  }

  return undefined;
}

export function shootStep(input: ShootStepInput): ShootStepResult {
  const flag = resolveShootFlag(input);

  if (input.source === 'code') {
    return {
      flag,
      action: input.selectedTakeIsCode
        ? { kind: 'open_code', label: 'Open code animation' }
        : { kind: 'create_code', label: 'Create code animation' },
    };
  }

  if (input.source === 'import') {
    return {
      flag,
      action: { kind: 'choose_file', label: 'Choose a file' },
    };
  }

  if (input.workingFrame) {
    return {
      flag,
      action: { kind: 'working_frame', label: 'Generating frame…', canCancel: false },
    };
  }

  if (input.workingTake) {
    return {
      flag,
      action: {
        kind: 'working_take',
        label: `Generating take… ${formatElapsed(input.takeElapsedSec ?? 0)}`,
        canCancel: Boolean(input.canCancelTake),
      },
    };
  }

  if (!input.hasStartFrame) {
    return {
      flag,
      action: {
        kind: 'generate_frame',
        which: 'start',
        label: 'Generate frame',
        secondaryLabel: 'Import a frame',
        useModelPicker: 'image',
      },
    };
  }

  // Both frames are approved together, so a wanted end frame has to exist first.
  if (input.endWanted && !input.hasEndFrame) {
    return {
      flag,
      action: {
        kind: 'generate_frame',
        which: 'end',
        label: 'Generate frame',
        secondaryLabel: 'Import a frame',
        useModelPicker: 'image',
      },
    };
  }

  if (!input.startApproved || (input.endWanted && !input.endApproved)) {
    return {
      flag,
      action: {
        kind: 'approve_frame',
        which: input.startApproved ? 'end' : 'start',
        label: input.endWanted ? 'Approve frames' : 'Approve frame',
        secondaryLabel: 'Generate another frame',
        useModelPicker: 'image',
      },
    };
  }

  const frameFlagActive =
    flag?.kind === 'rehearsal_outdated' ||
    flag?.kind === 'frame_camera' ||
    flag?.kind === 'frame_plan';

  if (input.hasTakes) {
    return {
      flag,
      disabledByFlag: frameFlagActive,
      action: {
        kind: 'generate_another_take',
        label: 'Generate another take',
        fresh: true,
        useModelPicker: 'video',
      },
    };
  }

  return {
    flag,
    disabledByFlag: frameFlagActive,
    action: {
      kind: 'generate_take',
      label: 'Generate take',
      fresh: false,
      useModelPicker: 'video',
    },
  };
}
