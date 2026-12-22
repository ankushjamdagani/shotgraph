import { describe, expect, it } from 'vitest';
import { propagateBriefChange, type FilmProject } from '../../src/services/projectService.js';

function film() {
  const story = (id: string, creativeBrief: object, synopsis: string) =>
    ({ id, stage: 'story', parentId: 'idea', creativeBrief, artifacts: { synopsis } });
  return {
    edges: {}, scenes: [],
    nodes: {
      idea: { id: 'idea', stage: 'ideation', parentId: null, artifacts: {} },
      follows: story('follows', {}, 'A kite escapes.'),
      overrides: story('overrides', { durationSec: 60 }, 'A kite escapes.'),
      empty: story('empty', {}, ''),
    },
  } as unknown as FilmProject;
}

describe('propagateBriefChange', () => {
  it('flags only written Stories that use the changed field', () => {
    const project = film();
    propagateBriefChange(project, 'idea', { durationSec: 30 }, { durationSec: 45 });
    expect(project.nodes.follows.staleReason).toBe('Idea changed: Runtime');
    expect(project.nodes.overrides.isStale).toBeUndefined();
    expect(project.nodes.empty.isStale).toBeUndefined();
  });

  it('treats an empty Story value as following the Idea', () => {
    const project = film();
    project.nodes.follows.creativeBrief = { genre: '' };
    propagateBriefChange(project, 'idea', { genre: 'Mystery' }, { genre: 'Comedy' });
    expect(project.nodes.follows.staleReason).toBe('Idea changed: Genre');
  });

  it('adds to an existing flag and ignores an unchanged brief', () => {
    const project = film();
    propagateBriefChange(project, 'idea', { genre: 'Mystery' }, { genre: 'Mystery' });
    expect(project.nodes.follows.isStale).toBeUndefined();
    project.nodes.follows.isStale = true;
    project.nodes.follows.staleReason = 'Idea changed: Pitch';
    propagateBriefChange(project, 'idea', {}, { genre: 'Comedy' });
    expect(project.nodes.follows.staleReason).toBe('Idea changed: Pitch, Genre');
  });
});
