import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ideaFieldsSchema, resolveAncestorIdea } from '../../src/domain/idea.js';
import { filmCameraApproach } from '../../src/domain/treatment.js';
import { attachSkillResult } from '../../src/services/skillAttachment.js';
import { storyFieldsSchema, storyStructureSchema } from '../../src/domain/story.js';
import { ProjectService } from '../../src/services/projectService.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'phase4a-idea-story-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  expect(session.statusCode, session.body).toBe(200);
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('Phase 4a: Idea, Story, and /ideas', () => {
  it('validates the Idea schema with only the six canonical fields', () => {
    const parsed = ideaFieldsSchema.parse({
      pitch: 'A night archivist decodes a lost tape.',
      logLine: 'An archivist races to decode a tape before the station floods.',
      dramaticQuestion: 'Will she decode the tape in time?',
      payoff: 'The station lights flicker back on as the message plays.',
      formatNotes: '45s 16:9',
      tags: ['mystery', 'sci-fi'],
    });
    expect(parsed).toEqual({
      pitch: 'A night archivist decodes a lost tape.',
      logLine: 'An archivist races to decode a tape before the station floods.',
      dramaticQuestion: 'Will she decode the tape in time?',
      payoff: 'The station lights flicker back on as the message plays.',
      formatNotes: '45s 16:9',
      tags: ['mystery', 'sci-fi'],
    });
  });

  it('validates the Story schema with merged structure enum and no pacing', () => {
    for (const structure of [
      'three_act',
      'slow_burn',
      'fast_escalation',
      'twist_reveal',
      'loop',
      'heros_journey',
      'problem_solution',
      'viral_hook',
      'rhythmic_pulse',
    ] as const) {
      expect(storyStructureSchema.parse(structure)).toBe(structure);
    }
    const story = storyFieldsSchema.parse({
      angle: 'Told purely through security monitors',
      synopsis: 'An archivist discovers a tape.',
      payoff: 'She escapes on the last train.',
      structure: 'twist_reveal',
      characters: [{ name: 'Nora', role: 'Archivist', description: 'Carries a brass lantern' }],
    });
    expect(story.angle).toBe('Told purely through security monitors');
    expect(story.structure).toBe('twist_reveal');
    expect(story.characters?.[0].description).toBe('Carries a brass lantern');
  });

  it('genesis creates only Idea -> Treatment -> chosen Story', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/create',
      headers,
      payload: {
        name: 'Genesis Only Three',
        path: path.join(root, 'genesis-three'),
        basePresetId: 'naturalist_doc',
        emptyDAG: false,
        ideaPrompt: 'A courier finds a glowing parcel.',
        ideaArtifacts: {
          pitch: 'A courier finds a glowing parcel.',
          logLine: 'A courier must return a glowing parcel before dawn.',
        },
        genesisConfig: {
          branches: [
            {
              id: 1,
              title: 'Neon Dawn',
              aesthetic: 'Warm 35mm Film',
              story: 'The courier crosses the sleeping city.',
              angle: 'Single continuous night walk',
              payoff: 'The parcel opens at sunrise.',
              structure: 'slow_burn',
            },
          ],
        },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const { project } = res.json();
    const nodes = Object.values(project.nodes) as Array<{ id: string; stage: string; parentId?: string | null; artifacts: any }>;
    expect(nodes.map((n) => n.stage).sort()).toEqual(['ideation', 'story', 'treatment']);
    const idea = nodes.find((n) => n.stage === 'ideation')!;
    const story = nodes.find((n) => n.stage === 'story')!;
    const treatment = nodes.find((n) => n.stage === 'treatment')!;
    expect(idea.artifacts.pitch).toBe('A courier finds a glowing parcel.');
    expect(story.parentId).toBe(idea.id);
    expect(story.artifacts.synopsis).toBe('The courier crosses the sleeping city.');
    expect(story.artifacts.angle).toBe('Single continuous night walk');
    expect(story.artifacts.structure).toBe('slow_burn');
    const edges = Object.values(project.edges ?? {}) as Array<{ sourceNodeId: string; targetNodeId: string; type?: string }>;
    expect(edges.some((e) => e.sourceNodeId === idea.id && e.targetNodeId === story.id && e.type === 'primary')).toBe(true);
    expect(edges.some((e) => e.sourceNodeId === treatment.id && e.targetNodeId === story.id && e.type === 'treatment')).toBe(true);
  });

  it('Idea PATCH marks child Stories stale with merged field labels and Keep clears it', async () => {
    const project = await ProjectService.initProject(path.join(root, 'stale-flow'), 'Stale Flow', {
      initGit: false,
      basePresetId: 'naturalist_doc',
      ideaPrompt: 'Initial pitch',
      genesisConfig: {
        branches: [
          { id: 1, title: 'Branch A', aesthetic: 'Warm 35mm Film', story: 'Original story text.' },
        ],
      },
    });
    const ideaId = Object.values(project.nodes).find((n) => n.stage === 'ideation')!.id;
    const storyId = Object.values(project.nodes).find((n) => n.stage === 'story')!.id;

    // First edit: pitch changes
    const patch1 = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${ideaId}`,
      headers,
      payload: {
        artifacts: { pitch: 'Updated pitch' },
      },
    });
    expect(patch1.statusCode, patch1.body).toBe(200);
    const after1 = patch1.json().project;
    expect(after1.nodes[storyId].isStale).toBe(true);
    expect(after1.nodes[storyId].staleReason).toBe('Idea changed: Pitch');
    expect(after1.nodes[storyId].artifacts.synopsis).toBe('Original story text.');

    // Second edit: logLine changes while already stale -> merges labels
    const patch2 = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${ideaId}`,
      headers,
      payload: {
        artifacts: { ...after1.nodes[ideaId].artifacts, logLine: 'Updated logline' },
      },
    });
    expect(patch2.statusCode, patch2.body).toBe(200);
    const after2 = patch2.json().project;
    expect(after2.nodes[storyId].isStale).toBe(true);
    expect(after2.nodes[storyId].staleReason).toBe('Idea changed: Pitch, Logline');
    expect(after2.nodes[storyId].artifacts.synopsis).toBe('Original story text.');

    // Keep clears stale
    const keepRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${storyId}`,
      headers,
      payload: {
        isStale: false,
        staleReason: null,
      },
    });
    expect(keepRes.statusCode, keepRes.body).toBe(200);
    const afterKeep = keepRes.json().project;
    expect(afterKeep.nodes[storyId].isStale).toBe(false);
    expect(afterKeep.nodes[storyId].staleReason).toBeUndefined();

    // Partial Idea PATCH merges into existing artifacts and no-op save does not mark stale
    const noopPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${ideaId}`,
      headers,
      payload: {
        artifacts: { pitch: 'Updated pitch' },
      },
    });
    expect(noopPatch.statusCode, noopPatch.body).toBe(200);
    const afterNoop = noopPatch.json().project;
    expect(afterNoop.nodes[ideaId].artifacts.logLine).toBe('Updated logline');
    expect(afterNoop.nodes[storyId].isStale).toBe(false);

    // Explicit null clears a field and marks child Story stale
    const clearPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${ideaId}`,
      headers,
      payload: {
        artifacts: { logLine: null },
      },
    });
    expect(clearPatch.statusCode, clearPatch.body).toBe(200);
    const afterClear = clearPatch.json().project;
    expect(afterClear.nodes[ideaId].artifacts.logLine).toBeUndefined();
    expect(afterClear.nodes[ideaId].artifacts.pitch).toBe('Updated pitch');
    expect(afterClear.nodes[storyId].isStale).toBe(true);
    expect(afterClear.nodes[storyId].staleReason).toBe('Idea changed: Logline');

    // Attaching a sharpened Idea marks child Story stale via shared helper
    await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/${storyId}`,
      headers,
      payload: { isStale: false, staleReason: null },
    });
    const freshProject = await ProjectService.loadProject(afterClear.projectRoot);
    const attached = await attachSkillResult(freshProject, ideaId, {
      idea: {
        pitch: 'Sharpened pitch',
        logLine: 'Sharpened logline',
        dramaticQuestion: 'Will it work?',
        payoff: 'It does.',
      },
    });
    expect(attached.status).toBe('attached');
    const afterAttach = await ProjectService.loadProject(afterClear.projectRoot);
    expect(afterAttach.nodes[storyId].isStale).toBe(true);
    expect(afterAttach.nodes[storyId].staleReason).toContain('Pitch');
  });

  it('marks Stories when an answer changes, not when a question is asked or skipped', async () => {
    const project = await ProjectService.initProject(path.join(root, 'answers-flow'), 'Answers Flow', {
      initGit: false,
      basePresetId: 'naturalist_doc',
      ideaPrompt: 'A baker finds a warm loaf.',
      genesisConfig: { branches: [{ id: 1, title: 'A', aesthetic: 'Warm 35mm Film', story: 'Story text.' }] },
    });
    const ideaId = Object.values(project.nodes).find((n) => n.stage === 'ideation')!.id;
    const storyId = Object.values(project.nodes).find((n) => n.stage === 'story')!.id;
    const save = async (ideaTurns: unknown[]) => {
      const res = await app.inject({
        method: 'PATCH', url: `/api/projects/${project.id}/nodes/${ideaId}`, headers, payload: { artifacts: { ideaTurns } },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().project.nodes[storyId];
    };
    const turn = { question: 'Who left it?', options: ['A boy.', 'Her teacher.'] };
    expect((await save([turn])).isStale).toBeFalsy();
    expect((await save([{ ...turn, skipped: true }])).isStale).toBeFalsy();
    const marked = await save([{ ...turn, answer: 'A boy.' }]);
    expect(marked.isStale).toBe(true);
    expect(marked.staleReason).toBe('Idea changed: Answers');
  });

  it('resolveAncestorIdea and filmCameraApproach resolve from ancestry rather than first project Idea', () => {
    const project = {
      nodes: {
        idea_1: { id: 'idea_1', stage: 'ideation', parentId: null, prompt: '', artifacts: { pitch: 'Shot on drone aerials.' } },
        idea_2: { id: 'idea_2', stage: 'ideation', parentId: null, prompt: '', artifacts: { pitch: 'Filmed on handheld 16mm.' } },
        story_2: { id: 'story_2', stage: 'story', parentId: 'idea_2', prompt: '', artifacts: {} },
        shot_2: { id: 'shot_2', stage: 'shot', parentId: 'story_2', prompt: '', artifacts: {} },
        orphan: { id: 'orphan', stage: 'story', parentId: null, prompt: '', artifacts: {} },
      },
      edges: {},
    };
    expect(resolveAncestorIdea(project, project.nodes.shot_2)?.id).toBe('idea_2');
    expect(resolveAncestorIdea(project, project.nodes.orphan)).toBeUndefined();
    expect(filmCameraApproach(project as any, project.nodes.shot_2 as any)).toBe('Filmed on handheld 16mm.');
  });

  it('POST /api/projects/:id/ideas adds a new branch below bounding box, enforces revision 409, and uses unique IDs', async () => {
    const project = await ProjectService.initProject(path.join(root, 'add-ideas'), 'Multi Idea', {
      initGit: false,
      basePresetId: 'naturalist_doc',
      ideaPrompt: 'First idea',
      genesisConfig: {
        branches: [{ id: 1, title: 'First Story', aesthetic: 'Warm 35mm Film', story: 'First.' }],
      },
    });
    const initialNodes = Object.values(project.nodes);
    const prevMaxBottom = Math.max(
      ...initialNodes.map((n) => (n.position?.y ?? 120) + (n.stage === 'treatment' ? 280 : 220)),
    );

    // 409 on revision mismatch
    const conflictRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/ideas`,
      headers,
      payload: {
        revision: (project.revision ?? 0) + 99,
        ideaPrompt: 'Second idea',
        genesisConfig: {
          branches: [{ id: 2, title: 'Second Story', aesthetic: 'Gritty 16mm', story: 'Second.' }],
        },
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // Success on matching revision
    const okRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/ideas`,
      headers,
      payload: {
        revision: project.revision ?? 0,
        ideaPrompt: 'Second idea',
        ideaArtifacts: { pitch: 'Second idea', logLine: 'Second logline' },
        genesisConfig: {
          branches: [
            {
              id: 2,
              title: 'Second Story',
              aesthetic: 'Gritty 16mm',
              story: 'Second.',
              angle: 'Handheld documentary feel',
            },
          ],
        },
      },
    });
    expect(okRes.statusCode, okRes.body).toBe(200);
    const payload = okRes.json();
    expect(payload.ideaNodeId).toBeTruthy();
    expect(payload.storyNodeId).toBeTruthy();
    expect(payload.treatmentNodeId).toBeTruthy();

    const updated = payload.project;
    const allIds = Object.keys(updated.nodes);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds.length).toBe(6);

    const newIdea = updated.nodes[payload.ideaNodeId];
    const newStory = updated.nodes[payload.storyNodeId];
    const newTreatment = updated.nodes[payload.treatmentNodeId];
    expect(newIdea.position.y).toBeGreaterThan(prevMaxBottom);
    expect(newStory.position.y).toBeGreaterThan(prevMaxBottom);
    expect(newTreatment.position.y).toBeGreaterThan(newIdea.position.y);
    expect(newStory.parentId).toBe(newIdea.id);
    expect(newStory.artifacts.angle).toBe('Handheld documentary feel');
  });
});
