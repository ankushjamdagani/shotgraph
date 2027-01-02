import { MathUtils, Vector3 } from 'three';
import { PREVIS_SIDE_ANGLES } from '../../../../../../server/src/domain/previs/camera';
import { expectedFill, type PrevisSideName, type SpecShotSize } from '../../../../../../server/src/domain/shotSpec';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { SIZES } from './dials';
import { angles, type Point } from './exact';

export type CameraPose = { position: Point; target: Point; fov: number };
export type FramingAngle = 'low' | 'eye' | 'high' | 'overhead';
export type SizeId = (typeof SIZES)[number][0] | 'macro_detail';

const SIDE_TOLERANCE_DEG = 12;
const HEIGHT_TOLERANCE_DEG = 9;
const SIZE_TOLERANCE_RATIO = 0.12;

const SIZE_TO_SPEC: Record<SizeId, SpecShotSize> = {
  macro_detail: 'Insert',
  extreme_close_up: 'ECU',
  close_up: 'CU',
  medium_close_up: 'MCU',
  medium_shot: 'MS',
  wide_establishing: 'WS',
  extreme_wide: 'EWS',
};

/** The size the plan asks for, in the words of the camera. */
export const plannedSizeId = (size: SpecShotSize | undefined) =>
  (Object.keys(SIZE_TO_SPEC) as SizeId[]).find((id) => SIZE_TO_SPEC[id] === size);

const HEIGHT_ANGLES_RAD: ReadonlyArray<readonly [FramingAngle, number]> = [
  ['low', -0.12],
  ['eye', 0.12],
  ['high', 0.55],
  ['overhead', Math.PI / 2 - 0.008],
];

const normalizeRad = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad));

export function expectedDistanceForSize(
  sizeId: SizeId,
  subject: Pick<PrevisObject, 'size' | 'kind'>,
  fovDeg: number,
  aspect: number,
  overhead: boolean,
): number | undefined {
  const specSize = SIZE_TO_SPEC[sizeId];
  const fill = expectedFill(specSize, subject.kind);
  if (!fill) return undefined;
  const [width, height, length] = subject.size;
  const vfov = MathUtils.degToRad(fovDeg);
  const subjectSpan = overhead ? Math.max(length, width / aspect) : Math.max(height, Math.hypot(width, length) / aspect);
  const faceDistance = subjectSpan / (2 * Math.tan(vfov / 2) * fill);
  const crop = sizeId === 'extreme_close_up' || sizeId === 'macro_detail';
  return Math.max(0.4, faceDistance + (crop ? 0.1 : Math.min(Math.max(width, length), 7) / 2));
}

export interface MeasuredPose {
  size: SizeId | { near: SizeId };
  side: PrevisSideName | number;
  height: FramingAngle | number;
  turn: number;
  tilt: number;
  position: Point;
}

/**
 * Measures a camera pose as seen from the subject it is framed on (`centre`).
 * Named values match within tolerance (side 12°, height 9°, size 12% of distance).
 */
export function measurePose(
  pose: CameraPose,
  centre: Point,
  subject: Pick<PrevisObject, 'size' | 'kind'> & { facingDeg?: number },
  options: { aspect?: number; allowDetail?: boolean } = {},
): MeasuredPose {
  const aspect = options.aspect ?? 16 / 9;
  const { turn, tilt } = angles(pose.position, pose.target);
  const from = new Vector3(pose.position[0] - centre[0], pose.position[1] - centre[1], pose.position[2] - centre[2]);
  const distance = from.length();

  // Height
  const elevRad = Math.asin(MathUtils.clamp(from.y / Math.max(distance, 1e-6), -1, 1));
  const elevDeg = MathUtils.radToDeg(elevRad);
  let bestHeight: FramingAngle = 'eye';
  let bestHeightDiff = Infinity;
  for (const [id, rad] of HEIGHT_ANGLES_RAD) {
    const diff = Math.abs(elevDeg - MathUtils.radToDeg(rad));
    if (diff < bestHeightDiff) {
      bestHeightDiff = diff;
      bestHeight = id;
    }
  }
  const height: FramingAngle | number = bestHeightDiff <= HEIGHT_TOLERANCE_DEG ? bestHeight : Math.round(elevDeg);

  // Side
  const subjectYaw = MathUtils.degToRad(subject.facingDeg ?? 0);
  const bearing = normalizeRad(Math.atan2(from.x, from.z) - subjectYaw);
  let bestSide: PrevisSideName = 'front';
  let bestSideDiff = Infinity;
  for (const [id, angle] of Object.entries(PREVIS_SIDE_ANGLES) as Array<[PrevisSideName, number]>) {
    const diff = Math.abs(normalizeRad(bearing - angle)) * (180 / Math.PI);
    if (diff < bestSideDiff) {
      bestSideDiff = diff;
      bestSide = id;
    }
  }
  const side: PrevisSideName | number = bestSideDiff <= SIDE_TOLERANCE_DEG ? bestSide : Math.round(MathUtils.radToDeg(bearing));

  // Size
  const isThing = subject.kind !== 'actor' && subject.kind !== 'bird';
  const candidates: SizeId[] = options.allowDetail || isThing
    ? [...SIZES.map(([id]) => id), 'macro_detail']
    : SIZES.map(([id]) => id);
  const overhead = bestHeight === 'overhead' && bestHeightDiff <= HEIGHT_TOLERANCE_DEG;

  let bestSize: SizeId = 'medium_shot';
  let bestRatio = Infinity;
  for (const id of candidates) {
    const expected = expectedDistanceForSize(id, subject, pose.fov, aspect, overhead);
    if (expected === undefined) continue;
    const ratio = Math.abs(distance - expected) / expected;
    if (ratio < bestRatio) {
      bestRatio = ratio;
      bestSize = id;
    }
  }
  const size: SizeId | { near: SizeId } = bestRatio <= SIZE_TOLERANCE_RATIO ? bestSize : { near: bestSize };

  return {
    size,
    side,
    height,
    turn,
    tilt,
    position: pose.position,
  };
}
