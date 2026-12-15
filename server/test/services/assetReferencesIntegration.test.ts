import Fastify from 'fastify';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { isCurrentLineTake } from '../../src/domain/voiceContracts.js';
import { registerAssetRoutes } from '../../src/routes/assetRoutes.js';
import { createRuntimeImageRegistry } from '../../src/services/imageProviders.js';
import { readProjectFormat } from '../../src/services/projectFormat.js';
import { ProjectService } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';
import { buildSceneVoiceLines } from '../../src/services/sceneVoice.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function initWithScriptScene() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-refs-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Asset Refs', {
    initGit: false,
    basePresetId: 'naturalist_doc',
  });
  const script = Object.values(project.nodes).find((n) => n.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    {
      id: 'sc_1',
      slugline: 'INT. KITCHEN - DAY',
      objective: 'Talk',
      elements: [{ id: 'b_1', kind: 'dialogue', speaker: 'Mara', line: 'Hello.', channel: 'on_screen' }],
    },
  ]).scenes;
  await ProjectService.saveProject(project);
  return { root, project, script };
}

describe('asset references persistence, validation, and delete guard', () => {
  it('refreshes speaker and slugline on save when character or location asset is renamed', async () => {
    const { root, project, script } = await initWithScriptScene();
    const scene = script.artifacts.scenes![0];
    const beat = scene.elements[0] as any;
    const speakerId = beat.speakerId;
    const locationId = scene.locationId;

    project.assets![speakerId].name = 'Captain Mara';
    project.assets![locationId].name = 'Bridge';
    await ProjectService.saveProject(project);

    const reloaded = await ProjectService.loadProject(root, { trackOpened: false });
    const savedScene = reloaded.nodes[script.id].artifacts.scenes![0];
    expect((savedScene.elements[0] as any).speaker).toBe('Captain Mara');
    expect(savedScene.slugline).toBe('INT. BRIDGE - DAY');
  });

  it('rejects dangling or wrong-category speakerId and locationId in validateProject', async () => {
    const { project, script } = await initWithScriptScene();
    const scene = script.artifacts.scenes![0];

    const missingSpeaker = structuredClone(project);
    (missingSpeaker.nodes[script.id].artifacts.scenes![0].elements[0] as any).speakerId = 'missing_char';
    expect(() => validateProject(missingSpeaker)).toThrow(/INT\. KITCHEN - DAY/);

    const wrongCatSpeaker = structuredClone(project);
    (wrongCatSpeaker.nodes[script.id].artifacts.scenes![0].elements[0] as any).speakerId = scene.locationId;
    expect(() => validateProject(wrongCatSpeaker)).toThrow(/non-character speaker/);

    const missingLoc = structuredClone(project);
    missingLoc.nodes[script.id].artifacts.scenes![0].locationId = 'missing_loc';
    expect(() => validateProject(missingLoc)).toThrow(/non-environment location/);
  });

  it('returns 409 with uses when deleting an asset referenced by a script, and succeeds after reassigning', async () => {
    const { root, project, script } = await initWithScriptScene();
    const scene = script.artifacts.scenes![0];
    const speakerId = (scene.elements[0] as any).speakerId;

    const app = Fastify();
    registerAssetRoutes(app, {
      imageRegistry: createRuntimeImageRegistry(),
      resolveProjectRoot: async () => ({
        projectRoot: root,
        project: await ProjectService.loadProject(root, { trackOpened: false }),
      }),
    });

    const blocked = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/assets/${speakerId}`,
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({
      success: false,
      error: 'Used by 1 script lines/scenes. Reassign them first.',
      uses: [{ nodeId: script.id, sceneId: 'sc_1', beatId: 'b_1', kind: 'speaker' }],
    });

    // Create a replacement character and reassign the beat
    const created = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/assets`,
      payload: { name: 'Eli', category: 'character' },
    });
    expect(created.statusCode).toBe(200);
    const replacementId = created.json().asset.id;

    const latest = await ProjectService.loadProject(root, { trackOpened: false });
    (latest.nodes[script.id].artifacts.scenes![0].elements[0] as any).speakerId = replacementId;
    await ProjectService.saveProject(latest);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/assets/${speakerId}`,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().project.assets[speakerId]).toBeUndefined();
    await app.close();
  });

  it('preserves voice castOverride across resaves until the script speaker changes', async () => {
    const { project, script } = await initWithScriptScene();
    const sceneNode = Object.values(project.nodes).find((n) => n.stage === 'scene')!;
    sceneNode.artifacts.scriptSceneId = 'sc_1';
    const scriptSpeakerId = (script.artifacts.scenes![0].elements[0] as any).speakerId;

    const overrideChar = buildProjectAsset({ name: 'Override Actor', category: 'character' });
    const thirdChar = buildProjectAsset({ name: 'Third Actor', category: 'character' });
    project.assets![overrideChar.id] = overrideChar;
    project.assets![thirdChar.id] = thirdChar;

    const initial = buildSceneVoiceLines(project, sceneNode, []);
    const line = initial.lines[0] as any;
    expect(line.characterAssetId).toBe(scriptSpeakerId);
    line.characterAssetId = overrideChar.id;
    line.castOverride = true;

    const afterResave = buildSceneVoiceLines(project, sceneNode, [line]);
    expect((afterResave.lines[0] as any).castOverride).toBe(true);
    expect((afterResave.lines[0] as any).characterAssetId).toBe(overrideChar.id);

    (script.artifacts.scenes![0].elements[0] as any).speakerId = thirdChar.id;
    const afterSpeakerChange = buildSceneVoiceLines(project, sceneNode, afterResave.lines);
    expect((afterSpeakerChange.lines[0] as any).castOverride).toBeUndefined();
    expect((afterSpeakerChange.lines[0] as any).characterAssetId).toBe(thirdChar.id);
  });

  it('keeps voice take current when character is renamed (compares characterAssetIdSnapshot)', () => {
    const settings = {
      providerId: 'gemini' as const,
      modelId: 'tts-1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral' as const,
      directionText: '',
    };
    const line: any = {
      id: 'vl_1',
      elementId: 'b_1',
      order: 0,
      kind: 'dialogue',
      characterName: 'Captain Mara',
      characterAssetId: 'char_mara',
      text: 'Hello.',
      takes: [
        {
          id: 'take_1',
          audioUrl: 'voice/t1.wav',
          durationSec: 1.2,
          transcriptSnapshot: 'Hello.',
          speakerSnapshot: 'Mara',
          characterAssetIdSnapshot: 'char_mara',
          settingsSnapshot: settings,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      selectedTakeId: 'take_1',
    };
    expect(isCurrentLineTake(line, settings)).toBe(true);

    const noIdTake = { ...line.takes[0], characterAssetIdSnapshot: undefined };
    expect(isCurrentLineTake(line, settings, noIdTake)).toBe(false);
  });

  it('rejects old schemaVersion 5 projects with explicit SCHEMA_UNSUPPORTED error', async () => {
    const { project } = await initWithScriptScene();
    const oldProject = { ...project, schemaVersion: 5 };
    expect(() => readProjectFormat(oldProject)).toThrow(/Unsupported project schema version \(5\)/);
  });

  it('saves the longest valid character name (80), location name (80), and timeOfDay (40)', async () => {
    const { root, project, script } = await initWithScriptScene();
    const maxChar = buildProjectAsset({ name: 'C'.repeat(80), category: 'character' });
    const maxLoc = buildProjectAsset({ name: 'L'.repeat(80), category: 'environment' });
    project.assets![maxChar.id] = maxChar;
    project.assets![maxLoc.id] = maxLoc;

    script.artifacts.scenes = [
      {
        id: 'sc_max',
        setting: 'INT/EXT',
        locationId: maxLoc.id,
        timeOfDay: 'T'.repeat(40),
        slugline: 'placeholder',
        objective: 'Max lengths',
        elements: [
          {
            id: 'b_max',
            kind: 'dialogue',
            speakerId: maxChar.id,
            speaker: 'placeholder',
            line: 'Testing max length.',
            channel: 'on_screen',
          },
        ],
      },
    ];

    await ProjectService.saveProject(project);
    const reloaded = await ProjectService.loadProject(root, { trackOpened: false });
    const saved = reloaded.nodes[script.id].artifacts.scenes![0];
    expect(saved.slugline).toBe(`INT/EXT. ${'L'.repeat(80)} - ${'T'.repeat(40)}`);
    expect((saved.elements[0] as any).speaker).toBe('C'.repeat(80));
  });
});
