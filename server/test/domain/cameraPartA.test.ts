import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { planPrevisCamera, PREVIS_SIDE_ANGLES } from '../../src/domain/previs/camera.js';
import { rebaseFraming, reframe } from '../../src/domain/reframe.js';
import { parseRehearsalMove, REHEARSAL_MOVES } from '../../src/domain/rehearsalIntent.js';
import { LOOK_SIDES, sideForLook } from '../../src/domain/shotSpec.js';
import { completePrevisCamera, previsLayoutSchema, type PrevisLayout } from '../../src/services/previsLayout.js';

const mara = {
  name: 'Mara',
  kind: 'actor' as const,
  shape: 'box' as const,
  color: '#336699',
  position: [0, 0.85, 0] as [number, number, number],
  size: [0.5, 1.7, 0.4] as [number, number, number],
  facingDeg: 0,
};

const tomas = {
  name: 'Tomas',
  kind: 'actor' as const,
  shape: 'box' as const,
  color: '#996633',
  position: [3, 0.85, 0] as [number, number, number],
  size: [0.5, 1.7, 0.4] as [number, number, number],
  facingDeg: 180,
};

function projectNdcX(frame: { position: number[]; target: number[]; fov: number }, point: [number, number, number], aspect = 16 / 9) {
  const cam = new PerspectiveCamera(frame.fov, aspect, 0.1, 500);
  cam.position.set(frame.position[0], frame.position[1], frame.position[2]);
  cam.lookAt(frame.target[0], frame.target[1], frame.target[2]);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return new Vector3(...point).project(cam).x;
}

describe('Slice 5 Part A server domain', () => {
  it('A1: adds mirrored left corner sides to angles and screen-direction rules', () => {
    expect(PREVIS_SIDE_ANGLES.front_three_quarter_left).toBe(-PREVIS_SIDE_ANGLES.front_three_quarter);
    expect(PREVIS_SIDE_ANGLES.rear_three_quarter_left).toBe(-PREVIS_SIDE_ANGLES.rear_three_quarter);
    expect(LOOK_SIDES['L->R']).toContain('front_three_quarter_left');
    expect(LOOK_SIDES['L->R']).toContain('rear_three_quarter_left');
    expect(sideForLook('L->R', 'front')).toBe('front_three_quarter_left');
    expect(sideForLook('L->R', 'rear')).toBe('rear_three_quarter_left');
    expect(() => previsLayoutSchema.parse({
      objects: [mara],
      camera: { subjects: ['Mara'], angle: 'eye', side: 'front_three_quarter_left' },
    })).not.toThrow();
  });

  it('A2: inFrame places subject a third from left or right edge, except mount/shoulder/overhead', () => {
    const base: PrevisLayout = {
      objects: [mara],
      camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
    };
    const [leftFrame] = planPrevisCamera({ ...base, camera: { ...base.camera!, inFrame: 'left' } }, 'push_in', 2, '35mm', 16 / 9)!;
    const [rightFrame] = planPrevisCamera({ ...base, camera: { ...base.camera!, inFrame: 'right' } }, 'push_in', 2, '35mm', 16 / 9)!;
    expect(projectNdcX(leftFrame, mara.position)).toBeCloseTo(-1 / 3, 2);
    expect(projectNdcX(rightFrame, mara.position)).toBeCloseTo(1 / 3, 2);

    const [overheadFrame] = planPrevisCamera({ ...base, camera: { ...base.camera!, angle: 'overhead', inFrame: 'left' } }, 'static', 2, '35mm', 16 / 9)!;
    expect(projectNdcX(overheadFrame, mara.position)).toBeCloseTo(0, 2);
  });

  it('A3: everyone frames all groupSubjects without anchor while keeping first subject side', () => {
    const single: PrevisLayout = {
      objects: [mara, tomas],
      camera: { subjects: ['Mara', 'Tomas'], angle: 'eye', side: 'front', anchor: 'head' },
    };
    const group: PrevisLayout = {
      ...single,
      camera: { ...single.camera!, everyone: true },
    };
    const [fSingle] = planPrevisCamera(single, 'static', 2, '35mm', 16 / 9, 'close_up')!;
    const [fGroup] = planPrevisCamera(group, 'static', 2, '35mm', 16 / 9, 'close_up')!;
    const distSingle = Math.hypot(...fSingle.position.map((v, i) => v - fSingle.target[i]));
    const distGroup = Math.hypot(...fGroup.position.map((v, i) => v - fGroup.target[i]));
    expect(distGroup).toBeGreaterThan(distSingle);
    expect(fGroup.target[0]).toBeCloseTo(1.5, 1);
  });

  it('A4: removes handheld from RehearsalMove and maps handheld words to static + shake 0.3', () => {
    expect((REHEARSAL_MOVES as readonly string[]).includes('handheld')).toBe(false);
    expect(parseRehearsalMove('Handheld')).toBe('static');

    const layout: PrevisLayout = {
      objects: [mara],
      camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
    };
    expect(completePrevisCamera(layout, 'Handheld', 'static').camera?.shake).toBe(0.3);
    expect(completePrevisCamera({ ...layout, camera: { ...layout.camera!, shake: 0 } }, 'Handheld', 'static').camera?.shake).toBe(0);

    const reframed = reframe(
      { ...layout, camera: { ...layout.camera!, shake: 0.7 } },
      { id: 's1', label: 'Shot 1', shotType: 'MS', action: '', notes: '' },
      { shotType: 'medium_shot', lensFocalLength: '35mm Prime', cameraMovement: 'static' },
      { shotType: 'close_up', lensFocalLength: '50mm', cameraMovement: 'static' },
    );
    expect(reframed?.shake).toBe(0.7);
  });

  it('A5: rebaseFraming preserves inFrame, everyone, and shake', () => {
    const base: PrevisLayout = { objects: [mara], camera: { subjects: ['Mara'], angle: 'eye', side: 'front' } };
    const edited: PrevisLayout = { objects: [mara], camera: { subjects: ['Mara'], angle: 'eye', side: 'front_three_quarter_left', inFrame: 'left', everyone: true, shake: 0.3 } };
    const now: PrevisLayout = { objects: [mara], camera: { subjects: ['Mara'], angle: 'eye', side: 'front', fill: 1.8 } };
    const rebased = rebaseFraming(edited, base, now);
    expect(rebased?.camera).toMatchObject({
      side: 'front_three_quarter_left',
      inFrame: 'left',
      everyone: true,
      shake: 0.3,
      fill: 1.8,
    });
  });
});
