import { expect, test } from 'vitest';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import {
  createWorkingCutVariant, previewWorkingCutMigration, validateWorkingCutSequence, workingCutSequenceSchema,
} from '../../src/services/workingCutSequence.js';

function node(id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode {
  return {
    id, stage, parentId: null, title: id, prompt: '', versionLabel: 'Original',
    modelEngine: 'external', artifacts: {}, metadata: { status: 'ready', createdAt: '2026-11-20' },
    ...fields,
  };
}

function project(): FilmProject {
  const nodes = [
    node('script', 'script'),
    node('cut', 'assembly', { type: 'director.working_cut', parentId: 'script' }),
    node('shot', 'shot', { sceneId: 'station' }),
    node('take', 'footage', { sceneId: 'station', shotId: 'shot', artifacts: { mediaUrl: 'assets/platform.mp4' } }),
    node('alternate', 'footage', { sceneId: 'station', shotId: 'shot', artifacts: { mediaUrl: 'assets/alternate.mp4', metadata: { durationSec: 6 } } }),
    node('legacy', 'footage', { sceneId: 'roof' }),
  ];
  return {
    id: 'project', name: 'Night Courier', projectRoot: '/project', fps: 24, targetDurationSec: 10,
    aspectRatio: '16:9', styleMarkdown: '', styleTokens: {},
    activeScriptId: 'script', activeCut: { roof: 'legacy' },
    scenes: [
      { id: 'station', name: 'Station Arrival', scriptId: 'script', order: 0, targetDurationSec: 5,
        shots: [{ shotId: 'shot', trimStartSec: 1, durationSec: 3, videoTakeId: 'take' }] },
      { id: 'roof', name: 'Roof', scriptId: 'script', order: 1, targetDurationSec: 5 },
    ],
    nodes: Object.fromEntries(nodes.map(item => [item.id, item])),
  };
}

test('migrates existing placements and legacy scene footage without changing the source project', () => {
  const source = project();
  const original = structuredClone(source);
  const { sequence, issues } = previewWorkingCutMigration(source);
  expect(issues).toBeUndefined();
  expect(sequence?.originalByScript).toEqual({ script: 'cut' });
  expect(sequence?.cuts.cut.scenes).toEqual([
    { sceneId: 'station', shots: original.scenes[0].shots },
    { sceneId: 'roof', shots: [], legacyVideoTakeId: 'legacy' },
  ]);
  expect(source).toEqual(original);
});

test('two cuts preserve independent choices and trims through a JSON round trip', () => {
  const source = project();
  const sequence = previewWorkingCutMigration(source).sequence!;
  source.nodes.variant = node('variant', 'assembly', { type: 'director.working_cut', parentId: 'script' });
  const variant = createWorkingCutVariant(sequence.cuts.cut, 'copy');
  sequence.cuts.variant = variant;
  variant.scenes[0].shots[0].videoTakeId = 'alternate';
  variant.scenes[0].shots[0].trimStartSec = 2;
  variant.scenes.reverse();
  const saved = workingCutSequenceSchema.parse(JSON.parse(JSON.stringify(sequence)));
  expect(validateWorkingCutSequence(source, saved)).toEqual([]);
  expect(saved.cuts.cut.scenes[0].shots[0]).toMatchObject({ videoTakeId: 'take', trimStartSec: 1 });
  expect(saved.cuts.variant.scenes[1].shots[0]).toMatchObject({ videoTakeId: 'alternate', trimStartSec: 2 });
  expect(createWorkingCutVariant(variant, 'empty')).toEqual({ scriptId: 'script', scenes: [], layers: [] });
});

test('reports a foreign take and leaves the original project intact', () => {
  const source = project();
  source.nodes.take.shotId = 'different-shot';
  const original = structuredClone(source);
  const result = previewWorkingCutMigration(source);
  expect(result.sequence).toBeUndefined();
  expect(result.issues).toContainEqual(expect.objectContaining({ cutId: 'cut', sceneId: 'station', shotId: 'shot', nodeId: 'take' }));
  expect(source).toEqual(original);
});

test('rejects trims past the selected source and reports scenes without a Script', () => {
  const source = project();
  const sequence = previewWorkingCutMigration(source).sequence!;
  Object.assign(sequence.cuts.cut.scenes[0].shots[0], { videoTakeId: 'alternate', trimStartSec: 5 });
  expect(validateWorkingCutSequence(source, sequence)).toContainEqual(expect.objectContaining({
    nodeId: 'alternate', message: 'The placement exceeds the video Take duration.',
  }));
  delete source.scenes[1].scriptId;
  expect(previewWorkingCutMigration(source).issues).toContainEqual(expect.objectContaining({ sceneId: 'roof' }));
});

test('staged migration and independent cut edits persist while the legacy project stays intact', async () => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { addStagedWorkingCutVariant, saveStagedWorkingCut, stageWorkingCuts } =
    await import('../../src/services/workingCutDraftStore.js');
  const root = await mkdtemp(join(tmpdir(), 'shotgraph-working-cuts-'));
  try {
    const studio = join(root, '.studio');
    const sourcePath = join(studio, 'project.json');
    const draftPath = join(studio, 'working-cuts.json');
    await mkdir(studio);
    const source = { ...project(), projectRoot: root, schemaVersion: 3, edges: {}, revision: 4 };
    source.nodes.take.shotId = 'foreign-shot';
    const invalid = JSON.stringify(source);
    await writeFile(sourcePath, invalid);
    expect((await stageWorkingCuts(root)).issues).toContainEqual(expect.objectContaining({ nodeId: 'take' }));
    await expect(readFile(draftPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(sourcePath, 'utf8')).toBe(invalid);

    source.nodes.take.shotId = 'shot';
    const legacy = JSON.stringify(source);
    await writeFile(sourcePath, legacy);
    const { draft } = await stageWorkingCuts(root);
    expect(draft?.revision).toBe(0);
    const withVariant = await addStagedWorkingCutVariant(root, 0, 'cut', 'Festival cut', 'copy');
    const [variantId] = Object.keys(withVariant.variantTitles);
    const variant = withVariant.sequence.cuts[variantId];
    variant.scenes[0].shots[0].videoTakeId = 'alternate';
    variant.scenes[0].shots[0].trimStartSec = 2;
    await saveStagedWorkingCut(root, withVariant.revision, variantId, variant);
    await expect(saveStagedWorkingCut(root, withVariant.revision, variantId, variant)).rejects.toMatchObject({ statusCode: 409 });

    const reloaded = (await stageWorkingCuts(root)).draft!;
    expect(reloaded.sequence.cuts.cut.scenes[0].shots[0]).toMatchObject({ videoTakeId: 'take', trimStartSec: 1 });
    expect(reloaded.sequence.cuts[variantId].scenes[0].shots[0]).toMatchObject({ videoTakeId: 'alternate', trimStartSec: 2 });
    const priorDraft = await readFile(draftPath, 'utf8');
    variant.scenes[0].shots[0].trimStartSec = 20;
    await expect(saveStagedWorkingCut(root, reloaded.revision, variantId, variant)).rejects.toMatchObject({ statusCode: 422 });
    expect(await readFile(draftPath, 'utf8')).toBe(priorDraft);
    expect(await readFile(sourcePath, 'utf8')).toBe(legacy);

    await writeFile(sourcePath, JSON.stringify({ ...source, revision: 5 }));
    await expect(stageWorkingCuts(root)).rejects.toMatchObject({ statusCode: 409 });
    expect(await readFile(draftPath, 'utf8')).toBe(priorDraft);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
