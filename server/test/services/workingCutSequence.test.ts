import { expect, test } from 'vitest';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import { createWorkingCutVariant, validateWorkingCutSequence, workingCutSequenceSchema } from '../../src/services/workingCutSequence.js';

function project(): FilmProject {
  const node = (id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode => ({
    id, stage, parentId: null, title: id, prompt: '', versionLabel: 'Variant A', modelEngine: 'external',
    artifacts: {}, metadata: { status: 'ready', createdAt: '2026-11-22' }, ...fields,
  });
  return {
    id: 'project', name: 'Night Courier', projectRoot: '/project', schemaVersion: 3, edges: {},
    fps: 24, targetDurationSec: 10, aspectRatio: '16:9', styleMarkdown: '', styleTokens: {},
    activeScriptId: 'script', activeWorkingCutId: 'cut',
    scenes: [{ id: 'station', name: 'Station Arrival', scriptId: 'script', order: 0, targetDurationSec: 5 }],
    nodes: Object.fromEntries([
      node('script', 'script'), node('cut', 'assembly', { type: 'director.working_cut', parentId: 'script' }),
      node('shot', 'shot', { sceneId: 'station' }),
      node('take', 'footage', { sceneId: 'station', shotId: 'shot' }),
      node('alternate', 'footage', { sceneId: 'station', shotId: 'shot', artifacts: { metadata: { durationSec: 6 } } }),
      node('three', 'footage', { type: 'take.threejs', sceneId: 'station', shotId: 'shot' }),
    ].map(n => [n.id, n])),
    workingCutSequence: { version: 1, originalByScript: { script: 'cut' }, cuts: {
      cut: { scriptId: 'script', lanes: [], layers: [], scenes: [{ sceneId: 'station', shots: [
        { placementId: 'slot', shotId: 'shot', trimStartSec: 1, durationSec: 3, videoTakeId: 'take', threeDTakeId: 'three' },
      ] }] },
    } },
  };
}

test('two variants preserve independent edits and both output selections through save/reload', () => {
  const source = project();
  const sequence = source.workingCutSequence;
  source.nodes.variant = { ...source.nodes.cut, id: 'variant' };
  const variant = sequence.cuts.variant = createWorkingCutVariant(sequence.cuts.cut, 'copy');
  Object.assign(variant.scenes[0].shots[0], { videoTakeId: 'alternate', trimStartSec: 2 });
  const saved = workingCutSequenceSchema.parse(JSON.parse(JSON.stringify(sequence)));
  expect(validateWorkingCutSequence(source, saved)).toEqual([]);
  expect(saved.cuts.cut.scenes[0].shots[0]).toMatchObject({ videoTakeId: 'take', threeDTakeId: 'three', trimStartSec: 1 });
  expect(saved.cuts.variant.scenes[0].shots[0]).toMatchObject({ videoTakeId: 'alternate', threeDTakeId: 'three', trimStartSec: 2 });
  expect(createWorkingCutVariant(variant, 'empty')).toEqual({ scriptId: 'script', lanes: [], scenes: [], layers: [] });
});
test('rejects foreign takes and trims beyond source duration', () => {
  const p = project();
  p.nodes.take.shotId = 'foreign';
  expect(validateWorkingCutSequence(p, p.workingCutSequence)).toContainEqual(expect.objectContaining({ nodeId: 'take' }));
  Object.assign(p.workingCutSequence.cuts.cut.scenes[0].shots[0], { videoTakeId: 'alternate', trimStartSec: 5 });
  expect(validateWorkingCutSequence(p, p.workingCutSequence)).toContainEqual(expect.objectContaining({ message: 'The placement exceeds the video Take duration.' }));
});
