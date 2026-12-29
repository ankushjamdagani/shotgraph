import { oneCamera } from '../helpers/cameras.js';
import { describeTreatment } from '../../src/domain/treatmentPrompt.js';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ProjectService, type FilmProject, type VersionNode } from '../../src/services/projectService.js';
import {
  treatmentReferences,
  effectiveTreatment,
  effectiveTreatmentTrace,
  treatmentFieldsSchema,
} from '../../src/domain/treatment.js';
import { captureShotTreatment, markTreatmentChanges } from '../../src/services/directorSequence.js';
import { buildShotBundle } from '../../src/services/shotBundleBuilder.js';
import { resolveAssetStyleStoryNode } from '../../src/routes/assetRoutes.js';
import { refreshFixtureFrames, shotProject } from '../helpers/shotProject.js';
import { resolveCreativePlan } from '../../src/domain/creativePlan.js';
import { refreshActiveStoryStyle, resolveStoryStyle } from '../../src/services/styleRefresh.js';
import { buildStoryboardFramePrompt } from '../../src/services/storyboardFramePrompt.js';
import { buildTreatmentImagePrompt, registerTreatmentRoutes } from '../../src/routes/treatmentRoutes.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';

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
    node_story_01: makeNode('node_story_01', 'story', {
      parentId: 'node_idea_01',
      title: 'Story',
      artifacts: {
        feel: 'Tense & claustrophobic, Grounded, restrained',
        pace: '4-6s, Measured, 1s beats',
      },
    }),
    node_script_01: makeNode('node_script_01', 'script', { parentId: 'node_story_01', title: 'Script' }),
    node_scene_1: makeNode('node_scene_1', 'scene', { parentId: 'node_script_01', sceneId: 'scene_1', title: 'Scene 1' }),
    node_scene_2: makeNode('node_scene_2', 'scene', {
      parentId: 'node_script_01',
      sceneId: 'scene_2',
      title: 'Scene 2',
      lookShift: { feel: 'Frantic panic', palette: 'black_and_white' },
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
        lookWords: 'Editorial 35mm',
        lookPresetId: 'warm-35mm-film',
        lighting: 'Motivated warm tungsten',
        palette: ['#C2412D'],
        grain: 'moderate',
        avoid: ['no neon bloom'],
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
  it('resolves story tone and scene lookShift even when story has no linked treatment', () => {
    const project = buildHierarchyProject({ withTreatment: false });
    expect(effectiveTreatment(project, project.nodes.node_story_01)).toEqual({
      feel: 'Tense & claustrophobic, Grounded, restrained',
      pace: '4-6s, Measured, 1s beats',
    });
    expect(effectiveTreatment(project, project.nodes.node_scene_1)).toEqual({
      feel: 'Tense & claustrophobic, Grounded, restrained',
      pace: '4-6s, Measured, 1s beats',
    });
    expect(effectiveTreatment(project, project.nodes.node_shot_1a)).toEqual({
      feel: 'Tense & claustrophobic, Grounded, restrained',
      pace: '4-6s, Measured, 1s beats',
    });
    expect(effectiveTreatment(project, project.nodes.node_shot_2a)).toEqual({
      feel: 'Frantic panic',
      pace: '4-6s, Measured, 1s beats',
      palette: 'black_and_white',
    });
  });

  it('resolves story-only treatment for story, script, and unshifted scene/shot', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    const storyTreatment = effectiveTreatment(project, project.nodes.node_story_01);
    expect(storyTreatment.feel).toBe('Tense & claustrophobic, Grounded, restrained');
    expect(storyTreatment.lookWords).toBe('Editorial 35mm');
    expect(storyTreatment.pace).toBe('4-6s, Measured, 1s beats');
    expect(effectiveTreatment(project, project.nodes.node_scene_1)).toEqual(storyTreatment);
    expect(effectiveTreatment(project, project.nodes.node_shot_1a)).toEqual(storyTreatment);
  });

  it('applies scene lookShift to scene and child shots while leaving sibling scene unaffected', () => {
    const project = buildHierarchyProject({ withTreatment: true });

    const scene2 = effectiveTreatment(project, project.nodes.node_scene_2);
    expect(scene2.feel).toBe('Frantic panic');
    expect(scene2.palette).toBe('black_and_white');
    expect(scene2.pace).toBe('4-6s, Measured, 1s beats');

    const shot2a = effectiveTreatment(project, project.nodes.node_shot_2a);
    expect(shot2a).toEqual(scene2);

    const sibling = effectiveTreatment(project, project.nodes.node_shot_1a);
    expect(sibling.feel).toBe('Tense & claustrophobic, Grounded, restrained');
    expect(sibling.palette).toEqual(['#C2412D']);

    const plan2 = resolveCreativePlan({
      shotConcept: 'Flashback alley chase.',
      direction: shot2a,
    });
    expect(plan2.monochrome).toBe(true);
    expect(plan2.treatment.grain).toBe('moderate');
    expect(plan2.lighting.value).toBe('Motivated warm tungsten');
    expect(plan2.treatment.palette).toBe('black_and_white');
    expect(plan2.creativeExclusions).toContain('no neon bloom');
  });

  it('produces effectiveTreatmentTrace with story, story_treatment, and scene_shift layers', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    const trace = effectiveTreatmentTrace(project, project.nodes.node_shot_2a);
    expect(trace.treatment).toEqual(effectiveTreatment(project, project.nodes.node_shot_2a));
    const byField = Object.fromEntries(trace.fields.map((f) => [f.field, f]));
    expect(byField.feel).toMatchObject({
      value: 'Frantic panic',
      via: 'scene_shift',
      nodeId: 'node_scene_2',
      overridden: [{ value: 'Tense & claustrophobic, Grounded, restrained', via: 'story', nodeId: 'node_story_01' }],
    });
    expect(byField.pace).toMatchObject({
      value: '4-6s, Measured, 1s beats',
      via: 'story',
      nodeId: 'node_story_01',
      overridden: [],
    });
    expect(byField.lookWords).toMatchObject({
      value: 'Editorial 35mm',
      via: 'story_treatment',
      nodeId: 'node_treatment_01',
      overridden: [],
    });
  });

  it('formats describeTreatment with the expected labels', () => {
    const summary = describeTreatment({
      lookWords: 'Editorial 35mm',
      feel: 'Tense, Dry',
      pace: '4-6s, Measured, 1s',
      lighting: 'Tungsten',
      avoid: ['no bloom'],
    });
    expect(summary).toBe(
      'Feel: Tense, Dry · Look: Editorial 35mm · Lighting: Tungsten · Pace: 4-6s, Measured, 1s · Avoid: no bloom',
    );
  });

  it('rejects legacy direction fields (notes, pacing) in treatmentFieldsSchema', () => {
    expect(() => treatmentFieldsSchema.parse({ feel: 'Calm', notes: 'legacy' })).toThrow();
    expect(() => treatmentFieldsSchema.parse({ feel: 'Calm', pacing: 'legacy' })).toThrow();
  });
});

describe('story style isolation and keyframe monochrome', () => {
  it('keeps two Stories with different Treatments isolated without bleeding into project styleTokens', () => {
    const project = buildHierarchyProject({ withTreatment: true });
    project.basePresetId = 'editorial_grain';
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic', monochrome: false } };
    project.nodes.node_story_02 = makeNode('node_story_02', 'story', { parentId: 'node_idea_01', title: 'Story 2', artifacts: { feel: 'Playful' } });
    project.nodes.node_treatment_02 = makeNode('node_treatment_02', 'treatment', {
      type: 'treatment',
      treatment: { lookPresetId: 'stylised-3d-animation', lighting: 'Bright Studio Key' },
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
      { id: 'pnl_2', action: 'Flashback run', notes: '', shotType: 'MCU', lens: '35mm', duration: 3 },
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

    project.styleTokens = { imageTreatment: { renderStyle: 'photographic', monochrome: true } };
    const treatmentNode = project.nodes.node_treatment_01;
    const render = () => buildStoryboardFramePrompt({
      project, node: scene2, panel: scene2.shotList![0], style: 'cinematic_frame',
      keyframe: true, supportedAspectRatios: ['16:9'],
    });
    scene2.lookShift = { palette: ['#C8102E'] };
    const colorPrompt = render();
    expect(colorPrompt.prompt).toContain('#C8102E');
    expect(colorPrompt.prompt).not.toContain('black-and-white');

    scene2.lookShift = {};
    treatmentNode.treatment = { lookWords: 'Storybook realism', grain: 'heavy', haze: 'light_beams', palette: ['#C8102E'] };
    const keyframe = render();
    for (const wanted of ['Storybook realism', 'heavy film grain', 'light beams through haze', '#C8102E']) {
      expect(keyframe.prompt).toContain(wanted);
      expect(buildTreatmentImagePrompt(project, treatmentNode, 0)).toContain(wanted);
    }
    expect(keyframe.prompt).not.toContain('full colour');
    treatmentNode.treatment = { palette: 'black_and_white' };
    expect(render().prompt).toContain('black-and-white');
    treatmentNode.treatment = { lookWords: 'Monochrome photography' };
    expect(render().prompt).toContain('black-and-white');
    treatmentNode.treatment = {};
    expect(render().prompt).not.toMatch(/full colour|black-and-white/);
    for (let i = 0; i < 6; i++) {
      expect(buildTreatmentImagePrompt(project, treatmentNode, i)).not.toMatch(/grain|haze|palette|key light|black-and-white/i);
    }
  });
});

describe('treatment staleness and initProject production paths', () => {
  it('maps wizard pacing to pace and keeps project presets out of Treatment on emptyDAG: false projects', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-init-'));
    try {
      const wizardProject = await ProjectService.initProject(tmpDir, 'Wizard Test', {
        initGit: false,
        basePresetId: 'naturalist_doc',
        genesisConfig: {
          mood: 'Tense',
          pacing: 'Kinetic & rapid-cut',
          paletteAccent: '#C8102E',
          lighting: 'Golden hour',
          negativeGuards: ['neon'],
          branches: [{ id: 1, title: 'Branch 1', aesthetic: 'Handheld 16mm' }],
        },
      });
      expect(wizardProject.nodes.node_story_01?.artifacts).toMatchObject({
        feel: 'Tense',
        pace: 'Kinetic & rapid-cut',
      });
      expect(wizardProject.nodes.node_treatment_01?.treatment).toMatchObject({
        palette: ['#C8102E'],
        lighting: 'Golden hour',
        avoid: ['neon'],
        lookWords: 'Handheld 16mm',
      });
      expect(wizardProject.nodes.node_treatment_01.treatment).not.toHaveProperty('basePresetId');

      const tmpDir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-default-'));
      try {
        const defaultProject = await ProjectService.initProject(tmpDir2, 'Default Test', {
          initGit: false,
          basePresetId: 'naturalist_doc',
          emptyDAG: false,
        });
        expect(defaultProject.nodes.node_treatment_01?.treatment).toEqual({});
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
      project.nodes.node_script_01.artifacts.scenes = bindScreenplayAssets(project, project.nodes.node_script_01, [
        { id: 'sc_1', slugline: 'INT. ROOM - DAY', objective: '', elements: [{ id: 'a1', kind: 'action', description: 'Room.' }] },
      ]).scenes;
      project.scenes = [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 10, scriptId: 'node_script_01' }];
      project.nodes.node_scene_1 = makeNode('node_scene_1', 'scene', {
        parentId: 'node_script_01',
        sceneId: 'scene_1',
        artifacts: { scriptSceneId: 'sc_1' },
        shotList: [{ id: 'plan_1', label: 'Shot 1', action: '', notes: '', duration: 4 }],
      });
      project.nodes.node_previs_1 = makeNode('node_previs_1', 'previs', { parentId: 'node_scene_1', sceneId: 'scene_1' });
      project.nodes.node_shot_1 = makeNode('node_shot_1', 'shot', {
        parentId: 'node_previs_1',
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
        treatment: { lookWords: 'Melancholic 16mm' },
      });
      await ProjectService.saveProject(project);

      const resetTake = () => {
        project.nodes.node_take_1.isStale = false;
        project.nodes.node_take_1.staleReason = undefined;
      };

      // 1. Treatment PATCH (updateNode)
      await ProjectService.updateNode(project, 'node_treatment_01', {
        treatment: { ...project.nodes.node_treatment_01.treatment, lookWords: 'Dreamlike 35mm' },
      });
      expect(project.nodes.node_take_1.isStale).toBe(true);
      resetTake();

      // 1b. Story tone PATCH (updateNode) marks script and generated takes stale
      await ProjectService.updateNode(project, 'node_story_01', {
        artifacts: { ...project.nodes.node_story_01.artifacts, feel: 'Dreamlike' },
      });
      expect(project.nodes.node_script_01.isStale).toBe(true);
      expect(project.nodes.node_take_1.isStale).toBe(true);
      project.nodes.node_script_01.isStale = false;
      project.nodes.node_script_01.staleReason = undefined;
      resetTake();

      // 2. Scene lookShift PATCH (updateNode)
      await ProjectService.updateNode(project, 'node_scene_1', {
        lookShift: { palette: 'black_and_white' },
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

describe('treatmentReferences and generation wiring', () => {
  function makeStyleFrameProject() {
    const images: import('../../src/domain/treatment.js').TreatmentImage[] = [
      { id: 'sf_1', path: 'assets/treatment/t1/style-frame_1.png', prompt: 'p1', createdAt: '2026-12-01T00:00:00Z', source: 'generated' },
      { id: 'sf_unapproved', path: 'assets/treatment/t1/style-frame_u.png', prompt: 'pu', createdAt: '2026-12-01T00:01:00Z', source: 'generated' },
      { id: 'sf_2', path: 'assets/treatment/t1/style-frame_2.png', prompt: 'p2', createdAt: '2026-12-01T00:02:00Z', source: 'generated' },
      { id: 'sf_3', path: 'assets/treatment/t1/style-frame_3.png', prompt: 'p3', createdAt: '2026-12-01T00:03:00Z', source: 'generated' },
    ];
    const project: FilmProject = {
      id: 'proj_sf_wire',
      name: 'Style Wiring',
      projectRoot: '/tmp/proj_sf_wire',
      revision: 1,
      aspectRatio: '16:9',
      fps: 24,
      styleMarkdown: '',
      styleTokens: {},
      scenes: [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 12, scriptId: 'node_script_1' }],
      edges: {
        edge_t: {
          id: 'edge_t',
          sourceNodeId: 'node_treatment_1',
          sourcePortId: 'out_treatment',
          targetNodeId: 'node_story_1',
          targetPortId: 'in_treatment',
          type: 'treatment',
        },
      },
      timelines: {},
      assets: {
        char_1: {
          id: 'char_1',
          schemaVersion: 1,
          modelEngine: 'external',
          name: 'Ada',
          category: 'character',
          coreDescription: 'Courier',
          negativeGuards: '',
          variants: [{ id: 'var_1', createdAt: '2026-12-01T00:00:00Z', label: 'Default', angle: 'portrait', promptDelta: '', generation: { providerId: 'comfyui' }, media: { mediaUrl: 'assets/library/char_1/var_1.png', source: 'imported', contentHash: 'h1', createdAt: '2026-12-01T00:00:00Z' } }],
          defaultVariantId: 'var_1',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        char_2: {
          id: 'char_2',
          schemaVersion: 1,
          modelEngine: 'external',
          name: 'Bo',
          category: 'character',
          coreDescription: 'Pilot',
          negativeGuards: '',
          variants: [{ id: 'var_2', createdAt: '2026-12-01T00:00:00Z', label: 'Default', angle: 'portrait', promptDelta: '', generation: { providerId: 'comfyui' }, media: { mediaUrl: 'assets/library/char_2/var_2.png', source: 'imported', contentHash: 'h2', createdAt: '2026-12-01T00:00:00Z' } }],
          defaultVariantId: 'var_2',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        char_3: {
          id: 'char_3',
          schemaVersion: 1,
          modelEngine: 'external',
          name: 'Cy',
          category: 'character',
          coreDescription: 'Mechanic',
          negativeGuards: '',
          variants: [{ id: 'var_3', createdAt: '2026-12-01T00:00:00Z', label: 'Default', angle: 'portrait', promptDelta: '', generation: { providerId: 'comfyui' }, media: { mediaUrl: 'assets/library/char_3/var_3.png', source: 'imported', contentHash: 'h3', createdAt: '2026-12-01T00:00:00Z' } }],
          defaultVariantId: 'var_3',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      },
      nodes: {
        node_idea_1: makeNode('node_idea_1', 'ideation'),
        node_treatment_1: makeNode('node_treatment_1', 'treatment', {
          type: 'treatment',
          treatment: { lookWords: 'Warm 35mm' },
          images,
        }),
        node_story_1: makeNode('node_story_1', 'story', { parentId: 'node_idea_1', artifacts: { feel: 'Tense' } }),
        node_script_1: makeNode('node_script_1', 'script', { parentId: 'node_story_1' }),
        node_scene_1: makeNode('node_scene_1', 'scene', {
          parentId: 'node_script_1',
          sceneId: 'scene_1',
          assetBindings: [
            { assetId: 'char_1', variantId: 'var_1' },
            { assetId: 'char_2', variantId: 'var_2' },
            { assetId: 'char_3', variantId: 'var_3' },
          ],
          shotList: [
            {
              id: 'pnl-1',
              action: 'Ada enters the hangar',
              notes: '',
              duration: 4,
              subjectAssetIds: ['char_1', 'char_2', 'char_3'],
              frame: { id: 'sk_1', mediaUrl: 'assets/sketches/sk_1.png', createdAt: '2026-12-01T00:00:00Z', source: 'generated', style: 'storyboard_sketch' },
            },
            {
              id: 'pnl-2',
              action: 'Bo looks up',
              notes: '',
              duration: 4,
              subjectAssetIds: ['char_1', 'char_2', 'char_3'],
            },
          ],
        }),
        node_previs_1: makeNode('node_previs_1', 'previs', {
          parentId: 'node_scene_1',
          sceneId: 'scene_1',
          previsShots: { 'pnl-1': oneCamera({ approvedRehearsal: {
            id: 'reh_1',
            aspectRatio: '16:9',
            fps: 24,
            detailLevel: 'look',
            durationSec: 4,
            camera: { lensFocalLength: '35mm', aperture: 'f/2.8', cameraMovement: 'static' },
            frames: { startUrl: 'assets/previs/reh_1_start.png', endUrl: 'assets/previs/reh_1_start.png', capturedAt: '2026-12-01T00:00:00Z' },
          } }) },
        }),
        node_shot_1: makeNode('node_shot_1', 'shot', {
          parentId: 'node_previs_1',
          sceneId: 'scene_1',
          artifacts: { metadata: { planId: 'pnl-1' } },
          sourceRehearsal: {
            id: 'reh_1',
            aspectRatio: '16:9',
            fps: 24,
            detailLevel: 'look',
            durationSec: 4,
            camera: { lensFocalLength: '35mm', aperture: 'f/2.8', cameraMovement: 'static' },
            frames: { startUrl: 'assets/previs/reh_1_start.png', endUrl: 'assets/previs/reh_1_start.png', capturedAt: '2026-12-01T00:00:00Z' },
          },
          keyframes: {
            takes: [{ id: 'kf_1', mediaUrl: 'assets/keyframes/kf_1.png', createdAt: '2026-12-01T00:00:00Z', source: 'generated', kind: 'keyframe', which: 'start' }],
            selection: { startFrameId: 'kf_1' },
            approval: { startFrameId: 'kf_1', approvedAt: '2026-12-01T00:00:00Z' },
          },
        }),
        node_shot_2: makeNode('node_shot_2', 'shot', { parentId: 'node_previs_1', sceneId: 'scene_1' }),
        node_take_1: makeNode('node_take_1', 'footage', {
          parentId: 'node_shot_1',
          shotId: 'node_shot_1',
          artifacts: { metadata: { comfyPromptId: 'prompt_1' } },
        }),
      },
    };
    return project;
  }

  it('keeps references for pace but drops them for grain', () => {
    const project = makeStyleFrameProject();
    project.nodes.node_scene_1.lookShift = { pace: 'Slow' };
    expect(treatmentReferences(project, project.nodes.node_shot_1).images.map((f) => f.id)).toEqual(['sf_1', 'sf_unapproved', 'sf_2', 'sf_3']);
    project.nodes.node_scene_1.lookShift = { grain: 'heavy' };
    expect(treatmentReferences(project, project.nodes.node_shot_1).images).toEqual([]);
  });

  it('resolves reference images, skips on visual scene lookShift, and keeps on non-visual lookShift', () => {
    const project = makeStyleFrameProject();
    expect(treatmentReferences(project, project.nodes.node_shot_1).images.map((f) => f.id)).toEqual(['sf_1', 'sf_unapproved', 'sf_2', 'sf_3']);

    // Non-visual shift (feel/pace/avoid) still receives style frames.
    project.nodes.node_scene_1.lookShift = { feel: 'Frantic', pace: '2s', avoid: ['lens flare'] };
    expect(treatmentReferences(project, project.nodes.node_shot_1).images.map((f) => f.id)).toEqual(['sf_1', 'sf_unapproved', 'sf_2', 'sf_3']);

    // Visual shift skips style frames with reason.
    project.nodes.node_scene_1.lookShift = { palette: 'black_and_white' };
    expect(treatmentReferences(project, project.nodes.node_shot_1)).toEqual({
      images: [],
      skippedReason: 'scene-look-shift',
      treatmentNodeId: 'node_treatment_1',
    });

    // No linked Treatment returns empty frames without skippedReason.
    project.edges = {};
    expect(treatmentReferences(project, project.nodes.node_shot_1)).toEqual({ images: [] });
  });

  it('wires style frame into keyframe prompts (with and without composition) and never into sketches', () => {
    const project = makeStyleFrameProject();
    const scene = project.nodes.node_scene_1;
    const panel2 = scene.shotList![1];

    // Keyframe WITH composition: composition + up to 2 cast, then references while there is room.
    const withComp = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
      composition: { path: 'assets/previs/reh_1_start.png', rehearsalId: 'reh_1', previsNodeId: 'node_previs_1', which: 'start' },
    });
    expect(withComp.referenceImagePaths).toEqual([
      'assets/previs/reh_1_start.png',
      'assets/library/char_1/var_1.png',
      'assets/library/char_2/var_2.png',
      'assets/treatment/t1/style-frame_1.png',
    ]);
    expect(withComp.referenceTrace.some((t) => t.kind === 'style' && t.used)).toBe(true);
    expect(withComp.prompt).toContain('Style reference images set the look (colour, contrast, grain, light). Match their rendering, not their content or composition.');

    // Keyframe WITHOUT composition: up to 2 cast, references, and one slot kept for the nearest earlier frame.
    const withoutComp = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    });
    expect(withoutComp.referenceImagePaths).toEqual([
      'assets/library/char_1/var_1.png',
      'assets/library/char_2/var_2.png',
      'assets/treatment/t1/style-frame_1.png',
      'assets/keyframes/kf_1.png',
    ]);

    // With one person in frame, the freed slot goes to the next reference and the earlier frame keeps its own.
    const onePerson = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: { ...panel2, subjectAssetIds: ['char_1'] },
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    });
    expect(onePerson.referenceImagePaths).toEqual([
      'assets/library/char_1/var_1.png',
      'assets/treatment/t1/style-frame_1.png',
      'assets/treatment/t1/style-frame_u.png',
      'assets/keyframes/kf_1.png',
    ]);

    // Sketch (keyframe: false) never receives style frames.
    const sketch = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'storyboard_sketch',
      supportedAspectRatios: ['16:9'],
    });
    expect(sketch.referenceImagePaths).not.toContain('assets/treatment/t1/style-frame_1.png');
    expect(sketch.prompt).not.toContain('Style reference images set the look');

    // Visual scene look shift skips style frame and records reason.
    project.nodes.node_scene_1.lookShift = { lighting: 'Harsh sodium' };
    const shifted = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    });
    expect(shifted.styleFramesSkippedReason).toBe('scene-look-shift');
    expect(shifted.referenceImagePaths).not.toContain('assets/treatment/t1/style-frame_1.png');
  });

  it('adds the first 4 reference images to the video bundle with provenance and marks takes stale only when those change', () => {
    const project = shotProject();
    project.scenes = [{ id: 'scene_a', name: 'Scene A', order: 1, targetDurationSec: 12, scriptId: 'script_1' }];
    project.nodes.story_1 = makeNode('story_1', 'story', { artifacts: { feel: 'Tense' } });
    project.nodes.script_1 = makeNode('script_1', 'script', { parentId: 'story_1' });
    project.nodes.board_1.parentId = 'script_1';
    project.nodes.treatment_1 = makeNode('treatment_1', 'treatment', {
      type: 'treatment',
      treatment: { lookWords: 'Warm 35mm' },
      images: [
        { id: 'sf_1', path: 'assets/treatment/t1/style-frame_1.png', prompt: 'p1', createdAt: '2026-12-01T00:00:00Z', source: 'generated' },
        { id: 'sf_unapproved', path: 'assets/treatment/t1/style-frame_u.png', prompt: 'pu', createdAt: '2026-12-01T00:01:00Z', source: 'generated' },
        { id: 'sf_2', path: 'assets/treatment/t1/style-frame_2.png', prompt: 'p2', createdAt: '2026-12-01T00:02:00Z', source: 'generated' },
        { id: 'sf_3', path: 'assets/treatment/t1/style-frame_3.png', prompt: 'p3', createdAt: '2026-12-01T00:03:00Z', source: 'generated' },
      ],
    });
    project.edges = {
      edge_t: {
        id: 'edge_t',
        sourceNodeId: 'treatment_1',
        sourcePortId: 'out_treatment',
        targetNodeId: 'story_1',
        targetPortId: 'in_treatment',
        type: 'treatment',
      },
    };
    project.nodes.take_1 = makeNode('take_1', 'footage', {
      parentId: 'shot_1',
      shotId: 'shot_1',
      artifacts: { metadata: { comfyPromptId: 'prompt_1' } },
    });
    refreshFixtureFrames(project);

    const built = buildShotBundle(project, 'shot_1');
    expect(built.blockers).toEqual([]);
    expect(built.bundle).toBeDefined();
    const styleRefs = built.bundle!.images.references.filter((r) => r.source === 'treatmentImage');
    expect(styleRefs).toEqual([
      { source: 'treatmentImage', treatmentNodeId: 'treatment_1', imageId: 'sf_1', name: 'Look image 1', url: 'assets/treatment/t1/style-frame_1.png', role: 'style' },
      { source: 'treatmentImage', treatmentNodeId: 'treatment_1', imageId: 'sf_unapproved', name: 'Look image 2', url: 'assets/treatment/t1/style-frame_u.png', role: 'style' },
      { source: 'treatmentImage', treatmentNodeId: 'treatment_1', imageId: 'sf_2', name: 'Look image 3', url: 'assets/treatment/t1/style-frame_2.png', role: 'style' },
      { source: 'treatmentImage', treatmentNodeId: 'treatment_1', imageId: 'sf_3', name: 'Look image 4', url: 'assets/treatment/t1/style-frame_3.png', role: 'style' },
    ]);
    const firstStyleIndex = built.bundle!.images.references.findIndex((r) => r.source === 'treatmentImage');
    expect(built.bundle!.provenance[`images.references[${firstStyleIndex}]`]).toEqual({
      nodeId: 'treatment_1',
      stage: 'treatment',
      path: 'images[sf_1]',
    });

    // A fifth image is never sent, so it does NOT mark takes stale.
    const beforeMood = captureShotTreatment(project);
    project.nodes.treatment_1.images!.push({ id: 'mb_1', path: 'assets/treatment/t1/mb_1.png', source: 'uploaded', createdAt: '2026-12-01T00:00:00Z' });
    markTreatmentChanges(project, beforeMood);
    expect(project.nodes.take_1.isStale).toBeUndefined();

    // Moving it to the front does.
    const beforeUnapprove = captureShotTreatment(project);
    project.nodes.treatment_1.images!.unshift(project.nodes.treatment_1.images!.pop()!);
    markTreatmentChanges(project, beforeUnapprove);
    expect(project.nodes.take_1.isStale).toBe(true);
  });

  it('keeps the list order, omits style prompt/trace when capped, and marks stale on variant relink or a changed second reference', () => {
    const project = makeStyleFrameProject();
    project.nodes.node_treatment_1.images = [
      { id: 'sf_1', path: 'assets/treatment/node_treatment_1/style-frame_1.png', prompt: 'p1', createdAt: '2026-12-01T00:00:00Z', source: 'generated' },
      { id: 'sf_2', path: 'assets/treatment/node_treatment_1/style-frame_2.png', prompt: 'p2', createdAt: '2026-12-01T00:01:00Z', source: 'generated' },
      { id: 'sf_3', path: 'assets/treatment/node_treatment_1/style-frame_3.png', prompt: 'p3', createdAt: '2026-12-01T00:02:00Z', source: 'generated' },
    ];
    expect(treatmentReferences(project, project.nodes.node_shot_1).images.map((f) => f.id)).toEqual(['sf_1', 'sf_2', 'sf_3']);

    const scene = project.nodes.node_scene_1;
    const panel2 = scene.shotList![1];

    // Text-only provider (imageToImage: false): style frame dropped, no style sentence, trace used: false with reason.
    const textOnly = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
      referenceCapabilities: { imageToImage: false, multiReference: false },
    });
    expect(textOnly.referenceImagePaths).toEqual([]);
    expect(textOnly.prompt).not.toContain('Style reference images set the look');
    expect(textOnly.referenceTrace.find((t) => t.kind === 'style')).toMatchObject({
      used: false,
      reason: expect.stringMatching(/does not accept reference/),
    });

    // 1-reference provider (multiReference: false) with cast present: style frame dropped, no style sentence, trace used: false.
    const singleRef = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
      referenceCapabilities: { imageToImage: true, multiReference: false },
    });
    expect(singleRef.referenceImagePaths).toHaveLength(1);
    expect(singleRef.prompt).not.toContain('Style reference images set the look');
    expect(singleRef.referenceTrace.find((t) => t.kind === 'style')).toMatchObject({
      used: false,
      reason: expect.stringMatching(/1 reference/),
    });

    // Changing the second reference changes keyframe promptHash (marking keyframes stale).
    const before2ndHash = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    }).promptHash;
    project.nodes.node_treatment_1.images!.splice(1, 1);
    const after2ndHash = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    }).promptHash;
    expect(after2ndHash).not.toBe(before2ndHash);

    // Relinking to a Treatment variant with identical fields marks takes & keyframes stale.
    project.nodes.node_treatment_2 = makeNode('node_treatment_2', 'treatment', {
      type: 'treatment',
      treatment: { ...project.nodes.node_treatment_1.treatment },
    });
    const beforeRelink = captureShotTreatment(project);
    project.edges!.edge_t.sourceNodeId = 'node_treatment_2';
    markTreatmentChanges(project, beforeRelink);
    expect(project.nodes.node_take_1.isStale).toBe(true);
    const afterRelinkHash = buildStoryboardFramePrompt({
      project,
      node: scene,
      panel: panel2,
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
      keyframe: true,
    }).promptHash;
    expect(afterRelinkHash).not.toBe(after2ndHash);
  });

  it('resolves asset using Story from shot binding under Story B instead of Story A', () => {
    const project = makeStyleFrameProject();
    project.assets!.prop_1 = {
      id: 'prop_1',
      schemaVersion: 1,
      modelEngine: 'external',
      name: 'Brass Key',
      category: 'prop',
      coreDescription: 'Old brass key',
      negativeGuards: '',
      variants: [{ id: 'vp_1', createdAt: '2026-12-01T00:00:00Z', label: 'Default', angle: 'portrait', promptDelta: '', generation: { providerId: 'comfyui' } }],
      defaultVariantId: 'vp_1',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    project.nodes.node_story_b = makeNode('node_story_b', 'story', { parentId: 'node_idea_1' });
    project.nodes.node_script_b = makeNode('node_script_b', 'script', { parentId: 'node_story_b' });
    project.nodes.node_scene_b = makeNode('node_scene_b', 'scene', { parentId: 'node_script_b', sceneId: 'scene_b' });
    project.nodes.node_shot_b = makeNode('node_shot_b', 'shot', {
      parentId: 'node_scene_b',
      sceneId: 'scene_b',
      assetBindings: [{ assetId: 'prop_1', variantId: 'vp_1' }],
    });

    const resolvedStory = resolveAssetStyleStoryNode(project, 'prop_1');
    expect(resolvedStory?.id).toBe('node_story_b');
  });
});
