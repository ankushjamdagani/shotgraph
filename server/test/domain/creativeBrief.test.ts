import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import {
  briefContext, creativeBriefSchema, effectiveBrief, targetRuntimeSec, type CreativeBrief,
} from '../../src/domain/creativeBrief.js';

function film(idea: CreativeBrief, story: CreativeBrief = {}) {
  const node = (id: string, stage: string, parentId: string | null, extra = {}) =>
    ({ id, stage, parentId, artifacts: {}, ...extra });
  return {
    activeStoryId: 'story',
    scenes: [{ id: 's1', scriptId: 'script' }],
    edges: {},
    nodes: {
      idea: node('idea', 'ideation', null, { creativeBrief: idea }),
      story: node('story', 'story', 'idea', { creativeBrief: story }),
      script: node('script', 'script', 'story'),
      scene: node('scene', 'scene', null, { sceneId: 's1' }),
    },
  } as unknown as FilmProject;
}

describe('effective brief', () => {
  it('follows the Idea until the Story changes a field, and again after a reset', () => {
    const project = film({ genre: 'Mystery', durationSec: 30 }, { durationSec: 60 });
    expect(effectiveBrief(project, project.nodes.story)).toEqual({ genre: 'Mystery', durationSec: 60 });
    project.nodes.idea.creativeBrief = { genre: 'Comedy', durationSec: 45 };
    expect(effectiveBrief(project, project.nodes.story)).toEqual({ genre: 'Comedy', durationSec: 60 });
    project.nodes.story.creativeBrief = {};
    expect(effectiveBrief(project, project.nodes.story).durationSec).toBe(45);
  });

  it('gives Script and Scene the brief of their Story, and the Idea its own', () => {
    const project = film({ genre: 'Mystery' }, { genre: 'Comedy' });
    expect(effectiveBrief(project, project.nodes.script).genre).toBe('Comedy');
    expect(effectiveBrief(project, project.nodes.scene).genre).toBe('Comedy');
    expect(effectiveBrief(project, project.nodes.idea).genre).toBe('Mystery');
  });

  it('uses the active Story when no node is given', () => {
    expect(effectiveBrief(film({ genre: 'Mystery' }, { genre: 'Comedy' })).genre).toBe('Comedy');
  });

  it('ignores an undefined Story value', () => {
    const project = film({ genre: 'Mystery' }, { genre: undefined });
    expect(effectiveBrief(project, project.nodes.story).genre).toBe('Mystery');
  });

  it('falls back to 30 seconds only when nobody set a runtime', () => {
    expect(targetRuntimeSec(film({}))).toBe(30);
    expect(targetRuntimeSec(film({ durationSec: 90 }))).toBe(90);
  });

  it('writes only the fields that are set', () => {
    expect(briefContext({ genre: 'Mystery', durationSec: 30 })).toBe('Creative brief: Runtime: 30 seconds · Genre: Mystery');
    expect(briefContext({})).toBe('');
  });

  it('refuses retired and production fields', () => {
    for (const invalid of [{ mood: 'Quiet' }, { tone: 'Dry' }, { audience: 'All' }, { constraints: 'x' }, { fps: 24 }, { durationSec: 0 }, { language: 'x' }]) {
      expect(creativeBriefSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
