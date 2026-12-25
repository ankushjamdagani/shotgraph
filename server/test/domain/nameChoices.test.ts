import { beforeEach, describe, expect, it } from 'vitest';
import { findAssetMentions, type NamedAsset } from '../../src/domain/assetMentions.js';
import { scriptSceneAssetIds } from '../../src/domain/assets.js';
import { applyNameChoice, type NamedProject } from '../../src/domain/nameChoices.js';

let project: NamedProject;
const linked = (text: string) => findAssetMentions(text, Object.values(project.assets!)).map((mention) => mention.assetId);
beforeEach(() => {
  const asset = (id: string, name: string, category: NamedAsset['category'] = 'character'): NamedAsset => ({ id, name, category });
  const line = (id: string) => ({ id, kind: 'action', description: 'Mara runs.' });
  project = {
    assets: { kitten: asset('kitten', 'The Tiny Kitten'), a: asset('a', 'Mara'), b: asset('b', 'Mara'), boat: asset('boat', 'Boat', 'prop') },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes: [{ id: 's', elements: [line('one'), line('two')] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', title: '', artifacts: { scriptSceneId: 's' } },
    },
  } as unknown as NamedProject;
});

describe('applyNameChoice', () => {
  it('links words as another name, and takes them back', () => {
    applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'the kitten' });
    expect(linked('The kitten and the kitten.')).toEqual(['kitten', 'kitten']);
    applyNameChoice(project, { kind: 'unlink', assetId: 'kitten', words: 'The Kitten' });
    expect(project.assets!.kitten).toEqual({ id: 'kitten', name: 'The Tiny Kitten', category: 'character' });
  });
  it('refuses words that already mean someone, also of another kind', () => {
    expect(() => applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'boat' })).toThrow('"boat" already means Boat.');
    expect(project.assets!.kitten.aliases).toBeUndefined();
  });
  it('answers a shared name for a scene or a line, and takes that back', () => {
    const scene = { kind: 'means', scriptId: 'script', sceneId: 's', words: 'Mara' } as const;
    const before = project.nodes.script;
    applyNameChoice(project, { ...scene, assetId: 'a' });
    applyNameChoice(project, { ...scene, elementId: 'one', assetId: 'b' });
    const cast = () => scriptSceneAssetIds(project, project.nodes.scene);
    expect(cast()).toEqual(['b', 'a']);
    applyNameChoice(project, { ...scene, assetId: 'b' });
    expect(cast()).toEqual(['b']);
    applyNameChoice(project, { ...scene, kind: 'restore', answers: [{ assetId: null }, { elementId: 'one', assetId: null }] });
    expect(cast()).toEqual([]);
    expect(before.nameAnswers).toBeUndefined();
    expect(() => applyNameChoice(project, { ...scene, assetId: 'boat' })).toThrow('Boat is not called "Mara".');
    expect(() => applyNameChoice(project, { ...scene, elementId: 'gone', assetId: 'a' })).toThrow('This line is no longer in the script.');
  });
  it('answers for a scene also where lines still meant a deleted asset, and puts that back', () => {
    const scene = { kind: 'means', scriptId: 'script', sceneId: 's', words: 'Mara' } as const;
    const gone = { sceneId: 's', elementId: 'one', words: 'Mara', assetId: 'deleted' };
    const chosen = { sceneId: 's', elementId: 'two', words: 'Mara', assetId: 'b' };
    project.nodes.script.nameAnswers = [gone, chosen];
    applyNameChoice(project, { ...scene, assetId: 'a' });
    expect(project.nodes.script.nameAnswers).toEqual([chosen, { sceneId: 's', words: 'Mara', assetId: 'a' }]);
    applyNameChoice(project, { ...scene, kind: 'restore', answers: [{ elementId: 'one', assetId: 'deleted' }, { assetId: null }] });
    expect(project.nodes.script.nameAnswers).toEqual([chosen, gone]);
  });
  it('never makes a shared name an alias', () => {
    expect(() => applyNameChoice(project, { kind: 'link', assetId: 'a', words: 'Mara' })).toThrow('"Mara" already means Mara.');
  });
  it('remembers what is not a name until asked again or linked', () => {
    applyNameChoice(project, { kind: 'ignore', words: 'the kitten' });
    applyNameChoice(project, { kind: 'ignore', words: 'The Kitten' });
    expect(project.ignoredNames).toEqual(['the kitten']);
    applyNameChoice(project, { kind: 'link', assetId: 'kitten', words: 'the kitten' });
    expect(project.ignoredNames).toBeUndefined();
    applyNameChoice(project, { kind: 'ignore', words: 'boat' });
    applyNameChoice(project, { kind: 'ask', words: 'BOAT' });
    expect(project.ignoredNames).toBeUndefined();
  });
});
