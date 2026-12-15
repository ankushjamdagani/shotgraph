import { describe, expect, it } from 'vitest';
import { CAMERA_PRESETS } from '../../src/domain/cameraPackage.js';
import { cameraReport, cameraReportText } from '../../src/domain/cameraReport.js';
import { effectiveOptics, planPrevisCamera } from '../../src/domain/previs/camera.js';
import type { PrevisLayout } from '../../src/services/previsLayout.js';
import type { RehearsalSnapshot } from '../../src/services/projectService.js';

function makeBlocking(overrides?: Partial<PrevisLayout>): PrevisLayout {
  return {
    camera: {
      subjects: ['Arthur'],
      angle: 'eye',
      side: 'front',
    },
    objects: [
      {
        name: 'Arthur',
        shape: 'box',
        kind: 'actor',
        color: '#cccccc',
        position: [0, 0.9, 0],
        size: [0.6, 1.8, 0.4],
      },
    ],
    ...overrides,
  };
}

function makeRehearsal(overrides?: Partial<RehearsalSnapshot>): RehearsalSnapshot {
  return {
    id: 'reh-1',
    durationSec: 4,
    aspectRatio: '16:9',
    fps: 24,
    camera: {
      cameraMovement: 'static',
      lensFocalLength: '35mm Prime',
      aperture: 'f/2.8',
      shotType: 'medium_shot',
    },
    blocking: makeBlocking(),
    ...overrides,
  };
}

describe('cameraReport', () => {
  it('returns undefined when rehearsal, blocking, or camera subjects are missing', () => {
    expect(cameraReport(undefined)).toBeUndefined();
    expect(cameraReport(makeRehearsal({ blocking: undefined }))).toBeUndefined();
    expect(cameraReport(makeRehearsal({ blocking: { objects: [] } }))).toBeUndefined();
    expect(cameraReport(makeRehearsal({
      blocking: makeBlocking({ camera: { subjects: ['Missing'], angle: 'eye', side: 'front' } }),
    }))).toBeUndefined();
  });

  it('derives body, cropped gate, lens, stop, heights, and lead distance from the rehearsal', () => {
    const rehearsal = makeRehearsal();
    const report = cameraReport(rehearsal);
    expect(report).toBeDefined();

    const expectedOptics = effectiveOptics(CAMERA_PRESETS.super35, undefined, 16 / 9, '35mm Prime');
    const frames = planPrevisCamera(rehearsal.blocking!, 'static', 4, '35mm Prime', 16 / 9, 'medium_shot')!;
    expect(report!.body).toBe('Super 35');
    expect(report!.gate.body).toBe('super35');
    expect(report!.gate.widthMm).toBeCloseTo(expectedOptics.gate.widthMm, 4);
    expect(report!.gate.heightMm).toBeCloseTo(expectedOptics.gate.heightMm, 4);
    expect(report!.lensMm.start).toBeCloseTo(35, 1);
    expect(report!.lensMm.end).toBeCloseTo(35, 1);
    expect(report!.aperture).toBe('f/2.8');
    expect(report!.lead).toBe('Arthur');
    expect(report!.start.heightM).toBeCloseTo(frames[0].position[1], 4);
    expect(report!.end.heightM).toBeCloseTo(frames[frames.length - 1].position[1], 4);
    expect(report!.start.distanceM).toBeGreaterThan(0);
    expect(report!.end.distanceM).toBeCloseTo(report!.start.distanceM, 4);
  });

  it('tracks start and end camera heights and lead distances across push-in and subject motion', () => {
    const blocking = makeBlocking({
      camera: { subjects: ['Arthur'], angle: 'crane' as never, side: 'front' },
    });
    blocking.camera = { subjects: ['Arthur'], angle: 'high', side: 'front' };
    blocking.objects[0] = {
      ...blocking.objects[0],
      endPosition: [0, 0.9, 2.4],
    };

    const report = cameraReport(makeRehearsal({
      camera: { cameraMovement: 'crane', lensFocalLength: '50mm', aperture: 'f/2.0', shotType: 'medium_shot' },
      blocking,
    }));
    expect(report).toBeDefined();
    expect(report!.start.heightM).toBeGreaterThan(report!.end.heightM);
    expect(report!.end.distanceM).not.toBeCloseTo(report!.start.distanceM, 1);

    const text = cameraReportText(report!);
    expect(text).toContain('50 mm at f/2.0');
    expect(text).toContain(`camera ${report!.start.heightM.toFixed(1)} m high`);
    expect(text).toContain(`${report!.start.distanceM.toFixed(1)} m from Arthur, ending ${report!.end.distanceM.toFixed(1)} m.`);
  });

  it('captures focal length changes for dolly zoom and crash zoom', () => {
    const dollyZoom = cameraReport(makeRehearsal({
      camera: { cameraMovement: 'dolly_zoom', lensFocalLength: '35mm Prime', aperture: 'f/2.8', shotType: 'medium_shot' },
    }));
    expect(dollyZoom).toBeDefined();
    expect(dollyZoom!.lensMm.end).toBeGreaterThan(dollyZoom!.lensMm.start);
    expect(cameraReportText(dollyZoom!)).toMatch(/\d+(?:\.\d+)?→\d+(?:\.\d+)? mm at f\/2\.8/);

    const crashZoom = cameraReport(makeRehearsal({
      camera: { cameraMovement: 'crash_zoom', lensFocalLength: '35mm Prime', aperture: 'f/4.0', shotType: 'medium_shot' },
    }));
    expect(crashZoom).toBeDefined();
    expect(crashZoom!.lensMm.start).toBeCloseTo(35, 1);
    expect(crashZoom!.lensMm.end).toBeGreaterThan(90);
    expect(cameraReportText(crashZoom!)).toContain('35→');
  });

  it('round-trips fisheye focal length using the fisheye optics projection', () => {
    const fisheye = cameraReport(makeRehearsal({
      camera: { cameraBody: 'full_frame', cameraMovement: 'static', lensFocalLength: '8mm fisheye', aperture: 'f/5.6' },
    }));
    expect(fisheye).toBeDefined();
    expect(fisheye!.body).toBe('Full frame');
    expect(fisheye!.lensMm.start).toBeCloseTo(8, 1);
    expect(fisheye!.lensMm.end).toBeCloseTo(8, 1);
  });
});

describe('cameraReportText', () => {
  it('formats full report with lens change and distance change to one decimal', () => {
    const text = cameraReportText({
      body: 'Super 35',
      gate: { body: 'super35', widthMm: 24.89, heightMm: 14.0 },
      lensMm: { start: 35, end: 85 },
      aperture: 'f/2.8',
      lead: 'Arthur',
      start: { heightM: 1.24, distanceM: 3.42 },
      end: { heightM: 1.24, distanceM: 1.81 },
    });
    expect(text).toBe('Super 35, 35→85 mm at f/2.8; camera 1.2 m high, 3.4 m from Arthur, ending 1.8 m.');
  });

  it('omits the ending clause when start and end distances match to one decimal', () => {
    const text = cameraReportText({
      body: 'Super 35',
      gate: { body: 'super35', widthMm: 24.89, heightMm: 14.0 },
      lensMm: { start: 35, end: 35 },
      aperture: 'f/2.8',
      lead: 'Arthur',
      start: { heightM: 1.2, distanceM: 3.41 },
      end: { heightM: 1.2, distanceM: 3.44 },
    });
    expect(text).toBe('Super 35, 35 mm at f/2.8; camera 1.2 m high, 3.4 m from Arthur.');
  });

  it('omits unknown parts cleanly', () => {
    expect(cameraReportText({
      lensMm: { start: 50, end: 50 },
      start: { heightM: 1.5, distanceM: 2.0 },
      end: { heightM: 1.5, distanceM: 2.0 },
    })).toBe('50 mm; camera 1.5 m high, 2.0 m.');

    expect(cameraReportText({
      body: 'IMAX 65',
      aperture: 'f/4',
    })).toBe('IMAX 65, f/4.');

    expect(cameraReportText({})).toBe('');
  });
});
