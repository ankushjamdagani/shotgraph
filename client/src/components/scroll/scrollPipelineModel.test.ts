import { describe, expect, it } from 'vitest';
import { buildProjectAsset } from '../../../../server/src/domain/assets';
import type { FilmProject, VersionNode } from '../../types';
import { buildScrollPipelineModel } from './scrollPipelineModel';

function makeNode(partial: Partial<VersionNode> & Pick<VersionNode, 'id' | 'stage' | 'title'>): VersionNode {
  return {
    type: 'story.concept',
    position: { x: 0, y: 0 },
    prompt: '',
    artifacts: {},
    ...partial,
  } as VersionNode;
}

describe('buildScrollPipelineModel', () => {
  it('resolves the active chain, groups scenes/previs/shots, and ignores orphaned scenes', () => {
    const project = {
      id: 'proj-1',
      name: 'Test Film',
      activeStoryId: 'story-2',
      activeScriptId: 'script-1',
      scenes: [
        { id: 's1', name: 'EXT. ROOFTOP - NIGHT', targetDurationSec: 12 },
        { id: 's2', name: 'INT. HALLWAY - NIGHT', targetDurationSec: 8 },
      ],
      assets: {
        'char-1': buildProjectAsset({
          id: 'char-1',
          name: 'Maya',
          category: 'character',
          coreDescription: 'Courier',
        }),
        'loc-1': buildProjectAsset({
          id: 'loc-1',
          name: 'Rooftop',
          category: 'environment',
          coreDescription: 'Rainy rooftop',
        }),
      },
      nodes: {
        'idea-1': makeNode({
          id: 'idea-1',
          stage: 'ideation',
          title: 'Idea',
          artifacts: { logLine: 'A courier loses the package.' },
        }),
        'treat-1': makeNode({
          id: 'treat-1',
          stage: 'treatment',
          title: 'Neon Noir',
          treatment: { mood: 'tense', look: 'noir' },
        }),
        'story-1': makeNode({
          id: 'story-1',
          stage: 'story',
          parentId: 'idea-1',
          title: 'Draft A',
          variantLabel: 'Draft A',
        }),
        'story-2': makeNode({
          id: 'story-2',
          stage: 'story',
          parentId: 'idea-1',
          title: 'Draft B',
          variantLabel: 'Draft B',
          artifacts: { synopsis: 'Active story synopsis.' },
        }),
        'script-1': makeNode({
          id: 'script-1',
          stage: 'script',
          parentId: 'story-2',
          title: 'Main Script',
          artifacts: {
            scenes: [
              {
                id: 'ss1',
                setting: 'EXT',
                locationId: 'loc-1',
                timeOfDay: 'NIGHT',
                slugline: 'EXT. ROOFTOP - NIGHT',
                objective: 'Deliver the package.',
                elements: [],
              },
            ],
          },
        }),
        'scene-2': makeNode({
          id: 'scene-2',
          stage: 'scene',
          parentId: 'script-1',
          sceneId: 's2',
          title: 'INT. HALLWAY - NIGHT',
        }),
        'scene-1': makeNode({
          id: 'scene-1',
          stage: 'scene',
          parentId: 'script-1',
          sceneId: 's1',
          title: 'EXT. ROOFTOP - NIGHT',
        }),
        'scene-orphan': makeNode({
          id: 'scene-orphan',
          stage: 'scene',
          parentId: 'script-1',
          sceneId: 's-orphan',
          title: 'ORPHAN',
          orphaned: true,
        }),
        'previs-1': makeNode({
          id: 'previs-1',
          stage: 'previs',
          parentId: 'scene-1',
          sceneId: 's1',
          title: 'Rooftop Previs',
        }),
        'shot-1': makeNode({
          id: 'shot-1',
          stage: 'shot',
          parentId: 'previs-1',
          sceneId: 's1',
          title: 'Shot 1',
          plannedDurationSec: 4.5,
          artifacts: { mediaUrl: '/kf.png' },
        }),
      },
      edges: {
        'edge-treat': {
          id: 'edge-treat',
          type: 'treatment',
          sourceNodeId: 'treat-1',
          targetNodeId: 'story-2',
        },
      },
    } as unknown as FilmProject;

    const model = buildScrollPipelineModel(project);

    expect(model.idea?.id).toBe('idea-1');
    expect(model.treatment?.id).toBe('treat-1');
    expect(model.story?.id).toBe('story-2');
    expect(model.stories).toHaveLength(2);
    expect(model.script?.id).toBe('script-1');
    expect(model.scriptScenes).toHaveLength(1);
    expect(model.characters.map((c) => c.asset.name)).toEqual(['Maya']);
    expect(model.locations.map((l) => l.asset.name)).toEqual(['Rooftop']);

    // Scenes are ordered by project.scenes and exclude orphaned scenes
    expect(model.scenes.map((s) => s.sceneNode.id)).toEqual(['scene-1', 'scene-2']);
    expect(model.scenes[0].previsNode?.id).toBe('previs-1');
    expect(model.scenes[0].shots).toHaveLength(1);
    expect(model.scenes[0].shots[0].dots.keyframe).toBe(true);
    expect(model.scenes[0].shots[0].dots.take).toBe(false);
  });
});
