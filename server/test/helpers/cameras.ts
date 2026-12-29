import type { PrevisShot, ShotCamera } from '../../src/services/projectService.js';

/** A shot with one camera, in use. It is approved when it comes with a rehearsal. */
export function oneCamera(camera: Partial<ShotCamera> = {}): PrevisShot {
  const id = camera.id ?? 'cam_1';
  return {
    cameras: [{ number: 1, locationId: '', madeFor: { action: '', notes: '' }, ...camera, id }],
    inUse: id, lastNumber: 1, ...(camera.approvedRehearsal ? { approved: id } : {}),
  };
}

/** The camera frames are made from: the approved one, else the one in use. */
export function cameraOf(shot: PrevisShot | undefined): ShotCamera {
  return shot?.cameras.find(({ id }) => id === (shot.approved ?? shot.inUse)) as ShotCamera;
}
