import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { framedOn, planPrevisCamera, PREVIS_SIDE_ANGLES } from '../../../../../../server/src/domain/previs/camera';
import { previsHeadDrop } from '../../../../../../server/src/domain/previs/motion';
import { expectedFill, type PrevisSideName, type SpecShotSize } from '../../../../../../server/src/domain/shotSpec';
import type { PrevisLayout, PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { HEIGHTS, SIZES } from './dials';
import { measurePose, type FramingAngle, type SizeId } from './measured';

const standingPerson: PrevisObject = {
  name: 'Mara',
  kind: 'actor',
  stance: 'stand',
  shape: 'box',
  color: '#336699',
  position: [0, 0.85, 0],
  size: [0.5, 1.7, 0.4],
  facingDeg: 25,
};

const sittingPerson: PrevisObject = {
  name: 'Tomas',
  kind: 'actor',
  stance: 'sit',
  shape: 'box',
  color: '#996633',
  position: [1, 0.65, -0.5],
  size: [0.5, 1.3, 0.6],
  facingDeg: -40,
};

const smallThing: PrevisObject = {
  name: 'Brass Key',
  kind: 'prop',
  shape: 'box',
  color: '#ccaa33',
  position: [-0.5, 0.8, 0.2],
  size: [0.12, 0.08, 0.2],
  facingDeg: 0,
};

const SIZE_TO_SPEC: Record<SizeId, SpecShotSize> = {
  macro_detail: 'Insert',
  extreme_close_up: 'ECU',
  close_up: 'CU',
  medium_close_up: 'MCU',
  medium_shot: 'MS',
  wide_establishing: 'WS',
  extreme_wide: 'EWS',
};

function subjectCentre(subject: PrevisObject, sizeId: SizeId, overhead: boolean): [number, number, number] {
  const isPerson = subject.kind === 'actor' || subject.kind === 'bird';
  const anchoredHead = isPerson && (sizeId === 'medium_close_up' || sizeId === 'close_up' || sizeId === 'extreme_close_up');
  if (overhead) {
    return [subject.position[0], subject.position[1] + subject.size[1] / 2, subject.position[2]];
  }
  if (anchoredHead) {
    return [subject.position[0], subject.position[1] + subject.size[1] * 0.4 - previsHeadDrop(subject, 0), subject.position[2]];
  }
  return subject.position;
}

function planAndMeasure(subject: PrevisObject, sizeId: SizeId, side: PrevisSideName, height: FramingAngle) {
  const isPerson = subject.kind === 'actor' || subject.kind === 'bird';
  const fill = expectedFill(SIZE_TO_SPEC[sizeId], subject.kind);
  const anchor = isPerson && (sizeId === 'medium_close_up' || sizeId === 'close_up' || sizeId === 'extreme_close_up') ? 'head' : 'center';
  const layout: PrevisLayout = {
    objects: [subject],
    camera: {
      subjects: [subject.name],
      angle: height,
      side,
      anchor,
      fill,
    },
  };
  const [frame] = planPrevisCamera(layout, 'static', 2, '35mm', 16 / 9, sizeId)!;
  const centre = subjectCentre(subject, sizeId, height === 'overhead');
  return measurePose(
    { position: frame.position, target: frame.target, fov: frame.fov },
    centre,
    subject,
    { aspect: 16 / 9, allowDetail: !isPerson },
  );
}

describe('measurePose', () => {
  const allSides = Object.keys(PREVIS_SIDE_ANGLES) as PrevisSideName[];
  const allHeights = HEIGHTS.map(([id]) => id);
  const personSizes = SIZES.map(([id]) => id);

  it('measures every size, side, and height for a standing person', () => {
    for (const sizeId of personSizes) {
      const m = planAndMeasure(standingPerson, sizeId, 'front_three_quarter', 'eye');
      expect(m.size).toBe(sizeId);
    }
    for (const side of allSides) {
      const m = planAndMeasure(standingPerson, 'medium_shot', side, 'eye');
      expect(m.side).toBe(side);
    }
    for (const height of allHeights) {
      const m = planAndMeasure(standingPerson, 'medium_shot', 'front', height);
      expect(m.height).toBe(height);
    }
  });

  it('measures every size, side, and height for a sitting person', () => {
    for (const sizeId of personSizes) {
      const m = planAndMeasure(sittingPerson, sizeId, 'front_three_quarter_left', 'eye');
      expect(m.size).toBe(sizeId);
    }
    for (const side of allSides) {
      const m = planAndMeasure(sittingPerson, 'medium_shot', side, 'eye');
      expect(m.side).toBe(side);
    }
    for (const height of allHeights) {
      const m = planAndMeasure(sittingPerson, 'medium_shot', 'left', height);
      expect(m.height).toBe(height);
    }
  });

  it('measures sizes, sides, and heights for a small thing', () => {
    for (const sizeId of ['wide_establishing', 'extreme_wide', 'medium_shot'] as const) {
      const m = planAndMeasure(smallThing, sizeId, 'front_three_quarter', 'eye');
      expect(m.size).toBe(sizeId);
    }
    for (const side of allSides) {
      const m = planAndMeasure(smallThing, 'wide_establishing', side, 'eye');
      expect(m.side).toBe(side);
    }
    for (const height of allHeights) {
      const m = planAndMeasure(smallThing, 'wide_establishing', 'front', height);
      expect(m.height).toBe(height);
    }
  });

  it('returns degrees or { near } outside tolerance', () => {
    const centre: [number, number, number] = [0, 0.85, 0];
    // 25° from front, 20° above eye, far distance
    const dist = 6;
    const az = 25 * (Math.PI / 180);
    const el = 20 * (Math.PI / 180);
    const pos: [number, number, number] = [
      centre[0] + Math.sin(az) * Math.cos(el) * dist,
      centre[1] + Math.sin(el) * dist,
      centre[2] + Math.cos(az) * Math.cos(el) * dist,
    ];
    const measured = measurePose(
      { position: pos, target: centre, fov: 35 },
      centre,
      { ...standingPerson, facingDeg: 0 },
    );
    expect(measured.side).toBe(25);
    expect(measured.height).toBe(20);
    expect(typeof measured.size === 'object' && 'near' in measured.size).toBe(true);
    expect(new Vector3(...measured.position).distanceTo(new Vector3(...pos))).toBeCloseTo(0, 5);
  });
});

describe('framedOn', () => {
  const allSides = Object.keys(PREVIS_SIDE_ANGLES) as PrevisSideName[];
  const allHeights = HEIGHTS.map(([id]) => id);
  const personSizes = SIZES.map(([id]) => id);

  function measureWithFramedOn(objects: PrevisObject[], sizeId: SizeId, side: PrevisSideName, height: FramingAngle, everyone?: true) {
    const lead = objects[0];
    const isPerson = lead.kind === 'actor' || lead.kind === 'bird';
    const fill = expectedFill(SIZE_TO_SPEC[sizeId], lead.kind);
    const anchor = !everyone && isPerson && (sizeId === 'medium_close_up' || sizeId === 'close_up' || sizeId === 'extreme_close_up') ? 'head' : 'center';
    const layout: PrevisLayout = {
      objects,
      camera: {
        subjects: objects.map((o) => o.name),
        angle: height,
        side,
        anchor,
        fill,
        ...(everyone ? { everyone: true } : {}),
      },
    };
    const [frame] = planPrevisCamera(layout, 'static', 2, '35mm', 16 / 9, sizeId)!;
    const framed = framedOn(layout, 0, 2, sizeId, 'static')!;
    expect(framed).toBeDefined();
    return measurePose(
      { position: frame.position, target: frame.target, fov: frame.fov },
      framed.point,
      { size: framed.size, kind: framed.kind, facingDeg: framed.facingDeg },
      { aspect: 16 / 9, allowDetail: !isPerson },
    );
  }

  it('matches planPrevisCamera for all sizes, sides, and heights', () => {
    for (const subject of [standingPerson, sittingPerson]) {
      for (const sizeId of personSizes) {
        expect(measureWithFramedOn([subject], sizeId, 'front_three_quarter', 'eye').size).toBe(sizeId);
      }
      for (const side of allSides) {
        expect(measureWithFramedOn([subject], 'medium_shot', side, 'eye').side).toBe(side);
      }
      for (const height of allHeights) {
        expect(measureWithFramedOn([subject], 'medium_shot', 'front', height).height).toBe(height);
      }
    }
    for (const side of allSides) {
      expect(measureWithFramedOn([smallThing], 'wide_establishing', side, 'eye').side).toBe(side);
    }
    for (const height of allHeights) {
      expect(measureWithFramedOn([smallThing], 'wide_establishing', 'front', height).height).toBe(height);
    }
    const two = measureWithFramedOn([standingPerson, sittingPerson], 'wide_establishing', 'front_three_quarter_left', 'high', true);
    expect(two.side).toBe('front_three_quarter_left');
    expect(two.height).toBe('high');
  });
});
