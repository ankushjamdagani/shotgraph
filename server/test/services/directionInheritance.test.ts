import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { effectiveDirection } from '../../src/services/directorSequence.js';
import { resolveCreativePlan } from '../../src/domain/creativePlan.js';

describe('direction inheritance and overrides', () => {
  it('connects mood and visual look to idea and cascades partial overrides through story, scene, and shot', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-dir-'));
    try {
      const project = await ProjectService.initProject(tmpDir, 'Cascade Test', {
        initGit: false,
        projectIntent: { mode: 'narrative_film', genre: 'Sci-fi thriller', language: 'en', constraints: [] },
        basePresetId: 'editorial_grain',
        ideaPrompt: 'A courier discovers the package is a mirror.',
        genesisConfig: {
          mood: 'Tense & claustrophobic',
          tone: 'Grounded, restrained',
          pacing: 'Unhurried',
          lighting: 'Motivated warm tungsten',
          paletteAccent: '#C2412D',
          grainIntensity: 25,
          negativeGuards: ['no neon bloom'],
          branches: [{ id: 1, title: 'Mirror Courier', aesthetic: 'Editorial 35mm' }],
        },
      });

      expect(project.nodes.node_direction_mood?.parentId).toBe('node_idea_01');
      expect(project.nodes.node_direction_look?.parentId).toBe('node_idea_01');

      project.nodes.node_script_01 = {
        id: 'node_script_01',
        parentId: 'node_story_01',
        stage: 'script',
        title: 'Script',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: 'INT. HALLWAY - NIGHT',
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'ready' },
      };

      project.scenes = [
        { id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 10, scriptId: 'node_script_01' },
        { id: 'scene_2', name: 'Scene 2 (Flashback)', order: 2, targetDurationSec: 10, scriptId: 'node_script_01' },
      ];

      project.nodes.node_scene_1 = {
        id: 'node_scene_1',
        parentId: 'node_script_01',
        stage: 'scene',
        sceneId: 'scene_1',
        title: 'Scene 1',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: '',
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'ready' },
      };

      project.nodes.node_scene_2 = {
        id: 'node_scene_2',
        parentId: 'node_script_01',
        stage: 'scene',
        sceneId: 'scene_2',
        title: 'Scene 2',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: '',
        direction: { mood: 'Frantic panic', monochrome: true },
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'ready' },
      };

      project.nodes.node_shot_1a = {
        id: 'node_shot_1a',
        parentId: 'node_scene_1',
        stage: 'shot',
        sceneId: 'scene_1',
        title: 'Shot 1A',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: 'Courier enters hallway.',
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'ready' },
      };

      project.nodes.node_shot_2a = {
        id: 'node_shot_2a',
        parentId: 'node_scene_2',
        stage: 'shot',
        sceneId: 'scene_2',
        title: 'Shot 2A',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: 'Flashback alley chase.',
        artifacts: {},
        metadata: { createdAt: new Date().toISOString(), status: 'ready' },
      };

      const shot1Dir = effectiveDirection(project, project.nodes.node_shot_1a);
      expect(shot1Dir.mood).toBe('Tense & claustrophobic');
      expect(shot1Dir.tone).toBe('Grounded, restrained');
      expect(shot1Dir.look).toBe('Editorial 35mm');
      expect(shot1Dir.lighting).toBe('Motivated warm tungsten');
      expect(shot1Dir.grainIntensity).toBe(25);
      expect(shot1Dir.negativeGuards).toEqual(['no neon bloom']);
      expect(shot1Dir.monochrome).toBeUndefined();

      const shot2Dir = effectiveDirection(project, project.nodes.node_shot_2a);
      expect(shot2Dir.mood).toBe('Frantic panic');
      expect(shot2Dir.tone).toBe('Grounded, restrained');
      expect(shot2Dir.monochrome).toBe(true);
      expect(shot2Dir.negativeGuards).toEqual(['no neon bloom']);

      const plan2 = resolveCreativePlan({
        shotConcept: 'Flashback alley chase.',
        direction: shot2Dir,
        styleTokens: project.styleTokens,
        styleGuideMd: project.styleMarkdown,
      });
      expect(plan2.monochrome).toBe(true);
      expect(plan2.grainIntensity.value).toBe(25);
      expect(plan2.lighting.value).toBe('Motivated warm tungsten');
      expect(plan2.palette.accent).toBe('#C2412D');
      expect(plan2.creativeExclusions).toContain('no neon bloom');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
