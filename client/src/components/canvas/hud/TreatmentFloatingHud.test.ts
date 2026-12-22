import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../ui/tooltip';
import type { FilmProject, VersionNode } from '../../../types';
import { cleanTreatment, shouldResetTreatmentDraft } from '../../treatment/useTreatmentEditor';
import { TreatmentFloatingHud } from './TreatmentFloatingHud';

function makeTreatmentNode(overrides: Partial<VersionNode> = {}): VersionNode {
  return {
    id: 'tr_1',
    parentId: null,
    stage: 'treatment',
    title: 'Treatment',
    versionLabel: 'v1.0',
    prompt: '',
    modelEngine: 'external',
    artifacts: {},
    metadata: { createdAt: '2026-12-01T00:00:00Z', status: 'ready' },
    position: { x: 0, y: 0 },
    treatment: { feel: 'Tense', lookWords: '35mm halation' },
    ...overrides,
  };
}

function makeProject(node: VersionNode): FilmProject {
  return {
    id: 'proj_test',
    name: 'Test Project',
    projectRoot: '/tmp/proj_test',
    revision: 1,
    aspectRatio: '16:9',
    fps: 24,
    styleMarkdown: '',
    styleTokens: {},
    scenes: [],
    nodes: { [node.id]: node },
    edges: {},
    timelines: {},
  };
}

describe('TreatmentFloatingHud', () => {
  it('renders unified images grid newest first with guides shots toggle', () => {
    const node = makeTreatmentNode({
      images: [
        { id: 'img_old', path: 'assets/treatment/tr_1/img_old.png', source: 'generated', prompt: 'older frame', createdAt: '2026-12-01T00:00:00Z' },
        { id: 'img_new', path: 'assets/treatment/tr_1/img_new.png', source: 'uploaded', name: 'neon-rain.png', createdAt: '2026-12-01T00:01:00Z', guideAt: '2026-12-01T00:02:00Z' },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(TreatmentFloatingHud, {
          node,
          project: makeProject(node),
          onUpdateProject: vi.fn(),
        }),
      ),
    );

    expect(html).toContain('Images');
    expect(html).toContain('1 of 2 guide shots');
    expect(html).toContain('Main guide');
    expect(html).toContain('Use as guide');
    expect(html).toContain('Delete neon-rain.png');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html.indexOf('img_new.png')).toBeLessThan(html.indexOf('img_old.png'));
    // Field order: Feel -> Look preset -> Look in your words -> Grain -> Haze -> Light -> Palette -> Pace -> Avoid -> Images
    expect(html.indexOf('Feel')).toBeLessThan(html.indexOf('Look preset'));
    expect(html.indexOf('Look preset')).toBeLessThan(html.indexOf('Look in your words'));
    expect(html.indexOf('Look in your words')).toBeLessThan(html.indexOf('Grain'));
    expect(html.indexOf('Grain')).toBeLessThan(html.indexOf('Haze'));
    expect(html.indexOf('Haze')).toBeLessThan(html.indexOf('Light'));
    expect(html.indexOf('Light')).toBeLessThan(html.indexOf('Palette'));
    expect(html.indexOf('Palette')).toBeLessThan(html.indexOf('Pace'));
    expect(html.indexOf('Pace')).toBeLessThan(html.indexOf('Avoid'));
    expect(html.indexOf('Avoid')).toBeLessThan(html.indexOf('Images'));
  });

  it('renders images empty state guidance and preserves text draft when only media changes', () => {
    const emptyNode = makeTreatmentNode({ images: [] });
    const html = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(TreatmentFloatingHud, {
          node: emptyNode,
          project: makeProject(emptyNode),
          onUpdateProject: vi.fn(),
        }),
      ),
    );
    expect(html).toContain('Add or generate images, then choose up to 2 to guide the shots.');

    const initialSerialized = JSON.stringify({ feel: 'Tense', lookWords: '35mm halation' });
    const sameContentNewRef = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_1', { feel: 'Tense', lookWords: '35mm halation' });
    expect(sameContentNewRef.reset).toBe(false);

    const changedContent = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_1', { feel: 'Calm', lookWords: '35mm halation' });
    expect(changedContent.reset).toBe(true);

    const changedNode = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_2', { feel: 'Tense', lookWords: '35mm halation' });
    expect(changedNode.reset).toBe(true);
  });

  it('drops empty fields so they stay "not set"', () => {
    expect(cleanTreatment({ feel: '  ', lookWords: ' Warm ', avoid: [' '], grain: 'none' })).toEqual({ lookWords: 'Warm', grain: 'none' });
  });
});
