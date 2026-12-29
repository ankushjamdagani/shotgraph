import { oneCamera } from '../helpers/cameras.js';
import { expect, it } from 'vitest';
import { layerPicture, planPreviewPicture } from '../../src/domain/planPicture.js';
import { renderSchematicSvg, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import { shotPlanSchema } from '../../src/domain/storyboard.js';

const owner = { id: 'scene', artifacts: { metadata: { aspectRatio: '9:16' } } };
const nodes: Record<string, any> = { v: { id: 'v', stage: 'previs', parentId: 'scene', artifacts: {}, previsShots: { p: oneCamera({ approvedRehearsal: { frames: { startUrl: 'still.png' } } as never }) } } };
const plan = shotPlanSchema.parse({ id: 'p', duration: 2, action: 'Turn' });

it('orders approved Shot, still, sketch and local reference', () => {
  const reference = 'assets/ref.png';
  const frame = { id: 'f', source: 'imported' as const, mediaUrl: 'pick.png', createdAt: 'today' };
  const shot = { id: 'shot', stage: 'shot', title: '', parentId: 'v', artifacts: { metadata: { planId: 'p' } }, keyframes: { selection: {}, takes: [{ ...frame, kind: 'keyframe' as const, which: 'start' as const, mediaUrl: 'approved.png' }], approval: { startFrameId: 'f', approvedAt: 'today' } } };
  expect(planPreviewPicture({ nodes: { ...nodes, shot } }, owner, { ...plan, frame })).toEqual({ kind: 'frame', file: 'approved.png' });
  expect(planPreviewPicture({ nodes }, owner, { ...plan, reference, frame })).toEqual({ kind: 'previs', file: 'still.png' });
  expect(planPreviewPicture({ nodes: {} }, owner, { ...plan, reference, frame })).toEqual({ kind: 'frame', file: frame.mediaUrl });
  expect(planPreviewPicture({ nodes: {} }, owner, { ...plan, reference })).toEqual({ kind: 'reference', file: reference });
  for (const invalid of ['assets/../private', 'https://example.org/image', undefined]) {
    expect(planPreviewPicture({ nodes }, owner, { ...plan, reference: invalid })).toEqual({ kind: 'previs', file: 'still.png' });
  }
});

it('falls back to the schematic using board aspect before project aspect', () => {
  const schematic = (aspect: string) => ({
    kind: 'schematic', url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSchematicSvg(shotSpecFromPanel(plan), aspect)),
  });
  expect(planPreviewPicture({ nodes: {} }, owner, plan, '16:9')).toEqual(schematic('9:16'));
  expect(planPreviewPicture({ nodes: {} }, { id: 'scene', artifacts: {} }, plan, '16:9')).toEqual(schematic('16:9'));
});

it('shows the Previs chosen in the open cut, and each cut its own', () => {
  const b = { ...nodes.v, id: 'b', versionOfId: 'v', previsShots: { p: oneCamera({ approvedRehearsal: { frames: { startUrl: 'b.png' } } as never }) } };
  const project = { nodes: { ...nodes, b }, variantChoices: { cut1: { v: 'v' }, cut2: { v: 'b' } } };
  for (const [activeWorkingCutId, file] of [['cut1', 'still.png'], ['cut2', 'b.png']]) {
    expect(planPreviewPicture({ ...project, activeWorkingCutId }, owner, plan)).toEqual({ kind: 'previs', file });
    expect(layerPicture({ ...project, activeWorkingCutId }, owner, plan, 'previs')).toEqual({ file, video: false });
  }
});
