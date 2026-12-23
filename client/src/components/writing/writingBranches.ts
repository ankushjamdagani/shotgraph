import type { FilmProject, VersionNode } from '../../types';
import { answersText } from '../../../../server/src/domain/idea';
import { writingIdea } from '../../../../server/src/domain/writing';

export interface WritingDraft {
  id: string;
  name: string;
  storyId?: string;
  scriptId?: string;
  active: boolean;
}

export function customLabel(node?: VersionNode) {
  const name = node?.versionLabel?.trim();
  return name && !/^(?:v\d+(?:\.\d+)*|Variant [A-Z]+)$/i.test(name) ? name : undefined;
}

export interface WritingVariant extends WritingDraft {
  detail: string;
  summary: string;
  scripts: WritingVariant[];
}

/** Stable creation order keeps cards in place when the production choice changes. */
export function writingHierarchy(
  project: FilmProject,
  stories: VersionNode[],
  remembered: ReadonlyMap<string, string>,
) {
  const ids = new Set(stories.map((story) => story.id));
  const ordered: VersionNode[] = [];
  const children = new Map<string, VersionNode[]>();
  for (const node of Object.values(project.nodes)) {
    if (ids.has(node.id)) ordered.push(node);
    if (node.stage !== 'script' || !node.parentId) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const storyNames = new Set<string>();
  function unique(name: string, names: Set<string>) {
    let result = name;
    for (let i = 2; names.has(result); i++) result = name + ' (' + i + ')';
    names.add(result);
    return result;
  }
  return ordered.map((story, i): WritingVariant => {
    const names = new Set<string>();
    const scripts = (children.get(story.id) ?? []).map((script, j): WritingVariant => {
      const scenes = script.artifacts.scenes ?? [];
      const name =
        customLabel(script) ?? (script.title && script.title !== 'Script' ? script.title : 'Screenplay ' + (j + 1));
      return {
        id: script.id,
        storyId: story.id,
        scriptId: script.id,
        name: unique(name, names),
        active: script.id === project.activeScriptId,
        scripts: [],
        detail: scenes.length === 1 ? '1 scene' : scenes.length + ' scenes',
        summary: scenes[0]?.slugline || 'Blank screenplay',
      };
    });
    const preferred =
      scripts.find((script) => script.id === remembered.get(story.id)) ??
      scripts.find((script) => script.active) ??
      scripts[0];
    return {
      id: story.id,
      storyId: story.id,
      scriptId: preferred?.id,
      scripts,
      name: unique(
        customLabel(story) || (story.title && story.title !== 'Story' ? story.title : 'Story ' + (i + 1)),
        storyNames,
      ),
      active: story.id === project.activeStoryId,
      summary:
        story.artifacts.synopsis?.trim() ||
        story.artifacts.textContent?.trim() ||
        story.artifacts.angle ||
        'Blank story',
      detail: scripts.length === 1 ? '1 screenplay' : scripts.length + ' screenplays',
    };
  });
}

export function draftSections(project: FilmProject, draft: WritingDraft) {
  const story = project.nodes[draft.storyId ?? ''];
  const script = project.nodes[draft.scriptId ?? ''];
  const root = Object.values(project.nodes).find((n) => n.stage === 'ideation');
  const idea = story?.artifacts.writingIdea ?? (root && writingIdea(root));
  const a = story?.artifacts;
  return [
    [idea?.pitch, answersText(idea?.ideaTurns), idea?.dramaticQuestion, idea?.notes, idea?.formatNotes],
    [
      story?.title,
      story?.creativeBrief && Object.entries(story.creativeBrief)
        .filter(([,value]) => value)
        .map(([key,value]) => key === 'durationSec' ? value + 's' : String(value).replaceAll('_',' '))
        .join(' · '),
      a?.angle,
      a?.synopsis ?? a?.textContent,
      a?.payoff ?? idea?.payoff,
    ],
    (script?.artifacts.scenes ?? []).flatMap((scene) => [
      scene.slugline,
      scene.objective,
      ...scene.elements.map((el) =>
        el.kind === 'dialogue'
          ? [el.speaker, el.delivery, el.line].filter(Boolean).join(' · ')
          : el.kind === 'silence'
            ? el.beatNote
            : el.description,
      ),
    ]),
  ].map((lines) => lines.filter(Boolean).join('\n\n'));
}
