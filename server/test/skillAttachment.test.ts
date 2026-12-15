import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectAsset } from '../src/domain/assets.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { attachSkillResult } from '../src/services/skillAttachment.js';

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function makeAsset(id: string, name: string, category: ProjectAsset['category'] = 'prop'): ProjectAsset {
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

async function createTempProject(mutate?: (project: FilmProject) => void): Promise<FilmProject> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-attach-'));
  tempRoots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  const now = '2026-01-01T00:00:00.000Z';
  const project: FilmProject = {
    id: 'proj_test',
    name: 'Test Project',
    projectRoot: root,
    targetDurationSec: 15,
    aspectRatio: '16:9',
    fps: 24,
    schemaVersion: 5,
    revision: 0,
    scenes: [{ id: 'scene_prod_1', name: 'Scene 1', order: 1, targetDurationSec: 15, scriptId: 'node_script' }],
    timelines: {},
    edges: {},
    styleMarkdown: '',
    styleTokens: {},
    basePresetId: 'naturalist_doc',
    assets: {},
    nodes: {
      node_script: {
        id: 'node_script',
        stage: 'script',
        type: 'script',
        parentId: null,
        title: 'Script',
        modelEngine: 'antigravity-cli',
        versionLabel: 'v1.0',
        prompt: '',
        position: { x: 0, y: 0 },
        artifacts: {
          scenes: [
            {
              id: 'sc_1',
              slugline: 'INT. ARCHIVE - NIGHT',
              objective: 'Maya opens the Vault.',
              elements: [{ kind: 'dialogue', id: 'line_1', channel: 'on_screen', speaker: 'MAYA', line: 'Open the Vault.' }],
            },
          ],
        },
        metadata: { createdAt: now, status: 'ready' },
      },
      node_scene: {
        id: 'node_scene',
        stage: 'scene',
        type: 'scene',
        parentId: 'node_script',
        sceneId: 'scene_prod_1',
        title: 'Scene 1',
        modelEngine: 'antigravity-cli',
        versionLabel: 'v1.0',
        prompt: '',
        position: { x: 300, y: 0 },
        artifacts: { scriptSceneId: 'sc_1' },
        metadata: { createdAt: now, status: 'idle' },
      },
      node_previs_1: {
        id: 'node_previs_1', stage: 'previs', parentId: 'node_board', sceneId: 'scene_prod_1',
        title: 'Previs', modelEngine: 'external', versionLabel: 'v1', prompt: '',
        artifacts: {}, metadata: { createdAt: now, status: 'idle' },
      },
      node_board: {
        id: 'node_board',
        stage: 'storyboard',
        type: 'storyboard',
        parentId: 'node_scene',
        sceneId: 'scene_prod_1',
        title: 'Storyboard 1',
        modelEngine: 'antigravity-cli',
        versionLabel: 'v1.0',
        prompt: '',
        position: { x: 600, y: 0 },
        storyboardPanels: [
          {
            id: 'pnl-1',
            label: 'Panel 01',
            beat: 'Old beat',
            notes: '',
            linkedPrevisId: 'node_previs_1',
            frame: {
              id: 'sbf_1',
              mediaUrl: 'assets/storyboard/node_board/pnl-1/abc.png',
              source: 'generated',
              createdAt: now,
            },
            frameTakes: [
              {
                id: 'sbf_1',
                mediaUrl: 'assets/storyboard/node_board/pnl-1/abc.png',
                source: 'generated',
                createdAt: now,
              },
            ],
          },
        ],
        artifacts: {},
        metadata: { createdAt: now, status: 'idle' },
      },
    },
  };
  mutate?.(project);
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2), 'utf8');
  return ProjectService.loadProject(root, { trackOpened: false });
}

describe('attachSkillResult', () => {
  it('merges storyboard planner panels and preserves existing frames and linkedPrevisId', async () => {
    const project = await createTempProject();

    const outcome = await attachSkillResult(
      project,
      'node_board',
      {
        panels: [
          { id: 'pnl-1', label: 'Panel 01: Refined', beat: 'Updated beat', notes: 'Low key lighting' },
          { id: 'pnl-2', label: 'Panel 02', beat: 'Reverse shot', notes: '' },
        ],
      },
      { skillId: 'skill-storyboard-planner' },
    );

    expect(outcome.status).toBe('attached');
    if (outcome.status !== 'attached') return;
    const panels = outcome.project.nodes.node_board.storyboardPanels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0].beat).toBe('Updated beat');
    expect(panels[0].frame?.id).toBe('sbf_1');
    expect(panels[0].frameTakes).toHaveLength(1);
    expect(panels[0].linkedPrevisId).toBe('node_previs_1');
    expect(outcome.project.nodes.node_board.metadata.status).toBe('ready');
  });

  it('refuses to remove a panel linked to Previs', async () => {
    const project = await createTempProject();

    await expect(
      attachSkillResult(
        project,
        'node_board',
        { panels: [{ id: 'pnl-2', label: 'Panel 02', beat: 'Replacement', notes: '' }] },
        { skillId: 'skill-storyboard-planner' },
      ),
    ).rejects.toThrow('Remove the linked Previs before deleting its panel.');
  });

  it('returns unsupported and does not mark the node ready when output cannot be attached', async () => {
    const project = await createTempProject();

    const outcome = await attachSkillResult(
      project,
      'node_board',
      { unexpected: 'payload' },
      { skillId: 'skill-unknown' },
    );

    expect(outcome.status).toBe('unsupported');
    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    expect(reloaded.nodes.node_board.metadata.status).toBe('idle');
    expect(reloaded.revision).toBe(project.revision);
  });

  it('persists staging suggestedAssets (filtering existing names) and links matching unbound library assets', async () => {
    const project = await createTempProject((draft) => {
      draft.assets = {
        a_maya: makeAsset('a_maya', 'Maya', 'character'),
        a_vault: makeAsset('a_vault', 'Vault', 'environment'),
      };
    });

    const outcome = await attachSkillResult(
      project,
      'node_scene',
      {
        environment: {
          locationLook: 'Dim archive room',
          timeAndWeather: 'Night',
          lightingSetup: 'Cool practicals',
        },
        suggestedAssets: [
          { name: 'Maya', category: 'character', description: 'Already in library' },
          { name: 'Brass Key', category: 'prop', description: 'Ornate antique key' },
        ],
      },
      { skillId: 'skill-scene-staging' },
    );

    expect(outcome.status).toBe('attached');
    if (outcome.status !== 'attached') return;
    const sceneNode = outcome.project.nodes.node_scene;
    expect(sceneNode.artifacts.suggestedAssets).toEqual([
      { name: 'Brass Key', category: 'prop', description: 'Ornate antique key' },
    ]);
    expect(sceneNode.assetBindings).toEqual([{ assetId: 'a_maya' }, { assetId: 'a_vault' }]);
    expect(sceneNode.metadata.status).toBe('ready');
  });
});
