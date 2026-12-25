import { beforeEach, describe, expect, it } from 'vitest';
import { assetNameUses, renameAsset } from '../../src/domain/assetRename.js';
import { buildProjectAsset, type AssetProjectLike } from '../../src/domain/assets.js';

let project: AssetProjectLike;
const script = () => project.nodes.script.artifacts!.scenes![0];
const scene = () => project.nodes.scene;
const rename = (updateText: boolean, name = 'Nora') => renameAsset(project, 'mara', name, { updateText });

beforeEach(() => {
  project = {
    assets: {
      mara: buildProjectAsset({ id: 'mara', name: 'Mara' }),
      vale: buildProjectAsset({ id: 'vale', name: 'Mara Vale' }),
    },
    nodes: {
      script: { id: 'script', stage: 'script', title: '', artifacts: { scenes: [{ id: 'sc', objective: 'Mara leaves.', elements: [
        { kind: 'action', description: 'MARA waits. Tamara sings. Mara Vale nods to Mara.' },
        { kind: 'dialogue', speakerId: 'mara', speaker: 'Mara', line: 'I am here.' },
      ] }] } },
      scene: { id: 'scene', stage: 'scene', parentId: 'script', title: '', artifacts: {
        scriptSceneId: 'sc', environment: { practicals: ["Mara's lamp"] }, continuity: { enteringState: 'Mara is wet', exitingState: 'Mara is dry' },
      }, shotList: [{ id: 'one', action: 'Mara turns.', notes: 'Stay on Mara.' }] },
    },
  } as unknown as AssetProjectLike;
});

it('counts each line, note and shot once', () => {
  script().elements!.push({ kind: 'dialogue', line: 'Mara! Mara!' });
  expect(assetNameUses(project, 'mara')).toEqual({ lines: 5, shots: 1, dialogue: 1 });
});

describe('renaming', () => {
  it('changes the text around, but not other names', () => {
    expect(rename(true)).toEqual([{ scriptId: 'script', sceneId: 'sc' }]);
    expect(script().objective).toBe('Nora leaves.');
    expect(script().elements![0].description).toBe('NORA waits. Tamara sings. Mara Vale nods to Nora.');
    expect(scene().artifacts!.environment!.practicals).toEqual(["Nora's lamp"]);
    expect(scene().artifacts!.continuity).toEqual({ enteringState: 'Nora is wet', exitingState: 'Nora is dry' });
    expect(scene().shotList![0]).toMatchObject({ action: 'Nora turns.', notes: 'Stay on Nora.' });
    // Only the speaker name still says it, and that follows the asset.
    expect(project.assets!.mara).toMatchObject({ name: 'Nora' });
    expect(project.assets!.mara.aliases).toBeUndefined();
  });

  it('never rewrites what people say, and keeps the old name for it', () => {
    script().elements!.push({ kind: 'dialogue', line: 'Mara, run!' });
    rename(true);
    expect(script().elements![2].line).toBe('Mara, run!');
    expect(project.assets!.mara.aliases).toEqual(['Mara']);
  });

  it('leaves all text when asked to, and keeps the old name', () => {
    const before = structuredClone(project.nodes);
    expect(rename(false)).toEqual([]);
    expect(project.nodes).toEqual(before);
    expect(project.assets!.mara.aliases).toEqual(['Mara']);
  });

  it('does not keep an old name nothing says', () => {
    project.nodes = {};
    rename(false);
    expect(project.assets!.mara.aliases).toBeUndefined();
  });

  it('touches nothing when two people share the name and neither is known to be there', () => {
    script().elements!.pop();
    project.assets!.other = buildProjectAsset({ id: 'other', name: 'Mara' });
    const before = structuredClone(project.nodes);
    rename(true);
    expect(project.nodes).toEqual(before);
    expect(project.assets!.mara.aliases).toBeUndefined();
  });

  it('can take one of its own other names', () => {
    project.assets!.mara.aliases = ['Nora', 'The keeper'];
    rename(true);
    expect(project.assets!.mara.aliases).toEqual(['The keeper']);
  });
});
