import type { PlaceCamera, PlaceViewAbout, PlaceViews } from '../../../places-runtime/loadPlace.js';
import { interpolateVec3Keys, makeShot, type ShotStandInPose, type ShotStandInTrack } from '../../../places-runtime/shot.js';
import type { PlacePlan, PlacePlanInput, PlacePlanInputShot, PlacePlanObject, PlacePlanShot } from '../../domain/placePlan.js';

function fmtVec(v: readonly number[]): string {
  return `[${v.map((n) => Number(n.toFixed(2))).join(', ')}]`;
}

function cameraTravelDistance(camera: PlacePlanShot['camera']): number {
  let dist = 0;
  for (let i = 1; i < camera.length; i += 1) {
    const a = camera[i - 1].position;
    const b = camera[i].position;
    dist += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return dist;
}

function stretchTime(t: number, tMin: number, tMax: number): number {
  if (tMax <= tMin) return 0.5;
  return 0.5 + ((t - tMin) / (tMax - tMin)) * 7.0;
}

export interface SiteArtifacts {
  site: PlaceViews & {
    name: string;
    ids: string[];
    trackTimes: number[];
    large: string[];
  };
  brief: string;
}

export function buildSiteArtifacts(input: PlacePlanInput, plan: PlacePlan): SiteArtifacts {
  const planShotMap = new Map(plan.shots.map((s) => [s.id, s]));
  const perfHeightMap = new Map(plan.performers.map((p) => [p.name, p.height]));

  // Shots in script order
  const orderedShots: Array<{ inputShot: PlacePlanInputShot | null; planShot: PlacePlanShot }> = [];
  for (const sc of input.scenes ?? []) {
    for (const sh of sc.shots ?? []) {
      const ps = planShotMap.get(sh.id);
      if (ps) orderedShots.push({ inputShot: sh, planShot: ps });
    }
  }
  if (orderedShots.length === 0) {
    for (const ps of plan.shots) orderedShots.push({ inputShot: null, planShot: ps });
  }

  // Pick shot whose camera travels furthest
  let trackEntry = orderedShots[0];
  let bestDist = -1;
  for (const entry of orderedShots) {
    const d = cameraTravelDistance(entry.planShot.camera);
    if (d > bestDist) {
      bestDist = d;
      trackEntry = entry;
    }
  }

  const trackShot = trackEntry.planShot;
  const tMin = trackShot.camera[0].t;
  const tMax = trackShot.camera[trackShot.camera.length - 1].t;
  const track = trackShot.camera.map((k) => ({
    t: stretchTime(k.t, tMin, tMax),
    position: [...k.position] as [number, number, number],
    target: [...k.target] as [number, number, number],
    mm: k.mm,
  }));

  const trackTimes = [0, 2, 3.5, 5, 6.5, 191 / 24];

  const scouts: Record<string, PlaceCamera> = {};
  const standInScouts: Record<string, ShotStandInPose[]> = {};
  const about: Record<string, PlaceViewAbout> = {};

  orderedShots.forEach(({ inputShot, planShot }, idx) => {
    const name = `shot-${idx + 1}`;
    const lastCam = planShot.camera[planShot.camera.length - 1];
    scouts[name] = {
      position: [...lastCam.position] as [number, number, number],
      target: [...lastCam.target] as [number, number, number],
      mm: lastCam.mm,
    };
    standInScouts[name] = planShot.marks.map((m) => ({
      name: m.name,
      height: perfHeightMap.get(m.name)!,
      position: interpolateVec3Keys(m.keys, lastCam.t),
    }));
    const label = inputShot?.label?.trim() || name;
    about[name] = planShot.why ? { label, why: planShot.why } : { label };
  });

  const midX = (plan.area.min[0] + plan.area.max[0]) / 2;
  const midZ = (plan.area.min[1] + plan.area.max[1]) / 2;
  const reach = Math.max(plan.area.max[0] - plan.area.min[0], plan.area.max[1] - plan.area.min[1]) / 2;
  const tallest = Math.max(...plan.objects.map((o) => o.center[1] + o.size[1] / 2));
  scouts.high = {
    // High enough to look over the roofs and down into the streets.
    position: [midX - reach * 0.5, tallest + reach, midZ - reach * 0.6],
    target: [midX, 0, midZ],
    mm: 24,
  };
  standInScouts.high = [];

  const tempShot = makeShot({
    ids: plan.objects.map((o) => o.id),
    scouts,
    track,
    trackTimes,
  });
  const midCam = tempShot.trackCamera(4.0);
  scouts.reverse = {
    position: [...midCam.position],
    target: [
      2 * midCam.position[0] - midCam.target[0],
      2 * midCam.position[1] - midCam.target[1],
      2 * midCam.position[2] - midCam.target[2],
    ],
    mm: midCam.mm,
  };
  const midTrackT = (tMin + tMax) / 2;
  standInScouts.reverse = trackShot.marks.map((m) => ({
    name: m.name,
    height: perfHeightMap.get(m.name)!,
    position: interpolateVec3Keys(m.keys, midTrackT),
  }));

  const standInTrack: ShotStandInTrack[] = trackShot.marks.map((m) => {
    const stretchedKeys: Array<{ t: number; position: [number, number, number] }> = [];
    for (const k of m.keys) {
      const t = stretchTime(k.t, tMin, tMax);
      if (stretchedKeys.length === 0 || t > stretchedKeys[stretchedKeys.length - 1].t) {
        stretchedKeys.push({ t, position: [...k.position] as [number, number, number] });
      }
    }
    return {
      name: m.name,
      height: perfHeightMap.get(m.name)!,
      keys: stretchedKeys,
    };
  });

  const nShots = orderedShots.length;
  const midShotIdx = Math.max(1, Math.ceil(nShots / 2));
  const large = [...new Set([
    'scout-high',
    'scout-shot-1',
    `scout-shot-${midShotIdx}`,
    `scout-shot-${nShots}`,
    'track-3.50',
    'track-7.96',
  ])];

  const site = {
    name: plan.name,
    ids: plan.objects.map((o) => o.id),
    scouts,
    track,
    trackTimes,
    large,
    standIns: {
      scouts: standInScouts,
      track: standInTrack,
    },
    about,
  };

  // Validate with makeShot
  makeShot(site);

  // Build brief.md
  const lines: string[] = [];
  lines.push(`# Place: ${plan.name}, ${plan.period}`);
  lines.push('');
  lines.push(`> ${plan.summary}`);
  lines.push('');
  lines.push(
    `Units are metres. +Y is up, ground is y = 0. The area runs along X from ${plan.area.min[0]} to ${plan.area.max[0]} ` +
    `and along Z from ${plan.area.min[1]} to ${plan.area.max[1]}. All names and brands are invented; use no real ones. The place is empty of people.`
  );
  lines.push('');

  const byPart = new Map<string, PlacePlanObject[]>();
  for (const obj of plan.objects) {
    if (!byPart.has(obj.part)) byPart.set(obj.part, []);
    byPart.get(obj.part)!.push(obj);
  }
  for (const [part, objs] of byPart.entries()) {
    lines.push(`## ${part}`);
    lines.push('');
    lines.push('| ID | Position | Size | Turn | What |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const o of objs) {
      lines.push(`| \`${o.id}\` | ${fmtVec(o.center)} | ${fmtVec(o.size)} | ${o.turn}° | ${o.what} |`);
    }
    lines.push('');
  }

  lines.push('## Small things that sell it');
  lines.push('');
  lines.push(plan.small.join(', ') + '.');
  lines.push('');

  lines.push('## Light');
  lines.push('');
  lines.push(plan.light);
  lines.push('');

  lines.push('## Where the cameras and performers go');
  lines.push('');
  orderedShots.forEach(({ inputShot, planShot }, idx) => {
    const camStart = planShot.camera[0];
    const camEnd = planShot.camera[planShot.camera.length - 1];
    const camDesc = camStart === camEnd
      ? `camera at ${fmtVec(camStart.position)} looking toward ${fmtVec(camStart.target)} (${camStart.mm} mm)`
      : `camera from ${fmtVec(camStart.position)} to ${fmtVec(camEnd.position)} looking toward ${fmtVec(camEnd.target)} (${camStart.mm} mm)`;
    const markDescs = planShot.marks.map((m) => {
      const p0 = m.keys[0].position;
      const p1 = m.keys[m.keys.length - 1].position;
      return m.keys.length > 1
        ? `${m.name} from ${fmtVec(p0)} to ${fmtVec(p1)}`
        : `${m.name} at ${fmtVec(p0)}`;
    });
    const label = inputShot?.label ? ` (${inputShot.label})` : '';
    const marksText = markDescs.length > 0 ? ` Performers: ${markDescs.join('; ')}.` : '';
    lines.push(`- Shot ${idx + 1} \`${planShot.id}\`${label}: ${camDesc}.${marksText} Keep the camera path and sightlines free of solid obstacles.`);
  });
  lines.push('');

  lines.push('## Judged on');
  lines.push('');
  lines.push(
    '1. Specific, correct detail at every distance. ' +
    '2. Nothing floating, intersecting or paper-thin. ' +
    '3. Readable signs and lettering. ' +
    '4. Close-up details hold up. ' +
    '5. Every view, not only the tracking shot. ' +
    '6. Believable light matching the brief. ' +
    '7. Round things look round.'
  );
  lines.push('');

  return { site, brief: lines.join('\n') };
}
