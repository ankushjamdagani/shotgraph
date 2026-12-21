import type { FilmProject, VersionNode } from '../../types';
import { writingIdea } from '../../../../server/src/domain/writing';
import { readStoryBeats } from './writingUtils';

export interface WritingDraft {
  id: string;
  name: string;
  storyId?: string;
  scriptId?: string;
  active: boolean;
}

function label(node?: VersionNode) {
  const name = node?.versionLabel?.trim();
  return name && !/^(?:v\d+(?:\.\d+)*|Variant [A-Z]+)$/i.test(name) ? name : undefined;
}

export function listWritingDrafts(project: FilmProject): WritingDraft[] {
  const all = Object.values(project.nodes);
  const stories = all.filter((n) => n.stage === 'story');
  const scripts = all.filter((n) => n.stage === 'script');
  const drafts: WritingDraft[] = [];
  function add(story?: VersionNode, script?: VersionNode) {
    const node = script ?? story;
    const name = label(script) ?? label(story) ?? (drafts.length === 0 ? 'Main draft' : node?.title);
    drafts.push({
      id: node?.id ?? 'main',
      name: name || 'Untitled draft',
      storyId: story?.id,
      scriptId: script?.id,
      active: !!project.activeScriptId && script?.id === project.activeScriptId,
    });
  }
  for (const story of stories) {
    const children = scripts.filter((n) => n.parentId === story.id);
    if (!children.length) add(story);
    for (const script of children) add(story, script);
  }
  for (const script of scripts) if (!stories.some((s) => s.id === script.parentId)) add(undefined, script);
  if (!drafts.length) add();
  if (!drafts.some((d) => d.active))
    (drafts.find((d) => d.storyId === project.activeStoryId) ?? drafts[0]).active = true;
  const names = new Set<string>();
  for (const draft of drafts) {
    let i = 2;
    const base = draft.name;
    while (names.has(draft.name)) draft.name = base + ' (' + i++ + ')';
    names.add(draft.name);
  }
  return drafts;
}

export function draftSections(project: FilmProject, draft: WritingDraft) {
  const story = project.nodes[draft.storyId ?? ''];
  const script = project.nodes[draft.scriptId ?? ''];
  const root = Object.values(project.nodes).find((n) => n.stage === 'ideation');
  const idea = story?.artifacts.writingIdea ?? (root && writingIdea(root));
  const a = story?.artifacts;
  return [
    [
      idea?.pitch,
      idea?.logLine === idea?.pitch ? undefined : idea?.logLine,
      idea?.dramaticQuestion,
      idea?.notes,
      idea?.formatNotes,
    ],
    [
      story?.title,
      a?.angle,
      a?.synopsis ?? a?.textContent,
      ...readStoryBeats(story).map((b) => [b.act, b.title, b.summary].join(' · ')),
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
