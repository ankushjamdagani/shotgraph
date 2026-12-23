import { beforeEach, describe, expect, it } from 'vitest';
import { buildProjectAsset, planCast, resolveNodeAssets, type AssetProjectLike } from '../../src/domain/assets.js';
import { applyCastChanges, type CastChange } from '../../src/domain/castChanges.js';

let project: AssetProjectLike;
const scene = () => project.nodes.scene;
const inScene = () => resolveNodeAssets(project, 'scene').map((entry) => entry.asset.id);
const subjects = () => scene().shotList!.map((plan) => plan.subjectAssetIds);
const shows = (index: number) => planCast(project, scene(), scene().shotList![index]).map((entry) => entry.asset.id).sort();
const sceneChange = (assetId: string, present: boolean, variantId?: string | null): CastChange =>
  ({ kind: 'scene', sceneNodeId: 'scene', assetId, present, ...(variantId !== undefined ? { variantId } : {}) });
const shotChange = (planId: string, assetId: string, present: boolean): CastChange =>
  ({ kind: 'shot', sceneNodeId: 'scene', planId, assetId, present });

beforeEach(() => {
  const asset = (id: string, name: string, category: 'character' | 'environment' = 'character') => buildProjectAsset({ id, name, category });
  const mara = asset('mara', 'Mara');
  mara.variants.push({ ...structuredClone(mara.variants[0]), id: 'wet', label: 'Wet' });
  const plan = (id: string, subjectAssetIds?: string[]) => ({ id, action: '', notes: '', duration: 2, ...(subjectAssetIds ? { subjectAssetIds } : {}) });
  project = {
    assets: { mara, tom: asset('tom', 'Tom'), zoe: asset('zoe', 'Zoe'), pier: asset('pier', 'Pier', 'environment'), attic: asset('attic', 'Attic', 'environment') },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes: [{ id: 'sc', locationId: 'pier',
        elements: [{ kind: 'dialogue', speakerId: 'mara' }] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: 'sc' },
        shotList: [plan('one'), plan('two'), plan('three', ['mara'])] },
    },
  } as unknown as AssetProjectLike;
});

describe('changing who is in a scene', () => {
  it('brings someone back without a binding, and binds only who the script does not name', () => {
    applyCastChanges(project, [sceneChange('mara', false)]);
    expect(inScene()).toEqual(['pier']);
    applyCastChanges(project, [sceneChange('mara', true), sceneChange('tom', true)]);
    expect(inScene()).toEqual(['pier', 'mara', 'tom']);
    expect(scene().excludedAssetIds).toEqual([]);
    expect(scene().assetBindings).toEqual([{ assetId: 'tom' }]);
  });

  it('fixes a look, and lets it follow the default again', () => {
    applyCastChanges(project, [sceneChange('mara', true, 'wet'), sceneChange('tom', true)]);
    expect(scene().assetBindings).toEqual([{ assetId: 'mara', variantId: 'wet' }, { assetId: 'tom' }]);
    applyCastChanges(project, [sceneChange('mara', true, null), sceneChange('tom', true, null)]);
    expect(scene().assetBindings).toEqual([{ assetId: 'tom' }]);
  });

  it('takes someone out of the scene and its shots, but not out of the script', () => {
    applyCastChanges(project, [sceneChange('mara', false)]);
    expect(subjects()).toEqual([undefined, undefined, []]);
    expect(shows(2)).toEqual(['pier']);
    expect(project.nodes.script.artifacts!.scenes![0].elements![0].speakerId).toBe('mara');
  });

  it('also takes out someone the Previs added', () => {
    project.nodes.previs = { id: 'previs', stage: 'previs', parentId: 'scene', title: '', artifacts: {}, assetBindings: [{ assetId: 'tom' }] } as never;
    applyCastChanges(project, [sceneChange('tom', false)]);
    expect(shows(0)).toEqual(['mara', 'pier']);
  });

  it('also takes out someone added to a Shot itself', () => {
    project.nodes.previs = { id: 'previs', stage: 'previs', parentId: 'scene', title: '', artifacts: {} } as never;
    project.nodes.shot = { id: 'shot', stage: 'shot', parentId: 'previs', title: '', artifacts: {}, assetBindings: [{ assetId: 'tom' }] } as never;
    scene().shotList![0].linkedShotId = 'shot';
    expect(shows(0)).toContain('tom');
    applyCastChanges(project, [sceneChange('tom', false)]);
    expect(shows(0)).toEqual(['mara', 'pier']);
  });

  it('follows the Previs for a plan that has no Shot yet', () => {
    project.nodes.previs = { id: 'previs', stage: 'previs', parentId: 'scene', title: '', artifacts: {}, excludedAssetIds: ['mara'] } as never;
    expect(shows(0)).toEqual(['pier']);
  });
});

describe('changing who is in a shot', () => {
  it('adds someone new to that shot only', () => {
    applyCastChanges(project, [shotChange('two', 'tom', true)]);
    expect(inScene()).toContain('tom');
    expect(subjects()).toEqual([['mara'], undefined, ['mara']]);
    expect([shows(0), shows(1), shows(2)]).toEqual([['mara', 'pier'], ['mara', 'pier', 'tom'], ['mara', 'pier']]);
  });

  it('adds and removes someone already in the scene', () => {
    applyCastChanges(project, [sceneChange('tom', true), shotChange('three', 'tom', true), shotChange('one', 'mara', false)]);
    expect(subjects()).toEqual([['tom'], undefined, ['mara', 'tom']]);
    applyCastChanges(project, [shotChange('one', 'tom', false)]);
    expect(shows(0)).toEqual(['pier']);
  });

  it('has the last word over what the linked Shot and the Previs say', () => {
    project.nodes.previs = { id: 'previs', stage: 'previs', parentId: 'scene', title: '', artifacts: {}, excludedAssetIds: ['mara'] } as never;
    project.nodes.shot = { id: 'shot', stage: 'shot', parentId: 'previs', title: '', artifacts: {}, excludedAssetIds: ['mara'], assetBindings: [{ assetId: 'zoe' }] } as never;
    scene().shotList![0].linkedShotId = 'shot';
    applyCastChanges(project, [shotChange('one', 'mara', true), shotChange('one', 'zoe', false)]);
    expect(shows(0)).toEqual(['mara', 'pier']);
    expect(shows(1)).toEqual(['pier']);
  });
});

it.each<[string, CastChange, string]>([
  ['the place of a scene', sceneChange('pier', false), 'Change where the scene happens instead.'],
  ['a place in a shot', shotChange('one', 'attic', true), 'Change where the shot happens instead.'],
  ['the place of a shot', shotChange('one', 'pier', false), 'Change where the shot happens instead.'],
  ['an unknown person', sceneChange('gone', true), 'no longer in the project'],
  ['an unknown look', sceneChange('mara', true, 'gone'), 'no longer in the project'],
  ['an unknown shot', shotChange('gone', 'mara', true), 'no longer in the project'],
  ['an unknown scene', { ...sceneChange('mara', true), sceneNodeId: 'script' }, 'no longer in the project'],
])('refuses %s, and changes nothing', (_name, change, message) => {
  const before = structuredClone(project);
  let error: { message?: string; statusCode?: number } = {};
  try { applyCastChanges(project, [sceneChange('tom', true), change]); } catch (caught) { error = caught as Error; }
  expect(error.message).toContain(message);
  expect(error.statusCode).toBe(400);
  expect(project).toEqual(before);
});

it('refuses a list that would grow past the limit', () => {
  for (let i = 0; i < 500; i++) project.assets![`x${i}`] = buildProjectAsset({ id: `x${i}`, name: `Extra ${i}`, category: 'prop' });
  scene().assetBindings = Object.keys(project.assets!).filter((id) => id.startsWith('x')).map((assetId) => ({ assetId }));
  const before = structuredClone(project);
  expect(() => applyCastChanges(project, [shotChange('two', 'tom', true)])).toThrow('at most 500');
  expect(project).toEqual(before);
});
