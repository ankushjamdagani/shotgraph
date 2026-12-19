import { pathFrames } from './previs/camera.js';
import { Vector3 } from 'three';
import { CAMERA_LABELS, type CameraBody } from './cameraPackage.js';
import { effectiveOptics, planPrevisCamera, resolvePrevisCameraSubjects, verticalFovToFocalLengthMm } from './previs/camera.js';
import { samplePrevisObject } from './previs/motion.js';
import { parseRehearsalMove } from './rehearsalIntent.js';
import type { RehearsalSnapshot } from '../services/projectService.js';

export interface CameraReportSample {
  heightM: number;
  distanceM: number;
}

export interface CameraReport {
  body: string;
  gate: {
    body: CameraBody;
    widthMm: number;
    heightMm: number;
  };
  lensMm: {
    start: number;
    end: number;
  };
  aperture?: string;
  lead: string;
  start: CameraReportSample;
  end: CameraReportSample;
}

function parseAspectRatio(aspectRatio: string | undefined): number {
  const [width, height] = (aspectRatio || '16:9').split(':').map(Number);
  return width && height ? width / height : 16 / 9;
}

function formatMm(mm: number): string {
  const rounded = Math.round(mm * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Derives a read-time camera report (body, gate, lens range, stop, height above ground, and distance to lead)
 * from an approved rehearsal's blocking and camera plan.
 */
export function cameraReport(rehearsal: RehearsalSnapshot | undefined): CameraReport | undefined {
  if (!rehearsal?.blocking) return undefined;
  const aspect = parseAspectRatio(rehearsal.aspectRatio);
  const optics = rehearsal.context?.gate && rehearsal.context?.projection
    ? { gate: rehearsal.context.gate, projection: rehearsal.context.projection }
    : effectiveOptics(undefined, rehearsal.camera.cameraBody, aspect, rehearsal.camera.lensFocalLength);
  const frames = rehearsal.camera.path?.keys.length ? pathFrames(rehearsal.camera.path, rehearsal.durationSec) : planPrevisCamera(
    rehearsal.blocking,
    parseRehearsalMove(rehearsal.camera.cameraMovement),
    rehearsal.durationSec,
    rehearsal.camera.lensFocalLength,
    aspect,
    rehearsal.camera.shotType,
    rehearsal.camera.cameraOffset,
    rehearsal.camera.targetOffset,
    optics,
  );
  if (!frames?.length) return undefined;
  const lead = resolvePrevisCameraSubjects(rehearsal.blocking)[0];
  if (!lead) return undefined;

  const first = frames[0];
  const last = frames[frames.length - 1];
  const leadStart = samplePrevisObject(lead, 0).position;
  const leadEnd = samplePrevisObject(lead, 1).position;
  const aperture = rehearsal.camera.aperture?.trim() || undefined;

  return {
    body: CAMERA_LABELS[optics.gate.body],
    gate: optics.gate,
    lensMm: {
      start: verticalFovToFocalLengthMm(first.fov, optics.gate.heightMm, optics.projection),
      end: verticalFovToFocalLengthMm(last.fov, optics.gate.heightMm, optics.projection),
    },
    ...(aperture ? { aperture } : {}),
    lead: lead.name,
    start: {
      heightM: first.position[1],
      distanceM: new Vector3(...first.position).distanceTo(leadStart),
    },
    end: {
      heightM: last.position[1],
      distanceM: new Vector3(...last.position).distanceTo(leadEnd),
    },
  };
}

/** Formats a camera report into a single human-readable sentence, omitting unknown or unchanged parts. */
export function cameraReportText(report: Partial<CameraReport>): string {
  const startMm = report.lensMm?.start;
  const endMm = report.lensMm?.end;
  let lensText: string | undefined;
  if (typeof startMm === 'number' && Number.isFinite(startMm) && startMm > 0) {
    const startLabel = formatMm(startMm);
    const endLabel = typeof endMm === 'number' && Number.isFinite(endMm) && endMm > 0 ? formatMm(endMm) : startLabel;
    lensText = startLabel !== endLabel ? `${startLabel}→${endLabel} mm` : `${startLabel} mm`;
  }
  const stop = report.aperture?.trim();
  const opticsText = lensText && stop ? `${lensText} at ${stop}` : lensText ?? stop;
  const head = [report.body?.trim(), opticsText].filter(Boolean).join(', ');

  const startHeight = report.start?.heightM;
  const heightText = typeof startHeight === 'number' && Number.isFinite(startHeight)
    ? `camera ${startHeight.toFixed(1)} m high`
    : undefined;

  const startDist = report.start?.distanceM;
  const endDist = report.end?.distanceM;
  let distanceText: string | undefined;
  if (typeof startDist === 'number' && Number.isFinite(startDist)) {
    const startLabel = startDist.toFixed(1);
    const leadLabel = report.lead?.trim();
    distanceText = leadLabel ? `${startLabel} m from ${leadLabel}` : `${startLabel} m`;
    if (typeof endDist === 'number' && Number.isFinite(endDist) && endDist.toFixed(1) !== startLabel) {
      distanceText += `, ending ${endDist.toFixed(1)} m`;
    }
  }

  const tail = [heightText, distanceText].filter(Boolean).join(', ');
  const combined = [head, tail].filter(Boolean).join('; ');
  return combined ? `${combined}.` : '';
}
