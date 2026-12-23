vi.mock('../../src/services/fileSafety.js', async () => {
 const actual = await vi.importActual<any>('../../src/services/fileSafety.js');
 return {...actual, moveToTrash: async (file:string) => fs.rename(file, file+'.trashed')};
});
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { ProjectRegistry } from '../../src/services/projectRegistry.js';
import { ProjectService } from '../../src/services/projectService.js';

describe('ProjectService DAG and Folder Management', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'video_studio_test_'));
  });

  it('preserves the selected prose concept in a Story node linked to the Idea without generating scenes', async () => {
    const concept = 'A traveler reconnects with their hometown through an unexpected encounter.';
    const project = await ProjectService.initProject(tempDir, 'Story concept', {
      initGit: false,
      basePresetId: 'editorial_grain',
      genesisConfig: { pacing: 'Unhurried & contemplative', customSpecs: 'Keep all dialogue in French.', branches: [{ id: 1, title: 'Home again', aesthetic: 'Editorial 35mm', summary: 'An unexpected reunion.', story: concept }] },
    });
    expect(project.scenes).toEqual([]);
    const idea = Object.values(project.nodes).find(node => node.stage === 'ideation');
    const story = Object.values(project.nodes).find(node => node.stage === 'story');
    expect(story?.parentId).toBe(idea?.id);
    expect(story?.prompt).toBe('');
    expect(story?.artifacts?.synopsis).toBe(concept);
    expect(story?.artifacts?.structure).toBe('slow_burn');
    expect(story?.artifacts?.metadata?.genesisConfig.customSpecs).toBe('Keep all dialogue in French.');
    expect((await ProjectService.loadProject(tempDir)).nodes[story!.id].artifacts.synopsis).toBe(concept);
  });

  it('keeps the brief of a blank project on an empty Idea', async () => {
    const project = await ProjectService.initProject(tempDir, 'Blank with brief', {
      initGit: false, emptyDAG: true, basePresetId: 'naturalist_doc', targetDurationSec: 60, projectIntent: { kind: 'Short film', style: 'Anime', genre: 'Mystery', language: 'English' },
    });
    expect(Object.values(project.nodes).map((node) => node.stage)).toEqual(['ideation']);
    expect(project.nodes.node_idea_01.creativeBrief).toMatchObject({ durationSec: 60, genre: 'Mystery' });
    expect(project.nodes.node_idea_01.prompt).toBe('');
  });

  it('persists the wizard draft ID and refreshes cached trace attribution after a save', async () => {
    const project = await ProjectService.initProject(tempDir, 'Draft project', {
      initGit: false, emptyDAG: true, basePresetId: 'naturalist_doc', draftId: 'wizard_draft',
    });
    expect(await ProjectService.readProjectDraftId(tempDir)).toBe('wizard_draft');
    expect(await ProjectService.readProjectDraftId(tempDir)).toBe('wizard_draft');
    project.draftId = 'updated_draft';
    await ProjectService.saveProject(project);
    expect(await ProjectService.readProjectDraftId(tempDir)).toBe('updated_draft');
  });

  it('rejects unsupported project formats without converting or rewriting them', async () => {
    const project = await ProjectService.initProject(tempDir, 'Current format', { initGit: false, emptyDAG: true, basePresetId: 'naturalist_doc' });
    const file = path.join(tempDir, '.studio', 'project.json');
    for (const unsupported of [ { ...project, schemaVersion: 2 }, { ...project, timelines: undefined } ]) {
      const contents = JSON.stringify(unsupported);
      await fs.writeFile(file, contents);
      await expect(ProjectService.loadProject(tempDir)).rejects.toMatchObject({ statusCode: 422 });
      expect(await fs.readFile(file, 'utf8')).toBe(contents);
    }
  });

  it('duplicates project state and media independently without copying repository content', async () => {
    const sourceRoot = path.join(tempDir, 'source');
    const source = await ProjectService.initProject(sourceRoot, 'Original', { initGit: false, basePresetId: 'naturalist_doc' });
    await fs.writeFile(path.join(sourceRoot, 'assets', 'clip.mp4'), 'original footage');
    await fs.writeFile(path.join(sourceRoot, 'unrelated.txt'), 'not project content');
    const before = (await ProjectRegistry.listRecentProjects()).find(p => p.id === source.id)!;
    const copy = await ProjectService.duplicateProject(sourceRoot);
    const after = (await ProjectRegistry.listRecentProjects()).find(p => p.id === source.id)!;
    expect(after.lastOpenedAt).toBe(before.lastOpenedAt);
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe('Original copy');
    expect(copy.projectRoot).not.toBe(sourceRoot);
    expect(copy.nodes).toEqual(source.nodes);
    expect((await ProjectService.loadProject(copy.projectRoot)).id).toBe(copy.id);
    await fs.writeFile(path.join(copy.projectRoot, 'assets', 'clip.mp4'), 'changed copy');
    expect(await fs.readFile(path.join(sourceRoot, 'assets', 'clip.mp4'), 'utf8')).toBe('original footage');
    await expect(fs.access(path.join(copy.projectRoot, 'unrelated.txt'))).rejects.toThrow();
    expect((await ProjectService.loadProject(sourceRoot)).name).toBe('Original');
  });

  it('rejects linked content and cleans up an incomplete copy', async () => {
    const sourceRoot = path.join(tempDir, 'source');
    await ProjectService.initProject(sourceRoot, 'Original', { initGit: false, basePresetId: 'naturalist_doc' });
    await fs.writeFile(path.join(tempDir, 'outside.txt'), 'private');
    await fs.symlink(path.join(tempDir, 'outside.txt'), path.join(sourceRoot, 'assets', 'linked.txt'));
    await expect(ProjectService.duplicateProject(sourceRoot)).rejects.toThrow('symbolic link');
    expect((await fs.readdir(tempDir)).filter(name => name.startsWith('source-copy-'))).toEqual([]);
    expect(await fs.readFile(path.join(tempDir, 'outside.txt'), 'utf8')).toBe('private');
  });

  it('initializes a self-contained Git-native project folder structure', async () => {
    const project = await ProjectService.initProject(tempDir, 'Test Video Project', { basePresetId: 'naturalist_doc' });

    expect(project.name).toBe('Test Video Project');
    expect(project.scenes.length).toBe(4);
    expect(project.nodes['node_idea_01']).toBeDefined();
    expect(project.nodes['node_idea_01'].stage).toBe('ideation');
    expect(project.nodes['node_treatment_01'].stage).toBe('treatment');
    expect(project.timelines).toEqual({});
    expect(project.activeWorkingCutId).toBeUndefined();
    expect(project.schemaVersion).toBe(11);
    expect(project.styleMarkdown).toContain('PROJECT STYLE GUIDE');

    // Verify subdirectories exist
    const stats1 = await fs.stat(path.join(tempDir, 'raw_footage'));
    const stats2 = await fs.stat(path.join(tempDir, 'exports', 'davinci_bundle'));
    const stats3 = await fs.stat(path.join(tempDir, '.studio', 'project.json'));

    expect(stats1.isDirectory()).toBe(true);
    expect(stats2.isDirectory()).toBe(true);
    expect(stats3.isFile()).toBe(true);
  });

  it('branches an existing version node into a new parallel DAG node', async () => {
    const project = await ProjectService.initProject(tempDir, 'Branch Test', { basePresetId: 'naturalist_doc' });
    const parentNodeId = 'node_scene_01_v1';
    await expect(ProjectService.branchVersionNode(project, 'node_idea_01', 'B', 'Alternative')).rejects.toThrow('one Idea');

    const newNode = await ProjectService.branchVersionNode(
      project,
      parentNodeId,
      'v2.0 (Humorous Hook)',
      'Make this hook much funnier and punchy',
      'claude-cli'
    );

    expect(newNode.parentId).toBe(project.nodes[parentNodeId].parentId);
    expect(newNode.versionOfId).toBe(parentNodeId);
    expect(newNode.versionLabel).toBe('Variant B');
    expect(newNode.modelEngine).toBe('claude-cli');
    expect(project.nodes[newNode.id]).toBeDefined();

    // Verify state persisted to disk
    const reloaded = await ProjectService.loadProject(tempDir);
    expect(reloaded.nodes[newNode.id]).toBeDefined();
  });

  it('protects a script owning scenes without creating a Video', async () => {
    const project = await ProjectService.initProject(tempDir, 'Protected branch', { basePresetId: 'naturalist_doc' });
    await expect(ProjectService.deleteVersionNode(project, 'node_scene_01_v1')).rejects.toThrow('Remove the scenes');
    expect(project.activeWorkingCutId).toBeUndefined();
  });

  it('retains rendered Shot takes and their files when hard deletion is requested', async () => {
    const project = await ProjectService.initProject(tempDir, 'Protected video take', { basePresetId: 'naturalist_doc' });
    const take = project.nodes.node_footage_01;
    const relative = path.join('assets', 'video_clips', 'take.mp4');
    const absolute = path.join(tempDir, relative);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, 'fake video content');
    take.artifacts.mediaUrl = relative;
    await ProjectService.saveProject(project);

    await expect(ProjectService.deleteVersionNode(project, take.id, true)).rejects.toThrow('Archive this take');
    expect(project.nodes[take.id]).toBeDefined();
    expect(await fs.readFile(absolute, 'utf8')).toBe('fake video content');
  });

  it('auto-arranges initial node positions on project creation without overlaps', async () => {
    const project = await ProjectService.initProject(tempDir, 'Auto arranged', {
      initGit: false,
      basePresetId: 'editorial_grain',
      genesisConfig: {
        mood: 'Warm & intimate',
        branches: [{ id: 1, title: 'Opening', aesthetic: 'Editorial 35mm', story: 'A quiet arrival.' }],
      },
    });
    const idea = project.nodes.node_idea_01;
    const story = project.nodes.node_story_01;
    const treatment = project.nodes.node_treatment_01;
    expect(idea.position!.x).toBeLessThan(story.position!.x);
    expect(treatment.position!.x).toBe(story.position!.x);
    expect(treatment.position!.y - story.position!.y).toBeGreaterThanOrEqual(200);
  });

  it('keeps the chosen tone on the Story and look on the linked Treatment when no mood card was picked', async () => {
    const project = await ProjectService.initProject(tempDir, 'Tone only', {
      initGit: false,
      basePresetId: 'editorial_grain',
      genesisConfig: {
        tone: 'Dry & deadpan',
        branches: [{ id: 1, title: 'Opening', aesthetic: 'Editorial 35mm', story: 'A quiet arrival.' }],
      },
    });
    const story = project.nodes.node_story_01;
    const treatment = project.nodes.node_treatment_01;
    expect(story.artifacts.feel).toBe('Dry & deadpan');
    expect(treatment).toBeDefined();
    expect(treatment.treatment).toMatchObject({ lookWords: 'Editorial 35mm' });
    const edge = Object.values(project.edges ?? {}).find((e) => e.type === 'treatment');
    expect(edge).toMatchObject({ sourceNodeId: 'node_treatment_01', targetNodeId: 'node_story_01' });
  });
});
