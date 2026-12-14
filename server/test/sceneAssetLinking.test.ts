import { describe, expect, it } from 'vitest';
import {
  linkMatchingSceneAssets,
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
    ],
    createdAt: now,
    updatedAt: now,
  };
}

describe('linkMatchingSceneAssets', () => {
  it('links existing unbound assets matching script text, characters, or location without variantId', () => {
    const project: AssetProjectLike = {
      assets: {
        a_maya: makeAsset('a_maya', 'Maya', 'character'),
        a_diner: makeAsset('a_diner', 'Neon Diner', 'environment'),
        a_key: makeAsset('a_key', 'Brass Key', 'prop'),
        a_unused: makeAsset('a_unused', 'Helicopter', 'prop'),
      },
      nodes: {
        script_1: {
          id: 'script_1',
          stage: 'script',
          title: 'Script',
          artifacts: {
            scenes: [
              {
                id: 'sc_1',
                slugline: 'INT. NEON DINER - NIGHT',
                objective: 'Maya recovers the brass key.',
                elements: [
                  { kind: 'action', description: 'Rain streaks the window.' },
                  { kind: 'dialogue', speaker: 'MAYA', line: 'Is that the Brass Key?' },
                ],
              },
            ],
          },
        },
        scene_1: {
          id: 'scene_1',
          stage: 'scene',
          parentId: 'script_1',
          title: 'Scene 1',
          artifacts: {
            scriptSceneId: 'sc_1',
          },
        },
      },
    };

    const linked = linkMatchingSceneAssets(project, 'scene_1');

    expect(linked).toEqual(['a_maya', 'a_diner', 'a_key']);
    expect(project.nodes.scene_1.assetBindings).toEqual([
      { assetId: 'a_maya' },
      { assetId: 'a_diner' },
      { assetId: 'a_key' },
    ]);
    for (const binding of project.nodes.scene_1.assetBindings ?? []) {
      expect(binding.variantId).toBeUndefined();
    }
  });

  it('respects word boundaries and does not match substrings', () => {
    const project: AssetProjectLike = {
      assets: {
        a_maya: makeAsset('a_maya', 'Maya', 'character'),
        a_car: makeAsset('a_car', 'Car', 'prop'),
      },
      nodes: {
        script_1: {
          id: 'script_1',
          stage: 'script',
          title: 'Script',
          artifacts: {
            scenes: [
              {
                id: 'sc_1',
                slugline: 'EXT. MAYAN RUINS - DAY',
                objective: 'Find the scarf.',
                elements: [{ kind: 'action', description: 'A red scarf flutters.' }],
              },
            ],
          },
        },
        scene_1: {
          id: 'scene_1',
          stage: 'scene',
          parentId: 'script_1',
          title: 'Scene 1',
          artifacts: { scriptSceneId: 'sc_1' },
        },
      },
    };

    const linked = linkMatchingSceneAssets(project, 'scene_1');

    expect(linked).toEqual([]);
    expect(project.nodes.scene_1.assetBindings).toBeUndefined();
  });

  it('skips assets already bound directly, inherited from story/script, or excluded', () => {
    const project: AssetProjectLike = {
      assets: {
        a_inherited: makeAsset('a_inherited', 'Elena', 'character'),
        a_direct: makeAsset('a_direct', 'Lantern', 'prop'),
        a_excluded: makeAsset('a_excluded', 'Crow', 'prop'),
        a_new: makeAsset('a_new', 'Map', 'prop'),
      },
      nodes: {
        story_1: {
          id: 'story_1',
          stage: 'story',
          title: 'Story',
          assetBindings: [{ assetId: 'a_inherited', variantId: 'a_inherited_v1' }],
        },
        script_1: {
          id: 'script_1',
          stage: 'script',
          parentId: 'story_1',
          title: 'Script',
          artifacts: {
            scenes: [
              {
                id: 'sc_1',
                slugline: 'EXT. PIER - NIGHT',
                objective: 'Elena checks the map by lantern light while a crow watches.',
                elements: [{ kind: 'action', description: 'Elena holds the lantern over the map.' }],
              },
            ],
          },
        },
        scene_1: {
          id: 'scene_1',
          stage: 'scene',
          parentId: 'script_1',
          title: 'Scene 1',
          assetBindings: [{ assetId: 'a_direct', variantId: 'a_direct_v1' }],
          excludedAssetIds: ['a_excluded'],
          artifacts: { scriptSceneId: 'sc_1' },
        },
      },
    };

    const linked = linkMatchingSceneAssets(project, 'scene_1');

    expect(linked).toEqual(['a_new']);
    expect(project.nodes.scene_1.assetBindings).toEqual([
      { assetId: 'a_direct', variantId: 'a_direct_v1' },
      { assetId: 'a_new' },
    ]);
  });
});
