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
  it('links the referenced speakers and location by id even when their names never appear', () => {
    const project: AssetProjectLike = {
      assets: {
        a_ren: makeAsset('a_ren', 'Ren Okafor', 'character'),
        a_dock: makeAsset('a_dock', 'Harbour Dock', 'environment'),
      },
      nodes: {
        script_1: {
          id: 'script_1', stage: 'script', title: 'Script',
          artifacts: {
            scenes: [{
              id: 'sc_1', slugline: 'EXT. SOMEWHERE - DAY', locationId: 'a_dock', objective: '',
              elements: [{ kind: 'dialogue', speaker: 'R', speakerId: 'a_ren', line: 'Go.' }],
            }],
          },
        },
        scene_1: { id: 'scene_1', stage: 'scene', parentId: 'script_1', title: 'Scene 1', artifacts: { scriptSceneId: 'sc_1' } },
      },
    };
    expect(linkMatchingSceneAssets(project, 'scene_1')).toEqual(['a_dock', 'a_ren']);
  });

  it('links only the referenced Mara when two characters share the name and speakerId is set', () => {
    const project: AssetProjectLike = {
      assets: {
        a_mara_1: makeAsset('a_mara_1', 'Mara', 'character'),
        a_mara_2: makeAsset('a_mara_2', 'Mara', 'character'),
        a_room: makeAsset('a_room', 'Room', 'environment'),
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
                slugline: 'INT. ROOM - DAY',
                locationId: 'a_room',
                objective: '',
                elements: [{ kind: 'dialogue', speaker: 'Mara', speakerId: 'a_mara_1', line: 'Ready.' }],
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
    expect(linkMatchingSceneAssets(project, 'scene_1')).toEqual(['a_room', 'a_mara_1']);
    expect(project.nodes.scene_1.assetBindings).toEqual([{ assetId: 'a_room' }, { assetId: 'a_mara_1' }]);
  });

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
