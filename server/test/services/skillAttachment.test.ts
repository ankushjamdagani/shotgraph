import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { attachSkillResult } from '../../src/services/skillAttachment.js';

describe('generation result attachment', () => {
  let root: string;
  let original: FilmProject;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-attachment-'));
    original = await ProjectService.initProject(root, 'Birthday', { initGit: false, basePresetId: 'naturalist_doc' });
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
  const output = { fullSpokenScript: 'Happy birthday.', beats: [] };

  it('attaches a Story synopsis and structured fields without replacing its title', async () => {
    expect(
      await attachSkillResult(original, 'node_story_01', {
        synopsis: 'The kid and dog reunite beneath the neon sky.',
        payoff: 'Quiet warmth in the rain',
        angle: 'Zero dialogue, pure visual rhythm',
        characters: [{ name: 'Hana', role: 'Rooftop gardener' }],
      }),
    ).toMatchObject({ status: 'attached' });
    const saved = await ProjectService.loadProject(root);
    const node = saved.nodes.node_story_01;
    expect(node.artifacts.synopsis).toBe('The kid and dog reunite beneath the neon sky.');
    expect(node.artifacts.payoff).toBe('Quiet warmth in the rain');
    expect(node.artifacts.angle).toBe('Zero dialogue, pure visual rhythm');
    expect(node.artifacts.characters).toEqual([
      { name: 'Hana', role: 'Rooftop gardener' },
    ]);
    expect(Object.values(saved.assets ?? {}).some((a) => a.name === 'Hana')).toBe(false);
  });

  it('preserves unrelated edits and target presentation edits made during generation', async () => {
    const latest = await ProjectService.loadProject(root);
    latest.nodes.node_idea_01.position = { x: 456, y: 789 };
    latest.nodes.node_idea_01.title = 'Renamed during generation';
    latest.nodes.node_shot_01.prompt = 'An unrelated shot edit';
    await ProjectService.saveProject(latest);
    const result = await attachSkillResult(original, 'node_idea_01', output);
    expect(result.status).toBe('attached');
    const saved = await ProjectService.loadProject(root);
    expect(saved.nodes.node_idea_01.title).toBe('Renamed during generation');
    expect(saved.nodes.node_idea_01.position).toEqual({ x: 456, y: 789 });
    expect(saved.nodes.node_shot_01.prompt).toBe('An unrelated shot edit');
    expect(saved.nodes.node_idea_01.artifacts.textContent).toBe(output.fullSpokenScript);
    expect(saved.revision).toBe((latest.revision ?? 0) + 1);
  });

  it('preserves changed inputs and returns a recoverable conflict without saving', async () => {
    const latest = await ProjectService.loadProject(root);
    latest.nodes.node_idea_01.prompt = 'A revised birthday premise';
    await ProjectService.saveProject(latest);
    expect(await attachSkillResult(original, 'node_idea_01', output)).toMatchObject({ status: 'conflict' });
    const saved = await ProjectService.loadProject(root);
    expect(saved.nodes.node_idea_01.prompt).toBe('A revised birthday premise');
    expect(saved.nodes.node_idea_01.artifacts.textContent).not.toBe(output.fullSpokenScript);
    expect(saved.revision).toBe(latest.revision);
  });

  it('does not resurrect a deleted destination', async () => {
    const latest = await ProjectService.loadProject(root);
    delete latest.nodes.node_vfx_01;
    await ProjectService.saveProject(latest);
    expect(await attachSkillResult(original, 'node_vfx_01', output)).toMatchObject({ status: 'conflict' });
    expect((await ProjectService.loadProject(root)).nodes.node_vfx_01).toBeUndefined();
  });

  it('rechecks the inputs if a writer wins between loading and saving', async () => {
    const save = ProjectService.saveProject.bind(ProjectService);
    let race = true;
    vi.spyOn(ProjectService, 'saveProject').mockImplementation(async (project, ...args) => {
      if (race) {
        race = false;
        const newer = await ProjectService.loadProject(root);
        newer.nodes.node_idea_01.prompt = 'Concurrent edit at commit';
        await save(newer);
      }
      return save(project, ...args);
    });
    expect(await attachSkillResult(original, 'node_idea_01', output)).toMatchObject({ status: 'conflict' });
    expect((await ProjectService.loadProject(root)).nodes.node_idea_01.prompt).toBe('Concurrent edit at commit');
  });
  it('rejects changed upstream story inputs', async () => {
    const latest = await ProjectService.loadProject(root);
    latest.nodes.node_story_01.prompt = 'A different story';
    await ProjectService.saveProject(latest);
    expect(await attachSkillResult(original, 'node_scene_01_v1', output)).toMatchObject({ status: 'conflict' });
  });

  it('retries an unrelated concurrent edit without losing it', async () => {
    const save = ProjectService.saveProject.bind(ProjectService);
    let race = true;
    vi.spyOn(ProjectService, 'saveProject').mockImplementation(async (project, ...args) => {
      if (race) {
        race = false;
        const newer = await ProjectService.loadProject(root);
        newer.nodes.node_shot_01.prompt = 'Concurrent shot edit';
        await save(newer);
      }
      return save(project, ...args);
    });
    expect(await attachSkillResult(original, 'node_idea_01', output)).toMatchObject({ status: 'attached' });
    expect((await ProjectService.loadProject(root)).nodes.node_shot_01.prompt).toBe('Concurrent shot edit');
  });

  it('attaches generated screenplay scenes onto script nodes', async () => {
    const scenes = [
      {
        id: 'sc_1',
        slugline: 'INT. KITCHEN - NIGHT',
        objective: 'Quiet birthday wish',
        elements: [
          { id: 'b_1', kind: 'action', description: 'A candle glows.' },
          { id: 'b_2', kind: 'dialogue', speaker: 'NARRATOR', line: 'Ten years as friends. Two years married.', channel: 'voice_over' },
        ],
      },
    ];
    // Replacing scenes whose Scene nodes have shots needs the user's decision, which only the Script panel asks for.
    await expect(attachSkillResult(original, 'node_scene_01_v1', { scenes })).rejects.toMatchObject({ statusCode: 409 });
    expect((await ProjectService.loadProject(root)).nodes.node_scene_01_v1.artifacts.scenes).not.toHaveLength(1);
    // A Script variant's Scene nodes have no work yet, so its scenes are replaced and re-synced.
    const variant = await ProjectService.branchVersionNode(await ProjectService.loadProject(root), 'node_scene_01_v1', '', '');
    expect(await attachSkillResult(await ProjectService.loadProject(root), variant.id, { scenes })).toMatchObject({ status: 'attached' });
    const reloaded = await ProjectService.loadProject(root);
    const savedScenes = reloaded.nodes[variant.id].artifacts.scenes!;
    expect(Object.values(reloaded.nodes).filter((node) => node.stage === 'scene' && node.parentId === variant.id)
      .map((node) => node.artifacts.scriptSceneId)).toEqual(['sc_1']);
    expect(savedScenes).toHaveLength(1);
    expect(savedScenes[0]).toMatchObject({
      id: 'sc_1',
      setting: 'INT',
      timeOfDay: 'NIGHT',
      slugline: 'INT. KITCHEN - NIGHT',
      objective: 'Quiet birthday wish',
    });
    expect(reloaded.assets?.[savedScenes[0].locationId]?.name).toBe('KITCHEN');
    expect(reloaded.assets?.[(savedScenes[0].elements[1] as any).speakerId]?.name).toBe('NARRATOR');
  });

});
