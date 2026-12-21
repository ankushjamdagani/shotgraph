import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import type { FilmProject, VersionNode } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { projectSaveState } from '../../services/projectSaveState';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { AsciiArt } from '../ui/ascii-art';
import { getDefaultStartAppearance, getPageBackground } from '../ui/page-background';
import { WritingTopBar, type TopWorkspaceTab } from './WritingTopBar';
import { WritingSidebar, type OutlineItem } from './WritingSidebar';
import { WritingPartnerPanel } from './WritingPartnerPanel';
import { WritingSelectionToolbar } from './WritingSelectionToolbar';
import { IdeaEditor } from './IdeaEditor';
import { StoryEditor, type StoryViewMode } from './StoryEditor';
import { ScriptEditor } from './ScriptEditor';
import {
  DEFAULT_STORY_ACTS,
  makeWritingId,
  readStoryBeats,
  resolveWritingChain,
  type WritingSection,
} from './writingUtils';
import type { WritingPartnerSuggestion } from '../../../../server/src/routes/writingPartnerRoutes';
import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';
import { describeTreatment, effectiveTreatment } from '../../../../server/src/domain/treatment';
import { scriptCharacters } from '../../utils/scriptCharacters';
import type { StoryDirectionChoice } from './StoryDirections';

interface WritingWorkspaceProps {
  project: FilmProject;
  saveState: ProjectSaveSnapshot;
  onUpdateProject: (updated: FilmProject) => void;
  onSwitchWorkspace: (tab: TopWorkspaceTab) => void;
  onExitToProjects: () => void;
  onSelectProject: (project: FilmProject) => void;
  onSaveAs: () => void;
  onOpenProjectSettings: () => void;
  onOpenExport: () => void;
  onDeleteProject: () => void;
  onOpenNewProject: () => void;
  historyOpen: boolean;
  onHistoryChange: (open: boolean) => void;
  historyContent: React.ReactNode;
  onSaveProject: () => Promise<boolean>;
}

export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
  project,
  saveState,
  onUpdateProject,
  onSwitchWorkspace,
  onExitToProjects,
  onSelectProject,
  onSaveAs,
  onOpenProjectSettings,
  onOpenExport,
  onDeleteProject,
  onOpenNewProject,
  historyOpen,
  onHistoryChange,
  historyContent,
  onSaveProject,
}) => {
  const projectRef = useRef(project);
  projectRef.current = project;

  const commitProjectUpdate = useCallback(
    (updated: FilmProject) => {
      projectRef.current = updated;
      onUpdateProject(updated);
    },
    [onUpdateProject],
  );

  const [activeSection, setActiveSection] = useState<WritingSection>('idea');
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => project.activeStoryId ?? null,
  );
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(
    () => project.activeScriptId ?? null,
  );

  useEffect(() => {
    if (project.activeStoryId) setSelectedStoryId(project.activeStoryId);
  }, [project.activeStoryId]);

  useEffect(() => {
    if (project.activeScriptId) setSelectedScriptId(project.activeScriptId);
  }, [project.activeScriptId]);

  const [outlineOpen, setOutlineOpen] = useState(false);
  const [partnerExpanded, setPartnerExpanded] = useState(false);
  const [partnerPrefill, setPartnerPrefill] = useState<{ id: number; text: string } | null>(null);
  const scriptElementTypeHandlerRef = useRef<((elementId: string, kind: ScriptBeat['kind']) => void) | null>(null);

  const registerScriptElementTypeHandler = useCallback(
    (handler: ((elementId: string, kind: ScriptBeat['kind']) => void) | null) => {
      scriptElementTypeHandlerRef.current = handler;
    },
    [],
  );

  const handleAskAiSelection = useCallback((selectedText: string) => {
    const trimmed = selectedText.trim();
    if (!trimmed) return;
    setPartnerExpanded(true);
    setPartnerPrefill({
      id: Date.now(),
      text: `> ${trimmed}\n\n`,
    });
  }, []);

  const [ideaScrollTarget, setIdeaScrollTarget] = useState<string | null>(null);
  const [storyViewMode, setStoryViewMode] = useState<StoryViewMode>('beats');
  const [storyScrollAct, setStoryScrollAct] = useState<string | null>(null);
  const [scriptSceneIdx, setScriptSceneIdx] = useState(0);

  const [developingStory, setDevelopingStory] = useState(false);
  const [draftingScript, setDraftingScript] = useState(false);
  const [ideaPortalEl, setIdeaPortalEl] = useState<HTMLDivElement | null>(null);

  const storyAction = useAiAction(project, 'story.refine', commitProjectUpdate);
  const scriptAction = useAiAction(project, 'script.write', commitProjectUpdate);

  const chain = useMemo(
    () => resolveWritingChain(project, selectedIdeaId, selectedStoryId, selectedScriptId),
    [project, selectedIdeaId, selectedStoryId, selectedScriptId],
  );

  const flushBeforeSwitch = useCallback(async (): Promise<boolean> => {
    const state = projectSaveState(projectRef.current.id);
    if (!state.hasUnsavedChanges()) return true;
    return await state.save(async () => {});
  }, []);

  const handleSelectSection = async (section: WritingSection) => {
    if (section === activeSection) return;
    const saved = await flushBeforeSwitch();
    if (!saved) return;
    setActiveSection(section);
  };

  const handleTopSwitch = async (tab: TopWorkspaceTab) => {
    if (tab === 'write') return;
    const saved = await flushBeforeSwitch();
    if (!saved) return;
    onSwitchWorkspace(tab);
  };

  const createNodeForStage = useCallback(
    async (
      stage: 'ideation' | 'story' | 'script',
      parentId?: string | null,
      title?: string,
    ): Promise<VersionNode | undefined> => {
      const latest = projectRef.current;
      const res = await apiJson<{ success: boolean; node: VersionNode; project: FilmProject }>(
        `/api/projects/${latest.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stage,
            ...(parentId ? { parentId } : {}),
            title: title || (stage === 'ideation' ? latest.name : stage === 'story' ? 'Story' : 'Script'),
          }),
        },
      );
      if (res.project) commitProjectUpdate(res.project);

      if (stage === 'story' && res.node) {
        const latestChain = resolveWritingChain(
          projectRef.current,
          selectedIdeaId,
          selectedStoryId,
          selectedScriptId,
        );
        const treatment = latestChain.treatment;
        if (treatment) {
          try {
            const linkRes = await apiJson<{ success: boolean; project?: FilmProject }>(
              `/api/projects/${projectRef.current.id}/treatment-links`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  revision: projectRef.current.revision ?? 0,
                  treatmentId: treatment.id,
                  storyId: res.node.id,
                }),
              },
            );
            if (linkRes.project) commitProjectUpdate(linkRes.project);
          } catch (err) {
            toast.warning(
              err instanceof Error ? err.message : 'Created story, but could not attach treatment.',
            );
          }
        }
      }

      return res.node;
    },
    [commitProjectUpdate, selectedIdeaId, selectedStoryId, selectedScriptId],
  );

  const ensureIdeaNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const currentChain = resolveWritingChain(
      projectRef.current,
      selectedIdeaId,
      selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeIdea) return currentChain.activeIdea;
    const created = await createNodeForStage('ideation', null, projectRef.current.name);
    if (created) setSelectedIdeaId(created.id);
    return created;
  }, [createNodeForStage, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const ensureStoryNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const idea = await ensureIdeaNode();
    const currentChain = resolveWritingChain(
      projectRef.current,
      idea?.id ?? selectedIdeaId,
      selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeStory) return currentChain.activeStory;
    const created = await createNodeForStage('story', idea?.id, 'Story');
    if (created) setSelectedStoryId(created.id);
    return created;
  }, [ensureIdeaNode, createNodeForStage, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const ensureScriptNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const story = await ensureStoryNode();
    const currentChain = resolveWritingChain(
      projectRef.current,
      selectedIdeaId,
      story?.id ?? selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeScript) return currentChain.activeScript;
    const created = await createNodeForStage('script', story?.id, 'Script');
    if (created) setSelectedScriptId(created.id);
    return created;
  }, [ensureStoryNode, createNodeForStage, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const handleCreateVariant = async () => {
    if (activeSection === 'idea') return;
    const saved = await flushBeforeSwitch();
    if (!saved) return;
    if (activeSection === 'story') {
      const parentIdea = await ensureIdeaNode();
      const latestChain = resolveWritingChain(projectRef.current, parentIdea?.id);
      const node = await createNodeForStage(
        'story',
        parentIdea?.id,
        `Story ${latestChain.stories.length + 1}`,
      );
      if (node) setSelectedStoryId(node.id);
    } else {
      const parentStory = await ensureStoryNode();
      const latestChain = resolveWritingChain(projectRef.current, selectedIdeaId, parentStory?.id);
      const node = await createNodeForStage(
        'script',
        parentStory?.id,
        `Script ${latestChain.scripts.length + 1}`,
      );
      if (node) {
        setSelectedScriptId(node.id);
        setScriptSceneIdx(0);
      }
    }
  };

  const handleCreateStoryFromDirection = async (direction: StoryDirectionChoice) => {
    const saved = await flushBeforeSwitch();
    if (!saved) {
      throw new Error('Could not save current edits before creating a story variant.');
    }
    const parentIdea = await ensureIdeaNode();
    const created = await createNodeForStage('story', parentIdea?.id, direction.title);
    if (!created) {
      throw new Error('Could not create story variant.');
    }
    const total = direction.beats.length;
    const mappedBeats = direction.beats.map((b, idx) => {
      const actIdx =
        total <= 1
          ? 0
          : Math.min(
              DEFAULT_STORY_ACTS.length - 1,
              Math.floor((idx * DEFAULT_STORY_ACTS.length) / total),
            );
      return {
        id: makeWritingId('beat'),
        act: DEFAULT_STORY_ACTS[actIdx],
        title: b.title,
        summary: b.summary,
      };
    });
    const res = await apiJson<{ success: boolean; project: FilmProject }>(
      `/api/projects/${projectRef.current.id}/nodes/${created.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: direction.title,
          artifacts: {
            ...(created.artifacts ?? {}),
            synopsis: direction.synopsis,
            beats: mappedBeats,
          },
        }),
      },
    );
    if (res.project) commitProjectUpdate(res.project);
    setSelectedStoryId(created.id);
    toast.success(`Created story variant "${direction.title}"`);
  };

  const handleDevelopStory = async (ideaNodeId: string) => {
    setDevelopingStory(true);
    try {
      const latestProject = projectRef.current;
      const latestIdea = latestProject.nodes[ideaNodeId] ?? (await ensureIdeaNode());
      if (!latestIdea) return;
      const latestChain = resolveWritingChain(latestProject, latestIdea.id);

      const storyNode = await createNodeForStage(
        'story',
        latestIdea.id,
        `Story ${latestChain.stories.length + 1}`,
      );
      if (!storyNode) return;
      setSelectedStoryId(storyNode.id);

      const a = latestIdea.artifacts ?? {};
      const pitch = (a.pitch ?? latestIdea.prompt ?? '').trim();
      const logLine = typeof a.logLine === 'string' ? a.logLine.trim() : '';
      const dramaticQuestion = typeof a.dramaticQuestion === 'string' ? a.dramaticQuestion.trim() : '';
      const payoff = typeof a.payoff === 'string' ? a.payoff.trim() : '';
      const formatNotes = typeof a.formatNotes === 'string' ? a.formatNotes.trim() : '';
      const tags = Array.isArray(a.tags) ? a.tags : [];
      const hasIdeaInput = Boolean(pitch || logLine || dramaticQuestion || payoff);

      const engine = textModelEngine(storyAction.model?.id);
      if (!storyAction.ready || !engine) {
        toast.warning(storyAction.unavailableReason || 'Choose a text model to develop story.');
      } else if (!hasIdeaInput) {
        toast.warning('Add a premise or logline to auto-develop the story.');
      } else {
        try {
          const gen = await apiJson<{
            success: boolean;
            result?: { synopsis?: string };
            project?: FilmProject;
            error?: string;
          }>('/api/skills/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              skillId: 'skill-story-arc',
              projectId: latestProject.id,
              targetNodeId: storyNode.id,
              autoAttach: true,
              modelEngine: engine,
              modelName: storyAction.model?.modelName,
              input: {
                synopsis: '',
                structure: 'three_act',
                durationSec: latestProject.targetDurationSec,
                targetField: 'all',
                idea: {
                  pitch,
                  logLine,
                  dramaticQuestion,
                  payoff,
                  formatNotes,
                  tags,
                },
              },
            }),
          });
          if (gen.project) commitProjectUpdate(gen.project);
          const updatedStory = gen.project?.nodes?.[storyNode.id];
          if (gen.result?.synopsis?.trim() || updatedStory?.artifacts?.synopsis?.trim()) {
            setStoryViewMode('document');
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not develop story');
        }
      }
      setActiveSection('story');
    } finally {
      setDevelopingStory(false);
    }
  };

  const handleDraftScript = async (storyNodeId: string) => {
    setDraftingScript(true);
    try {
      const latestProject = projectRef.current;
      const latestStory = latestProject.nodes[storyNodeId] ?? (await ensureStoryNode());
      if (!latestStory) return;
      const latestChain = resolveWritingChain(latestProject, selectedIdeaId, latestStory.id);

      const scriptNode = await createNodeForStage(
        'script',
        latestStory.id,
        `Script ${latestChain.scripts.length + 1}`,
      );
      if (!scriptNode) return;
      setSelectedScriptId(scriptNode.id);

      const rawSynopsis = (latestStory.artifacts?.synopsis ?? latestStory.artifacts?.textContent ?? '').trim();
      const beats = readStoryBeats(latestStory);
      const beatsText = beats
        .map((b, i) => `${i + 1}. [${b.act}] ${b.title ? `${b.title}: ` : ''}${b.summary}`.trim())
        .filter(Boolean)
        .join('\n');
      const premise = (
        latestStory.prompt?.trim() ||
        latestChain.activeIdea?.artifacts?.pitch?.trim() ||
        latestStory.title?.trim() ||
        ''
      ).trim();
      const context = rawSynopsis || beatsText || premise;

      const engine = textModelEngine(scriptAction.model?.id);
      if (!scriptAction.ready || !engine) {
        toast.warning(scriptAction.unavailableReason || 'Choose a text model to draft script.');
      } else if (!context) {
        toast.warning('Add a synopsis or story beats before drafting a script.');
      } else {
        const fullSynopsis = [
          rawSynopsis,
          beatsText && rawSynopsis ? `STORY BEATS:\n${beatsText}` : beatsText,
          latestStory.artifacts?.angle ? `Creative angle: ${latestStory.artifacts.angle}` : '',
          latestStory.artifacts?.payoff ? `Intended ending payoff: ${latestStory.artifacts.payoff}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        const storyChars = scriptCharacters(
          undefined,
          latestStory.artifacts?.characters ?? [],
          [...(latestStory.assetBindings ?? []), ...(scriptNode.assetBindings ?? [])]
            .map((b) => latestProject.assets?.[b.assetId])
            .filter((a): a is NonNullable<typeof a> => Boolean(a && a.category === 'character')),
        );

        try {
          const gen = await apiJson<{
            success: boolean;
            result?: { scenes?: ScreenplayScene[] };
            project?: FilmProject;
            error?: string;
          }>('/api/skills/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              skillId: 'skill-screenplay-writer',
              projectId: latestProject.id,
              targetNodeId: scriptNode.id,
              autoAttach: true,
              modelEngine: engine,
              modelName: scriptAction.model?.modelName,
              input: {
                direction: describeTreatment(effectiveTreatment(latestProject, latestStory)),
                premise: (premise || context).slice(0, 4000),
                ...(fullSynopsis ? { synopsis: fullSynopsis.slice(0, 8000) } : {}),
                ...(storyChars.length ? { characters: storyChars } : {}),
                title: latestProject.name,
                mode: latestProject.projectIntent?.mode ?? 'narrative_film',
                genre: latestProject.projectIntent?.genre || '',
                language: latestProject.projectIntent?.language || 'en',
                targetDurationSec: latestProject.targetDurationSec || 45,
              },
            }),
          });
          if (gen.project) commitProjectUpdate(gen.project);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not draft script');
        }
      }
      setActiveSection('script');
      setScriptSceneIdx(0);
    } finally {
      setDraftingScript(false);
    }
  };

  const handleInsertSuggestion = async (
    suggestion: WritingPartnerSuggestion,
    options?: { speakerId?: string },
  ): Promise<boolean> => {
    const previewText = typeof suggestion.previewText === 'string'
      ? suggestion.previewText.trim().slice(0, 4000)
      : '';
    if (!previewText) {
      toast.error('Cannot insert an empty suggestion.');
      return false;
    }

    const allowedFields: Record<WritingSection, readonly string[]> = {
      idea: ['pitch', 'logLine', 'dramaticQuestion', 'payoff', 'notes'],
      story: ['angle', 'synopsis', 'payoff', 'beat'],
      script: ['action', 'dialogue'],
    };
    if (!allowedFields[activeSection].includes(suggestion.targetField)) {
      toast.error(`Suggestion field "${suggestion.targetField}" is not valid for ${activeSection}.`);
      return false;
    }

    const saved = await flushBeforeSwitch();
    if (!saved) {
      toast.error('Could not save current edits before inserting.');
      return false;
    }

    try {
      if (activeSection === 'idea') {
        const target = await ensureIdeaNode();
        if (!target) {
          toast.error('Could not find or create an Idea node.');
          return false;
        }
        const freshTarget = projectRef.current.nodes[target.id] ?? target;
        const a = freshTarget.artifacts ?? {};
        const patchArtifacts: Record<string, unknown> = { ...a };
        if (suggestion.targetField === 'pitch') patchArtifacts.pitch = previewText;
        else if (suggestion.targetField === 'logLine') patchArtifacts.logLine = previewText;
        else if (suggestion.targetField === 'dramaticQuestion') patchArtifacts.dramaticQuestion = previewText;
        else if (suggestion.targetField === 'payoff') patchArtifacts.payoff = previewText;
        else patchArtifacts.notes = [a.notes, previewText].filter(Boolean).join('\n\n');

        const res = await apiJson<{ project?: FilmProject }>(
          `/api/projects/${projectRef.current.id}/nodes/${freshTarget.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ artifacts: patchArtifacts }),
          },
        );
        if (!res.project) {
          toast.error('Could not save inserted Idea suggestion.');
          return false;
        }
        commitProjectUpdate(res.project);
        toast.success('Inserted into Idea');
        return true;
      }

      if (activeSection === 'story') {
        const target = await ensureStoryNode();
        if (!target) {
          toast.error('Could not find or create a Story node.');
          return false;
        }
        const freshTarget = projectRef.current.nodes[target.id] ?? target;
        const a = freshTarget.artifacts ?? {};
        const patchArtifacts: Record<string, unknown> = { ...a };
        if (suggestion.targetField === 'angle') patchArtifacts.angle = previewText;
        else if (suggestion.targetField === 'payoff') patchArtifacts.payoff = previewText;
        else if (suggestion.targetField === 'beat') {
          const existingBeats = readStoryBeats(freshTarget);
          patchArtifacts.beats = [
            ...existingBeats,
            {
              id: makeWritingId('beat'),
              act: DEFAULT_STORY_ACTS[0],
              title: suggestion.title || 'New Beat',
              summary: previewText,
            },
          ];
        } else {
          patchArtifacts.synopsis = [a.synopsis, previewText].filter(Boolean).join('\n\n');
        }

        const res = await apiJson<{ project?: FilmProject }>(
          `/api/projects/${projectRef.current.id}/nodes/${freshTarget.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ artifacts: patchArtifacts }),
          },
        );
        if (!res.project) {
          toast.error('Could not save inserted Story suggestion.');
          return false;
        }
        commitProjectUpdate(res.project);
        toast.success('Inserted into Story');
        return true;
      }

      // Script insertion
      const target = await ensureScriptNode();
      if (!target) {
        toast.error('Could not find or create a Script node.');
        return false;
      }
      const freshTarget = projectRef.current.nodes[target.id] ?? target;
      const existingScenes: ScreenplayScene[] = Array.isArray(freshTarget.artifacts?.scenes)
        ? [...freshTarget.artifacts.scenes]
        : [];
      if (existingScenes.length === 0) {
        toast.info('Add a scene first, then insert screenplay lines.');
        return false;
      }
      const idx = Math.min(scriptSceneIdx, existingScenes.length - 1);
      const scene = existingScenes[idx];

      let newElement: ScreenplayScene['elements'][number];
      if (suggestion.targetField === 'dialogue') {
        const assets = Object.values(projectRef.current.assets ?? {});
        let resolved: { speakerId: string; speaker: string } | undefined;

        if (options?.speakerId) {
          const asset = projectRef.current.assets?.[options.speakerId];
          if (asset && asset.category === 'character') {
            resolved = { speakerId: asset.id, speaker: asset.name.trim().toUpperCase() };
          } else {
            const sceneDialogue = scene.elements.find(
              (el) => el.kind === 'dialogue' && el.speakerId === options.speakerId,
            );
            if (sceneDialogue && sceneDialogue.kind === 'dialogue') {
              resolved = { speakerId: sceneDialogue.speakerId, speaker: sceneDialogue.speaker };
            }
          }
        }

        if (!resolved && suggestion.speaker?.trim()) {
          const wanted = suggestion.speaker.trim().toLowerCase();
          const sceneDialogue = scene.elements.find(
            (el) =>
              el.kind === 'dialogue' &&
              Boolean(el.speakerId) &&
              el.speaker.trim().toLowerCase() === wanted,
          );
          if (sceneDialogue && sceneDialogue.kind === 'dialogue') {
            resolved = { speakerId: sceneDialogue.speakerId, speaker: sceneDialogue.speaker };
          } else {
            const matchingAsset = assets.find(
              (a) => a.category === 'character' && a.name.trim().toLowerCase() === wanted,
            );
            if (matchingAsset) {
              resolved = {
                speakerId: matchingAsset.id,
                speaker: matchingAsset.name.trim().toUpperCase(),
              };
            }
          }
        }

        if (!resolved) {
          toast.error('Select an existing character before inserting dialogue.');
          return false;
        }

        newElement = {
          id: makeWritingId('el'),
          kind: 'dialogue',
          speakerId: resolved.speakerId,
          speaker: resolved.speaker,
          line: previewText,
          channel: 'on_screen',
        };
      } else {
        newElement = {
          id: makeWritingId('el'),
          kind: 'action',
          description: previewText,
        };
      }

      existingScenes[idx] = {
        ...scene,
        elements: [...scene.elements, newElement],
      };
      const res = await apiJson<{ project?: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${freshTarget.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artifacts: {
              ...(freshTarget.artifacts ?? {}),
              scenes: existingScenes,
            },
          }),
        },
      );
      if (!res.project) {
        toast.error('Could not save inserted Script suggestion.');
        return false;
      }
      commitProjectUpdate(res.project);
      toast.success('Inserted into Script');
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not insert suggestion');
      return false;
    }
  };

  // Contextual outline items for left sidebar
  const outlineData = useMemo<{
    title: string;
    items: OutlineItem[];
    variants: VersionNode[];
    activeId?: string;
    variantLabel: string;
  }>(() => {
    if (activeSection === 'idea') {
      return {
        title: 'Idea Sections',
        variantLabel: 'Idea',
        variants: chain.ideas,
        activeId: chain.activeIdea?.id,
        items: [
          { id: 'title', label: 'Title & Cover', onSelect: () => setIdeaScrollTarget('title') },
          { id: 'premise', label: 'Premise & Notes', onSelect: () => setIdeaScrollTarget('premise') },
          { id: 'sharpen', label: 'Sharpen Q&A', onSelect: () => setIdeaScrollTarget('sharpen') },
          { id: 'format', label: 'Format & Mood', onSelect: () => setIdeaScrollTarget('format') },
        ],
      };
    }
    if (activeSection === 'story') {
      const beats = readStoryBeats(chain.activeStory);
      const acts = Array.from(new Set([...DEFAULT_STORY_ACTS, ...beats.map((b) => b.act).filter(Boolean)]));
      return {
        title: 'Story Acts',
        variantLabel: 'Story Variants',
        variants: chain.stories,
        activeId: chain.activeStory?.id,
        items: acts.map((act) => ({
          id: act,
          label: act,
          meta: String(beats.filter((b) => b.act === act).length),
          onSelect: () => {
            setStoryViewMode('beats');
            setStoryScrollAct(act);
          },
        })),
      };
    }
    const scenes: ScreenplayScene[] = Array.isArray(chain.activeScript?.artifacts?.scenes)
      ? chain.activeScript.artifacts.scenes
      : [];
    return {
      title: 'Scenes',
      variantLabel: 'Script Variants',
      variants: chain.scripts,
      activeId: chain.activeScript?.id,
      items: scenes.map((sc, idx) => ({
        id: sc.id,
        label: sc.slugline || `Scene ${idx + 1}`,
        meta: String(idx + 1),
        active: idx === scriptSceneIdx,
        onSelect: () => setScriptSceneIdx(idx),
      })),
    };
  }, [activeSection, chain, scriptSceneIdx]);

  const activeScriptScenes: ScreenplayScene[] = Array.isArray(chain.activeScript?.artifacts?.scenes)
    ? chain.activeScript.artifacts.scenes
    : [];
  const activeScriptScene = activeScriptScenes[Math.min(scriptSceneIdx, Math.max(0, activeScriptScenes.length - 1))];

  const activeSceneSpeakers = useMemo(() => {
    if (!activeScriptScene) return [];
    const seen = new Map<string, { id: string; name: string }>();
    for (const el of activeScriptScene.elements ?? []) {
      if (el.kind === 'dialogue' && el.speakerId && el.speaker.trim() && !seen.has(el.speakerId)) {
        seen.set(el.speakerId, { id: el.speakerId, name: el.speaker.trim() });
      }
    }
    return Array.from(seen.values());
  }, [activeScriptScene]);

  const contextSummary = useMemo(() => {
    const MAX_CONTEXT_SUMMARY = 12000;
    if (activeSection === 'idea') {
      const a = chain.activeIdea?.artifacts ?? {};
      return [
        `Premise: ${a.pitch ?? chain.activeIdea?.prompt ?? ''}`,
        a.logLine ? `Logline: ${a.logLine}` : '',
        a.dramaticQuestion ? `Dramatic question: ${a.dramaticQuestion}` : '',
        a.notes ? `Notes: ${a.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_SUMMARY);
    }
    if (activeSection === 'story') {
      const a = chain.activeStory?.artifacts ?? {};
      return [
        a.angle ? `Angle: ${a.angle}` : '',
        a.synopsis ? `Synopsis: ${a.synopsis}` : '',
        a.payoff ? `Payoff: ${a.payoff}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_SUMMARY);
    }
    if (!activeScriptScene) return 'Empty script';

    const speakerNames = activeSceneSpeakers.map((s) => s.name);
    const elementLines = (activeScriptScene.elements ?? []).map((el) => {
      if (el.kind === 'action') return el.description;
      if (el.kind === 'dialogue') return `${el.speaker}: ${el.line}`;
      if (el.kind === 'silence') return `[SILENCE] ${el.beatNote}`;
      return `[${el.cueType.toUpperCase()}] ${el.description}`;
    });

    return [
      `Scene ${scriptSceneIdx + 1} of ${activeScriptScenes.length}: ${activeScriptScene.slugline}`,
      activeScriptScene.objective ? `Objective: ${activeScriptScene.objective}` : '',
      speakerNames.length > 0 ? `Scene speakers: ${speakerNames.join(', ')}` : '',
      elementLines.length > 0 ? `Scene content:\n${elementLines.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, MAX_CONTEXT_SUMMARY);
  }, [activeSection, chain, activeScriptScene, activeScriptScenes.length, activeSceneSpeakers, scriptSceneIdx]);

  const activeNodeId =
    activeSection === 'idea'
      ? chain.activeIdea?.id
      : activeSection === 'story'
        ? chain.activeStory?.id
        : chain.activeScript?.id;

  const partnerScopeKey = `${activeSection}:${activeNodeId ?? 'none'}:${
    activeSection === 'script' ? activeScriptScene?.id ?? String(scriptSceneIdx) : ''
  }`;

  return (
    <div
      style={getPageBackground()}
      className="relative isolate flex h-screen w-screen flex-col overflow-hidden text-text-primary"
    >
      <AsciiArt appearance={getDefaultStartAppearance()} exclusionStyle="soft" />

      <WritingTopBar
        project={project}
        saveState={saveState}
        activeTab="write"
        onSwitchWorkspace={(tab) => void handleTopSwitch(tab)}
        onExitToProjects={() => void flushBeforeSwitch().then((ok) => { if (ok) onExitToProjects(); })}
        onUpdateProject={commitProjectUpdate}
        onSelectProject={onSelectProject}
        onSaveAs={onSaveAs}
        onOpenProjectSettings={onOpenProjectSettings}
        onOpenExport={onOpenExport}
        onDeleteProject={onDeleteProject}
        onOpenNewProject={onOpenNewProject}
        historyOpen={historyOpen}
        onHistoryChange={onHistoryChange}
        historyContent={historyContent}
        onRetrySave={() => { void onSaveProject(); }}
      />

      {/* Centered Stage Sub-Bar with Left Outline Drawer Trigger */}
      <div
        data-art-exclusion
        className="relative z-20 flex h-11 shrink-0 items-center justify-between border-b border-subtle px-4 sm:px-6"
      >
        <div className="flex w-24 items-center">
          <button
            type="button"
            onClick={() => setOutlineOpen(true)}
            aria-label="Open outline"
            aria-expanded={outlineOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
          >
            <PanelLeftOpen className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Outline</span>
          </button>
        </div>

        <nav aria-label="Writing stages" className="flex h-full items-stretch gap-1 sm:gap-3">
          {(
            [
              { id: 'idea', label: 'Idea' },
              { id: 'story', label: 'Story' },
              { id: 'script', label: 'Script' },
            ] as const
          ).map((stage) => {
            const active = activeSection === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => void handleSelectSection(stage.id)}
                className={`relative flex items-center px-3 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white ${
                  active ? 'text-text-primary' : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <span>{stage.label}</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-text-primary transition-all duration-200 ${
                    active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        <div className="w-24" aria-hidden="true" />
      </div>

      <WritingSidebar
        open={outlineOpen}
        onClose={() => setOutlineOpen(false)}
        activeSection={activeSection}
        outlineTitle={outlineData.title}
        outlineItems={outlineData.items}
        variants={outlineData.variants}
        activeVariantId={outlineData.activeId}
        projectActiveVariantId={
          activeSection === 'story'
            ? project.activeStoryId
            : activeSection === 'script'
              ? project.activeScriptId
              : undefined
        }
        variantLabel={outlineData.variantLabel}
        onSelectVariant={(nodeId) => {
          void flushBeforeSwitch().then((ok) => {
            if (!ok) return;
            if (activeSection === 'idea') setSelectedIdeaId(nodeId);
            else if (activeSection === 'story') setSelectedStoryId(nodeId);
            else {
              setSelectedScriptId(nodeId);
              setScriptSceneIdx(0);
            }
          });
        }}
        onCreateVariant={activeSection === 'idea' ? undefined : () => void handleCreateVariant()}
      />

      <main className="relative z-10 mb-[82px] flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        {activeSection === 'idea' && (
          <IdeaEditor
            project={project}
            ideaNode={chain.activeIdea}
            treatmentNode={chain.treatment}
            onUpdateProject={commitProjectUpdate}
            onEnsureIdeaNode={ensureIdeaNode}
            onFlushSave={flushBeforeSwitch}
            onDevelopStory={handleDevelopStory}
            developingStory={developingStory}
            scrollTarget={ideaScrollTarget}
            partnerPortalEl={ideaPortalEl}
            onOpenPartnerPanel={() => setPartnerExpanded(true)}
          />
        )}

        {activeSection === 'story' && (
          <StoryEditor
            project={project}
            storyNode={chain.activeStory}
            onUpdateProject={commitProjectUpdate}
            onEnsureStoryNode={ensureStoryNode}
            onFlushSave={flushBeforeSwitch}
            onCreateStoryFromDirection={handleCreateStoryFromDirection}
            onDraftScript={handleDraftScript}
            draftingScript={draftingScript}
            viewMode={storyViewMode}
            onViewModeChange={setStoryViewMode}
            scrollAct={storyScrollAct}
          />
        )}

        {activeSection === 'script' && (
          <ScriptEditor
            project={project}
            scriptNode={chain.activeScript}
            onUpdateProject={commitProjectUpdate}
            onEnsureScriptNode={ensureScriptNode}
            onFlushSave={flushBeforeSwitch}
            selectedSceneIndex={scriptSceneIdx}
            onSelectSceneIndex={setScriptSceneIdx}
            onRegisterElementTypeHandler={registerScriptElementTypeHandler}
          />
        )}
      </main>

      <WritingSelectionToolbar
        activeSection={activeSection}
        activeNodeId={activeNodeId}
        onAskAi={handleAskAiSelection}
        onChangeScriptElementType={(elementId, kind) => {
          scriptElementTypeHandlerRef.current?.(elementId, kind);
        }}
      />

      <WritingPartnerPanel
        project={project}
        expanded={partnerExpanded}
        onExpandedChange={setPartnerExpanded}
        activeSection={activeSection}
        activeNodeId={activeNodeId}
        scopeKey={partnerScopeKey}
        contextSummary={contextSummary}
        sceneSpeakers={activeSceneSpeakers}
        onUpdateProject={commitProjectUpdate}
        onInsertSuggestion={handleInsertSuggestion}
        onIdeaPortalMount={setIdeaPortalEl}
        prefillRequest={partnerPrefill}
      />
    </div>
  );
};
