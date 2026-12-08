import { describe, expect, it } from 'vitest';
import { cardHeight, placeDirectorNode } from '../../src/services/directorSequence.js';
import type { FilmProject } from '../../src/services/projectService.js';

function makeProject(nodes: FilmProject['nodes']): FilmProject {
  return { nodes } as unknown as FilmProject;
}

describe('cardHeight', () => {
  it('uses positive explicit height and falls back to stage estimates', () => {
    expect(cardHeight({ stage: 'storyboard', height: 500 })).toBe(500);
    expect(cardHeight({ stage: 'storyboard', height: 0, storyboardPanels: [{}] })).toBe(440);
    expect(cardHeight({ stage: 'storyboard', storyboardPanels: [{}] })).toBe(440);
    expect(cardHeight({ stage: 'storyboard' })).toBe(300);
    expect(cardHeight({ stage: 'previs' })).toBe(360);
    expect(cardHeight({ stage: 'shot' })).toBe(360);
    expect(cardHeight({ stage: 'scene' })).toBe(310);
  });
});

describe('placeDirectorNode', () => {
  it('returns preferred y unchanged in a free column', () => {
    const project = makeProject({});
    expect(placeDirectorNode(project, 'storyboard', { x: 1720, y: 240 })).toEqual({ x: 1720, y: 240 });
  });

  it('avoids overlapping a 440 px storyboard at y=120 with at least a 32 px gap', () => {
    const project = makeProject({
      sb1: {
        id: 'sb1',
        parentId: null,
        stage: 'storyboard',
        versionLabel: 'v1',
        title: 'Storyboard 1',
        modelEngine: 'external',
        prompt: '',
        storyboardPanels: [{ id: 'p1' }],
        position: { x: 1720, y: 120 },
      } as unknown as FilmProject['nodes'][string],
    });

    const newHeight = cardHeight({ stage: 'storyboard', storyboardPanels: [{}] });
    const placed = placeDirectorNode(project, 'storyboard', { x: 1720, y: 120 });
    expect(placed.x).toBe(1720);
    expect(placed.y + newHeight + 32 <= 120 || placed.y >= 120 + 440 + 32).toBe(true);
    // Siblings stack downward in script order rather than jumping above the first card.
    expect(placed.y).toBe(120 + 440 + 32);

    // When preferred y is closer to the bottom edge (or when the slot above is blocked), it places below at >= 120 + 440 + 32
    const placedBelow = placeDirectorNode(project, 'storyboard', { x: 1720, y: 260 });
    expect(placedBelow.y).toBeGreaterThanOrEqual(120 + 440 + 32);
  });
});
