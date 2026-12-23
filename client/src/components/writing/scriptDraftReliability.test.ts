import { describe, expect, it } from 'vitest';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { ProjectAsset } from '../../types';
import type { SceneRemovalCandidate } from '../canvas/hud/SceneRemovalDialog';
import {
  clearScriptDraft,
  loadScriptDraft,
  resolveScriptDraftRecovery,
  saveScriptDraft,
  scriptDraftStorageKey,
} from './scriptDraftStorage';
import {
  assetConfirmationKey,
  canAutoCreateFirstSceneLocation,
  collectUnresolvedAssets,
  findAssetByName,
  isPlaceholderLocationName,
  isPlaceholderSpeakerName,
  parseSluglineParts,
  reconcileConcurrentDraft,
  restoreRemovedScenes,
  validateScriptDraft,
} from './scriptDraftValidation';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeScene(overrides: Partial<ScreenplayScene> = {}): ScreenplayScene {
  return {
    id: 'sc_1',
    setting: 'INT',
    locationId: 'loc_1',
    timeOfDay: 'DAY',
    slugline: 'INT. WATCH WORKSHOP - DAY',
    objective: '',
    elements: [{ id: 'el_1', kind: 'action', description: 'Gears turn slowly.' }],
    ...overrides,
  };
}

describe('scriptDraftStorage', () => {
  it('scopes drafts by project and script id including initial no-script state', () => {
    const storage = createMemoryStorage();
    const initialDraft = [makeScene({ id: 'sc_init', locationId: '' })];
    const scriptDraft = [makeScene({ id: 'sc_named', slugline: 'EXT. ROOF - NIGHT' })];

    saveScriptDraft(
      {
        projectId: 'proj_1',
        scriptId: null,
        scenes: initialDraft,
        baseSavedSignature: '[]',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      storage,
    );
    saveScriptDraft(
      {
        projectId: 'proj_1',
        scriptId: 'script_a',
        scenes: scriptDraft,
        baseSavedSignature: '[]',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      storage,
    );

    expect(scriptDraftStorageKey('proj_1', undefined)).not.toBe(
      scriptDraftStorageKey('proj_1', 'script_a'),
    );
    expect(scriptDraftStorageKey('proj_1', undefined)).not.toBe(
      scriptDraftStorageKey('proj_2', undefined),
    );

    expect(loadScriptDraft('proj_1', undefined, storage)?.scenes[0].id).toBe('sc_init');
    expect(loadScriptDraft('proj_1', 'script_a', storage)?.scenes[0].id).toBe('sc_named');
    expect(loadScriptDraft('proj_2', undefined, storage)).toBeNull();

    clearScriptDraft('proj_1', undefined, storage);
    expect(loadScriptDraft('proj_1', undefined, storage)).toBeNull();
    expect(loadScriptDraft('proj_1', 'script_a', storage)?.scenes[0].id).toBe('sc_named');
  });

  it('recovers draft when server signature matches and flags stale_conflict when server changed', () => {
    const storage = createMemoryStorage();
    const serverScene = makeScene({ id: 'sc_1', slugline: 'INT. CAFE - DAY' });
    const baseSig = JSON.stringify([serverScene]);
    const localScene = makeScene({
      id: 'sc_1',
      slugline: 'INT. CAFE - NIGHT',
      elements: [{ id: 'el_1', kind: 'action', description: 'Rain hits the glass.' }],
    });

    saveScriptDraft(
      {
        projectId: 'proj_1',
        scriptId: 'script_1',
        scenes: [localScene],
        baseSavedSignature: baseSig,
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      storage,
    );

    const recovered = resolveScriptDraftRecovery('proj_1', 'script_1', baseSig, storage);
    expect(recovered.status).toBe('recovered');
    expect(recovered.draft?.scenes[0].slugline).toBe('INT. CAFE - NIGHT');

    const newerServerSig = JSON.stringify([
      makeScene({ id: 'sc_1', slugline: 'EXT. HARBOR - DAWN' }),
    ]);
    const stale = resolveScriptDraftRecovery('proj_1', 'script_1', newerServerSig, storage);
    expect(stale.status).toBe('stale_conflict');
    expect(stale.draft?.scenes[0].slugline).toBe('INT. CAFE - NIGHT');
  });

  it('ignores corrupt storage payloads safely', () => {
    const storage = createMemoryStorage();
    storage.setItem(scriptDraftStorageKey('proj_1', 'script_1'), '{bad json');
    expect(loadScriptDraft('proj_1', 'script_1', storage)).toBeNull();
  });
});

describe('scriptDraftValidation', () => {
  it('rejects incomplete beats and placeholder or partial sluglines', () => {
    expect(
      validateScriptDraft([makeScene({ slugline: 'INT. LOCATION 1 - DAY', locationId: '' })]).valid,
    ).toBe(false);
    expect(validateScriptDraft([makeScene({ slugline: 'INT. ', locationId: '' })]).valid).toBe(
      false,
    );
    expect(
      validateScriptDraft([
        makeScene({
          elements: [{ id: 'el_1', kind: 'action', description: '   ' }],
        }),
      ]).valid,
    ).toBe(false);
    expect(
      validateScriptDraft([
        makeScene({
          elements: [
            {
              id: 'el_1',
              kind: 'dialogue',
              speakerId: '',
              speaker: 'CHARACTER',
              line: 'Hello.',
              channel: 'on_screen',
            },
          ],
        }),
      ]).valid,
    ).toBe(false);
    expect(
      validateScriptDraft([
        makeScene({
          elements: [
            {
              id: 'el_1',
              kind: 'dialogue',
              speakerId: '',
              speaker: 'MARA',
              line: '   ',
              channel: 'on_screen',
            },
          ],
        }),
      ]).valid,
    ).toBe(false);
    expect(validateScriptDraft([makeScene()]).valid).toBe(true);
  });

  it('parses sluglines without inventing placeholder location names', () => {
    expect(parseSluglineParts('INT. ')).toEqual({
      setting: 'INT',
      locationName: '',
      timeOfDay: '',
    });
    expect(parseSluglineParts('EXT. WATCH TOWER - NIGHT')).toEqual({
      setting: 'EXT',
      locationName: 'WATCH TOWER',
      timeOfDay: 'NIGHT',
    });
    expect(isPlaceholderLocationName('LOCATION 1')).toBe(true);
    expect(isPlaceholderLocationName('W')).toBe(true);
    expect(isPlaceholderLocationName('WATCH TOWER')).toBe(false);
    expect(isPlaceholderSpeakerName('CHARACTER')).toBe(true);
    expect(isPlaceholderSpeakerName('A')).toBe(true);
    expect(isPlaceholderSpeakerName('MARA')).toBe(false);
  });

  it('reuses case-insensitive asset matches and requires confirmation for unknown names', () => {
    const assets: Record<string, ProjectAsset> = {
      env_1: {
        id: 'env_1',
        schemaVersion: 1,
        name: 'Watch Workshop',
        category: 'environment',
        coreDescription: '',
        modelEngine: 'external',
        defaultVariantId: 'var_1',
        variants: [],
        createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      char_1: {
        id: 'char_1',
        schemaVersion: 1,
        name: 'Mara',
        category: 'character',
        coreDescription: '',
        modelEngine: 'external',
        defaultVariantId: 'var_2',
        variants: [],
        createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
    };

    expect(findAssetByName(assets, 'WATCH WORKSHOP', 'environment')?.id).toBe('env_1');
    expect(findAssetByName(assets, 'mara', 'character')?.id).toBe('char_1');

    const scenes: ScreenplayScene[] = [
      makeScene({
        id: 'sc_1',
        locationId: '',
        slugline: 'INT. WATCH WORKSHOP - DAY',
        elements: [
          {
            id: 'el_1',
            kind: 'dialogue',
            speakerId: '',
            speaker: 'MARA',
            line: 'Time is slipping.',
            channel: 'on_screen',
          },
          {
            id: 'el_2',
            kind: 'dialogue',
            speakerId: '',
            speaker: 'ELIAS',
            line: 'Then hurry.',
            channel: 'on_screen',
          },
        ],
      }),
      makeScene({
        id: 'sc_2',
        locationId: '',
        slugline: 'EXT. HARBOR DOCK - NIGHT',
      }),
    ];

    const unresolved = collectUnresolvedAssets(scenes, assets);
    expect(unresolved).toEqual([
      {
        key: assetConfirmationKey('character', 'ELIAS'),
        category: 'character',
        name: 'ELIAS',
      },
      {
        key: assetConfirmationKey('environment', 'HARBOR DOCK'),
        category: 'environment',
        name: 'HARBOR DOCK',
      },
    ]);
  });

  it('preserves first-scene location automation only for single initial scene without unknown characters', () => {
    const firstScene = makeScene({
      id: 'sc_1',
      locationId: '',
      slugline: 'INT. WATCH WORKSHOP - NIGHT',
    });
    const unresolved = collectUnresolvedAssets([firstScene], {});
    expect(
      canAutoCreateFirstSceneLocation({
        initialScenes: [],
        scenes: [firstScene],
        unresolvedAssets: unresolved,
      }),
    ).toBe(true);

    // Not allowed if editing an existing script
    expect(
      canAutoCreateFirstSceneLocation({
        initialScenes: [makeScene()],
        scenes: [firstScene],
        unresolvedAssets: unresolved,
      }),
    ).toBe(false);

    // Not allowed if an unknown character is also present
    const sceneWithDialogue = makeScene({
      id: 'sc_1',
      locationId: '',
      slugline: 'INT. WATCH WORKSHOP - NIGHT',
      elements: [
        {
          id: 'el_1',
          kind: 'dialogue',
          speakerId: '',
          speaker: 'MARA',
          line: 'Look at the clock.',
          channel: 'on_screen',
        },
      ],
    });
    expect(
      canAutoCreateFirstSceneLocation({
        initialScenes: [],
        scenes: [sceneWithDialogue],
        unresolvedAssets: collectUnresolvedAssets([sceneWithDialogue], {}),
      }),
    ).toBe(false);
  });

  it('restores deleted scenes on cancel while preserving edits to remaining scenes', () => {
    const sc1 = makeScene({ id: 'sc_1', slugline: 'INT. ROOM A - DAY' });
    const sc2 = makeScene({ id: 'sc_2', slugline: 'INT. ROOM B - NIGHT' });
    const sc3 = makeScene({ id: 'sc_3', slugline: 'EXT. STREET - DAY' });

    const editedSc1 = makeScene({
      id: 'sc_1',
      slugline: 'INT. ROOM A - DAY',
      elements: [{ id: 'el_1', kind: 'action', description: 'Updated action.' }],
    });

    const candidates: SceneRemovalCandidate[] = [
      {
        scriptSceneId: 'sc_2',
        sceneNodeId: 'node_2',
        title: 'INT. ROOM B - NIGHT',
        shotCount: 2,
        hasPrevis: true,
        deleteBlocker: 'Has saved video take.',
      },
    ];

    const restored = restoreRemovedScenes([editedSc1, sc3], [sc1, sc2, sc3], candidates);
    expect(restored.map((s) => s.id)).toEqual(['sc_1', 'sc_2', 'sc_3']);
    expect(restored[0].elements[0]).toEqual({
      id: 'el_1',
      kind: 'action',
      description: 'Updated action.',
    });
  });

  it('reconciles concurrent edits during save without dropping user text or new asset ids', () => {
    const concurrentDraft: ScreenplayScene[] = [
      makeScene({
        id: 'sc_1',
        locationId: '',
        slugline: 'INT. WATCH WORKSHOP - NIGHT',
        elements: [
          {
            id: 'el_1',
            kind: 'dialogue',
            speakerId: '',
            speaker: 'MARA',
            line: 'Updated line typed during save.',
            channel: 'on_screen',
          },
        ],
      }),
    ];
    const savedNormalized: ScreenplayScene[] = [
      makeScene({
        id: 'sc_1',
        locationId: 'env_new',
        slugline: 'INT. WATCH WORKSHOP - NIGHT',
        elements: [
          {
            id: 'el_1',
            kind: 'dialogue',
            speakerId: 'char_new',
            speaker: 'MARA',
            line: 'Older line being saved.',
            channel: 'on_screen',
          },
        ],
      }),
    ];

    const reconciled = reconcileConcurrentDraft(concurrentDraft, savedNormalized);
    expect(reconciled[0].locationId).toBe('env_new');
    expect(reconciled[0].elements[0]).toMatchObject({
      kind: 'dialogue',
      speakerId: 'char_new',
      line: 'Updated line typed during save.',
    });
  });
});

describe('names the script already knows', () => {
  const person = (id: string, name: string, extra: Partial<ProjectAsset> = {}) =>
    ({ id, name, category: 'character', aliases: [], ...extra }) as ProjectAsset;
  const said = (speaker: string, speakerId = '') =>
    makeScene({ elements: [{ id: 'd', kind: 'dialogue', speaker, speakerId, line: 'Hello.', channel: 'on_screen' }] });
  const loc = { loc_1: { id: 'loc_1', name: 'Watch workshop', category: 'environment', aliases: ['The shop'] } as ProjectAsset };

  it('links a speaker and a place written by another name', () => {
    const assets = { ...loc, pell: person('pell', 'Ada Pell', { aliases: ['Miss Pell'] }) };
    expect(findAssetByName(assets, 'MISS PELL', 'character')?.id).toBe('pell');
    const scene = { ...said('MISS PELL'), locationId: '', slugline: 'INT. THE SHOP - DAY' };
    expect(collectUnresolvedAssets([scene], assets)).toEqual([]);
    expect(validateScriptDraft([scene], assets).valid).toBe(true);
  });

  it('asks which one when two people share a name, and never offers to create a third', () => {
    const assets = { ...loc, a: person('a', 'Mara'), b: person('b', 'Mara', { storyId: 'st' }) };
    expect(collectUnresolvedAssets([said('MARA')], assets)).toEqual([]);
    expect(validateScriptDraft([said('MARA')], assets)).toMatchObject({
      valid: false, reason: 'Several people are called MARA. Pick one.', field: 'speaker', candidates: ['a', 'b'],
    });
    expect(validateScriptDraft([said('MARA', 'a')], assets).valid).toBe(true);
    // The server prefers the one from this story; so does the page.
    expect(validateScriptDraft([said('MARA')], assets, 'st').valid).toBe(true);
  });
});
