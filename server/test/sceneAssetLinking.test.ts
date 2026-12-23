import { describe, expect, it } from 'vitest';
import {
  resolveNodeAssets,
  resolveNodeAssetsWithMuted,
  type AssetProjectLike,
  type ProjectAsset,
} from '../src/domain/assets.js';

function makeAsset(id: string, name: string, category: ProjectAsset['category'] = 'character'): ProjectAsset {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    schemaVersion: 1,
    name,
    category,
    coreDescription: `${name} description`,
    modelEngine: 'antigravity-cli',
    defaultVariantId: `${id}_v1`,
    variants: [
      {
        id: `${id}_v1`,
        label: 'Default',
        angle: 'portrait',
        generation: { providerId: 'comfyui' },
        createdAt: now,
      },
      { id: `${id}_v2`, label: 'Second', angle: 'portrait', generation: { providerId: 'comfyui' }, createdAt: now },
    ],
    createdAt: now,
    updatedAt: now,
  };
}


const line = (speakerId: string, text = 'Hello.') => ({ kind: 'dialogue', speaker: 'X', speakerId, line: text });
const action = (description: string) => ({ kind: 'action', description });

function film(elements: object[], scene: object = {}, story: object = {}): AssetProjectLike {
  return {
    assets: {
      a_mara: makeAsset('a_mara', 'Mara'), a_tom: makeAsset('a_tom', 'Tom'),
      a_lamp: makeAsset('a_lamp', 'Lantern', 'prop'), a_pier: makeAsset('a_pier', 'Pier', 'environment'),
    },
    nodes: {
      story_1: { id: 'story_1', stage: 'story', title: 'Story', ...story },
      script_1: { id: 'script_1', stage: 'script', parentId: 'story_1', title: 'Script',
        artifacts: { scenes: [{ id: 'sc_1', locationId: 'a_pier', elements }] } },
      scene_1: { id: 'scene_1', stage: 'scene', parentId: 'script_1', title: 'Scene', artifacts: { scriptSceneId: 'sc_1' }, ...scene },
    },
  } as AssetProjectLike;
}
const cast = (project: AssetProjectLike, id = 'scene_1') => resolveNodeAssets(project, id).map((e) => `${e.asset.id}:${e.variant.id.slice(-2)}`);

describe('who the script puts in a scene', () => {
  it('follows the script without storing anything', () => {
    const project = film([line('a_mara')]);
    expect(cast(project)).toEqual(['a_pier:v1', 'a_mara:v1']);
    project.nodes.script_1.artifacts!.scenes![0].elements!.push(line('a_tom'));
    expect(cast(project)).toEqual(['a_pier:v1', 'a_mara:v1', 'a_tom:v1']);
    project.nodes.script_1.artifacts!.scenes![0].elements = [line('a_tom')];
    expect(cast(project)).toEqual(['a_pier:v1', 'a_tom:v1']);
    expect(project.nodes.scene_1.assetBindings).toBeUndefined();
  });

  it('counts a name in an action, a practical or continuity, but not one people only talk about', () => {
    expect(cast(film([line('a_mara', 'Where is Tom?')]))).not.toContain('a_tom:v1');
    expect(cast(film([action('Tom lifts the lantern.')]))).toEqual(['a_pier:v1', 'a_tom:v1', 'a_lamp:v1']);
    const project = film([]);
    Object.assign(project.nodes.scene_1.artifacts!, { environment: { practicals: ['old lantern'] }, continuity: { exitingState: 'Tom is wet.' } });
    expect(cast(project)).toEqual(['a_pier:v1', 'a_lamp:v1', 'a_tom:v1']);
  });

  it('leaves out who the scene excludes, and lists them apart', () => {
    const project = film([line('a_mara'), line('a_tom')], { excludedAssetIds: ['a_mara'] });
    expect(cast(project)).toEqual(['a_pier:v1', 'a_tom:v1']);
    expect(resolveNodeAssetsWithMuted(project, 'scene_1').muted.map((e) => e.asset.id)).toEqual(['a_mara']);
  });

  it('keeps a look fixed on the Story, and lets the Scene choose another', () => {
    const story = { assetBindings: [{ assetId: 'a_mara', variantId: 'a_mara_v2' }] };
    expect(cast(film([line('a_mara')], {}, story))).toEqual(['a_mara:v2', 'a_pier:v1']);
    expect(cast(film([line('a_mara')], { assetBindings: [{ assetId: 'a_mara', variantId: 'a_mara_v1' }] }, story))).toEqual(['a_mara:v1', 'a_pier:v1']);
  });

  it('reads its own script when two scripts share a scene id', () => {
    const project = film([line('a_mara')]);
    project.nodes = {
      script_0: { id: 'script_0', stage: 'script', title: 'Other', artifacts: { scenes: [{ id: 'sc_1', elements: [line('a_tom')] }] } },
      ...project.nodes,
    };
    expect(cast(project)).toEqual(['a_pier:v1', 'a_mara:v1']);
    project.nodes.script_1.artifacts!.scenes = [];
    expect(cast(project)).toEqual([]);
  });
});
