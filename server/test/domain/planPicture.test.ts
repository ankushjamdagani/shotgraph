import { oneCamera } from '../helpers/cameras.js';
import { expect, it } from 'vitest';
import { layerPicture, planDiagram, planPreviewPicture } from '../../src/domain/planPicture.js';
import { renderDiagramSvg, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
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

it('falls back to the diagram using board aspect before project aspect', () => {
  const diagram = (aspect: string) => ({
    kind: 'diagram', url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderDiagramSvg(shotSpecFromPanel(plan), aspect)),
  });
  expect(planPreviewPicture({ nodes: {} }, owner, plan, '16:9')).toEqual(diagram('9:16'));
  expect(planPreviewPicture({ nodes: {} }, { id: 'scene', artifacts: {} }, plan, '16:9')).toEqual(diagram('16:9'));
});

it('shows the Previs chosen in the open cut, and each cut its own', () => {
  const b = { ...nodes.v, id: 'b', versionOfId: 'v', previsShots: { p: oneCamera({ approvedRehearsal: { frames: { startUrl: 'b.png' } } as never }) } };
  const project = { nodes: { ...nodes, b }, variantChoices: { cut1: { v: 'v' }, cut2: { v: 'b' } } };
  for (const [activeWorkingCutId, file] of [['cut1', 'still.png'], ['cut2', 'b.png']]) {
    expect(planPreviewPicture({ ...project, activeWorkingCutId }, owner, plan)).toEqual({ kind: 'previs', file });
    expect(layerPicture({ ...project, activeWorkingCutId }, owner, plan, 'previs')).toEqual({ file, video: false });
  }
});

it('draws the plan as it is written: size, move, who is in it and where', () => {
  const variant = { id: 'v1', label: 'Front', promptDelta: '' };
  const asset = (id: string, name: string, category: string) => [id, { id, name, category, coreDescription: '', defaultVariantId: 'v1', variants: [variant] }];
  const project = {
    assets: Object.fromEntries([asset('m', 'Mara', 'character'), asset('t', 'Tomas', 'character'), asset('cabin', 'Ferry cabin', 'environment'), asset('deck', 'Ferry deck', 'environment')]),
    nodes: {
      script: { id: 'script', stage: 'script', parentId: null, artifacts: { scenes: [{ id: 's1', locationId: 'cabin', timeOfDay: 'DAWN', elements: [] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 's1' }, assetBindings: [{ assetId: 'm' }, { assetId: 't' }] },
    },
  } as never;
  const draw = (changes: object) => planDiagram(project, 'scene', { ...plan, ...changes }, '16:9');
  expect(draw({})).toMatch(/Mara<.*Tomas</);
  expect(draw({})).toContain('>Ferry cabin, dawn<');
  expect(draw({ subjectAssetIds: ['t'] })).not.toContain('Mara');
  expect(draw({ locationId: 'deck' })).toContain('>Ferry deck, dawn<');
  expect(draw({ shotType: 'CU' })).toContain('data-shot-size="CU"');
  expect(draw({ movement: 'pan left' })).toContain('data-move="pan_left"');
  expect(draw({ look: 'L->R', travel: 'R->L', transition: 'dissolve', lens: '85mm' })).not.toContain('data-role="look"');
  expect(draw({ transition: 'dissolve' })).not.toContain('dissolve');
  expect(draw({ lens: '85mm' })).not.toContain('85mm');
});
