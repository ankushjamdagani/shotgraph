import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { planPrevisCamera, previsHoldsScreenDirection } from '../../src/domain/previs/camera.js';
import { describeStandInMotion } from '../../src/domain/previs/motionWords.js';
import { parseShotSize, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import {
  completePrevisCamera, constrainPrevisToSpec, correctCreatureKinds, normalizeGeneratedPrevis, pickKeySubject, previsLayoutSchema, validatePrevisAgainstSpec,
  type PrevisLayout,
} from '../../src/services/previsLayout.js';
import { rehearsalCameraDefaults } from '../../src/domain/shotRehearsal.js';
import { shotProject } from '../helpers/shotProject.js';

type Side = NonNullable<PrevisLayout['camera']>['side'];

// An insert on the brass key in a scene with four props, framed wide by the model: the "Critic's Stroke" panel 03 failure.
function insertLayout(): PrevisLayout {
  return normalizeGeneratedPrevis({
    camera: { subjects: ['Writing desk', 'Brass key', 'Ink bottle', 'Mara'], angle: 'eye', side: 'front' },
    objects: [
      { name: 'Writing desk', kind: 'table', shape: 'box', color: '#553322', position: [0, 0.4, 0], size: [1.6, 0.8, 0.8] },
      { name: 'Brass key', kind: 'prop', shape: 'box', color: '#c9a227', position: [0.1, 0.82, 0], size: [0.08, 0.02, 0.02] },
      { name: 'Ink bottle', kind: 'prop', shape: 'cylinder', color: '#112233', position: [-0.3, 0.86, 0.1], size: [0.06, 0.1, 0.06] },
      { name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', position: [0, 0.85, -1], size: [0.5, 1.7, 0.5] },
    ],
  });
}

// Previs layouts still honour every spec size (EWS included), so the helper sets the spec size directly.
const spec = ({ shotSize, ...fields }: Parameters<typeof shotSpecFromPanel>[0] & { shotSize?: string }) => {
  const base = shotSpecFromPanel({ action: '', notes: '', ...fields });
  const size = parseShotSize(shotSize);
  return size ? { ...base, shotSize: size } : base;
};

describe('previs constrained by the panel spec', () => {
  it('constrains an insert to its one key subject, named in the beat', () => {
    const insert = spec({ shotSize: 'Insert', action: 'Mara slides the brass key across the desk.', lens: '100mm' });
    const layout = insertLayout();
    expect(layout.camera?.subjects).toHaveLength(4);
    expect(validatePrevisAgainstSpec(layout, insert).map(issue => issue.code)).toContain('subject_count');

    const constrained = constrainPrevisToSpec(layout, insert);
    expect(constrained.camera?.subjects).toEqual(['Brass key']);
    expect(previsLayoutSchema.parse(constrained)).toBeTruthy();
    expect(validatePrevisAgainstSpec(constrained, insert)).toEqual([]);
    // Objects stay: only what the camera frames changes.
    expect(constrained.objects).toHaveLength(4);
  });

  it('picks the earliest object the panel text names, falling back to the camera subject', () => {
    const layout = insertLayout();
    expect(pickKeySubject(layout, 'The ink bottle tips as the key falls')?.name).toBe('Ink bottle');
    // An insert is about the detail, not the person holding it.
    expect(pickKeySubject(layout, 'Mara slides the brass key', 'Insert')?.name).toBe('Brass key');
    expect(pickKeySubject(layout, 'Mara slides the brass key', 'ECU')?.name).toBe('Mara');
    expect(pickKeySubject(layout, 'Silence.')?.name).toBe('Writing desk');
    expect(pickKeySubject(layout, 'the key')?.name).toBe('Brass key');
  });

  it('frames an ECU on one subject as well, and a wider size keeps the model\'s subjects', () => {
    const layout = insertLayout();
    expect(constrainPrevisToSpec(layout, spec({ shotSize: 'ECU', action: 'Mara\'s eye' })).camera?.subjects).toEqual(['Mara']);
    expect(constrainPrevisToSpec(layout, spec({ shotSize: 'WS' })).camera?.subjects).toHaveLength(4);
  });

  it('sets framing fill from the shot size and the lens from the spec', () => {
    const layout = completePrevisCamera(insertLayout(), '', 'static', '');
    const camera = (size: string) => constrainPrevisToSpec({ ...layout, camera: { ...layout.camera!, subjects: ['Mara'] } }, spec({ shotSize: size, lens: '85mm' })).camera!;
    expect(camera('WS').fill).toBeLessThan(camera('MS').fill!);
    expect(camera('MS').fill).toBeLessThan(camera('CU').fill!);
    expect(camera('CU').fill).toBeLessThan(camera('ECU').fill!);
    expect(camera('CU').lensMm).toBe(85);
    expect(camera('CU').anchor).toBe('head');
  });

  it('turns shot size and lens into a real camera distance and field of view', () => {
    const base = previsLayoutSchema.parse({
      camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
      objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', position: [0, 0.85, 0], size: [0.5, 1.7, 0.5] }],
    });
    const frame = (size: string, lens: string) => {
      const constrained = constrainPrevisToSpec({ ...base, camera: { ...base.camera!, subjects: ['Mara'], side: 'front' } }, spec({ shotSize: size, lens }));
      const [key] = planPrevisCamera(constrained, 'static', 2, undefined, 16 / 9)!;
      const mara = constrained.objects.find(object => object.name === 'Mara')!;
      return { fov: key!.fov, distance: new Vector3(...key!.position).distanceTo(new Vector3(...mara.position)) };
    };
    expect(frame('CU', '85mm').distance).toBeLessThan(frame('MS', '85mm').distance);
    expect(frame('MS', '85mm').distance).toBeLessThan(frame('WS', '85mm').distance);
    expect(frame('CU', '24mm').fov).toBeGreaterThan(frame('CU', '85mm').fov);
    // Default Super 35 gate cropped to 16:9 is 24.89 x 14.0 mm.
    expect(frame('CU', '85mm').fov).toBeCloseTo(2 * Math.atan((24.89 / (16 / 9)) / 2 / 85) * 180 / Math.PI, 3);
  });

  describe('look and the camera side', () => {
    // Convention (documented in shotSpec.ts): R->L means the subject looks toward screen-left. Checked on the real camera.
    const screenDirection = (side: Side) => {
      const layout = previsLayoutSchema.parse({
        camera: { subjects: ['Mara'], angle: 'eye', side },
        objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', position: [0, 0.85, 0], size: [0.5, 1.7, 0.5], facingDeg: 0 }],
      });
      const [key] = planPrevisCamera(layout, 'static', 2, '50mm', 16 / 9)!;
      const position = new Vector3(...key!.position);
      const forward = new Vector3(...key!.target).sub(position).normalize();
      const right = forward.clone().cross(new Vector3(0, 1, 0)).normalize();
      // Mara faces +Z (facingDeg 0). Positive: she looks toward screen-right.
      return new Vector3(0, 0, 1).dot(right);
    };

    it('matches the planner: left looks screen-right, right and the three-quarters look screen-left', () => {
      expect(screenDirection('left')).toBeGreaterThan(0.9);
      expect(screenDirection('right')).toBeLessThan(-0.9);
      expect(screenDirection('front_three_quarter')).toBeLessThan(-0.3);
      expect(screenDirection('rear_three_quarter')).toBeLessThan(-0.3);
      expect(Math.abs(screenDirection('front'))).toBeLessThan(0.1);
    });

    it('maps look R->L and L->R to the camera side', () => {
      const layout = completePrevisCamera(insertLayout(), '', 'static', '');
      const side = (look: string, start: Side) =>
        constrainPrevisToSpec({ ...layout, camera: { ...layout.camera!, side: start } }, spec({ shotSize: 'MS', look })).camera!.side;
      expect(side('R->L', 'left')).toBe('right');
      expect(side('R->L', 'front')).toBe('front_three_quarter');
      expect(side('R->L', 'rear_three_quarter')).toBe('rear_three_quarter');
      expect(side('L->R', 'right')).toBe('left');
      expect(side('to camera', 'right')).toBe('front');
      expect(screenDirection(side('R->L', 'left'))).toBeLessThan(0);
      expect(screenDirection(side('L->R', 'right'))).toBeGreaterThan(0);
    });

    it('reports a side that contradicts the look, and leaves rigged cameras alone', () => {
      const layout = completePrevisCamera(insertLayout(), '', 'static', '');
      const faceLeft = spec({ shotSize: 'MS', look: 'R->L' });
      const wrong = { ...layout, camera: { ...layout.camera!, subjects: ['Mara'], side: 'left' as const } };
      const [issue] = validatePrevisAgainstSpec(wrong, faceLeft);
      expect(issue).toMatchObject({ code: 'look_side', field: 'look' });
      expect(issue!.message).toMatch(/^spec cannot be satisfied: /);
      expect(validatePrevisAgainstSpec({ ...wrong, camera: { ...wrong.camera, angle: 'overhead' } }, faceLeft)).toEqual([]);
    });
  });

  it('corrects a walking animal the model classed as a bird or prop, and leaves real birds alone', () => {
    const layout = normalizeGeneratedPrevis({
      camera: { subjects: ['Barnaby'], angle: 'eye', side: 'left' },
      objects: [
        { name: 'Barnaby', kind: 'bird', shape: 'sphere', color: '#5c5346', position: [0, 0.2, 0], size: [0.38, 0.16, 0.24] },
        { name: 'Gull', kind: 'bird', shape: 'sphere', color: '#eeeeee', position: [2, 3, 0], size: [0.4, 0.2, 0.5] },
        { name: 'Unlit_Match', kind: 'prop', shape: 'box', color: '#aa8855', position: [0.1, 0.2, 0], size: [0.05, 0.01, 0.01] },
      ],
    });
    const fixed = correctCreatureKinds(layout, ['Barnaby: Unbothered tabby who steals the last match', 'Gull: a cheeky herring gull', 'Barnaby, an unbothered cat, drops the unlit match.']);
    expect(fixed.objects.map(object => `${object.name}:${object.kind}`)).toEqual(['Barnaby:actor', 'Gull:bird', 'Unlit_Match:prop']);
    expect(correctCreatureKinds(layout, ['A storm rages.'])).toBe(layout);
    const leash = normalizeGeneratedPrevis({ objects: [
      { name: 'Leash', kind: 'prop', shape: 'box', color: '#aa0000', position: [0, 0.5, 0], endPosition: [2, 0.5, 0], size: [0.02, 0.02, 1] },
      { name: 'Rex', kind: 'prop', shape: 'box', color: '#664422', position: [0, 0.3, 0], size: [0.3, 0.5, 0.8] },
    ] });
    expect(correctCreatureKinds(leash, ["Leash: the dog's red leash", 'Rex: a scruffy terrier']).objects.map(object => object.kind)).toEqual(['prop', 'prop']);
  });

  it('leaves far still scenery out of the framing unless the shot is an extreme wide', () => {
    const lantern = normalizeGeneratedPrevis({
      camera: { subjects: ['Arthur', 'Barnaby', 'FresnelPedestal', 'CargoShipBow'], angle: 'eye', side: 'left' },
      objects: [
        { name: 'Arthur', kind: 'actor', shape: 'cylinder', color: '#223344', position: [-2.2, 0.875, 0], size: [0.48, 1.75, 0.3] },
        { name: 'Barnaby', kind: 'actor', shape: 'sphere', color: '#5c5346', position: [0.62, 1.02, 0.15], size: [0.38, 0.16, 0.24] },
        { name: 'FresnelPedestal', kind: 'prop', shape: 'cylinder', color: '#333333', position: [0, 0.55, 0], size: [0.85, 1.1, 0.85] },
        { name: 'CargoShipBow', kind: 'vehicle', shape: 'box', color: '#444444', position: [19.5, 2, -21], size: [8.5, 7, 22] },
      ],
    });
    expect(constrainPrevisToSpec(lantern, spec({ shotSize: 'WS', lens: '24mm', look: 'L -> R' })).camera?.subjects).toEqual(['Arthur', 'Barnaby', 'FresnelPedestal']);
    expect(constrainPrevisToSpec(lantern, spec({ shotSize: 'EWS', lens: '24mm', look: 'L -> R' })).camera?.subjects).toContain('CargoShipBow');
    const pedestalFirst = { ...lantern, camera: { ...lantern.camera!, subjects: ['FresnelPedestal', 'Arthur', 'Barnaby'] } };
    expect(constrainPrevisToSpec(pedestalFirst, spec({ shotSize: 'WS', lens: '24mm', look: 'L -> R' })).camera?.subjects).toEqual(['Arthur', 'FresnelPedestal', 'Barnaby']);
    expect(constrainPrevisToSpec(pedestalFirst, spec({ shotSize: 'WS', lens: '24mm' })).camera?.subjects?.[0]).toBe('FresnelPedestal');
    const sailing = { ...lantern, objects: lantern.objects.map(object => object.name === 'CargoShipBow' ? { ...object, endPosition: [12, 2, -10] as [number, number, number] } : object) };
    expect(constrainPrevisToSpec(sailing, spec({ shotSize: 'WS', lens: '24mm', look: 'L -> R' })).camera?.subjects).toContain('CargoShipBow');
  });

  it('drops a car rig whose first subject is not a moving vehicle', () => {
    const room = (subjects: string[]) => normalizeGeneratedPrevis({
      camera: { subjects, angle: 'eye', side: 'right', mount: 'interior' },
      objects: [
        { name: 'Arthur', kind: 'actor', shape: 'cylinder', color: '#223344', position: [0, 0.85, 0], endPosition: [1, 0.85, 0], size: [0.5, 1.7, 0.5] },
        { name: 'Van', kind: 'vehicle', shape: 'box', color: '#888888', position: [0, 0.8, 6], endPosition: [8, 0.8, 6], size: [2, 1.6, 4.5] },
      ],
    });
    expect(completePrevisCamera(room(['Arthur']), '', 'push_in', '').camera?.mount).toBeUndefined();
    expect(completePrevisCamera(room(['Van']), '', 'tracking', '').camera?.mount).toBe('interior');
  });

  describe('screen direction through the planned camera', () => {
    const layout = completePrevisCamera(insertLayout(), '', 'static', '');
    const mara = { ...layout, camera: { ...layout.camera!, subjects: ['Mara'], side: 'left' as const } };
    const lToR = spec({ shotSize: 'MS', travel: 'L->R' });
    const codes = (target: PrevisLayout, screenTravel: number, holdsDirection = true) =>
      validatePrevisAgainstSpec(target, lToR, {}, { holdsDirection, screenTravel }).map(issue => issue.code);

    it('flags a planned camera that reads the lead the wrong way, or straight down the lens, though the side is right', () => {
      expect(codes(mara, 0.6)).toEqual([]);
      expect(codes(mara, -0.6)).toEqual(['screen_direction']);
      expect(codes(mara, 0.01)).toEqual(['screen_direction']);
    });

    it('leaves alone what the planner does not hold to a direction: rigs, reveals, overheads and close two-shots', () => {
      expect(codes(mara, -0.6, false)).toEqual([]);
      expect(codes({ ...mara, camera: { ...mara.camera, angle: 'overhead' } }, -0.6)).toEqual([]);
      expect(previsHoldsScreenDirection(mara, 'static', 'medium_shot')).toBe(true);
      expect(previsHoldsScreenDirection({ ...mara, camera: { ...mara.camera, angle: 'overhead' } }, 'static')).toBe(false);
      expect(previsHoldsScreenDirection({ ...mara, camera: { ...mara.camera, reveal: { subject: 'Mara', at: 0.5 } } } as PrevisLayout, 'static')).toBe(false);
      const twoShot = { ...mara, camera: { ...mara.camera, subjects: ['Mara', 'Writing desk'] } };
      expect(previsHoldsScreenDirection(twoShot, 'static', 'medium_shot')).toBe(false);
      expect(previsHoldsScreenDirection(twoShot, 'static', 'wide_establishing')).toBe(true);
    });
  });

  describe('aperture', () => {
    it('is the lens default, not f/1.8, when the spec names none', () => {
      const layout = insertLayout();
      const ews = constrainPrevisToSpec(layout, spec({ shotSize: 'EWS', lens: '10mm' })).camera!;
      expect(ews.aperture).toBe('f/5.6');
      expect(ews.aperture).not.toBe('f/1.8');
      expect(constrainPrevisToSpec(layout, spec({ shotSize: 'MS', lens: '35mm' })).camera!.aperture).toBe('f/2.8');
      expect(constrainPrevisToSpec(layout, spec({ shotSize: 'CU', lens: '135mm' })).camera!.aperture).toBe('f/2');
      expect(constrainPrevisToSpec(layout, spec({ shotSize: 'CU', lens: '85mm f/1.4' })).camera!.aperture).toBe('f/1.4');
    });

    it('is never hardcoded where rehearsals are created', () => {
      const panel = shotProject().nodes.board_1.shotList![0]!;
      panel.lens = '10mm';
      expect(rehearsalCameraDefaults(panel, undefined).aperture).toBe('f/5.6');
      panel.lens = '85mm f/1.4';
      expect(rehearsalCameraDefaults(panel, undefined).aperture).toBe('f/1.4');
      expect(rehearsalCameraDefaults(undefined, undefined)).toEqual({});
    });

    it('flags a card aperture or lens that contradicts what the panel asks for', () => {
      const asked = spec({ shotSize: 'MS', lens: '85mm f/1.4' });
      expect(validatePrevisAgainstSpec(undefined, asked, { lensFocalLength: '85mm', aperture: 'f/1.4' })).toEqual([]);
      expect(validatePrevisAgainstSpec(undefined, asked, { lensFocalLength: '35mm Prime', aperture: 'f/1.8' }).map(issue => issue.code).sort()).toEqual(['aperture', 'lens']);
    });
  });
});

describe('motion in words', () => {
  it('describes travel as screen direction and depth, with no numbers', () => {
    const layout = previsLayoutSchema.parse({
      camera: { subjects: ['Mara'], angle: 'eye', side: 'left' },
      objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', position: [0, 0.85, 0], endPosition: [4, 0.85, 0], size: [0.5, 1.7, 0.5] }],
    });
    const [motion] = describeStandInMotion(layout);
    expect(motion).toMatchObject({ name: 'Mara', words: 'screen-right' });
    expect(motion!.words).not.toMatch(/\d/);
    expect(describeStandInMotion({ ...layout, camera: { ...layout.camera!, side: 'front' } })[0]!.words).toBe('toward the camera');
    expect(describeStandInMotion({ ...layout, camera: { ...layout.camera!, side: 'rear' } })[0]!.words).toBe('away from the camera');
    expect(describeStandInMotion({ objects: layout.objects })[0]!.words).toBe('through the shot');
    expect(describeStandInMotion(undefined)).toEqual([]);
  });
});
