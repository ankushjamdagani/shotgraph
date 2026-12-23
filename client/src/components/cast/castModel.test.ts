import { beforeEach, describe, expect, it } from 'vitest';
import { buildProjectAsset } from '../../../../server/src/domain/assets';
import type { FilmProject } from '../../types';
import { buildPipelineFlowModel } from '../writing/pipelineFlowModel';
import { allTags, assetUses, castFor, lookChanges, plansWithout, searchCast } from './castModel';

let project: FilmProject;
const flow = () => buildPipelineFlowModel(project, project.nodes.script);
const ids = (scope: Parameters<typeof castFor>[2], boundTo?: string) => castFor(project, flow(), scope, boundTo).map((entry) => entry.asset.id);

beforeEach(() => {
  const asset = (id: string, name: string, category: 'character' | 'environment' | 'prop' = 'character') => buildProjectAsset({ id, name, category });
  const mara = asset('mara', 'Mara');
  mara.variants.push({ ...structuredClone(mara.variants[0]), id: 'wet', label: 'Wet', media: { mediaUrl: 'assets/wet.png' } as never });
  const line = (id: string, speakerId: string) => ({ id, kind: 'dialogue', speakerId, speaker: speakerId, line: 'Hi.' });
  const scriptScene = (id: string, elements: object[]) => ({ id, setting: 'INT', locationId: 'pier', timeOfDay: 'DAY', slugline: 'INT. PIER - DAY', objective: '', elements });
  const scene = (id: string, scriptSceneId: string, extra: object) => ({ id, stage: 'scene', parentId: 'script', title: id, sceneId: `p-${id}`, artifacts: { scriptSceneId }, ...extra });
  project = {
    id: 'p', aspectRatio: '16:9', fps: 24, scenes: [], timelines: {}, edges: {},
    assets: {
      lamp: asset('lamp', 'Lamp', 'prop'), pier: asset('pier', 'Pier', 'environment'), attic: asset('attic', 'Attic', 'environment'),
      zoe: asset('zoe', 'Zoe'), tom: asset('tom', 'Tom'), mara, idle: asset('idle', 'Idle'),
    },
    nodes: {
      script: { id: 'script', stage: 'script', title: 'Script', parentId: null, artifacts: { scenes: [
        scriptScene('a', [{ id: 'a1', kind: 'action', description: 'Tom lifts the Lamp.' }, line('a2', 'mara')]),
        scriptScene('b', [line('b1', 'mara')]),
      ] } },
      one: scene('one', 'a', { shotList: [
        { id: 'p1', action: '', notes: '' },
        { id: 'p2', action: '', notes: '', subjectAssetIds: ['mara'], locationId: 'attic' },
      ] }),
      two: scene('two', 'b', { assetBindings: [{ assetId: 'mara', variantId: 'wet' }], shotList: [{ id: 'p1', action: '', notes: '', subjectAssetIds: [] }] }),
    },
  } as unknown as FilmProject;
});

describe('castFor', () => {
  it('lists people, places and props, in reading order for a scene', () => {
    expect(ids({ kind: 'scene', sceneIndex: 0 })).toEqual(['tom', 'mara', 'pier', 'attic', 'lamp']);
    expect(ids({ kind: 'scene', sceneIndex: 1 })).toEqual(['mara', 'pier']);
  });

  it('lists the film by how many shots show each, with what the Script binds', () => {
    expect(ids({ kind: 'film' })).toEqual(['mara', 'tom', 'pier', 'attic', 'lamp']);
    project.nodes.script.assetBindings = [{ assetId: 'zoe' }];
    // The Script's own cast is in every scene, so in the shots that show everyone.
    expect(ids({ kind: 'film' }, 'script')).toContain('zoe');
    expect(ids({ kind: 'film' }, 'script')).not.toContain('idle');
  });

  it('shows the look of the scene, or the default for the film', () => {
    const look = (scope: Parameters<typeof castFor>[2]) => castFor(project, flow(), scope).find((entry) => entry.asset.id === 'mara')!;
    expect(look({ kind: 'scene', sceneIndex: 1 })).toMatchObject({ variant: { id: 'wet' }, missing: ['voice'], shotCount: 2 });
    expect(look({ kind: 'film' }).missing).toEqual(['picture', 'voice']);
  });

  it('misses a voice only for someone who speaks', () => {
    const tom = castFor(project, flow(), { kind: 'film' }).find((entry) => entry.asset.id === 'tom')!;
    expect(tom.missing).toEqual(['picture']);
  });
});

describe('assetUses', () => {
  it('says where someone is, with which look and in which shots', () => {
    const [first, second] = assetUses(project, flow(), 'mara');
    expect(first).toMatchObject({ sceneIndex: 0, sceneNodeId: 'one', inScene: true, fixed: false, planIds: ['p1', 'p2'] });
    expect(second).toMatchObject({ sceneIndex: 1, variantId: 'wet', fixed: true, planIds: [] });
  });

  it('finds a place only one shot visits', () => {
    expect(assetUses(project, flow(), 'attic')).toMatchObject([{ sceneIndex: 0, inScene: false, planIds: ['p2'] }]);
    expect(assetUses(project, flow(), 'idle')).toEqual([]);
  });
});

it('names the shots without an asset, telling scenes with the same plan ids apart', () => {
  expect([...plansWithout(project, flow(), 'mara')]).toEqual(['two:p1']);
});

describe('lookChanges', () => {
  const use = (sceneIndex: number, variantId: string, fixed = false, inScene = true) =>
    ({ sceneIndex, sceneNodeId: `n${sceneIndex}`, inScene, variantId, fixed, planIds: [] });
  // Scene 4 is missing: not in it. Scene 5 only has a shot that visits the place.
  const uses = [use(0, 'dry'), use(1, 'dry'), use(2, 'wet', true), use(4, 'dry'), use(5, 'dry', false, false)];
  const scenes = (...args: [string | null, 'scene' | 'onward' | 'film', number]) =>
    lookChanges(uses, 'mara', ...args).map((change) => change.sceneNodeId);

  it('covers one scene, the scenes from one on, or all of them', () => {
    expect(scenes('wet', 'scene', 1)).toEqual(['n1']);
    expect(scenes('wet', 'onward', 1)).toEqual(['n1', 'n4']);
    expect(scenes('wet', 'film', 0)).toEqual(['n0', 'n1', 'n4']);
  });

  it('fixes a look that was only shown by default', () => {
    expect(lookChanges(uses, 'mara', 'dry', 'scene', 0)).toEqual([
      { kind: 'scene', sceneNodeId: 'n0', assetId: 'mara', present: true, variantId: 'dry' },
    ]);
  });

  it('lets only fixed scenes follow the default again', () => {
    expect(scenes(null, 'film', 0)).toEqual(['n2']);
  });
});

describe('searchCast', () => {
  const query = { text: '', kind: 'all', tags: [], sort: 'name' } as const;
  const find = (changes: object, shots: Record<string, number> = {}) =>
    searchCast(Object.values(project.assets!), { ...query, ...changes } as never, (id) => shots[id] ?? 0).map((asset) => asset.id);
  beforeEach(() => {
    project.assets!.zoe.aliases = ['Tomcat'];
    project.assets!.pier.tags = ['tomb', 'Storm'];
    project.assets!.mara.tags = ['Family', 'storm'];
  });

  it('finds names first, then other names, then tags', () => {
    expect(find({ text: 'tom' })).toEqual(['tom', 'zoe', 'pier']);
  });

  it('combines kind with any of the tags', () => {
    expect(find({ tags: ['Storm', 'Family'] })).toEqual(['mara', 'pier']);
    expect(find({ tags: ['Storm'], kind: 'places' })).toEqual(['pier']);
  });

  it('sorts by use', () => {
    expect(find({ kind: 'people', sort: 'used' }, { zoe: 3, tom: 1 })).toEqual(['zoe', 'tom', 'idle', 'mara']);
  });

  it('counts a tag once however it is spelled', () => {
    expect(allTags(Object.values(project.assets!))).toEqual([{ tag: 'Family', count: 1 }, { tag: 'Storm', count: 2 }, { tag: 'tomb', count: 1 }]);
  });
});
