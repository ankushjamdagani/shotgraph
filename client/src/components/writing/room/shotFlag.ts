/** What a shot was made from and is older than. One at a time, the earliest first. */
export type ShotFlag =
  | { kind: 'rehearsal_outdated'; message: string }
  | { kind: 'frame_camera' | 'frame_plan'; redoKind: 'frame' }
  | { kind: 'take_frame' | 'take_camera'; redoKind: 'take' };

export function shotFlag(input: {
  startApproved: boolean;
  rehearsalKind: 'unrehearsed' | 'adopted' | 'update_available' | 'outdated';
  approvalStatus: 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';
  /** Another camera counts now than when the frame was approved. */
  cameraChanged?: boolean;
  /** Of the take on screen. */
  takeFlag?: 'current' | 'frame_changed' | 'camera_changed' | 'imported';
}): ShotFlag | undefined {
  if (input.rehearsalKind === 'outdated') return { kind: 'rehearsal_outdated', message: 'The scene changed after the camera' };
  const newerCamera = input.rehearsalKind === 'update_available';
  if (input.approvalStatus === 'stale' || input.approvalStatus === 'reconfirm' || (input.startApproved && newerCamera)) {
    return { kind: newerCamera || input.cameraChanged ? 'frame_camera' : 'frame_plan', redoKind: 'frame' };
  }
  if (input.takeFlag === 'frame_changed') return { kind: 'take_frame', redoKind: 'take' };
  if (input.takeFlag === 'camera_changed') return { kind: 'take_camera', redoKind: 'take' };
  return undefined;
}
