import { beforeEach, describe, expect, it } from 'vitest';
import { assetNameUses, renameAsset } from '../../src/domain/assetRename.js';
import { buildProjectAsset, resolveNodeAssets, type AssetProjectLike } from '../../src/domain/assets.js';
import { keepNamesOfDeleted } from '../../src/domain/sceneNames.js';

let project: AssetProjectLike;
const says = (id: string, speakerId: string) => ({ id, kind: 'dialogue', speakerId, line: 'Alex?' });
const action = (id: string, description: string) => ({ id, kind: 'action', description });
const cast = (sceneId: string) => resolveNodeAssets(project, `node_${sceneId}`).map(({ asset }) => asset.id).sort();
const source = (sceneId: string) => project.nodes.script.artifacts!.scenes!.find((scene) => scene.id === sceneId)!;
const node = (sceneId: string) => project.nodes[`node_${sceneId}`];
const answer = (sceneId: string, assetId: string, elementId?: string) =>
  void (project.nodes.script.nameAnswers = [...(project.nodes.script.nameAnswers ?? []), { sceneId, assetId, words: 'Alex', ...(elementId ? { elementId } : {}) }]);

/** `chef` and `pilot` are both called Alex. The chef speaks in s1, the pilot in s2, both in s3, and nobody in s4. */
beforeEach(() => {
  const scenes = [
    { id: 's1', elements: [says('d1', 'chef'), action('a1', 'Alex stirs.')] },
    { id: 's2', elements: [says('d2', 'pilot'), action('a2', 'Alex lands.')] },
    { id: 's3', elements: [says('d3', 'chef'), says('d4', 'pilot'), action('a3', 'Alex waves.'), action('a4', 'Alex waves back.')] },
    { id: 's4', elements: [action('a5', 'Alex sleeps.')] },
  ];
  project = {
    assets: {
      chef: buildProjectAsset({ id: 'chef', name: 'Alex', aliases: ['The cook'] }), pilot: buildProjectAsset({ id: 'pilot', name: 'Alex' }),
      galley: buildProjectAsset({ id: 'galley', name: 'Galley', category: 'environment' }),
    },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes } },
      ...Object.fromEntries(scenes.map(({ id }) => [`node_${id}`, { id: `node_${id}`, stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: id } }])),
    },
  } as unknown as AssetProjectLike;
});

describe('two assets with one name', () => {
  it('means the one who speaks in the scene', () => {
    expect([cast('s1'), cast('s2')]).toEqual([['chef'], ['pilot']]);
    expect(assetNameUses(project, 'chef')).toEqual({ lines: 1, shots: 0, dialogue: 1 });
  });

  it('means nobody when neither is there, or both are', () => {
    expect(cast('s4')).toEqual([]);
    expect(assetNameUses(project, 'pilot').lines).toBe(1);
  });

  it('follows the speaker when that changes', () => {
    source('s1').elements![0].speakerId = 'pilot';
    expect(cast('s1')).toEqual(['pilot']);
    source('s1').elements!.shift();
    expect(cast('s1')).toEqual([]);
  });

  it.each([
    ['another name of theirs', () => source('s4').elements!.push(action('a6', 'The cook snores.'))],
    ['a binding made by hand', () => { node('s4').assetBindings = [{ assetId: 'chef' }]; }],
  ])('also goes by %s', (_, add) => {
    add();
    expect(cast('s4')).toEqual(['chef']);
  });

  it('goes by the place when places share a name', () => {
    project.assets!.other = buildProjectAsset({ id: 'other', name: 'Galley', category: 'environment' });
    source('s4').locationId = 'other';
    source('s4').elements = [action('a5', 'Steam fills the galley.')];
    expect(cast('s4')).toEqual(['other']);
  });

  it('never goes by someone the scene leaves out', () => {
    node('s1').excludedAssetIds = ['chef'];
    expect(cast('s1')).toEqual([]);
    node('s3').excludedAssetIds = ['chef'];
    expect(assetNameUses(project, 'pilot').lines).toBe(3);
  });

  it('takes the answer for a line, then for the scene, then who is there', () => {
    answer('s3', 'chef');
    answer('s3', 'pilot', 'a4');
    expect([assetNameUses(project, 'chef').lines, assetNameUses(project, 'pilot').lines]).toEqual([2, 2]);
    answer('s1', 'pilot');
    expect(cast('s1')).toEqual(['chef', 'pilot']);
  });

  it('keeps answers when scenes and lines move', () => {
    answer('s4', 'pilot', 'a5');
    project.nodes.script.artifacts!.scenes!.reverse();
    source('s4').elements!.unshift(action('new', 'Rain.'));
    expect(cast('s4')).toEqual(['pilot']);
  });

  it('ignores an answer for someone who no longer has the name', () => {
    answer('s1', 'galley');
    expect(cast('s1')).toEqual(['chef']);
  });
});

describe('deleting one of them', () => {
  const remove = (id: string) => { keepNamesOfDeleted(project, id); delete project.assets![id]; };
  it('does not hand their lines to the other one', () => {
    answer('s4', 'chef');
    node('s2').assetBindings = [{ assetId: 'chef' }];
    source('s2').elements!.shift();
    remove('chef');
    expect([cast('s2'), cast('s4')]).toEqual([[], []]);
    source('s4').elements!.push(action('a7', 'Alex wakes.'));
    expect(cast('s4')).toEqual([]);
  });
  it('leaves the lines of the other one, and new scenes, to them', () => {
    remove('chef');
    source('s1').id = 'fresh';
    node('s1').artifacts!.scriptSceneId = 'fresh';
    expect([cast('s1'), cast('s2')]).toEqual([['pilot'], ['pilot']]);
  });
});

describe('renaming one of them', () => {
  it('changes only the lines that mean them', () => {
    answer('s3', 'chef', 'a3');
    renameAsset(project, 'chef', 'Sam', { updateText: true });
    const line = (sceneId: string, at: number) => source(sceneId).elements![at].description;
    expect([line('s1', 1), line('s2', 1), line('s3', 2), line('s3', 3)]).toEqual(['Sam stirs.', 'Alex lands.', 'Sam waves.', 'Alex waves back.']);
    // "Alex" is still spoken, but as another name of the chef it would no longer mean one person.
    expect(project.assets!.chef.aliases).toEqual(['The cook']);
  });
  it('is refused without the text, and changes nothing', () => {
    const before = structuredClone(project);
    expect(() => renameAsset(project, 'chef', 'Sam', { updateText: false })).toThrow('Someone else is called Alex too.');
    expect(project).toEqual(before);
  });
});

it('renames the one who is meant, also when the other writes the name differently', () => {
  project.assets!.pilot.name = 'ALEX';
  renameAsset(project, 'pilot', 'Sam', { updateText: true });
  expect(source('s2').elements![1].description).toBe('Sam lands.');
  expect(source('s1').elements![1].description).toBe('Alex stirs.');
});
