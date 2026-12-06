import { MathUtils, Vector3 } from 'three';
import type { PrevisObject } from '../../../../server/src/services/previsLayout';

const radians = MathUtils.degToRad;

export function samplePrevisObject(object: PrevisObject, progress: number) {
  const position = new Vector3(...object.position);
  const marks = object.motion;
  if (!marks) {
    const end = object.endPosition && new Vector3(...object.endPosition);
    const t = MathUtils.clamp(progress, 0, 1);
    if (end) position.lerp(end, t * t * (3 - 2 * t));
    const delta = end?.sub(new Vector3(...object.position));
    const alignsToMotion = object.kind === 'actor' || object.kind === 'vehicle'
      || /\b(actor|character|person|stand-in|mannequin)\b/i.test(object.name);
    const yaw = object.facingDeg !== undefined ? radians(object.facingDeg)
      : alignsToMotion && delta ? Math.atan2(delta.x, delta.z) : 0;
    return { position, yaw };
  }

  const index = marks.findIndex(mark => mark.at > progress);
  const end = marks[index > 0 ? index : marks.length - 1];
  const start = marks[index > 0 ? index - 1 : marks.length - 2];
  const fraction = MathUtils.clamp((progress - start.at) / (end.at - start.at), 0, 1);
  let t = fraction;
  switch (end.easing) {
    case 'ease_in': t *= t; break;
    case 'ease_out': t = 1 - (1 - t) ** 2; break;
    case 'ease_in_out': t = t * t * (3 - 2 * t); break;
    case 'hold': t = t < 1 ? 0 : 1; break;
  }
  position.set(...start.position).lerp(new Vector3(...end.position), t);
  const dx = end.position[0] - start.position[0];
  const dz = end.position[2] - start.position[2];
  const orientationMark = [...marks].reverse().find(mark => mark.at <= start.at && mark.facingDeg !== undefined);
  const direction = Math.atan2(dx, dz);
  const yawStart = start.facingDeg !== undefined ? radians(start.facingDeg)
    : orientationMark?.facingDeg !== undefined ? radians(orientationMark.facingDeg)
      : object.kind === 'vehicle' && (dx || dz) ? direction : radians(object.facingDeg ?? 0);
  const yawEnd = end.facingDeg === undefined ? yawStart : radians(end.facingDeg);
  const turn = Math.atan2(Math.sin(yawEnd - yawStart), Math.cos(yawEnd - yawStart));
  return { position, yaw: yawStart + turn * t };
}
