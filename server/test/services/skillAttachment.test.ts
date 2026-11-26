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
    original = await ProjectService.initProject(root, 'Birthday', { initGit: false });
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
  const output = { fullSpokenScript: 'Happy birthday.', beats: [] };

  it('attaches a Story synopsis and structured fields without replacing its selected premise', async () => {
    const premise = original.nodes.node_story_01.prompt;
    expect(
      await attachSkillResult(original, 'node_story_01', {
        synopsis: 'The kid and dog reunite beneath the neon sky.',
        payoff: 'Quiet warmth in the rain',
        distinction: 'Zero dialogue, pure visual rhythm',
        characters: [{ name: 'Hana', role: 'Rooftop gardener' }],
      }),
    ).toMatchObject({ status: 'attached' });
    const node = (await ProjectService.loadProject(root)).nodes.node_story_01;
    expect(node.prompt).toBe(premise);
    expect(node.artifacts.textContent).toBe('The kid and dog reunite beneath the neon sky.');
    expect(node.artifacts.payoff).toBe('Quiet warmth in the rain');
    expect(node.artifacts.distinction).toBe('Zero dialogue, pure visual rhythm');
    expect(node.artifacts.characters).toEqual([{ name: 'Hana', role: 'Rooftop gardener' }]);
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

  it('persists generated dialogue, all visual beats and the original structured beats separately', async () => {
    const beats = [
      { spokenVoiceover: 'Ten years as friends.', visualDescription: 'A candle glows.' },
      { spokenVoiceover: 'Two years married. Happy birthday.', visualDescription: 'A handwritten birthday wish.' },
    ];
    const spoken = 'Ten years as friends. Two years married. Happy birthday.';
    expect(await attachSkillResult(original, 'node_scene_01_v1', { fullSpokenScript: spoken, beats })).toMatchObject({ status: 'attached' });
    const saved = (await ProjectService.loadProject(root)).nodes.node_scene_01_v1;
    expect(saved.prompt).toBe(spoken);
    expect(saved.artifacts.textContent).toBe('A candle glows.\n\nA handwritten birthday wish.');
    expect(saved.artifacts.scriptBeats).toEqual(beats);
  });

});
