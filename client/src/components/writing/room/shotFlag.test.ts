import { expect, it } from 'vitest';
import { shotFlag } from './shotFlag';

const approved = { startApproved: true, rehearsalKind: 'adopted', approvalStatus: 'approved' } as const;

it('names the earliest thing that is older: the camera, then the frame, then the take', () => {
  expect(shotFlag(approved)).toBeUndefined();
  expect(shotFlag({ ...approved, rehearsalKind: 'outdated', takeFlag: 'camera_changed' })?.kind).toBe('rehearsal_outdated');
  expect(shotFlag({ ...approved, rehearsalKind: 'update_available', approvalStatus: 'stale', takeFlag: 'frame_changed' })?.kind).toBe('frame_camera');
  expect(shotFlag({ ...approved, approvalStatus: 'stale', takeFlag: 'camera_changed' })?.kind).toBe('frame_plan');
  expect(shotFlag({ ...approved, takeFlag: 'frame_changed' })?.kind).toBe('take_frame');
  expect(shotFlag({ ...approved, takeFlag: 'camera_changed' })?.kind).toBe('take_camera');
  expect(shotFlag({ ...approved, takeFlag: 'imported' })).toBeUndefined();
});

it('blames the camera only when another one counts than at approval', () => {
  expect(shotFlag({ ...approved, approvalStatus: 'stale', cameraChanged: true })?.kind).toBe('frame_camera');
  expect(shotFlag({ ...approved, approvalStatus: 'stale', cameraChanged: false })?.kind).toBe('frame_plan');
});
