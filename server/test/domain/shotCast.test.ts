import { describe, expect, it } from 'vitest';
import { buildProjectAsset, planCast, resolveNodeAssets, toggledSubjects, type AssetProjectLike } from '../../src/domain/assets.js';
import { shotViewpointSubject, type ShotPlan } from '../../src/domain/storyboard.js';
import { normalizeShotSubjects } from '../../src/domain/shotSubjects.js';

const asset = (id: string, name: string, category: 'character' | 'environment' | 'prop' = 'character') =>
  buildProjectAsset({ id, name, category });
const plan = (extra: Partial<ShotPlan> = {}): ShotPlan =>
  ({ id: 'pnl-1', action: '', notes: '', duration: 2, ...extra }) as ShotPlan;

function film(shotPlan: ShotPlan, shot: object = {}): AssetProjectLike {
  return {
    assets: {
      mara: asset('mara', 'Mara'), tom: asset('tom', 'Tom'), lamp: asset('lamp', 'Lantern', 'prop'),
      pier: asset('pier', 'Pier', 'environment'), attic: asset('attic', 'Attic', 'environment'),
    },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes: [{ id: 'sc', locationId: 'pier',
        elements: [{ kind: 'dialogue', speakerId: 'mara' }, { kind: 'dialogue', speakerId: 'tom' }] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: 'sc' }, shotList: [shotPlan] },
      previs: { id: 'previs', stage: 'previs', parentId: 'scene', title: '', artifacts: {} },
      shot_1: { id: 'shot_1', stage: 'shot', parentId: 'previs', title: '', artifacts: { metadata: { planId: 'pnl-1' } }, ...shot },
      take: { id: 'take', stage: 'footage', shotId: 'shot_1', parentId: 'shot_1', title: '', artifacts: {} },
    },
  } as AssetProjectLike;
}
/** The plan, its Shot and its take must agree. */
function everywhere(project: AssetProjectLike): string[] {
  const scene = project.nodes.scene;
  const ids = (entries: ReturnType<typeof resolveNodeAssets>) => entries.map((entry) => entry.asset.id);
  const answer = ids(planCast(project, scene, scene.shotList![0]));
  expect(ids(resolveNodeAssets(project, 'shot_1'))).toEqual(answer);
  expect(ids(resolveNodeAssets(project, 'take'))).toEqual(answer);
  return answer;
}

describe('who a shot shows', () => {
  it('is everyone, exactly the list, or only the place', () => {
    expect(everywhere(film(plan()))).toEqual(['pier', 'mara', 'tom']);
    expect(everywhere(film(plan({ subjectAssetIds: ['mara'] })))).toEqual(['mara', 'pier']);
    expect(everywhere(film(plan({ subjectAssetIds: [] })))).toEqual(['pier']);
  });

  it('has its own place, there and back', () => {
    expect(everywhere(film(plan({ locationId: 'attic', subjectAssetIds: ['tom'] })))).toEqual(['tom', 'attic']);
    const project = film(plan({ locationId: 'attic', subjectAssetIds: [] }));
    expect(everywhere(project)).toEqual(['attic']);
    project.nodes.scene.shotList![0].locationId = undefined;
    expect(everywhere(project)).toEqual(['pier']);
  });

  it('adds and leaves out what the linked Shot says', () => {
    expect(everywhere(film(plan({ subjectAssetIds: ['mara'] }), { assetBindings: [{ assetId: 'lamp' }] }))).toEqual(['mara', 'pier', 'lamp']);
    expect(everywhere(film(plan(), { excludedAssetIds: ['tom'] }))).toEqual(['pier', 'mara']);
  });

  it('reads edits that are not saved yet', () => {
    const project = film(plan(), { excludedAssetIds: ['tom'] });
    expect(planCast(project, project.nodes.scene, plan({ subjectAssetIds: ['tom', 'mara'] })).map((e) => e.asset.id)).toEqual(['mara', 'pier']);
  });

  it('films over the shoulder the plan names, else over that of the first person', () => {
    const assets = { mara: { name: 'Mara' }, leon: { name: 'Leon' } }, subjectAssetIds = ['mara', 'leon'];
    expect(shotViewpointSubject(assets, { seenFrom: 'shoulder', subjectAssetIds, action: 'Over Leon’s shoulder: Mara pushes the bowl.' })).toBe('Leon');
    expect(shotViewpointSubject(assets, { seenFrom: 'shoulder', subjectAssetIds, action: 'Mara looks over at Leon.' })).toBe('Mara');
    expect(shotViewpointSubject(assets, { seenFrom: 'shoulder', subjectAssetIds })).toBe('Mara');
  });

  it('has no lead when it shows only the place', () => {
    expect(shotViewpointSubject({ mara: { name: 'Mara' } }, { seenFrom: 'shoulder', subjectAssetIds: [] })).toBeUndefined();
  });
});

describe('toggledSubjects', () => {
  it('writes the list out, keeps the lead first and never turns a full list into everyone', () => {
    const everyone = ['mara', 'tom'];
    expect(toggledSubjects(undefined, 'tom', false, everyone)).toEqual(['mara']);
    expect(toggledSubjects(['mara'], 'mara', false, everyone)).toEqual([]);
    expect(toggledSubjects(['tom'], 'mara', true, everyone)).toEqual(['tom', 'mara']);
    expect(toggledSubjects(undefined, 'mara', true, everyone)).toBeUndefined();
  });
});

describe('normalizeShotSubjects', () => {
  const project = film(plan());
  it('refuses strangers and places, or drops them when asked', () => {
    for (const id of ['nobody', 'pier']) expect(() => normalizeShotSubjects(project, [plan({ subjectAssetIds: [id] })])).toThrow('Choose people');
    expect(normalizeShotSubjects(project, [plan({ subjectAssetIds: ['pier', 'tom', 'tom'] })], { drop: true })[0].subjectAssetIds).toEqual(['tom']);
    expect(normalizeShotSubjects(project, [plan({ subjectAssetIds: ['pier'] }), plan()], { drop: true }).map((p) => p.subjectAssetIds)).toEqual([[], undefined]);
  });
});

it('resolves a long film quickly', () => {
  const project = film(plan());
  for (let i = 0; i < 80; i += 1) project.assets![`x${i}`] = { ...asset(`x${i}`, `Person ${i}`), aliases: [`Alias ${i}`, `Other ${i}`] };
  for (let s = 0; s < 60; s += 1) {
    project.nodes.script.artifacts!.scenes!.push({ id: `sc${s}`, locationId: 'pier', elements: Array.from({ length: 30 }, (_, i) => (
      { kind: 'action', description: `Person ${(s + i) % 80} crosses the wet boards and Alias ${i} looks back at the water.` })) });
    const plans = Array.from({ length: 5 }, (_, i) => plan({ id: `p${i}` }));
    project.nodes[`n${s}`] = { id: `n${s}`, stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: `sc${s}` }, shotList: plans };
    project.nodes[`v${s}`] = { id: `v${s}`, stage: 'previs', parentId: `n${s}`, title: '', artifacts: {} };
    for (const p of plans) project.nodes[`s${s}_${p.id}`] = { id: `s${s}_${p.id}`, stage: 'shot', parentId: `v${s}`, title: '', artifacts: { metadata: { planId: p.id } } };
  }
  const start = performance.now();
  for (const node of Object.values(project.nodes)) if (node.stage === 'shot') resolveNodeAssets(project, node.id);
  const took = performance.now() - start;
  console.info(`300 shots: ${took.toFixed(0)} ms`);
  expect(took).toBeLessThan(2000);
});
