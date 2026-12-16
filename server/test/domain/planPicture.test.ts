import { expect, it } from 'vitest';
import { planPreviewPicture } from '../../src/domain/planPicture.js';
import { renderSchematicSvg, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import { shotPlanSchema } from '../../src/domain/storyboard.js';

const owner = { id: 'scene', artifacts: { metadata: { aspectRatio: '9:16' } } };
const nodes = { v: { id: 'v', stage: 'previs', parentId: 'scene', artifacts: {}, previsShots: { p: { approvedRehearsal: { frames: { startUrl: 'still.png' } } } } } };
const plan = shotPlanSchema.parse({ id: 'p', duration: 2, action: 'Turn' });

it('orders approved Shot, still, sketch and local reference', () => {
  const reference = 'assets/ref.png';
  const frame = { id: 'f', source: 'imported' as const, mediaUrl: 'pick.png', createdAt: 'today' };
  const shot = { id: 'shot', stage: 'shot', artifacts: {}, keyframes: { selection: {}, takes: [{ ...frame, kind: 'keyframe' as const, which: 'start' as const, mediaUrl: 'approved.png' }], approval: { startFrameId: 'f', approvedAt: 'today' } } };
  expect(planPreviewPicture({ ...nodes, shot }, owner, { ...plan, linkedShotId: 'shot', frame })).toEqual({ kind: 'frame', file: 'approved.png' });
  expect(planPreviewPicture(nodes, owner, { ...plan, reference, frame })).toEqual({ kind: 'previs', file: 'still.png' });
  expect(planPreviewPicture({}, owner, { ...plan, reference, frame })).toEqual({ kind: 'frame', file: frame.mediaUrl });
  expect(planPreviewPicture({}, owner, { ...plan, reference })).toEqual({ kind: 'reference', file: reference });
  for (const invalid of ['assets/../private', 'https://example.org/image', undefined]) {
    expect(planPreviewPicture(nodes, owner, { ...plan, reference: invalid })).toEqual({ kind: 'previs', file: 'still.png' });
  }
});

it('falls back to the schematic using board aspect before project aspect', () => {
  const schematic = (aspect: string) => ({
    kind: 'schematic', url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSchematicSvg(shotSpecFromPanel(plan), aspect)),
  });
  expect(planPreviewPicture({}, owner, plan, '16:9')).toEqual(schematic('9:16'));
  expect(planPreviewPicture({}, { id: 'scene', artifacts: {} }, plan, '16:9')).toEqual(schematic('16:9'));
});
