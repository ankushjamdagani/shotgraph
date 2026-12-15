import { z } from 'zod';

export const cameraBodySchema = z.enum(['full_frame', 'super35', 'super16', 'imax65']);
export type CameraBody = z.infer<typeof cameraBodySchema>;
export const cameraPackageSchema = z.object({
  body: cameraBodySchema,
  sensorWidthMm: z.number().finite().positive(),
  sensorHeightMm: z.number().finite().positive(),
}).strict();
export type CameraPackage = z.infer<typeof cameraPackageSchema>;

export const CAMERA_LABELS = { full_frame: 'Full frame', super35: 'Super 35', super16: 'Super 16', imax65: 'IMAX 65' };
export const CAMERA_PRESETS: Record<CameraBody, CameraPackage> = {
  full_frame: { body: 'full_frame', sensorWidthMm: 36, sensorHeightMm: 24 },
  super35: { body: 'super35', sensorWidthMm: 24.89, sensorHeightMm: 18.66 },
  super16: { body: 'super16', sensorWidthMm: 12.52, sensorHeightMm: 7.41 },
  imax65: { body: 'imax65', sensorWidthMm: 70.41, sensorHeightMm: 52.63 },
};

export function lensProjection(lens?: string) {
  return /fish[ -]?eye/i.test(lens ?? '') ? 'fisheye' as const : 'rectilinear' as const;
}
