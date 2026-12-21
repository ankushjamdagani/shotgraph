import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VariantCards } from './VariantCards';
import { draftSections, writingHierarchy, type WritingDraft } from './writingBranches';
import { writingIdea } from '../../../../server/src/domain/writing';
import { PanelLeftOpen, Maximize2, Minimize2, Plus, Sparkles } from 'lucide-react';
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
import { PassageAlternatives } from './PassageAlternatives';
import type { PassageEdit } from '../../../../server/src/domain/writing';
import { WritingSelectionToolbar, type SelectionState } from './WritingSelectionToolbar';
import { IdeaEditor } from './IdeaEditor';
import { StoryEditor } from './StoryEditor';
import { ScriptEditor } from './ScriptEditor';
import {
  DEFAULT_STORY_ACTS,
  makeWritingId,
  readStoryBeats,
  resolveWritingChain,
  hasStoryContent,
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
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(() => project.activeStoryId ?? null);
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
  const scriptElementTypeHandlerRef = useRef<((elementId: string, kind: ScriptBeat['kind']) => void) | null>(
    null,
  );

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
      text: `> ${trimmed.slice(0, 3900)}\n\n`,
    });
  }, []);

  const [ideaScrollTarget, setIdeaScrollTarget] = useState<string | null>(null);
  const [storyScrollAct, setStoryScrollAct] = useState<string | null>(null);
  const [scriptSceneIdx, setScriptSceneIdx] = useState(0);

  const [developingStory, setDevelopingStory] = useState(false);
  const [draftingScript, setDraftingScript] = useState(false);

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

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [focus, setFocus] = useState<WritingSection | null>(null);
  const [opened, setOpened] = useState({ story: false, script: false });
  const scroll = useRef<HTMLElement>(null);
  const jump = (section: WritingSection, selector?: string) => {
    setActiveSection(section);
    setFocus((prev) => (prev ? section : null));
    if (section !== 'idea') setOpened((prev) => ({ ...prev, [section]: true }));
    requestAnimationFrame(() => {
      const root = scroll.current?.querySelector('[data-section="' + section + '"]');
      ((selector && root?.querySelector(selector)) || root)?.scrollIntoView({ block: 'start' });
    });
  };
  const remembered = useRef(new Map<string, string>());
  const storyId = chain.activeStory?.id;
  const scriptId = chain.activeScript?.id;
  useEffect(() => {
    if (storyId && scriptId) remembered.current.set(storyId, scriptId);
  }, [storyId, scriptId]);
  const hierarchy = writingHierarchy(project, chain.stories, remembered.current);
  const storyCard = hierarchy.find((item) => item.id === storyId);
  const scriptCard = storyCard?.scripts.find((item) => item.id === scriptId);
  const current: WritingDraft = scriptCard ?? storyCard ?? { id: 'main', name: project.name, active: true };
  const pickDraft = async (d: WritingDraft, section: 'story' | 'script', scene?: number) => {
    if (!(await flushBeforeSwitch())) return;
    setSelectedStoryId(d.storyId ?? null);
    setSelectedScriptId(d.scriptId ?? null);
    setScriptSceneIdx(scene ?? 0);
    setPartnerExpanded(false);
    setSelection(null);
    setOpened({ story: false, script: false });
    jump(section, scene === undefined ? undefined : '[data-scene-index="' + scene + '"]');
  };
  const activateDraft = async () => {
    const latest = projectRef.current;
    const res = await apiJson<{ project: FilmProject }>(
      `/api/projects/${latest.id}/nodes/${current.id}/activate-variant`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: latest.revision ?? 0 }),
      },
    );
    commitProjectUpdate(res.project);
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
            previewDraft: true,
            ...(stage === 'story' && chain.activeStory?.artifacts.writingIdea && chain.activeIdea
              ? { artifacts: { writingIdea: writingIdea(chain.activeIdea) } }
              : {}),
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
    [
      commitProjectUpdate,
      selectedIdeaId,
      selectedStoryId,
      selectedScriptId,
      chain.activeIdea,
      chain.activeStory,
    ],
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

  const createVariant = async (stage: 'story' | 'script', name: string) => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const owner = stage === 'story' ? await ensureIdeaNode() : await ensureStoryNode();
    if (!owner) throw new Error('Could not find the parent of this variant.');
    const created = await createNodeForStage(stage, owner.id, name);
    if (!created) throw new Error('Could not create this variant.');
    setSelectedStoryId(stage === 'story' ? created.id : owner.id);
    setSelectedScriptId(stage === 'script' ? created.id : null);
    setPartnerExpanded(false);
    setScriptSceneIdx(0);
    setOpened({ story: false, script: false });
    jump(stage);
  };

  const branchDraft = async (name: string, edit?: PassageEdit) => {
    if (hierarchy.some((d) => d.name.toLowerCase() === name.toLowerCase()))
      throw new Error('Choose a different name.');
    if (!(await flushBeforeSwitch())) throw new Error('Finish or save the current edit first.');
    const story = await ensureStoryNode();
    if (!story) throw new Error('No story to branch.');
    const latest = projectRef.current;
    const source = resolveWritingChain(latest, selectedIdeaId, story.id, selectedScriptId);
    const res = await apiJson<{ project: FilmProject; storyId: string; scriptId?: string }>(
      `/api/projects/${latest.id}/writing/drafts`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: latest.revision ?? 0,
          name,
          edit,
          storyId: story.id,
          scriptId: source.activeScript?.id,
        }),
      },
    );
    commitProjectUpdate(res.project);
    setSelectedStoryId(res.storyId);
    setSelectedScriptId(res.scriptId ?? null);
    setPartnerExpanded(false);
    toast.success('Opened ' + name + '. The active draft has not changed.');
    if (!edit) {
      setScriptSceneIdx(0);
      jump('story');
    }
    return res;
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
          : Math.min(DEFAULT_STORY_ACTS.length - 1, Math.floor((idx * DEFAULT_STORY_ACTS.length) / total));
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
      const latestIdea =
        resolveWritingChain(latestProject, ideaNodeId, selectedStoryId, selectedScriptId).activeIdea ??
        latestProject.nodes[ideaNodeId] ??
        (await ensureIdeaNode());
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
      const dramaticQuestion = typeof a.dramaticQuestion === 'string' ? a.dramaticQuestion.trim() : '';
      const payoff = typeof a.payoff === 'string' ? a.payoff.trim() : '';
      const formatNotes = [a.notes, a.formatNotes].filter(Boolean).join('\n\n');
      const tags = Array.isArray(a.tags) ? a.tags : [];
      const hasIdeaInput = Boolean(pitch);

      const engine = textModelEngine(storyAction.model?.id);
      if (!storyAction.ready || !engine) {
        toast.warning(storyAction.unavailableReason || 'Choose a text model to develop story.');
      } else if (!hasIdeaInput) {
        toast.warning('Add a premise to auto-develop the story.');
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
                  dramaticQuestion,
                  payoff,
                  formatNotes,
                  tags,
                },
              },
            }),
          });
          if (gen.project) commitProjectUpdate(gen.project);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not develop story');
        }
      }
      jump('story');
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

      const rawSynopsis = (
        latestStory.artifacts?.synopsis ??
        latestStory.artifacts?.textContent ??
        ''
      ).trim();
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
          (latestStory.artifacts?.payoff ?? latestChain.activeIdea?.artifacts.payoff)
            ? `Intended ending payoff: ${latestStory.artifacts.payoff ?? latestChain.activeIdea?.artifacts.payoff}`
            : '',
          ...[latestChain.activeIdea?.artifacts.notes, latestChain.activeIdea?.artifacts.formatNotes]
            .filter(Boolean)
            .map((text) => 'Additional context: ' + text),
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
      jump('script');
      setScriptSceneIdx(0);
    } finally {
      setDraftingScript(false);
    }
  };

  const handleInsertSuggestion = async (
    suggestion: WritingPartnerSuggestion,
    options?: { speakerId?: string },
  ): Promise<boolean> => {
    const previewText =
      typeof suggestion.previewText === 'string' ? suggestion.previewText.trim().slice(0, 4000) : '';
    if (!previewText) {
      toast.error('Cannot insert an empty suggestion.');
      return false;
    }

    const allowedFields: Record<WritingSection, readonly string[]> = {
      idea: ['pitch', 'dramaticQuestion', 'notes'],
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
        const freshTarget = target;
        const a = freshTarget.artifacts ?? {};
        const patchArtifacts: Record<string, unknown> = { ...a };
        if (suggestion.targetField === 'pitch') patchArtifacts.pitch = previewText;
        else if (suggestion.targetField === 'dramaticQuestion') patchArtifacts.dramaticQuestion = previewText;
        else if (suggestion.targetField === 'payoff') patchArtifacts.payoff = previewText;
        else patchArtifacts.notes = [a.notes, previewText].filter(Boolean).join('\n\n');

        const privateStory =
          chain.activeStory?.artifacts.writingIdea &&
          chain.activeStory.id !== projectRef.current.activeStoryId
            ? chain.activeStory.id
            : undefined;
        const res = await apiJson<{ project?: FilmProject }>(
          privateStory
            ? `/api/projects/${project.id}/writing/drafts/${privateStory}/idea`
            : `/api/projects/${projectRef.current.id}/nodes/${freshTarget.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(privateStory ? { idea: patchArtifacts } : { artifacts: patchArtifacts }),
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
              el.kind === 'dialogue' && Boolean(el.speakerId) && el.speaker.trim().toLowerCase() === wanted,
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

  const activeScriptScenes: ScreenplayScene[] = Array.isArray(chain.activeScript?.artifacts?.scenes)
    ? chain.activeScript.artifacts.scenes
    : [];
  const outline: OutlineItem[] = [
    {
      id: 'idea',
      kind: 'idea',
      label: 'Idea',
      active: activeSection === 'idea',
      onSelect: () => jump('idea'),
    },
    {
      id: 'format',
      label: 'Format & mood',
      onSelect: () => {
        jump('idea');
        setIdeaScrollTarget(null);
        requestAnimationFrame(() => setIdeaScrollTarget('format'));
      },
    },
  ];
  if (!hierarchy.length) outline.push({ id: 'story', label: 'Start story', onSelect: () => jump('story') });
  for (const story of hierarchy) {
    const selected = story.id === storyId;
    outline.push({
      id: story.id,
      label: story.name,
      production: story.active,
      kind: 'story',
      active: selected,
      onSelect: () => void pickDraft(story, 'story'),
    });
    if (selected) {
      for (const act of new Set(readStoryBeats(chain.activeStory).map((b) => b.act))) {
        outline.push({
          id: 'act-' + act,
          label: act,
          depth: 1,
          onSelect: () => {
            jump('story');
            setStoryScrollAct(null);
            requestAnimationFrame(() => setStoryScrollAct(act));
          },
        });
      }
    }
    if (!story.scripts.length)
      outline.push({
        id: 'start-' + story.id,
        label: 'Start screenplay',
        depth: 1,
        onSelect: () => void pickDraft(story, 'script'),
      });
    for (const script of story.scripts) {
      outline.push({
        id: script.id,
        label: script.name,
        depth: 1,
        production: script.active,
        kind: 'script',
        active: script.id === scriptId,
        onSelect: () => void pickDraft(script, 'script'),
      });
      if (script.id === scriptId)
        activeScriptScenes.forEach((scene, i) =>
          outline.push({
            id: script.id + scene.id,
            label: scene.slugline || 'Untitled scene',
            depth: 2,
            meta: String(i + 1),
            onSelect: () => void pickDraft(script, 'script', i),
          }),
        );
    }
  }
  const activeScriptScene =
    activeScriptScenes[Math.min(scriptSceneIdx, Math.max(0, activeScriptScenes.length - 1))];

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
        a.dramaticQuestion ? `Dramatic question: ${a.dramaticQuestion}` : '',
        [a.notes, a.formatNotes].filter(Boolean).join('\n\n'),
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
  }, [
    activeSection,
    chain,
    activeScriptScene,
    activeScriptScenes.length,
    activeSceneSpeakers,
    scriptSceneIdx,
  ]);

  const activeNodeId =
    activeSection === 'idea'
      ? chain.activeIdea?.id
      : activeSection === 'story'
        ? chain.activeStory?.id
        : chain.activeScript?.id;

  const partnerScopeKey = `${current.id}:${activeSection}:${activeNodeId ?? 'none'}:${
    activeSection === 'script' ? (activeScriptScene?.id ?? String(scriptSceneIdx)) : ''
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
        onExitToProjects={() =>
          void flushBeforeSwitch().then((ok) => {
            if (ok) onExitToProjects();
          })
        }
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
        onRetrySave={() => {
          void onSaveProject();
        }}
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

        {storyCard && (
          <div className="min-w-0 truncate px-2 text-xs text-text-muted">
            {storyCard.name}
            {scriptCard && ' / ' + scriptCard.name}
            {!current.active && ' · Preview'}
          </div>
        )}
        <button
          className="flex w-24 items-center justify-end gap-2 text-xs text-text-muted hover:text-text-primary"
          onClick={() => {
            setFocus(focus ? null : activeSection);
            requestAnimationFrame(() =>
              scroll.current?.querySelector('[data-section="' + activeSection + '"]')?.scrollIntoView(),
            );
          }}
        >
          {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          {focus ? 'Show all' : 'Focus'}
        </button>
      </div>
      <WritingSidebar
        open={outlineOpen}
        onClose={() => setOutlineOpen(false)}
        outlineTitle={project.name}
        outlineItems={outline}
      />
      <main
        ref={scroll}
        aria-label="Writing document"
        className="relative z-10 mb-[82px] min-h-0 flex-1 overflow-y-auto pb-24"
        onScroll={(e) => {
          const root = e.currentTarget;
          const line = root.getBoundingClientRect().top + root.clientHeight * 0.4;
          const visible = Array.from(root.querySelectorAll<HTMLElement>('[data-section]:not([hidden])'));
          const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
          const section = (
            atEnd ? visible.at(-1) : visible.filter((el) => el.getBoundingClientRect().top <= line).at(-1)
          )?.dataset.section;
          if (section) setActiveSection(section as WritingSection);
        }}
      >
        <section
          data-section="idea"
          aria-label="Idea"
          hidden={!!focus && focus !== 'idea'}
          onFocusCapture={() => setActiveSection('idea')}
          onPointerDownCapture={() => setActiveSection('idea')}
        >
          <IdeaEditor
            project={project}
            ideaNode={chain.activeIdea}
            privateStoryId={
              chain.activeStory?.artifacts.writingIdea && chain.activeStory.id !== project.activeStoryId
                ? chain.activeStory.id
                : undefined
            }
            treatmentNode={chain.treatment}
            onUpdateProject={commitProjectUpdate}
            onEnsureIdeaNode={ensureIdeaNode}
            onFlushSave={flushBeforeSwitch}
            onDevelopStory={handleDevelopStory}
            developingStory={developingStory}
            scrollTarget={ideaScrollTarget}
          />
        </section>
        <section
          data-section="story"
          aria-label="Story"
          hidden={!!focus && focus !== 'story'}
          onFocusCapture={() => setActiveSection('story')}
          onPointerDownCapture={() => setActiveSection('story')}
        >
          <SectionHeader
            title="Story"
            started={!!chain.activeStory || opened.story}
            onStart={() => jump('story')}
            busy={developingStory}
            onGenerate={
              chain.activeIdea?.artifacts.pitch?.trim()
                ? async () => {
                    if (await flushBeforeSwitch()) await handleDevelopStory(chain.activeIdea!.id);
                  }
                : undefined
            }
          />
          {storyCard && (
            <VariantCards
              stage="story"
              project={project}
              drafts={hierarchy}
              current={{ ...storyCard, scriptId }}
              onPick={(d) => void pickDraft(d, 'story')}
              onFlush={flushBeforeSwitch}
              onActivate={activateDraft}
              onCreate={(name) => createVariant('story', name)}
              onBranch={branchDraft}
            />
          )}
          {(chain.activeStory || opened.story) && (
            <StoryEditor
              project={project}
              storyNode={chain.activeStory}
              ideaNode={chain.activeIdea}
              onUpdateProject={commitProjectUpdate}
              onEnsureStoryNode={ensureStoryNode}
              onFlushSave={flushBeforeSwitch}
              onCreateStoryFromDirection={handleCreateStoryFromDirection}
              onReview={() =>
                handleAskAiSelection(
                  'Review the story against this idea and suggest changes. ' +
                    draftSections(project, current)[0],
                )
              }
              onDraftScript={handleDraftScript}
              draftingScript={draftingScript}
              scrollAct={storyScrollAct}
            />
          )}
        </section>
        <section
          data-section="script"
          aria-label="Screenplay"
          hidden={
            focus
              ? focus !== 'script'
              : !(chain.activeStory || opened.story || chain.activeScript || opened.script)
          }
          onFocusCapture={() => setActiveSection('script')}
          onPointerDownCapture={() => setActiveSection('script')}
        >
          <SectionHeader
            title="Screenplay"
            started={!!chain.activeScript || opened.script}
            onStart={() => jump('script')}
            busy={draftingScript}
            onGenerate={
              hasStoryContent(chain.activeStory)
                ? async () => {
                    if (await flushBeforeSwitch()) await handleDraftScript(chain.activeStory!.id);
                  }
                : undefined
            }
          />
          {storyCard && scriptCard && (
            <VariantCards
              stage="script"
              project={project}
              drafts={storyCard.scripts}
              current={scriptCard}
              onPick={(d) => void pickDraft(d, 'script')}
              onFlush={flushBeforeSwitch}
              onActivate={activateDraft}
              onCreate={(name) => createVariant('script', name)}
            />
          )}
          {chain.activeScript?.isStale && (
            <div className="mx-auto flex max-w-[840px] flex-wrap items-center gap-4 px-6 py-4 text-sm">
              <span>{chain.activeScript.staleReason || 'Review the screenplay.'}</span>
              <button
                className="underline"
                onClick={() => {
                  setActiveSection('script');
                  handleAskAiSelection(
                    'Review the screenplay against this story and suggest changes without rewriting it. ' +
                      draftSections(project, current)[1],
                  );
                }}
              >
                Review with AI
              </button>
              <button
                className="underline"
                onClick={async () => {
                  if (!(await flushBeforeSwitch())) return;
                  try {
                    const res = await apiJson<{ project: FilmProject }>(
                      `/api/projects/${project.id}/nodes/${chain.activeScript!.id}`,
                      {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ isStale: false, staleReason: null }),
                      },
                    );
                    commitProjectUpdate(res.project);
                  } catch {
                    toast.error('Could not mark script reviewed.');
                  }
                }}
              >
                Keep current script
              </button>
            </div>
          )}
          {(chain.activeScript || opened.script) && (
            <ScriptEditor
              project={project}
              scriptNode={chain.activeScript}
              onUpdateProject={commitProjectUpdate}
              onEnsureScriptNode={ensureScriptNode}
              selectedSceneIndex={scriptSceneIdx}
              onSelectSceneIndex={setScriptSceneIdx}
              onRegisterElementTypeHandler={registerScriptElementTypeHandler}
            />
          )}
        </section>
      </main>

      {selection && (
        <PassageAlternatives
          selection={selection}
          project={project}
          onClose={() => setSelection(null)}
          onBranch={branchDraft}
        />
      )}
      <WritingSelectionToolbar
        onExplore={setSelection}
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
        prefillRequest={partnerPrefill}
      />
    </div>
  );
};

function SectionHeader({
  title,
  started,
  onStart,
  busy,
  onGenerate,
}: {
  title: string;
  started: boolean;
  onStart: () => void;
  busy: boolean;
  onGenerate?: () => Promise<void>;
}) {
  const story = title === 'Story';
  const card =
    'rounded-xl border border-subtle bg-card px-5 py-4 text-left hover:border-control hover:bg-hover disabled:opacity-60 focus-visible:outline-focus';
  return (
    <div data-art-exclusion className="mx-auto max-w-[840px] border-t border-subtle py-5 max-[900px]:mx-6">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {!started && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            aria-label={'Start ' + title.toLowerCase()}
            onClick={onStart}
            disabled={busy}
            className={card}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Plus size={15} />
              Start {title.toLowerCase()}
            </span>
            <span className="mt-2 block text-sm text-text-muted">
              {story ? 'Write a synopsis or outline key moments.' : 'Open a blank page for your first scene.'}
            </span>
          </button>
          {onGenerate && (
            <button onClick={onGenerate} disabled={busy} className={card}>
              <span className="flex items-center gap-2 text-sm font-medium">
                <Sparkles size={15} />
                {busy ? 'Drafting…' : 'Draft with AI'}
              </span>
              <span className="mt-2 block text-sm text-text-muted">
                {story ? 'Develop your idea into a story.' : 'Turn your story into scenes and dialogue.'}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
