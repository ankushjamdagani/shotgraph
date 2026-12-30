/** What a phone says about how it is held, in degrees. */
export interface PhoneReading { alpha: number; beta: number; gamma: number }
/** How far something turned, in radians: to the left and up. */
export interface Gaze { yaw: number; pitch: number }

const RAD = Math.PI / 180;

/**
 * Where the back of the phone looks. That does not depend on whether it is held upright or sideways, so nobody has to say
 * which, and turning it over during a recording does not move the camera.
 */
function looks({ alpha, beta, gamma }: PhoneReading): Gaze {
  const [a, b, g] = [alpha * RAD, beta * RAD, gamma * RAD];
  // The phone's own depth, turned as the standard says: about Z, then X, then Y. East, north and up.
  const east = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const north = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const up = -Math.cos(b) * Math.cos(g);
  return { yaw: Math.atan2(-east, north), pitch: Math.asin(Math.max(-1, Math.min(1, up))) };
}

/** The shorter way round. */
const around = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Straight up or down there is no heading, and the smallest tremble turns it right round. */
const NO_HEADING = 80 * RAD;

/** Says for each reading how far the phone has turned since the first one. */
export function gazeSince() {
  let pitch: number | undefined, north: number | undefined, yaw = 0;
  return (reading: PhoneReading): Gaze => {
    const now = looks(reading);
    pitch ??= now.pitch;
    if (Math.abs(now.pitch) < NO_HEADING) {
      north ??= now.yaw;
      yaw = around(now.yaw - north);
    }
    return { yaw, pitch: now.pitch - pitch };
  };
}

/** A hand is never quite still: part of the way to the new reading, the shorter way round. */
export const follow = (from: Gaze, to: Gaze, part: number): Gaze => ({
  yaw: from.yaw + around(to.yaw - from.yaw) * part,
  pitch: from.pitch + (to.pitch - from.pitch) * part,
});

/** The thumb on its pad: how far across and forward, at most one in any direction. A resting thumb does not walk. */
export function thumb(x: number, y: number, radius: number): { across: number; forward: number } {
  const far = Math.hypot(x, y) / radius;
  if (far < 0.12) return { across: 0, forward: 0 };
  const by = Math.min(1, far) / far / radius;
  return { across: x * by, forward: y ? -y * by : 0 };
}
