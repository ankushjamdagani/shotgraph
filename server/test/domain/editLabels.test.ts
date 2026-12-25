import { describe, expect, it } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { describeAssetEdit, describeCastChanges, describeScriptEdit } from '../../src/domain/editLabels.js';
import type { ScreenplayScene, ScriptBeat } from '../../src/domain/screenplay.js';

const act = (id: string, description = 'She waits.'): ScriptBeat => ({ id, kind: 'action', description });
const scene = (id: string, ...elements: ScriptBeat[]): ScreenplayScene =>
  ({ id, setting: 'INT', locationId: 'loc', timeOfDay: 'DAY', slugline: id.toUpperCase(), objective: '', elements });
const kitchen = scene('kitchen', act('1'), act('2')), hall = scene('hall', act('3'));

describe('edit labels', () => {
  it.each([
    ['Edited an action line in KITCHEN', [kitchen], [scene('kitchen', act('1', 'She runs.'), act('2'))]],
    ['Deleted an action line in KITCHEN', [kitchen], [scene('kitchen', act('1'))]],
    ['Moved a line in KITCHEN', [kitchen], [scene('kitchen', act('2'), act('1'))]],
    ['Edited the objective of KITCHEN', [kitchen], [{ ...kitchen, objective: 'Hide it' }]],
    ['Added HALL', [kitchen], [kitchen, hall]],
    ['Moved a scene', [kitchen, hall], [hall, kitchen]],
  ])('%s', (label, before, after) => expect(describeScriptEdit(before, after)).toBe(label));

  it('names people and links', () => {
    const maya = buildProjectAsset({ name: 'Maya', category: 'character' });
    expect(describeAssetEdit(maya, { ...maya, aliases: ['the kitten'] })).toEqual({ label: 'Linked “the kitten”', detail: 'Maya' });
    expect(describeAssetEdit(maya, { ...maya, name: 'Mia' })).toEqual({ label: 'Renamed Maya to Mia' });
    const project = { nodes: { s: { title: 'Kitchen' } }, assets: { [maya.id]: maya } };
    expect(describeCastChanges(project, [{ kind: 'scene', sceneNodeId: 's', assetId: maya.id, present: false }])).toBe('Removed Maya from Kitchen');
  });
});
