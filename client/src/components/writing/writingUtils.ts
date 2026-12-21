import type { FilmProject, VersionNode } from '../../types';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';

export type WritingSection = 'idea' | 'story' | 'script';

export interface StoryBeatCard {
  id: string;
  act: string;
  title: string;
  summary: string;
  imageUrl?: string;
}

export const DEFAULT_STORY_ACTS = ['Act I — Setup', 'Act II — Confrontation', 'Act III — Resolution'] as const;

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

export function isDescendantOf(
  project: FilmProject,
  node: VersionNode,
  ancestorId: string,
): boolean {
  if (node.id === ancestorId) return true;
  const visited = new Set<string>([node.id]);
  let current: VersionNode | undefined = node;
  while (current?.parentId && !visited.has(current.parentId)) {
    if (current.parentId === ancestorId) return true;
    visited.add(current.parentId);
    current = project.nodes[current.parentId];
  }
  const ancestor = resolveAncestorIdea(project, node);
  return ancestor?.id === ancestorId;
}

export function resolveWritingChain(
  project: FilmProject,
  selectedIdeaId?: string | null,
  selectedStoryId?: string | null,
  selectedScriptId?: string | null,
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
  const activeIdea =
    (selectedIdeaId ? ideas.find((n) => n.id === selectedIdeaId) : undefined) ??
    ideas[0];

  const allStories = listStageNodes(project, 'story', project.activeStoryId);
  const stories = activeIdea
    ? allStories.filter((story) => {
        const ancestor = resolveAncestorIdea(project, story);
        return !ancestor || ancestor.id === activeIdea.id;
      })
    : allStories;

  const activeStory =
    (selectedStoryId ? stories.find((n) => n.id === selectedStoryId) : undefined) ??
    stories.find((n) => n.id === project.activeStoryId) ??
    stories[0];

  const allScripts = listStageNodes(project, 'script', project.activeScriptId);
  const scripts = activeStory
    ? allScripts.filter((script) => isDescendantOf(project, script, activeStory.id) || !script.parentId)
    : allScripts;

  const activeScript =
    (selectedScriptId ? scripts.find((n) => n.id === selectedScriptId) : undefined) ??
    scripts.find((n) => n.id === project.activeScriptId) ??
    scripts[0];

  const treatmentEdge = activeStory
    ? Object.values(project.edges ?? {}).find(
        (e) => e.type === 'treatment' && e.targetNodeId === activeStory.id,
      )
    : undefined;
  const treatments = listStageNodes(project, 'treatment');
  const treatment =
    (treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined) ??
    treatments[0];

  return {
    ideas,
    activeIdea: activeIdea && activeStory?.artifacts.writingIdea && activeStory.id !== project.activeStoryId
      ? {...activeIdea, artifacts:{...activeIdea.artifacts, ...activeStory.artifacts.writingIdea}} : activeIdea,
    stories,
    activeStory,
    scripts,
    activeScript,
    treatment,
  };
}

export function readStoryBeats(node?: VersionNode): StoryBeatCard[] {
  const raw = node?.artifacts?.beats;
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `beat_${index + 1}`,
      act: typeof item.act === 'string' && item.act ? item.act : DEFAULT_STORY_ACTS[0],
      title: typeof item.title === 'string' ? item.title : '',
      summary: typeof item.summary === 'string' ? item.summary : '',
      ...(typeof item.imageUrl === 'string' && item.imageUrl ? { imageUrl: item.imageUrl } : {}),
    }));
}

export function reorderStoryBeats(
  beats: StoryBeatCard[],
  fromIndex: number,
  toIndex: number,
): StoryBeatCard[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= beats.length ||
    toIndex >= beats.length ||
    fromIndex === toIndex
  ) {
    return beats;
  }
  const next = [...beats];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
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

export function hasStoryContent(node?: VersionNode): boolean {
  if (!node) return false;
  const a = node.artifacts ?? {};
  return Boolean(
    a.synopsis?.trim() ||
      a.textContent?.trim() ||
      a.angle?.trim() ||
      a.payoff?.trim() ||
      (Array.isArray(a.beats) && a.beats.length > 0),
  );
}

export function hasScriptContent(node?: VersionNode): boolean {
  if (!node) return false;
  return Array.isArray(node.artifacts?.scenes) && node.artifacts.scenes.length > 0;
}
