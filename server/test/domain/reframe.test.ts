import { expect, it } from 'vitest';
import { cameraInUseOf } from '../../src/domain/shotCameras.js';
import { cameraChanges } from '../../src/domain/shotSet.js';
import { approveCamera } from '../../src/services/cameraApproval.js';
import { buildStoryboardFramePrompt, resolveShotComposition } from '../../src/services/storyboardFramePrompt.js';
import { shotProject } from '../helpers/shotProject.js';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { effectivePlan, rebaseFraming, reframe, type ShotCameraSettings } from '../../src/domain/reframe.js';
import type { ShotPlan } from '../../src/domain/storyboard.js';
import { previsLayoutSchema, type PrevisLayout } from '../../src/services/previsLayout.js';

const wide = { shotType: 'wide_establishing', lensFocalLength: '24mm', cameraMovement: 'static' } as const;
const plan = { id: 'p', action: 'She waits', notes: '', shotType: 'WS', lens: '24mm', movement: 'Static' } as ShotPlan;
const layout = previsLayoutSchema.parse({
  objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
  camera: { subjects: ['Mara'], angle: 'eye', side: 'left', anchor: 'center', lensMm: 24, fill: 0.5, follow: false },
});
/** How much of the frame's height Mara takes at the start. */
const cover = (camera: PrevisLayout['camera'], settings: ShotCameraSettings) => {
  const [first] = planPrevisCamera({ ...layout, camera }, 'static', 4, settings.lensFocalLength, 16 / 9, settings.shotType)!;
  const distance = Math.hypot(...first!.position.map((v, i) => v - first!.target[i]!));
  return 1.8 / (2 * distance * Math.tan((first!.fov * Math.PI) / 360));
};
it('each tighter size shows less of the person, whatever the layout asked for', () => {
  const sizes = ['wide_establishing', 'medium_shot', 'medium_close_up', 'close_up', 'extreme_close_up'] as const;
  const covers = sizes.map((shotType) => { const after = { ...wide, shotType }; return cover(reframe(layout, plan, wide, after), after); });
  for (let i = 1; i < covers.length; i++) expect(covers[i]).toBeGreaterThan(covers[i - 1]! * 1.1);
});
it('a new lens replaces the lens of the layout and keeps the side', () => {
  const camera = reframe(layout, plan, wide, { ...wide, lensFocalLength: '85mm' });
  expect(camera).toEqual({ ...layout.camera, lensMm: 85 });
});
it('Follow follows and Still stands, whatever the layout said before', () => {
  expect(reframe(layout, plan, wide, { ...wide, cameraMovement: 'tracking' })?.follow).toBe(true);
  const chase = { ...wide, cameraMovement: 'chase' };
  const camera = reframe(layout, plan, wide, chase);
  expect(camera?.follow).toBe(true);
  expect(reframe({ ...layout, camera }, plan, chase, wide)?.follow).toBe(false);
});
it('no change leaves the framing alone', () => expect(reframe(layout, plan, wide, wide)).toBe(layout.camera));
it('lays the camera over the plan, and keeps a viewpoint the size already implies', () => {
  expect(effectivePlan(plan, { ...wide, shotType: 'close_up', lensFocalLength: '85mm', cameraMovement: 'push_in' }))
    .toMatchObject({ shotType: 'CU', lens: '85mm', movement: 'push_in' });
  expect(effectivePlan({ ...plan, shotType: 'MS', seenFrom: 'shoulder' }, { ...wide, shotType: 'medium_shot' })).toMatchObject({ shotType: 'MS', seenFrom: 'shoulder' });
  expect(effectivePlan({ ...plan, shotType: 'MS', seenFrom: 'shoulder' }, { ...wide, shotType: 'medium_shot', seenFrom: 'straight' }).seenFrom).toBeUndefined();
});
it.each(['eyes', 'shoulder'] as const)('approves and prompts from Leon’s %s with Mara first in the plan', seenFrom => {
  const project = shotProject();
  const scene = project.nodes.board_1;
  const previs = project.nodes.previs_1;
  project.assets!.asset_leon = { ...project.assets!.asset_mara, id: 'asset_leon', name: 'Leon' };
  const panel = scene.shotList![0];
  panel.subjectAssetIds = ['asset_mara', 'asset_leon'];
  delete panel.look;
  const shot = previs.previsShots![panel.id];
  const camera = cameraInUseOf(project, previs, panel.id)!;
  const staged = previsLayoutSchema.parse({
    objects: [layout.objects[0], { ...layout.objects[0], name: 'Leon', position: [1.5, 0.9, 0] }],
    camera: { subjects: ['Mara', 'Leon'], angle: 'eye', side: 'left' },
  });
  camera.camera = { seenFrom };
  staged.camera = reframe(staged, panel, {}, camera.camera, project.assets);
  camera.changes = cameraChanges(project, previs, scene.shotList, panel.id, camera, staged);
  const { shotId } = approveCamera(project, { scene, previs, plan: panel, shot, camera });
  const filmed = project.nodes[shotId];
  expect(filmed.sourceRehearsal?.id).toBe(camera.approvedRehearsal?.id);
  filmed.sourceRehearsal!.frames = { startUrl: 'assets/start.png', endUrl: 'assets/end.png', capturedAt: '2026-01-01T00:00:00Z' };
  const composition = resolveShotComposition(project, filmed, 'start');
  const { prompt } = buildStoryboardFramePrompt({
    project, node: scene, panel, composition, keyframe: true, style: 'storyboard_sketch', supportedAspectRatios: [],
  });
  expect(prompt).toContain(seenFrom === 'eyes' ? 'point of view of Leon' : 'over Leon’s shoulder');
});

it('reframes when only seenFrom changes', () => {
  const twoLayout = previsLayoutSchema.parse({
    objects: [
      { name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] },
      { name: 'Leon', shape: 'box', kind: 'actor', color: '#ff6633', position: [1.5, 0.9, 0], size: [0.5, 1.8, 0.4] },
    ],
    camera: { subjects: ['Mara', 'Leon'], angle: 'eye', side: 'left', anchor: 'center', lensMm: 35, fill: 0.5, follow: false },
  });
  const otsCamera = reframe(twoLayout, plan, wide, { ...wide, seenFrom: 'shoulder' });
  expect(otsCamera?.shoulder).toBe(true);
  const straightCamera = reframe({ ...twoLayout, camera: otsCamera }, { ...plan, seenFrom: 'shoulder' }, { ...wide }, { ...wide, seenFrom: 'straight' });
  expect(straightCamera?.shoulder).toBeUndefined();
  expect(straightCamera?.mount).toBeUndefined();
});
it('saving the lens the panel shows for a camera without one is no change', () => {
  const open = { ...plan, lens: undefined } as ShotPlan;
  const { lensFocalLength: _, ...none } = wide;
  expect(reframe(layout, open, none, { ...none, lensFocalLength: '35mm Prime' })).toBe(layout.camera);
});
it('a height chosen while a new size was being saved keeps both', () => {
  const now = { ...layout, camera: reframe(layout, plan, wide, { ...wide, shotType: 'close_up' }) };
  const edited = { ...layout, camera: { ...layout.camera!, angle: 'high' as const } };
  expect(rebaseFraming(edited, layout, now)?.camera).toEqual({ ...now.camera, angle: 'high' });
  const moved = { ...now, objects: [{ ...layout.objects[0]!, position: [2, 0.9, 0] as [number, number, number] }] };
  expect(rebaseFraming(edited, layout, moved)).toBeUndefined();
});
