import { lookVariants, writingHierarchy, draftSections } from './writingBranches';
import { replacePassage } from '../../../../server/src/domain/writing';
import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../types';
import {
  createEmptyScreenplayScene,
  createScreenplayElement,
  hasScriptContent,
  hasStoryContent,
  resolveWritingChain,
} from './writingUtils';

function makeNode(overrides: Partial<VersionNode> & Pick<VersionNode, 'id' | 'stage'>): VersionNode {
  return {
    parentId: null,
    title: overrides.id,
    versionLabel: 'v1.0',
    prompt: '',
    modelEngine: 'antigravity-cli',
    position: { x: 0, y: 0 },
    artifacts: {},
    metadata: { createdAt: '2026-12-21T00:00:00.000Z', status: 'ready' },
    ...overrides,
  };
}

function makeProject(nodes: VersionNode[], extras: Partial<FilmProject> = {}): FilmProject {
  return {
    id: 'proj_test',
    name: 'Test Film',
    projectRoot: '/tmp/test-film',
    aspectRatio: '16:9',
    fps: 24,
    scenes: [],
    timelines: {},
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    styleMarkdown: '',
    styleTokens: {},
    ...extras,
  };
}

describe('writingUtils', () => {
  it('resolves linked Idea -> Story -> Script -> Treatment chain and respects active variants', () => {
    const idea1 = makeNode({ id: 'idea_1', stage: 'ideation' });
    const idea2 = makeNode({ id: 'idea_2', stage: 'ideation' });
    const story1 = makeNode({ id: 'story_1', stage: 'story', parentId: 'idea_1' });
    const story2 = makeNode({ id: 'story_2', stage: 'story', parentId: 'idea_1' });
    const storyOther = makeNode({ id: 'story_other', stage: 'story', parentId: 'idea_2' });
    const script1 = makeNode({ id: 'script_1', stage: 'script', parentId: 'story_2' });
    const script2 = makeNode({ id: 'script_2', stage: 'script', parentId: 'story_2' });
    const treatment = makeNode({ id: 'treat_1', stage: 'treatment' });

    const project = makeProject([idea1, idea2, story1, story2, storyOther, script1, script2, treatment], {
      activeStoryId: 'story_2',
      activeScriptId: 'script_2',
      edges: {
        e1: {
          id: 'e1',
          sourceNodeId: 'treat_1',
          sourcePortId: 'out',
          targetNodeId: 'story_2',
          targetPortId: 'in',
          type: 'treatment',
        },
      },
    });

    const chain = resolveWritingChain(project, 'idea_1');
    expect(chain.activeIdea?.id).toBe('idea_1');
    expect(chain.stories.map((s) => s.id)).toEqual(['story_2', 'story_1']);
    expect(chain.activeStory?.id).toBe('story_2');
    expect(chain.activeScript?.id).toBe('script_2');
    expect(chain.treatment?.id).toBe('treat_1');

    const branch2 = resolveWritingChain(project, 'idea_2');
    expect(branch2.stories.map((s) => s.id)).toEqual(['story_other']);
    expect(branch2.activeStory?.id).toBe('story_other');
  });


  it('creates screenplay elements and scenes and detects existing content', () => {
    const action = createScreenplayElement('action');
    expect(action.kind).toBe('action');

    const dialogue = createScreenplayElement('dialogue', { id: 'char_1', name: 'MARA' });
    expect(dialogue.kind).toBe('dialogue');
    if (dialogue.kind === 'dialogue') {
      expect(dialogue.speaker).toBe('MARA');
    }

    const scene = createEmptyScreenplayScene(0);
    expect(scene.slugline).toBe('INT. LOCATION 1 - DAY');
    expect(scene.elements).toHaveLength(1);

    const emptyStory = makeNode({ id: 's0', stage: 'story' });
    const filledStory = makeNode({ id: 's1', stage: 'story', artifacts: { synopsis: 'A quiet vigil.' } });
    expect(hasStoryContent(emptyStory)).toBe(false);
    expect(hasStoryContent(filledStory)).toBe(true);

    const emptyScript = makeNode({ id: 'sc0', stage: 'script' });
    const filledScript = makeNode({ id: 'sc1', stage: 'script', artifacts: { scenes: [scene] } });
    expect(hasScriptContent(emptyScript)).toBe(false);
    expect(hasScriptContent(filledScript)).toBe(true);
  });
});

describe('writing drafts', () => {
  it('reads the answers as part of the Idea text', () => {
    const ideaTurns = [{ question: 'Who boards?', options: ['Arthur.'], answer: 'Arthur.' }];
    const project = makeProject([
      makeNode({ id: 'root', stage: 'ideation', artifacts: { pitch: 'A last train.', ideaTurns } }),
      makeNode({ id: 'a', stage: 'story', parentId: 'root' }),
    ]);
    const [draft] = writingHierarchy(project, resolveWritingChain(project).stories, new Map());
    expect(draftSections(project, draft)[0]).toBe('A last train.\n\nWho boards?\nArthur.');
  });

  it('includes each script and each unscripted story once and selects the production script', () => {
    const project = makeProject(
      [
        makeNode({ id: 'root', stage: 'ideation', artifacts: { pitch: 'Original' } }),
        makeNode({ id: 'a', stage: 'story', parentId: 'root' }),
        makeNode({
          id: 'b',
          stage: 'story',
          parentId: 'root',
          artifacts: { writingIdea: { pitch: 'Different' } },
        }),
        makeNode({ id: 's1', stage: 'script', parentId: 'a' }),
        makeNode({ id: 's2', stage: 'script', parentId: 'a', versionLabel: 'At dawn' }),
      ],
      { activeStoryId: 'a', activeScriptId: 's2' },
    );
    const stories = resolveWritingChain(project).stories;
    const tree = writingHierarchy(project, stories, new Map([['a', 's1']]));
    expect(tree.map((story) => [story.id, story.scriptId])).toEqual([
      ['a', 's1'],
      ['b', undefined],
    ]);
    expect(tree[0].scripts.map((script) => [script.id, script.name, script.active])).toEqual([
      ['s1', 's1', false],
      ['s2', 'At dawn', true],
    ]);
    expect(tree[1].scripts).toEqual([]);
    expect(writingHierarchy(project, stories, new Map())[0].scriptId).toBe('s2');
    expect(draftSections(project, tree[1])[0]).toBe('Different');
    expect(resolveWritingChain(project, null, 'b').activeIdea?.artifacts.pitch).toBe('Different');
    expect(project.nodes.root.artifacts.pitch).toBe('Original');
    expect(writingHierarchy(makeProject([]), [], new Map())).toEqual([]);
  });
  it('does not borrow a screenplay from another story or an unlinked node', () => {
    const project = makeProject([
      makeNode({ id: 'story', stage: 'story' }),
      makeNode({ id: 'other', stage: 'story' }),
      makeNode({ id: 'script', stage: 'script', parentId: 'other' }),
      makeNode({ id: 'orphan', stage: 'script' }),
    ]);
    const chain = resolveWritingChain(project, null, 'story', 'script');
    expect(chain.scripts).toEqual([]);
    expect(chain.activeScript).toBeUndefined();
  });
  it('edits only the exact selection and rejects a changed passage', () => {
    const edit = { field: 'notes' as const, start: 4, original: 'day', replacement: 'night' };
    expect(replacePassage('day day', edit)).toBe('day night');
    expect(() => replacePassage('day dawn', edit)).toThrow(/changed/);
  });
});

describe('lookVariants', () => {
  it('uses the given name first, then the preset, then the words, and never repeats one', () => {
    const look = (id: string, title: string, treatment = {}) => makeNode({ id, stage: 'treatment', title, treatment });
    const names = lookVariants([
      look('a', 'Look', { lookPresetId: 'missing' }),
      look('b', 'Night version', { lookPresetId: 'missing' }),
      look('c', 'Look (Variant B)', { lookWords: 'Sun-bleached' }),
      look('d', 'Look'),
      look('e', 'Look'),
    ], 'b');
    expect(names.map((item) => item.name)).toEqual(['missing', 'Night version', 'Sun-bleached', 'Look', 'Look (2)']);
    expect(names.filter((item) => item.active).map((item) => item.id)).toEqual(['b']);
  });
});
