import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../ui/tooltip';
import type { FilmProject, VersionNode } from '../../../types';
import { shouldResetTreatmentDraft, TreatmentFloatingHud } from './TreatmentFloatingHud';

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
    treatment: { mood: 'Tense', look: '35mm halation' },
    ...overrides,
  };
}

function makeProject(node: VersionNode): FilmProject {
  return {
    id: 'proj_test',
    name: 'Test Project',
    projectRoot: '/tmp/proj_test',
    revision: 1,
    targetDurationSec: 20,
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
  it('renders moodboard empty guidance and populated style frames newest first with approve toggle', () => {
    const node = makeTreatmentNode({
      moodboard: [
        { id: 'mb_1', path: 'assets/treatment/tr_1/mb_1.png', name: 'neon-rain.png', addedAt: '2026-12-01T00:00:00Z' },
      ],
      styleFrames: [
        { id: 'sf_old', path: 'assets/treatment/tr_1/sf_old.png', prompt: 'older frame', createdAt: '2026-12-01T00:00:00Z', approved: false },
        { id: 'sf_new', path: 'assets/treatment/tr_1/sf_new.png', prompt: 'newer frame', createdAt: '2026-12-01T00:01:00Z', approved: true },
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

    expect(html).toContain('Moodboard');
    expect(html).toContain('Remove neon-rain.png');
    expect(html).toContain('Style frames');
    expect(html).toContain('1 approved · sent to keyframes and takes');
    expect(html).toContain('Generate style frames');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html.indexOf('sf_new.png')).toBeLessThan(html.indexOf('sf_old.png'));
    // Section order: Mood & pacing -> Look (incl. Avoid) -> Moodboard -> Style frames
    expect(html.indexOf('Lighting style')).toBeLessThan(html.indexOf('Avoid'));
    expect(html.indexOf('Avoid')).toBeLessThan(html.indexOf('Moodboard'));
    expect(html.indexOf('Moodboard')).toBeLessThan(html.indexOf('Style frames'));
  });

  it('renders style frames empty state guidance and preserves text draft when only media changes', () => {
    const emptyNode = makeTreatmentNode({ styleFrames: [] });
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
    expect(html).toContain('Generate 3–6 stills from this Treatment, then approve the ones that set the look.');

    const initialSerialized = JSON.stringify({ mood: 'Tense', look: '35mm halation' });
    const sameContentNewRef = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_1', { mood: 'Tense', look: '35mm halation' });
    expect(sameContentNewRef.reset).toBe(false);

    const changedContent = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_1', { mood: 'Calm', look: '35mm halation' });
    expect(changedContent.reset).toBe(true);

    const changedNode = shouldResetTreatmentDraft('tr_1', initialSerialized, 'tr_2', { mood: 'Tense', look: '35mm halation' });
    expect(changedNode.reset).toBe(true);
  });
});
