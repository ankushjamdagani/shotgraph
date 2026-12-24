import type { FilmProject, VersionNode } from '../../types';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { activeLook, activeScenes, storyScript } from '../../../../server/src/domain/activeChoices';
import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';

export type WritingSection = 'idea' | 'story' | 'script' | 'scene' | 'edit';
export type PageSection = WritingSection | 'treatment';

/** The version of a Script scene that the open cut plays. */
export function resolveSceneNodeForScriptScene(
  project: FilmProject,
  scriptNode: VersionNode | undefined,
  scriptSceneId: string | undefined,
): VersionNode | undefined {
  if (!scriptNode || !scriptSceneId) return undefined;
  return activeScenes(project, scriptNode.id).find(
    (node) => !node.orphaned && node.artifacts?.scriptSceneId === scriptSceneId,
  );
}

export function listStageNodes(
  project: FilmProject,
  stage: 'ideation' | 'story' | 'script' | 'treatment',
  activeId?: string,
): VersionNode[] {
  return Object.values(project.nodes)
    .filter((node) => node.stage === stage)
    .sort((a, b) => {
      const aActive = activeId && a.id === activeId ? 1 : 0;
      const bActive = activeId && b.id === activeId ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const aTime = a.metadata?.createdAt ? Date.parse(a.metadata.createdAt) : 0;
      const bTime = b.metadata?.createdAt ? Date.parse(b.metadata.createdAt) : 0;
      return aTime - bTime;
    });
}

/** The Idea with the Story, Script and Look in use. */
export function resolveWritingChain(
  project: FilmProject,
): {
  ideas: VersionNode[];
  activeIdea?: VersionNode;
  stories: VersionNode[];
  activeStory?: VersionNode;
  scripts: VersionNode[];
  activeScript?: VersionNode;
  treatment?: VersionNode;
} {
  const ideas = listStageNodes(project, 'ideation');
  const activeIdea = ideas[0];

  const allStories = listStageNodes(project, 'story', project.activeStoryId);
  const stories = activeIdea
    ? allStories.filter((story) => {
        const ancestor = resolveAncestorIdea(project, story);
        return !ancestor || ancestor.id === activeIdea.id;
      })
    : allStories;

  const activeStory =
    stories.find((n) => n.id === project.activeStoryId) ??
    stories[0];

  const allScripts = listStageNodes(project, 'script', project.activeScriptId);
  const scripts = activeStory
    ? allScripts.filter((script) => script.parentId === activeStory.id)
    : allScripts;

  const activeScript = activeStory
    ? storyScript(project, activeStory.id)
    : (scripts.find((n) => n.id === project.activeScriptId) ?? scripts[0]);

  return {
    ideas,
    activeIdea,
    stories,
    activeStory,
    scripts,
    activeScript,
    treatment: activeLook(project, activeStory?.id),
  };
}


export function makeWritingId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createScreenplayElement(
  kind: ScriptBeat['kind'],
  defaultSpeaker?: { id: string; name: string },
): ScriptBeat {
  const id = makeWritingId('el');
  switch (kind) {
    case 'action':
      return { id, kind: 'action', description: '' };
    case 'dialogue':
      return {
        id,
        kind: 'dialogue',
        speakerId: defaultSpeaker?.id ?? '',
        speaker: defaultSpeaker?.name ?? '',
        line: '',
        channel: 'on_screen',
      };
    case 'silence':
      return { id, kind: 'silence', beatNote: '' };
    case 'cue':
      return { id, kind: 'cue', cueType: 'sound', description: '' };
  }
}

export function createEmptyScreenplayScene(
  index: number,
  defaultLocation?: { id: string; name: string },
): ScreenplayScene {
  const locName = defaultLocation?.name.trim() || `LOCATION ${index + 1}`;
  return {
    id: makeWritingId('sc'),
    setting: 'INT',
    locationId: defaultLocation?.id ?? '',
    timeOfDay: 'DAY',
    slugline: `INT. ${locName.toUpperCase()} - DAY`,
    objective: '',
    elements: [createScreenplayElement('action')],
  };
}

export function storySynopsis(node?: VersionNode): string {
  return node?.artifacts?.synopsis ?? node?.artifacts?.textContent ?? '';
}

export function hasStoryContent(node?: VersionNode): boolean {
  return Boolean(storySynopsis(node).trim());
}

export function hasScriptContent(node?: VersionNode): boolean {
  if (!node) return false;
  return Array.isArray(node.artifacts?.scenes) && node.artifacts.scenes.length > 0;
}
