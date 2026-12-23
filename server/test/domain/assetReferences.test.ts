import { describe, expect, it } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import {
  assetReferenceUses,
  bindScreenplayAssets,
  deriveAssetReferenceText,
  findCharacterByName,
  findLocationByName,
  formatSlugline,
  parseSlugline,
} from '../../src/domain/assetReferences.js';

describe('assetReferences', () => {
  it('parses sluglines with INT./EXT./INT/EXT./I/E., defaults missing prefix to INT, and splits on last " - "', () => {
    expect(parseSlugline('INT. LIGHTHOUSE STAIRWELL - DAWN')).toEqual({
      setting: 'INT',
      location: 'LIGHTHOUSE STAIRWELL',
      timeOfDay: 'DAWN',
    });
    expect(parseSlugline('EXT. OLD PIER - DUSK - LATE')).toEqual({
      setting: 'EXT',
      location: 'OLD PIER - DUSK',
      timeOfDay: 'LATE',
    });
    expect(parseSlugline('I/E. CAR - NIGHT')).toEqual({
      setting: 'INT/EXT',
      location: 'CAR',
      timeOfDay: 'NIGHT',
    });
    expect(parseSlugline('INT/EXT. DOORWAY')).toEqual({
      setting: 'INT/EXT',
      location: 'DOORWAY',
      timeOfDay: '',
    });
    expect(parseSlugline('ROOFTOP - SUNSET')).toEqual({
      setting: 'INT',
      location: 'ROOFTOP',
      timeOfDay: 'SUNSET',
    });
  });

  it('formats sluglines from setting, location asset name, and optional timeOfDay', () => {
    const loc = buildProjectAsset({ id: 'loc_1', name: 'Lighthouse Stairwell', category: 'environment' });
    expect(
      formatSlugline({ setting: 'INT', locationId: 'loc_1', timeOfDay: 'dawn' }, { loc_1: loc }),
    ).toBe('INT. LIGHTHOUSE STAIRWELL - DAWN');
    expect(
      formatSlugline({ setting: 'EXT', locationId: 'loc_1', timeOfDay: '' }, { loc_1: loc }),
    ).toBe('EXT. LIGHTHOUSE STAIRWELL');
    expect(
      formatSlugline({ setting: 'INT', locationId: 'missing', timeOfDay: '' }, {}),
    ).toBe('INT. LOCATION');
  });

  it('finds characters and locations by case-insensitive exact name, then other name, returning undefined when ambiguous', () => {
    const mara1 = buildProjectAsset({
      id: 'c1',
      name: 'Mara',
      category: 'character',
      storyId: 'story_1',
      aliases: ['keeper'],
    });
    const mara2 = buildProjectAsset({
      id: 'c2',
      name: 'MARA',
      category: 'character',
      storyId: 'story_2',
    });
    const eli = buildProjectAsset({
      id: 'c3',
      name: 'Eli',
      category: 'character',
      aliases: ['sailor'],
    });
    const pier = buildProjectAsset({
      id: 'e1',
      name: 'Old Pier',
      category: 'environment',
      aliases: ['dock'],
    });
    const assets = { c1: mara1, c2: mara2, c3: eli, e1: pier };

    expect(findCharacterByName(assets, 'mara')).toBeUndefined();
    expect(findCharacterByName(assets, 'mara', 'story_1')?.id).toBe('c1');
    expect(findCharacterByName(assets, 'SAILOR')?.id).toBe('c3');
    expect(findCharacterByName(assets, 'old pier')).toBeUndefined();

    expect(findLocationByName(assets, 'old pier')?.id).toBe('e1');
    expect(findLocationByName(assets, 'DOCK')?.id).toBe('e1');
    expect(findLocationByName(assets, 'eli')).toBeUndefined();
  });

  it('binds screenplay scenes, reusing matches and creating missing character and location assets', () => {
    const existingChar = buildProjectAsset({
      id: 'char_mara',
      name: 'Mara',
      category: 'character',
      storyId: 'story_1',
    });
    const project: any = {
      assets: { char_mara: existingChar },
      nodes: {
        story_1: { id: 'story_1', stage: 'story', title: 'The Beacon', parentId: null },
        script_1: { id: 'script_1', stage: 'script', title: 'Draft 1', parentId: 'story_1' },
      },
    };

    const boundResult = bindScreenplayAssets(project, project.nodes.script_1, [
      {
        id: 'sc_1',
        slugline: 'EXT. HARBOR WALL - DAWN',
        objective: 'Meet at dawn',
        elements: [
          { id: 'b_1', kind: 'dialogue', speaker: 'MARA', line: 'You came.', channel: 'on_screen' },
          { id: 'b_2', kind: 'dialogue', speaker: 'Eli', line: 'Barely.', channel: 'on_screen' },
        ],
      },
    ]);

    expect(boundResult.ambiguous).toEqual([]);
    const bound = boundResult.scenes;

    expect(bound).toHaveLength(1);
    const scene = bound[0];
    expect(scene.setting).toBe('EXT');
    expect(scene.timeOfDay).toBe('DAWN');
    expect(scene.slugline).toBe('EXT. HARBOR WALL - DAWN');
    expect(project.assets[scene.locationId]).toMatchObject({
      name: 'HARBOR WALL',
      category: 'environment',
      folder: 'Locations',
    });

    const d1 = scene.elements[0] as any;
    const d2 = scene.elements[1] as any;
    expect(d1.speakerId).toBe('char_mara');
    expect(d1.speaker).toBe('Mara');
    expect(d2.speakerId).not.toBe('char_mara');
    expect(project.assets[d2.speakerId]).toMatchObject({
      name: 'Eli',
      category: 'character',
      storyId: 'story_1',
      folder: 'The Beacon',
    });
  });

  it('derives speaker and slugline text idempotently and reports asset reference uses', () => {
    const char = buildProjectAsset({ id: 'c1', name: 'Mara Vance', category: 'character' });
    const loc = buildProjectAsset({ id: 'e1', name: 'North Pier', category: 'environment' });
    const project: any = {
      assets: { c1: char, e1: loc },
      nodes: {
        script_1: {
          id: 'script_1',
          stage: 'script',
          title: 'Script',
          artifacts: {
            scenes: [
              {
                id: 'sc_1',
                setting: 'EXT',
                locationId: 'e1',
                timeOfDay: 'night',
                slugline: 'STALE SLUGLINE',
                objective: '',
                elements: [
                  { id: 'b_1', kind: 'dialogue', speakerId: 'c1', speaker: 'OLD NAME', line: 'Look.' },
                ],
              },
            ],
          },
        },
      },
    };

    deriveAssetReferenceText(project);
    deriveAssetReferenceText(project);

    expect(project.nodes.script_1.artifacts.scenes[0].slugline).toBe('EXT. NORTH PIER - NIGHT');
    expect(project.nodes.script_1.artifacts.scenes[0].elements[0].speaker).toBe('Mara Vance');

    expect(assetReferenceUses(project, 'c1')).toEqual([
      { nodeId: 'script_1', sceneId: 'sc_1', beatId: 'b_1', kind: 'speaker' },
    ]);
    expect(assetReferenceUses(project, 'e1')).toEqual([
      { nodeId: 'script_1', sceneId: 'sc_1', kind: 'location' },
    ]);
    expect(assetReferenceUses(project, 'unused')).toEqual([]);
  });

  it('returns ambiguous names without creating new assets and caches resolved/created ids across scenes', () => {
    const mara1 = buildProjectAsset({ id: 'c1', name: 'Mara', category: 'character', storyId: 'story_a' });
    const mara2 = buildProjectAsset({ id: 'c2', name: 'Mara', category: 'character', storyId: 'story_b' });
    const project: any = {
      assets: { c1: mara1, c2: mara2 },
      nodes: {
        script_1: { id: 'script_1', stage: 'script', title: 'Draft', parentId: null },
      },
    };

    const result = bindScreenplayAssets(project, project.nodes.script_1, [
      {
        id: 'sc_1',
        slugline: 'INT. CABIN - DAY',
        elements: [
          { id: 'b_1', kind: 'dialogue', speaker: 'Mara', line: 'Hi.' },
          { id: 'b_2', kind: 'dialogue', speaker: 'Eli', line: 'Hello.' },
        ],
      },
      {
        id: 'sc_2',
        slugline: 'INT. CABIN - NIGHT',
        elements: [{ id: 'b_3', kind: 'dialogue', speaker: 'ELI', line: 'Bye.' }],
      },
    ]);

    expect(result.ambiguous).toEqual([{ kind: 'character', name: 'Mara' }]);
    expect((result.scenes[0].elements[0] as any).speakerId).toBe('');
    // Only one Cabin and one Eli created across both scenes
    const cabins = Object.values(project.assets).filter((a: any) => a.name === 'CABIN');
    const elis = Object.values(project.assets).filter((a: any) => a.name === 'Eli');
    expect(cabins).toHaveLength(1);
    expect(elis).toHaveLength(1);
    expect(result.scenes[0].locationId).toBe(result.scenes[1].locationId);
    expect((result.scenes[0].elements[1] as any).speakerId).toBe(
      (result.scenes[1].elements[0] as any).speakerId,
    );
  });
});
