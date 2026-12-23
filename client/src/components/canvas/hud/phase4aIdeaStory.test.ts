import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../ui/tooltip';
import type { FilmProject, VersionNode } from '../../../types';
import { StoryFloatingHud } from './StoryFloatingHud';
import { IdeaFloatingHud } from './IdeaFloatingHud';
import { EMPTY_IDEA_FIELDS, IdeaFieldsEditor } from '../../idea/IdeaSharpenFlow';
import { resolveAncestorIdea } from '../../../../../server/src/domain/idea';

// The prose editor only fills in a browser. Here a text box stands in, to show which value the panel gives it.
vi.mock('../../ui/markdown-editor', () => ({
  focusField: () => () => {},
  MarkdownEditor: ({ label, value }: { label: string; value: string }) =>
    createElement('textarea', { 'aria-label': label, defaultValue: value }),
}));

function makeProject(nodes: Record<string, VersionNode>): FilmProject {
  return {
    id: 'proj_4a',
    name: 'Phase 4a Project',
    projectRoot: '/tmp/proj_4a',
    revision: 1,
    aspectRatio: '16:9',
    fps: 24,
    styleMarkdown: '',
    styleTokens: {},
    scenes: [],
    nodes,
    edges: {},
    timelines: {},
  };
}

describe('Phase 4a Idea and Story panels', () => {
  it('renders Story stale banner with staleReason, Keep, and Refine from idea buttons, without pacing or Script button', () => {
    const ideaNode: VersionNode = {
      id: 'node_idea_01',
      parentId: null,
      stage: 'ideation',
      title: 'Idea',
      versionLabel: 'v1.0',
      prompt: '',
      modelEngine: 'antigravity-cli',
      artifacts: { pitch: 'A courier crosses the city.' },
      metadata: { createdAt: '2026-12-01T00:00:00Z', status: 'ready' },
      position: { x: 0, y: 0 },
    };
    const storyNode: VersionNode = {
      id: 'node_story_01',
      parentId: 'node_idea_01',
      stage: 'story',
      title: 'Story',
      versionLabel: 'v1.0',
      prompt: '',
      modelEngine: 'antigravity-cli',
      isStale: true,
      staleReason: 'Idea changed: Pitch, Logline',
      artifacts: {
        angle: 'One-take night walk',
        synopsis: 'She walks across the bridge.',
        payoff: 'Sunrise on the far side.',
        structure: 'slow_burn',
      },
      metadata: { createdAt: '2026-12-01T00:00:00Z', status: 'ready' },
      position: { x: 400, y: 0 },
    };

    const html = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(StoryFloatingHud, {
          node: storyNode,
          project: makeProject({ node_idea_01: ideaNode, node_story_01: storyNode }),
          onUpdateProject: vi.fn(),
        }),
      ),
    );

    expect(html).toContain('Idea changed: Pitch, Logline');
    expect(html).toContain('Keep');
    expect(html).toContain('Refine from idea');
    expect(html).toContain('One-take night walk');
    expect(html).toContain('She walks across the bridge.');
    expect(html).not.toContain('Plot Pacing');
    expect(html).not.toContain('Premise &amp; Hook');
  });

  it('renders Idea panel pitch from artifacts.pitch and IdeaFieldsEditor with only canonical fields', () => {
    const ideaNode: VersionNode = {
      id: 'node_idea_01',
      parentId: null,
      stage: 'ideation',
      title: 'Idea',
      versionLabel: 'v1.0',
      prompt: '',
      modelEngine: 'antigravity-cli',
      artifacts: {
        pitch: 'A lighthouse keeper hears a ghost signal.',
        ideaTurns: [{ question: 'Who is signalling?', options: ['His brother.'], answer: 'His brother.' }],
      },
      metadata: { createdAt: '2026-12-01T00:00:00Z', status: 'ready' },
      position: { x: 0, y: 0 },
    };

    const hudHtml = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(IdeaFloatingHud, {
          node: ideaNode,
          project: makeProject({ node_idea_01: ideaNode }),
          onUpdateProject: vi.fn(),
        }),
      ),
    );
    expect(hudHtml).toContain('A lighthouse keeper hears a ghost signal.');
    expect(hudHtml).toContain('Sharpen Idea');
    expect(hudHtml).toContain('Who is signalling?');
    expect(hudHtml).toContain('His brother.');

    const editorHtml = renderToStaticMarkup(
      createElement(IdeaFieldsEditor, {
        value: {
          ...EMPTY_IDEA_FIELDS,
          logLine: 'A keeper answers a dead radio.',
          dramaticQuestion: 'Will he answer the call?',
          payoff: 'The beacon lights up.',
          formatNotes: '30s vertical',
          tags: ['thriller'],
        },
        onChange: vi.fn(),
        compact: true,
      }),
    );
    expect(editorHtml).toContain('Logline');
    expect(editorHtml).toContain('Dramatic Question');
    expect(editorHtml).toContain('Ending Payoff');
    expect(editorHtml).toContain('Format Notes');
    expect(editorHtml).toContain('Tags');
    expect(editorHtml).toContain('thriller');
    expect(editorHtml).not.toContain('Protagonist');
    expect(editorHtml).not.toContain('Opposition');
    expect(editorHtml).not.toContain('Production Scale');
    expect(editorHtml).not.toContain('Ending Feel');
  });

  it('resolveAncestorIdea resolves via parentId, incoming edge, and single-Idea fallback only', () => {
    const viaEdge = resolveAncestorIdea(
      {
        nodes: {
          idea_1: { id: 'idea_1', stage: 'ideation', parentId: null },
          idea_2: { id: 'idea_2', stage: 'ideation', parentId: null },
          story_2: { id: 'story_2', stage: 'story', parentId: null },
        },
        edges: {
          e1: { sourceNodeId: 'idea_2', targetNodeId: 'story_2' },
        },
      },
      { id: 'story_2', stage: 'story', parentId: null },
    );
    expect(viaEdge?.id).toBe('idea_2');

    const ambiguous = resolveAncestorIdea(
      {
        nodes: {
          idea_1: { id: 'idea_1', stage: 'ideation', parentId: null },
          idea_2: { id: 'idea_2', stage: 'ideation', parentId: null },
          story_x: { id: 'story_x', stage: 'story', parentId: null },
        },
      },
      { id: 'story_x', stage: 'story', parentId: null },
    );
    expect(ambiguous).toBeUndefined();
  });
});
