import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ProjectService, type FilmProject, type VersionNode } from '../../src/services/projectService.js';
import {
  describeTreatment,
  effectiveTreatment,
  effectiveTreatmentTrace,
  treatmentFieldsSchema,
} from '../../src/domain/treatment.js';
import { resolveCreativePlan } from '../../src/domain/creativePlan.js';
import { refreshActiveStoryStyle, resolveStoryStyle } from '../../src/services/styleRefresh.js';
import { buildStoryboardFramePrompt } from '../../src/services/storyboardFramePrompt.js';
import { registerTreatmentRoutes } from '../../src/routes/treatmentRoutes.js';

function makeNode(id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode {
  return {
    id,
    stage,
    parentId: null,
    title: id,
    versionLabel: 'v1.0',
    modelEngine: 'external',
    prompt: '',
    artifacts: {},
    metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'ready' },
    ...fields,
  };
}

function buildHierarchyProject(options: { withTreatment?: boolean } = {}): FilmProject {
  const { withTreatment = true } = options;
  const nodes: Record<string, VersionNode> = {
    node_idea_01: makeNode('node_idea_01', 'ideation', { title: 'Idea' }),
    node_story_01: makeNode('node_story_01', 'story', { parentId: 'node_idea_01', title: 'Story' }),
    node_script_01: makeNode('node_script_01', 'script', { parentId: 'node_story_01', title: 'Script' }),
    node_scene_1: makeNode('node_scene_1', 'scene', { parentId: 'node_script_01', sceneId: 'scene_1', title: 'Scene 1' }),
    node_scene_2: makeNode('node_scene_2', 'scene', {
      parentId: 'node_script_01',
      sceneId: 'scene_2',
      title: 'Scene 2',
      lookShift: { mood: 'Frantic panic', monochrome: true },
    }),
    node_shot_1a: makeNode('node_shot_1a', 'shot', { parentId: 'node_scene_1', sceneId: 'scene_1', title: 'Shot 1A' }),
    node_shot_2a: makeNode('node_shot_2a', 'shot', { parentId: 'node_scene_2', sceneId: 'scene_2', title: 'Shot 2A' }),
  };
  const edges: FilmProject['edges'] = {};
  if (withTreatment) {
    nodes.node_treatment_01 = makeNode('node_treatment_01', 'treatment', {
      type: 'treatment',
      title: 'Treatment',
      treatment: {
        mood: 'Tense & claustrophobic',
        tone: 'Grounded, restrained',
        shotLength: '4-6s',
        cutRhythm: 'Measured',
        holds: '1s beats',
        look: 'Editorial 35mm',
        basePresetId: 'editorial_grain',
        lighting: 'Motivated warm tungsten',
        paletteAccent: '#C2412D',
        grainIntensity: 25,
        negativeGuards: ['no neon bloom'],
      },
    });
    edges.edge_tr_1 = {
      id: 'edge_tr_1',
      sourceNodeId: 'node_treatment_01',
      sourcePortId: 'out_treatment',
      targetNodeId: 'node_story_01',
      targetPortId: 'in_treatment',
      type: 'treatment',
    };
  }
  return {
    id: 'proj_test',
    name: 'Treatment Test',
    projectRoot: '/tmp/proj_test',
    targetDurationSec: 30,
    aspectRatio: '16:9',
    fps: 24,
    styleMarkdown: '',
    styleTokens: {},
    scenes: [
      { id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 15, scriptId: 'node_script_01' },
      { id: 'scene_2', name: 'Scene 2', order: 2, targetDurationSec: 15, scriptId: 'node_script_01' },
    ],
    edges,
    timelines: {},
    nodes,
  };
}

describe('effectiveTreatment and trace', () => {
  it('returns empty when story has no linked treatment, even if scene has lookShift', () => {
    const project = buildHierarchyProject({ withTreatment: false });
    expect(effectiveTreatment(project, project.nodes.node_story_01)).toEqual({});
    expect(effectiveTreatment(project, project.nodes.node_scene_1)).toEqual({});
    expect(effectiveTreatment(project, project.nodes.node_scene_2)).toEqual({});
    expect(effectiveTreatment(project, project.nodes.node_shot_1a)).toEqual({});
    expect(effectiveTreatment(project, project.nodes.node_shot_2a)).toEqual({});
  });

  it('resolves story-only treatment for story, script, and unshifted scene/shot', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    const storyTreatment = effectiveTreatment(project, project.nodes.node_story_01);
    expect(storyTreatment.mood).toBe('Tense & claustrophobic');
    expect(storyTreatment.look).toBe('Editorial 35mm');
    expect(storyTreatment.shotLength).toBe('4-6s');
    expect(effectiveTreatment(project, project.nodes.node_scene_1)).toEqual(storyTreatment);
    expect(effectiveTreatment(project, project.nodes.node_shot_1a)).toEqual(storyTreatment);
  });

  it('applies scene lookShift to scene and child shots while leaving sibling scene unaffected', () => {
    const project = buildHierarchyProject({ withTreatment: true });

    const scene2 = effectiveTreatment(project, project.nodes.node_scene_2);
    expect(scene2.mood).toBe('Frantic panic');
    expect(scene2.monochrome).toBe(true);
    expect(scene2.tone).toBe('Grounded, restrained');

    const shot2a = effectiveTreatment(project, project.nodes.node_shot_2a);
    expect(shot2a).toEqual(scene2);

    const sibling = effectiveTreatment(project, project.nodes.node_shot_1a);
    expect(sibling.mood).toBe('Tense & claustrophobic');
    expect(sibling.monochrome).toBeUndefined();

    const plan2 = resolveCreativePlan({
      shotConcept: 'Flashback alley chase.',
      direction: shot2a,
    });
    expect(plan2.monochrome).toBe(true);
    expect(plan2.grainIntensity.value).toBe(25);
    expect(plan2.lighting.value).toBe('Motivated warm tungsten');
    expect(plan2.palette.accent).toBe('#C2412D');
    expect(plan2.creativeExclusions).toContain('no neon bloom');
  });

  it('produces effectiveTreatmentTrace with story_treatment and scene_shift layers', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    const trace = effectiveTreatmentTrace(project, project.nodes.node_shot_2a);
    expect(trace.treatment).toEqual(effectiveTreatment(project, project.nodes.node_shot_2a));
    const byField = Object.fromEntries(trace.fields.map((f) => [f.field, f]));
    expect(byField.mood).toMatchObject({
      value: 'Frantic panic',
      via: 'scene_shift',
      nodeId: 'node_scene_2',
      overridden: [{ value: 'Tense & claustrophobic', via: 'story_treatment', nodeId: 'node_treatment_01' }],
    });
    expect(byField.tone).toMatchObject({
      value: 'Grounded, restrained',
      via: 'story_treatment',
      nodeId: 'node_treatment_01',
      overridden: [],
    });
  });

  it('formats describeTreatment with the expected labels', () => {
    const summary = describeTreatment({
      look: 'Editorial 35mm',
      mood: 'Tense',
      tone: 'Dry',
      shotLength: '4-6s',
      cutRhythm: 'Measured',
      holds: '1s',
      lighting: 'Tungsten',
      negativeGuards: ['no bloom'],
    });
    expect(summary).toBe(
      'Look: Editorial 35mm · Mood: Tense · Tone: Dry · Shot length: 4-6s · Cut rhythm: Measured · Holds: 1s · Lighting: Tungsten · Avoid: no bloom',
    );
  });

  it('rejects legacy direction fields (notes, pacing) in treatmentFieldsSchema', () => {
    expect(() => treatmentFieldsSchema.parse({ mood: 'Calm', notes: 'legacy' })).toThrow();
    expect(() => treatmentFieldsSchema.parse({ mood: 'Calm', pacing: 'legacy' })).toThrow();
  });
});

describe('story style isolation and keyframe monochrome', () => {
  it('keeps two Stories with different Treatments isolated without bleeding into project styleTokens', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    project.basePresetId = 'editorial_grain';
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic', monochrome: false } };
    project.nodes.node_story_02 = makeNode('node_story_02', 'story', { parentId: 'node_idea_01', title: 'Story 2' });
    project.nodes.node_treatment_02 = makeNode('node_treatment_02', 'treatment', {
      type: 'treatment',
      treatment: { look: 'stylized 3d animation', mood: 'Playful', lighting: 'Bright Studio Key' },
    });
    project.edges!.edge_tr_2 = {
      id: 'edge_tr_2',
      sourceNodeId: 'node_treatment_02',
      sourcePortId: 'out_treatment',
      targetNodeId: 'node_story_02',
      targetPortId: 'in_treatment',
      type: 'treatment',
    };

    project.activeStoryId = 'node_story_01';
    refreshActiveStoryStyle(project);
    expect(project.styleTokens).toEqual({ imageTreatment: { renderStyle: 'photographic', monochrome: false } });

    const style1 = resolveStoryStyle(project, project.nodes.node_story_01);
    const style2 = resolveStoryStyle(project, project.nodes.node_story_02);
    expect(style1.renderStyle).toBe('photographic');
    expect(style1.lightingMood).toBe('Motivated warm tungsten');
    expect(style2.renderStyle).toBe('stylized_3d');
    expect(style2.lightingMood).toBe('Bright Studio Key');
  });

  it('uses effective Treatment monochrome (including Scene lookShift) in keyframe prompts', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic', monochrome: false } };
    const scene2 = project.nodes.node_scene_2;
    scene2.shotList = [
      { id: 'pnl_2', action: 'Flashback run', notes: '', shotSize: 'MCU', lens: '35mm', duration: 3, linkedShotId: 'node_shot_2a' },
    ];

    const bwPrompt = buildStoryboardFramePrompt({
      project,
      node: scene2,
      panel: scene2.shotList![0],
      style: 'cinematic_frame',
      keyframe: true,
      supportedAspectRatios: ['16:9'],
    });
    expect(bwPrompt.prompt).toContain('black-and-white');
    expect(bwPrompt.prompt).not.toContain('full colour');

    // Explicit monochrome: false overrides project-level monochrome: true
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic', monochrome: true } };
    scene2.lookShift = { monochrome: false };
    const colorPrompt = buildStoryboardFramePrompt({
      project,
      node: scene2,
      panel: scene2.shotList![0],
      style: 'cinematic_frame',
      keyframe: true,
      supportedAspectRatios: ['16:9'],
    });
    expect(colorPrompt.prompt).toContain('full colour');
    expect(colorPrompt.prompt).not.toContain('black-and-white');
  });
});

describe('treatment staleness and initProject production paths', () => {
  it('maps wizard pacing to cutRhythm and seeds basePresetId on emptyDAG: false projects', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-init-'));
    try {
      const wizardProject = await ProjectService.initProject(tmpDir, 'Wizard Test', {
        initGit: false,
        basePresetId: 'naturalist_doc',
        genesisConfig: {
          mood: 'Tense',
          pacing: 'Kinetic & rapid-cut',
          branches: [{ id: 1, title: 'Branch 1', aesthetic: 'Handheld 16mm' }],
        },
      });
      expect(wizardProject.nodes.node_treatment_01?.treatment).toMatchObject({
        mood: 'Tense',
        cutRhythm: 'Kinetic & rapid-cut',
        look: 'Handheld 16mm',
        basePresetId: 'naturalist_doc',
      });

      const tmpDir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-default-'));
      try {
        const defaultProject = await ProjectService.initProject(tmpDir2, 'Default Test', {
          initGit: false,
          basePresetId: 'naturalist_doc',
          emptyDAG: false,
        });
        expect(defaultProject.nodes.node_treatment_01?.treatment?.basePresetId).toBe('naturalist_doc');
      } finally {
        await fs.rm(tmpDir2, { recursive: true, force: true });
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('marks dependent shot takes stale automatically on Treatment PATCH, Scene lookShift PATCH, /treatment-links replace/unlink, and Treatment delete', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-stale-'));
    try {
      let project = await ProjectService.initProject(tmpDir, 'Stale Test', {
        initGit: false,
        basePresetId: 'editorial_grain',
        genesisConfig: {
          mood: 'Tense',
          branches: [{ id: 1, title: 'Story 1', aesthetic: 'Editorial 35mm' }],
        },
      });

      project.nodes.node_script_01 = makeNode('node_script_01', 'script', { parentId: 'node_story_01' });
      project.scenes = [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 10, scriptId: 'node_script_01' }];
      project.nodes.node_scene_1 = makeNode('node_scene_1', 'scene', {
        parentId: 'node_script_01',
        sceneId: 'scene_1',
        shotList: [{ id: 'plan_1', label: 'Shot 1', action: '', notes: '', duration: 4, linkedShotId: 'node_shot_1' }],
      });
      project.nodes.node_shot_1 = makeNode('node_shot_1', 'shot', {
        parentId: 'node_scene_1',
        sceneId: 'scene_1',
        artifacts: { metadata: { planId: 'plan_1' } },
      });
      project.nodes.node_take_1 = makeNode('node_take_1', 'footage', {
        parentId: 'node_shot_1',
        shotId: 'node_shot_1',
        sceneId: 'scene_1',
        artifacts: { metadata: { comfyPromptId: 'prompt_123' } },
      });
      project.nodes.node_treatment_02 = makeNode('node_treatment_02', 'treatment', {
        type: 'treatment',
        treatment: { mood: 'Melancholic' },
      });
      await ProjectService.saveProject(project);

      const resetTake = () => {
        project.nodes.node_take_1.isStale = false;
        project.nodes.node_take_1.staleReason = undefined;
      };

      // 1. Treatment PATCH (updateNode)
      await ProjectService.updateNode(project, 'node_treatment_01', {
        treatment: { ...project.nodes.node_treatment_01.treatment, mood: 'Dreamlike' },
      });
      expect(project.nodes.node_take_1.isStale).toBe(true);
      resetTake();

      // 2. Scene lookShift PATCH (updateNode)
      await ProjectService.updateNode(project, 'node_scene_1', {
        lookShift: { monochrome: true },
      });
      expect(project.nodes.node_take_1.isStale).toBe(true);
      resetTake();

      // 3. /treatment-links replace & unlink via production route handler
      const app = Fastify();
      registerTreatmentRoutes(app, {
        resolveProjectRoot: async () => ({ projectRoot: project.projectRoot, project }),
      });
      await app.ready();

      const replaceRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment-links`,
        payload: { revision: project.revision ?? 0, treatmentId: 'node_treatment_02', storyId: 'node_story_01' },
      });
      expect(replaceRes.statusCode).toBe(200);
      project = replaceRes.json().project;
      expect(project.nodes.node_take_1.isStale).toBe(true);
      resetTake();

      const unlinkRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment-links`,
        payload: { revision: project.revision ?? 0, treatmentId: 'node_treatment_02', storyId: 'node_story_01', remove: true },
      });
      expect(unlinkRes.statusCode).toBe(200);
      project = unlinkRes.json().project;
      expect(project.nodes.node_take_1.isStale).toBe(true);

      // Re-link and test single-node delete of linked Treatment
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment-links`,
        payload: { revision: project.revision ?? 0, treatmentId: 'node_treatment_02', storyId: 'node_story_01' },
      });
      resetTake();
      await ProjectService.deleteVersionNode(project, 'node_treatment_02');
      expect(project.nodes.node_take_1.isStale).toBe(true);
      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
