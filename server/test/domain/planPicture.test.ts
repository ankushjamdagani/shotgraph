import { expect, it } from 'vitest';
import { planPreviewPicture } from '../../src/domain/planPicture.js';
import { renderSchematicSvg, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import { storyboardPanelSchema } from '../../src/domain/storyboard.js';

const owner = { artifacts: { metadata: { aspectRatio: '9:16' } } };
const nodes = { v: { approvedRehearsal: { frames: { startUrl: 'still.png' } } } };
const plan = storyboardPanelSchema.parse({ id: 'p', duration: 2, beat: 'Turn', linkedPrevisId: 'v' });

it('prefers the working frame, then a local reference, then the approved still', () => {
  const reference = 'assets/ref.png';
  const frame = { id: 'f', source: 'imported' as const, mediaUrl: 'pick.png', createdAt: 'today' };
  expect(planPreviewPicture(nodes, owner, { ...plan, reference, frame })).toEqual({ kind: 'frame', file: frame.mediaUrl });
  expect(planPreviewPicture(nodes, owner, { ...plan, reference })).toEqual({ kind: 'reference', file: reference });
  for (const invalid of ['assets/../private', 'https://example.org/image', undefined]) {
    expect(planPreviewPicture(nodes, owner, { ...plan, reference: invalid })).toEqual({ kind: 'previs', file: 'still.png' });
  }
});

it('falls back to the schematic using board aspect before project aspect', () => {
  const schematic = (aspect: string) => ({
    kind: 'schematic', url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSchematicSvg(shotSpecFromPanel(plan), aspect)),
  });
  expect(planPreviewPicture({}, owner, plan, '16:9')).toEqual(schematic('9:16'));
  expect(planPreviewPicture({}, { artifacts: {} }, plan, '16:9')).toEqual(schematic('16:9'));
});
