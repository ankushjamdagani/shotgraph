import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyStoryCastChoices, resolveStoryCastProposals } from '../../src/domain/assetReferences.js';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { ProjectService } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('story cast proposals and removed voice node validation', () => {
  it('creates new character assets for unmatched proposals and returns candidates for matches', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cast-proposals-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Cast Test', {
      initGit: false,
      basePresetId: 'naturalist_doc',
    });
    const story = Object.values(project.nodes).find((n) => n.stage === 'story')!;

    const existingMara1 = buildProjectAsset({ name: 'Mara', category: 'character', coreDescription: 'Existing 1' });
    const existingMara2 = buildProjectAsset({ name: '  mara ', category: 'character', coreDescription: 'Existing 2' });
    project.assets = {
      [existingMara1.id]: existingMara1,
      [existingMara2.id]: existingMara2,
    };

    story.artifacts.characters = [
      { name: 'Mara', role: 'Lead', description: 'Detective' },
      { name: 'Eli', role: 'Rival', description: 'Archivist' },
    ];

    const res = resolveStoryCastProposals(project, story);
    expect(res.createdCount).toBe(1);
    expect(res.castMatches).toHaveLength(1);
    expect(res.castMatches[0].proposalName).toBe('Mara');
    expect(res.castMatches[0].candidates.map((c) => c.assetId).sort()).toEqual(
      [existingMara1.id, existingMara2.id].sort(),
    );

    // Unmatched Eli was created with role prefix and linked back to Story
    const eliProposal = story.artifacts.characters![1];
    expect(eliProposal.assetId).toBeTruthy();
    const eliAsset = project.assets![eliProposal.assetId!];
    expect(eliAsset.name).toBe('Eli');
    expect(eliAsset.coreDescription).toBe('Rival: Archivist');

    // Rejects unknown, duplicate, unrelated assetId, and incomplete choices
    expect(() =>
      applyStoryCastChoices(project, story, [{ proposalName: 'Unknown', assetId: 'new' }]),
    ).toThrow(/No unresolved cast proposal/);

    expect(() =>
      applyStoryCastChoices(project, story, [
        { proposalName: 'Mara', assetId: 'new' },
        { proposalName: 'mara', assetId: 'new' },
      ]),
    ).toThrow(/Duplicate cast choice/);

    const unrelated = buildProjectAsset({ name: 'Other', category: 'character' });
    project.assets![unrelated.id] = unrelated;
    expect(() =>
      applyStoryCastChoices(project, story, [{ proposalName: 'Mara', assetId: unrelated.id }]),
    ).toThrow(/not a valid candidate/);

    // Resolve Mara to existingMara1, and verify already-linked Eli is preserved
    applyStoryCastChoices(project, story, [{ proposalName: 'Mara', assetId: existingMara1.id }]);
    expect(story.artifacts.characters![0].assetId).toBe(existingMara1.id);
    expect(story.artifacts.characters![1].assetId).toBe(eliAsset.id);
  });

  it('rejects removed gen.voice and source.voice node types in validateProject', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-reject-'));
    tempDirs.push(root);
    const project = await ProjectService.initProject(root, 'Reject Voice', {
      initGit: false,
      basePresetId: 'naturalist_doc',
    });

    const withVoice = structuredClone(project);
    withVoice.nodes.v1 = {
      id: 'v1',
      type: 'gen.voice',
      stage: 'voice' as any,
      parentId: null,
      versionLabel: 'v1',
      title: 'Voice',
      modelEngine: 'external',
      prompt: '',
      artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'idle' },
    };
    expect(() => validateProject(withVoice)).toThrow();

    const withVoiceTake = structuredClone(project);
    withVoiceTake.nodes.vt1 = {
      id: 'vt1',
      type: 'source.voice',
      stage: 'voice_take' as any,
      parentId: null,
      versionLabel: 'v1',
      title: 'Voice Take',
      modelEngine: 'external',
      prompt: '',
      artifacts: {},
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    expect(() => validateProject(withVoiceTake)).toThrow();
  });
});
