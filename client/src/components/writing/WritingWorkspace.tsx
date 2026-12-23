import { describeStructure, storyText } from '../../../../server/src/domain/story';
import { DraftReminder } from './DraftReminder';
import { IdeaChanged } from './IdeaChanged';
import { briefContext, effectiveBrief, targetRuntimeSec, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { briefChanges } from './briefChanges';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VariantCards, type DeletePreview } from './VariantCards';
import { customLabel, draftSections, lookVariants, writingHierarchy, type WritingDraft, type WritingVariant } from './writingBranches';
import { answersText, withAnswers } from '../../../../server/src/domain/idea';
import { writingIdea } from '../../../../server/src/domain/writing';
import {
  BookOpen,
  Box,
  Clapperboard,
  LayoutGrid,
  Lightbulb,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Scissors,
  ScrollText,
  type LucideIcon,
} from 'lucide-react';
import type { FilmProject, VersionNode } from '../../types';
import { projectSaveState } from '../../services/projectSaveState';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { AsciiArt } from '../ui/ascii-art';
import { getDefaultStartAppearance, getPageBackground } from '../ui/page-background';
import { WorkspaceHeader, type ScriptDraftNoticeSummary, type WorkspaceHeaderShared, type WorkspaceTab } from '../project/WorkspaceHeader';
import { WritingPartnerPanel } from './WritingPartnerPanel';
import { PassageAlternatives } from './PassageAlternatives';
import type { PassageEdit } from '../../../../server/src/domain/writing';
import { WritingSelectionToolbar, type SelectionState } from './WritingSelectionToolbar';
import { IdeaEditor } from './IdeaEditor';
import { StoryEditor } from './StoryEditor';
import { TreatmentSection } from './TreatmentSection';
import { ScriptEditor, type ScriptDraftState } from './ScriptEditor'; import { findAssetByName } from './scriptDraftValidation';
import { ShotRoom } from './ShotRoom';
import { cn } from '../ui/cn';
import { PAGE_FLUSH, PAGE_GRID } from './pageGrid';
import { FilmStage, type FilmStageHandle, type RoomTarget } from './FilmStage';
import type { StageStep } from './stageLayout';
import { FilmStrip } from './FilmStrip';
import { SkippedStep, StepEnd } from './StepEnd';
import { suggestedTreatment } from './suggestedLook';
import type { TreatmentFields } from '../../../../server/src/domain/treatment';
import { clearScriptDraft, loadScriptDraft } from './scriptDraftStorage';
import {
  countWords,
  filmFacts,
  firstClosed,
  openSteps,
  PREMISE_WORDS,
  premiseReady,
  STEP_NEEDS,
  SYNOPSIS_WORDS,
  storyGap,
  storyWords,
  type LockableStep,
  type StoryParts,
} from './stepChecks';
import { collectScriptDraftIssues } from './scriptDraftValidation';
import { cameraSettled, sceneGap, sceneReach } from './sceneSteps';
import { useStageActions } from './useStageActions';
import { SceneShotTools } from './scene/SceneShotTools';
import { SceneStrip } from './scene/SceneStrip';
import { morphRoom } from './roomMorph';
import type { ProjectJob } from '../activity/projectJobs';
import { CombinedTimelineSection } from './CombinedTimelineSection';
import { buildPipelineFlowModel } from './pipelineFlowModel';
import { CastColumn, useCastWidth } from '../cast/CastColumn';
import { CastPanel, castPanelSpace, useCastView } from '../cast/CastPanel';
import { castFor, plansWithout, type CastScope } from '../cast/castModel';
import { CastLinksProvider, type CastLinks } from '../cast/castLinks'; import { useCastActions } from '../cast/useCastActions';
import {
  listStageNodes,
  makeWritingId,
  resolveWritingChain,
  resolveSceneNodeForScriptScene,
  hasScriptContent,
  hasStoryContent,
  storySynopsis,
  type PageSection,
  type WritingSection,
} from './writingUtils';
import type { WritingPartnerSuggestion } from '../../../../server/src/routes/writingPartnerRoutes';
import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';
import { effectiveTreatment, storyTone } from '../../../../server/src/domain/treatment';
import { describeTreatment } from '../../../../server/src/domain/treatmentPrompt';
import { scriptCharacters } from '../../utils/scriptCharacters';
import { addToMiddle, splitSynopsis } from './storyShape';
import type { StoryDirectionChoice } from './useStoryDirections';

interface WritingWorkspaceProps {
  project: FilmProject;
  header: WorkspaceHeaderShared;
  onUpdateProject: (updated: FilmProject) => void;
  onSwitchWorkspace: (tab: WorkspaceTab) => void;
  onMediaDrop?: (nodeId: string, file: File) => void;
  projectJobs?: readonly ProjectJob[];
}

export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
  project,
  header,
  onUpdateProject,
  onSwitchWorkspace,
  onMediaDrop,
  projectJobs,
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

  const [activeSection, setActiveSection] = useState<PageSection>('idea');
  const writingSection: WritingSection = activeSection === 'treatment' ? 'story' : activeSection;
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

  const [scriptSceneIdx, setScriptSceneIdx] = useState(0);
  const [room, setRoom] = useState<RoomTarget | null>(null);
  const [roomSettled, setRoomSettled] = useState(false);
  const stage = useRef<FilmStageHandle>(null);
  const [stageStep, setStageStep] = useState<StageStep>('shots');
  const [railHost, setRailHost] = useState<HTMLElement | null>(null);
  const [timelineActivated, setTimelineActivated] = useState(false);
  const [scriptDraftNotice, setScriptDraftNotice] = useState<ScriptDraftNoticeSummary | null>(null);
  const castWidth = useCastWidth();
  const { view: castView, goTo: setCastView, guard: castGuard, kept: castKept } = useCastView();
  /** The scene or film picked in the column, and where on the page that was. */
  const [castChoice, setCastChoice] = useState<{ at: string; scope: CastScope } | null>(null);
  const openAssetPanel = useCallback((assetId: string | null = null) => {
    setCastView(assetId ? { kind: 'card', assetId } : { kind: 'list' });
  }, [setCastView]);

  const [draftingScript, setDraftingScript] = useState(false);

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

  // Before a script exists there is nothing in it to finish.
  const readScriptDraft = useRef<(() => ScriptDraftState) | undefined>(undefined);
  const registerScriptDraftState = useCallback((read: (() => ScriptDraftState) | undefined) => {
    readScriptDraft.current = read;
  }, []);
  const castActions = useCastActions({
    getProject: () => projectRef.current,
    onUpdate: commitProjectUpdate,
    flush: flushBeforeSwitch,
    scriptDraftState: () => readScriptDraft.current?.() ?? 'saved',
  });

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [opened, setOpened] = useState({ story: false, script: false });
  /** Asks the script's editor to add its first scene as it opens. */
  const [startScript, setStartScript] = useState(false);
  /** The step someone tried to leave before it was finished. */
  const [leftEarly, setLeftEarly] = useState<'idea' | 'story' | null>(null);
  /** What the script still needed when someone tried to plan its shots. */
  const [scriptTodo, setScriptTodo] = useState<string>();
  /** Asks the timeline to play the film from the start. */
  const [watch, setWatch] = useState<{ play: true }>();
  /** How to start the shots, once a script still being saved has reached the page. */
  const [startShots, setStartShots] = useState<'plan' | 'write' | null>(null);
  /** Why the last try to make the next step's content failed. */
  const [stepFailed, setStepFailed] = useState<{ step: 'script'; reason: string } | null>(null);
  /** The premise and story as they are typed. */
  const [typed, setTyped] = useState<{ premise?: string; story?: StoryParts }>({});
  const typedPremise = useCallback((premise: string) => setTyped((prev) => ({ ...prev, premise })), []);
  const typedStory = useCallback((story: StoryParts) => setTyped((prev) => ({ ...prev, story })), []);
  const typedFor = useRef(chain.activeStory?.id);
  useEffect(() => {
    const before = typedFor.current;
    typedFor.current = chain.activeStory?.id;
    // A first save only gives the story being typed its id.
    if (before && before !== chain.activeStory?.id) setTyped((prev) => ({ ...prev, story: undefined }));
  }, [chain.activeStory?.id]);
  const scroll = useRef<HTMLElement>(null);
  /** Brings the action that makes `step` into view. */
  const showEnd = (step: string) => {
    const end = scroll.current?.querySelector(`[data-step-end~="${step}"]`);
    end?.scrollIntoView({ block: 'center' });
    end?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  };
  const jump = async (section: PageSection, target?: string | (() => void)) => {
    // Leaving a room unmounts its panels, so their edits are saved first.
    if (room && !(await flushBeforeSwitch())) return;
    setRoom(null);
    setActiveSection(section);
    if (section === 'edit') {
      setTimelineActivated(true);
    }
    requestAnimationFrame(() => {
      if (typeof target === 'function') {
        target();
        return;
      }
      const root = scroll.current?.querySelector<HTMLElement>('[data-section="' + section + '"]');
      // A blank version has no section yet: it starts from the action that fills it.
      if (root?.hidden) return showEnd(section);
      ((target && root?.querySelector(target)) || root)?.scrollIntoView({ block: 'start' });
    });
  };
  const [navCollapsed, setNavCollapsed] = useNavCollapsed();
  const keepPlace = useRef<(() => void) | null>(null);
  const collapseNav = (collapsed: boolean) => {
    // The text rewraps in its new width, so hold whatever is being looked at where it is.
    const main = scroll.current;
    const edge = (main?.getBoundingClientRect().top ?? 0) + 40;
    const held = Array.from(main?.querySelectorAll<HTMLElement>('[data-section], [data-scene-index], [data-film-stage]') ?? [])
      .filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().top <= edge)
      .at(-1);
    const was = held?.getBoundingClientRect().top ?? 0;
    keepPlace.current = () => {
      if (main && held?.isConnected) main.scrollBy({ top: held.getBoundingClientRect().top - was, behavior: 'instant' });
    };
    setNavCollapsed(collapsed);
  };
  useLayoutEffect(() => {
    const keep = keepPlace.current;
    if (!keep) return;
    keepPlace.current = null;
    keep();
    // Again once the script and the stage have measured themselves.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(keep);
    });
    return () => cancelAnimationFrame(frame);
  }, [navCollapsed]);
  const jumpToScene = (index: number) => {
    // Until its shots are planned, a scene is only in the script.
    if (!steps.scene) return jumpToScript(index);
    setScriptSceneIdx(index);
    void jump('scene', () => stage.current?.showScene(index));
  };
  const jumpToScript = (index: number) => {
    setScriptSceneIdx(index);
    void jump('script', `[data-scene-index="${index}"]`);
  };
  const planScene = (index: number) => {
    setScriptSceneIdx(index);
    if (!steps.scene) return void jump('script', () => showEnd('scene'));
    void jump('scene', () => stage.current?.openScene(index, { panel: 'shots', focusDirection: true }));
  };
  /** The story section was opened to choose a story, and shows the first suggestion as soon as there is one. */
  const [choosingStory, setChoosingStory] = useState(false);
  const storyChoiceShown = useCallback(() => setChoosingStory(false), []);
  /** The step just opened or filled, until the page has shown it. */
  const arriving = useRef<'story' | 'story-suggestions' | 'script' | 'script-written' | null>(null);
  const arrive = () => {
    const step = arriving.current;
    const section = step?.startsWith('story') ? 'story' : 'script';
    if (!step || scroll.current?.querySelector<HTMLElement>(`[data-section="${section}"]`)?.hidden) return;
    arriving.current = null;
    if (step === 'story-suggestions') {
      void jump('story', 'section[aria-label="Suggested stories"]');
      return;
    }
    void jump(section, () => {
      scroll.current?.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' });
      // Scrolls on by itself where the field would still be out of sight.
      if (step === 'story') document.getElementById('write-story-opening')?.focus();
    });
  };
  // Its editor has to be on the page before there is anywhere to go.
  useEffect(arrive);
  /** What the Idea or Story still needs, read as typed: a save that just finished may not have reached the page yet. */
  const gapIn = (step: 'idea' | 'story') => {
    if (step === 'story') return storyGap(typed.story ?? savedStory);
    return premiseReady(typed.premise ?? premise) ? undefined : { field: 'write-idea-premise', todo: STEP_NEEDS.story.todo };
  };
  /** Goes to what an unfinished step still needs. Returns whether there was anything. */
  const showGap = (step: 'idea' | 'story') => {
    const gap = gapIn(step);
    setLeftEarly(gap ? step : null);
    if (!gap) return false;
    const field = document.getElementById(gap.field);
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
    return true;
  };
  /** Goes to what the script still needs before its shots can be planned. Returns whether there was anything. */
  const showScriptGap = () => {
    // Read as typed: a scene that is not finished is kept in the browser, not in the project.
    const typedScenes = loadScriptDraft(projectRef.current.id, scriptDraftKey)?.scenes ?? activeScriptScenes;
    const issue = typedScenes.length ? collectScriptDraftIssues(typedScenes)[0] : { reason: STEP_NEEDS.scene.todo, sceneIndex: 0 };
    setScriptTodo(issue?.reason);
    if (!issue) return false;
    const scene = scroll.current?.querySelector<HTMLElement>(`article[data-scene-index="${issue.sceneIndex}"], [data-section="script"] [data-scene-index="${issue.sceneIndex}"]`);
    const element = 'elementId' in issue && issue.elementId
      ? scene?.querySelector<HTMLElement>(`[data-script-element-id="${CSS.escape(issue.elementId)}"][aria-invalid="true"], [data-script-element-id="${CSS.escape(issue.elementId)}"]`)
      : undefined;
    const field = element ?? scene?.querySelector<HTMLElement>('input, textarea, button') ?? undefined;
    (field ?? scene)?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
    return true;
  };
  /** Opens the story or script to be written by hand. */
  const writeStep = async (step: 'story' | 'script', arrival: 'story' | 'story-suggestions' | 'script' = step) => {
    // A second story or script can be started from any idea, so only the first waits for the step before it.
    const another = step === 'story' ? chain.stories.length > 1 : Boolean(chain.activeScript);
    if (!another && showGap(step === 'story' ? 'idea' : 'story')) return;
    if (!(await flushBeforeSwitch())) return;
    setLeftEarly(null);
    setStepFailed(null);
    if (step === 'script') setStartScript(true);
    arriving.current = arrival;
    if (step === 'story') setChoosingStory(arrival === 'story-suggestions');
    setOpened((prev) => ({ ...prev, [step]: true }));
  };
  const jumpToSection = (id: PanelSectionId) => {
    if (id !== 'idea' && !steps[id]) {
      const first = firstClosed(id, steps);
      if (first === 'story' || first === 'treatment' || first === 'script') {
        if (showGap(first === 'script' ? 'story' : 'idea')) return;
        return void jump(activeSection, () => showEnd(first));
      }
      if (first === 'scene') {
        return void jump('script', () => {
          if (!showScriptGap()) showEnd('scene');
        });
      }
      // The first scene that could move on says what it still needs, or offers its next step.
      const step = first === 'takes' ? 'previs' : 'shots';
      const behind = flowModel.scenes.filter((scene) => step === 'shots' || sceneReach(scene) !== 'shots');
      const scene = behind.find((entry) => sceneGap(entry, step)) ?? behind[0];
      return void jump('scene', () => {
        if (scene && sceneGap(scene, step)) stageActions.showGap(scene, step);
        else if (scene) stageActions.showScene(scene, step);
      });
    }
    // Scenes, Previs and Takes are steps of the one film stage, and Edit starts where its strip lands.
    const step = PANEL_STEPS[id];
    const section = id === 'previs' || id === 'takes' ? 'scene' : id;
    const onStage = step && flowModel.scenes.length > 0;
    return jump(section, onStage ? () => stage.current?.goTo(step) : undefined);
  };
  const openRoom = async (target: RoomTarget, from?: HTMLElement | null) => {
    if (!(await flushBeforeSwitch())) return;
    setScriptSceneIdx(target.sceneIndex);
    if (room) {
      setRoom(target);
      return;
    }
    setRoomSettled(false);
    await morphRoom(
      () => {
        setRoom(target);
        setActiveSection('scene');
      },
      { before: from },
    );
    setRoomSettled(true);
  };
  const closeRoom = async () => {
    if (!room || !(await flushBeforeSwitch())) return;
    await morphRoom(() => setRoom(null), {
      // Fold back into the frame of the shot that was open last, wherever the user went meanwhile.
      after: () => {
        const main = scroll.current;
        const lane = main?.querySelector<HTMLElement>(`[data-lane-index="${room.sceneIndex}"]`);
        const frame = room.planId
          ? lane?.querySelector<HTMLElement>(`[data-shot-frame="${CSS.escape(room.planId)}"]`)
          : null;
        const button = frame?.closest('button') ?? lane?.querySelector('button');
        const at = button?.getBoundingClientRect();
        const page = main?.getBoundingClientRect();
        const seen =
          at && page && button && button.style.visibility !== 'hidden' && at.bottom > page.top && at.top < page.bottom;
        if (!seen) stage.current?.showScene(room.sceneIndex, 'instant');
        // Bring the frame into its row's view before the room lands on it.
        const shelf = frame?.closest<HTMLElement>('[data-shot-shelf]');
        if (shelf && button) {
          const box = shelf.getBoundingClientRect();
          const now = button.getBoundingClientRect();
          shelf.scrollLeft += Math.min(0, now.left - box.left - 16) + Math.max(0, now.right - box.right + 6);
        }
        button?.focus({ preventScroll: true });
        return frame;
      },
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
    setStartScript(false);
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

  const choosePrevis = async (nodeId: string) => {
    if (!(await flushBeforeSwitch())) return;
    const latest = projectRef.current;
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${latest.id}/nodes/${nodeId}/activate-variant`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: latest.revision ?? 0 }),
        },
      );
      commitProjectUpdate(res.project);
    } catch {
      toast.error('Could not switch the previs version.');
    }
  };

  const handleTopSwitch = async (tab: WorkspaceTab) => {
    if (tab === 'linear') return;
    const saved = await flushBeforeSwitch();
    if (!saved) return;
    onSwitchWorkspace(tab);
  };

  const createNodeForStage = useCallback(
    async (
      stage: 'ideation' | 'story' | 'script',
      parentId?: string | null,
      title?: string,
      brief?: CreativeBrief,
    ): Promise<VersionNode | undefined> => {
      const latest = projectRef.current;
      const changes = stage === 'story' && brief
        ? briefChanges(effectiveBrief(latest, resolveAncestorIdea(latest, latest.nodes[parentId ?? ''])), brief)
        : undefined;
      const res = await apiJson<{ success: boolean; node: VersionNode; project: FilmProject }>(
        `/api/projects/${latest.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stage,
            previewDraft: true,
            ...(changes && Object.keys(changes).length ? { creativeBrief: changes } : {}),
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
              err instanceof Error ? err.message : 'Created story, but could not attach the look.',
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

  /** Fields saved at the same moment share one new node, instead of each making its own. */
  const creating = useRef(new Map<string, Promise<VersionNode | undefined>>());
  const createOnce = useCallback((stage: string, create: () => Promise<VersionNode | undefined>) => {
    const running = creating.current.get(stage);
    if (running) return running;
    const started = create().finally(() => creating.current.delete(stage));
    creating.current.set(stage, started);
    return started;
  }, []);

  const ensureIdeaNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const currentChain = resolveWritingChain(
      projectRef.current,
      selectedIdeaId,
      selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeIdea) return currentChain.activeIdea;
    return createOnce('ideation', async () => {
      const created = await createNodeForStage('ideation', null, projectRef.current.name);
      if (created) setSelectedIdeaId(created.id);
      return created;
    });
  }, [createNodeForStage, createOnce, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const ensureStoryNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const idea = await ensureIdeaNode();
    const currentChain = resolveWritingChain(
      projectRef.current,
      idea?.id ?? selectedIdeaId,
      selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeStory) return currentChain.activeStory;
    return createOnce('story', async () => {
      const created = await createNodeForStage('story', idea?.id, 'Story');
      if (created) setSelectedStoryId(created.id);
      return created;
    });
  }, [ensureIdeaNode, createNodeForStage, createOnce, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const ensureScriptNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const story = await ensureStoryNode();
    const currentChain = resolveWritingChain(
      projectRef.current,
      selectedIdeaId,
      story?.id ?? selectedStoryId,
      selectedScriptId,
    );
    if (currentChain.activeScript) return currentChain.activeScript;
    return createOnce('script', async () => {
      const created = await createNodeForStage('script', story?.id, 'Script');
      if (created) setSelectedScriptId(created.id);
      return created;
    });
  }, [ensureStoryNode, createNodeForStage, createOnce, selectedIdeaId, selectedStoryId, selectedScriptId]);

  const allTreatments = useMemo(() => listStageNodes(project, 'treatment'), [project]);
  const looks = useMemo(() => lookVariants(allTreatments, chain.treatment?.id), [allTreatments, chain.treatment?.id]);
  const [switchingTreatment, setSwitchingTreatment] = useState(false);
  const [barShown, setBarShown] = useState(false);

  const ensureTreatmentLinked = useCallback(async (): Promise<boolean> => {
    const latest = projectRef.current;
    const latestChain = resolveWritingChain(latest, selectedIdeaId, selectedStoryId, selectedScriptId);
    const treatment = latestChain.treatment;
    if (!treatment) return false;
    const existingEdge = latestChain.activeStory
      ? Object.values(latest.edges ?? {}).find(
          (e) =>
            e.type === 'treatment' &&
            e.sourceNodeId === treatment.id &&
            e.targetNodeId === latestChain.activeStory!.id,
        )
      : undefined;
    if (existingEdge) return true;
    try {
      const targetStory = latestChain.activeStory ?? (await ensureStoryNode());
      if (!targetStory) return false;
      const fresh = projectRef.current;
      const linked = await apiJson<{ project: FilmProject }>(
        `/api/projects/${fresh.id}/treatment-links`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: fresh.revision ?? 0,
            treatmentId: treatment.id,
            storyId: targetStory.id,
          }),
        },
      );
      commitProjectUpdate(linked.project);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to link the look');
      return false;
    }
  }, [commitProjectUpdate, ensureStoryNode, selectedIdeaId, selectedScriptId, selectedStoryId]);

  const linkLook = async (treatmentId: string, storyId: string) => {
    const latest = projectRef.current;
    const linked = await apiJson<{ project: FilmProject }>(`/api/projects/${latest.id}/treatment-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: latest.revision ?? 0, treatmentId, storyId }),
    });
    commitProjectUpdate(linked.project);
  };

  const handlePickTreatment = async (treatmentId: string) => {
    if (!(await flushBeforeSwitch())) return;
    setSwitchingTreatment(true);
    try {
      const targetStory = await ensureStoryNode();
      if (!targetStory) return;
      await linkLook(treatmentId, targetStory.id);
      void jump('treatment');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to switch the look');
    } finally {
      setSwitchingTreatment(false);
    }
  };

  /** Makes a look for these stories. Without `treatment` it is blank, with no preset. */
  const createLook = async (storyIds: readonly string[], treatment?: TreatmentFields) => {
    const created = await apiJson<{ node: VersionNode; project: FilmProject }>(
      `/api/projects/${projectRef.current.id}/nodes`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: 'treatment', title: 'Look', ...(treatment && { treatment }) }),
      },
    );
    commitProjectUpdate(created.project);
    for (const storyId of storyIds) await linkLook(created.node.id, storyId);
  };

  /** `suggested` starts it from a look that suits the brief. `skipped` leaves it blank and goes on to the story. */
  const handleCreateTreatment = async (start: 'blank' | 'suggested' | 'skipped' = 'blank') => {
    if (!(await flushBeforeSwitch())) return;
    setSwitchingTreatment(true);
    try {
      const targetStory = await ensureStoryNode();
      if (!targetStory) return;
      const latest = projectRef.current;
      const treatment = start === 'suggested'
        ? await suggestedTreatment(effectiveBrief(latest, targetStory), resolveAncestorIdea(latest, targetStory)?.artifacts.pitch)
        : undefined;
      await createLook([targetStory.id], treatment);
      void jump('treatment', start === 'skipped' ? () => showEnd('story') : undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create the look');
    } finally {
      setSwitchingTreatment(false);
    }
  };

  const createVariant = async (stage: 'story' | 'script') => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const owner = stage === 'story' ? await ensureIdeaNode() : await ensureStoryNode();
    if (!owner) throw new Error('Could not find the parent of this variant.');
    const existing = stage === 'story' ? hierarchy : (storyCard?.scripts ?? []);
    const prefix = stage === 'story' ? 'Story ' : 'Script ';
    const used = new Set(existing.map((d) => d.name.trim().toLowerCase()));
    let n = existing.length + 1;
    while (used.has((prefix + n).toLowerCase())) n += 1;
    const name = prefix + n;
    const created = await createNodeForStage(stage, owner.id, name);
    if (!created) throw new Error('Could not create this variant.');
    setSelectedStoryId(stage === 'story' ? created.id : owner.id);
    setSelectedScriptId(stage === 'script' ? created.id : null);
    setPartnerExpanded(false);
    setScriptSceneIdx(0);
    setOpened({ story: false, script: false });
    setStartScript(false);
    jump(stage);
  };

  const renameVariant = async (variant: WritingVariant, name: string) => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const latest = projectRef.current;
    const node = latest.nodes[variant.id];
    const body = customLabel(node) ? { title: name, versionLabel: name } : { title: name };
    const res = await apiJson<{ project: FilmProject }>(
      `/api/projects/${latest.id}/nodes/${variant.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    commitProjectUpdate(res.project);
  };

  const branchDraft = async (
    name: string,
    edit?: PassageEdit,
    sourceVariant?: { storyId?: string; scriptId?: string },
  ) => {
    if (hierarchy.some((d) => d.name.toLowerCase() === name.toLowerCase()))
      throw new Error('Choose a different name.');
    if (!(await flushBeforeSwitch())) throw new Error('Finish or save the current edit first.');
    const story = sourceVariant?.storyId
      ? projectRef.current.nodes[sourceVariant.storyId]
      : await ensureStoryNode();
    if (!story) throw new Error('No story to branch.');
    const latest = projectRef.current;
    const scriptId = sourceVariant
      ? sourceVariant.scriptId
      : resolveWritingChain(latest, selectedIdeaId, story.id, selectedScriptId).activeScript?.id;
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
          scriptId,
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

  const copyNameOf = (variant: WritingVariant, siblings: readonly WritingVariant[]) => {
    const used = new Set(siblings.map((d) => d.name.trim().toLowerCase()));
    const first = `${variant.name} copy`;
    let name = first;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${first} ${n}`;
    return name;
  };

  const copyNode = async (nodeId: string, name: string): Promise<VersionNode> => {
    const latest = projectRef.current;
    const node = latest.nodes[nodeId];
    if (!node) throw new Error('This variant is no longer in the project.');
    const json = (method: string, body: unknown) =>
      ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const res = await apiJson<{ node: VersionNode; project: FilmProject }>(
      '/api/tree/branch',
      json('POST', { projectId: latest.id, parentNodeId: node.id, versionLabel: name, prompt: node.prompt ?? '' }),
    );
    commitProjectUpdate(res.project);
    if (res.node.title !== name) {
      const patched = await apiJson<{ project: FilmProject }>(
        `/api/projects/${latest.id}/nodes/${res.node.id}`,
        json('PATCH', customLabel(res.node) ? { title: name, versionLabel: name } : { title: name }),
      );
      commitProjectUpdate(patched.project);
    }
    return res.node;
  };

  const duplicateVariant = async (variant: WritingVariant, stage: 'story' | 'script') => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const copyName = copyNameOf(variant, stage === 'story' ? hierarchy : (storyCard?.scripts ?? []));

    if (stage === 'story') {
      await branchDraft(copyName, undefined, { storyId: variant.id, scriptId: variant.scriptId });
      return;
    }

    const copy = await copyNode(variant.id, copyName);
    setSelectedScriptId(copy.id);
    setScriptSceneIdx(0);
    setPartnerExpanded(false);
  };

  const previewDeleteVariant = async (variant: WritingVariant): Promise<DeletePreview> => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const latest = projectRef.current;
    const res = await apiJson<{ success: boolean; impact: DeletePreview }>(
      `/api/projects/${latest.id}/graph-deletion`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeIds: [variant.id],
          revision: latest.revision ?? 0,
          action: 'preview',
        }),
      },
    );
    return res.impact;
  };

  /** The copy joins the list. The film keeps the look it has, so its frames are not marked as outdated. */
  const duplicateLook = async (look: WritingVariant) => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    await copyNode(look.id, copyNameOf(look, looks));
  };

  const storiesWithLook = (lookId: string) =>
    Object.values(projectRef.current.edges ?? {})
      .filter((edge) => edge.type === 'treatment' && edge.sourceNodeId === lookId)
      .map((edge) => edge.targetNodeId);
  /** The look that takes over from a deleted one: the one after it, else the one before. */
  const lookAfter = (lookId: string) => {
    const at = looks.findIndex((look) => look.id === lookId);
    return looks[at + 1] ?? looks[at - 1];
  };

  /** A film past its look always has one, so deleting the last leaves a blank one in its place. */
  const needsLook = (storyIds: readonly string[]) =>
    storyIds.some((id) => hasStoryContent(projectRef.current.nodes[id]) || (id === storyId && !showStoryStart));

  const previewDeleteLook = async (look: WritingVariant): Promise<DeletePreview> => {
    const preview = await previewDeleteVariant(look);
    const stories = storiesWithLook(look.id);
    if (!stories.length) return preview;
    const next = lookAfter(look.id);
    if (next) return { ...preview, note: `The film uses this look and will switch to “${next.name}”.` };
    return { ...preview, note: needsLook(stories)
      ? 'The film uses this look. A default look with no preset will take its place. The story and everything after it stay.'
      : 'The film uses this look. You will choose a new one before the story.' };
  };

  const deleteLook = async (look: WritingVariant) => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const stories = storiesWithLook(look.id);
    const next = lookAfter(look.id);
    // The replacement comes first, so a failed step never leaves the film without a look.
    if (next) for (const storyId of stories) await linkLook(next.id, storyId);
    else if (needsLook(stories)) await createLook(stories);
    commitProjectUpdate(await removeNode(look.id));
  };

  const removeNode = async (nodeId: string): Promise<FilmProject> => {
    const latest = projectRef.current;
    const res = await apiJson<{ project: FilmProject }>(`/api/projects/${latest.id}/graph-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeIds: [nodeId], revision: latest.revision ?? 0, action: 'remove' }),
    });
    return res.project;
  };

  const deleteVariant = async (variant: WritingVariant, stage: 'story' | 'script') => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
    const latest = projectRef.current;
    const deletedScriptIds = stage === 'script' ? [variant.id] : variant.scripts.map((s) => s.id);
    const updated = await removeNode(variant.id);
    for (const id of deletedScriptIds) {
      clearScriptDraft(latest.id, id);
    }
    commitProjectUpdate(updated);
    if (stage === 'story' && storyId === variant.id) {
      setSelectedStoryId(null);
      setSelectedScriptId(null);
      setScriptSceneIdx(0);
      setOpened({ story: false, script: false });
      setStartScript(false);
    } else if (stage === 'script' && scriptId === variant.id) {
      setSelectedScriptId(null);
      setScriptSceneIdx(0);
      setOpened({ story: false, script: false });
      setStartScript(false);
    }
  };

  const keepStory = async () => {
    if (!chain.activeStory || !(await flushBeforeSwitch())) return;
    try {
      const res = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${chain.activeStory.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isStale: false, staleReason: null }),
      });
      commitProjectUpdate(res.project);
    } catch {
      toast.error('Could not mark story reviewed.');
    }
  };

  const reviewStory = () => {
    setActiveSection('story');
    handleAskAiSelection('Review the story against this idea and suggest changes. ' + draftSections(project, current)[0]);
  };

  const patchStory = async (id: string, title: string, artifacts: VersionNode['artifacts']) => {
    const res = await apiJson<{ project?: FilmProject }>(`/api/projects/${projectRef.current.id}/nodes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, artifacts }),
    });
    if (res.project) commitProjectUpdate(res.project);
  };

  /** Puts a suggested story in the open one, or in a new one beside it. A story nobody has written in is always filled. */
  const handleCreateStoryFromDirection = async (direction: StoryDirectionChoice, target: 'current' | 'copy') => {
    const saved = await flushBeforeSwitch();
    if (!saved) {
      throw new Error('Could not save current edits before creating a story variant.');
    }
    const parentIdea = await ensureIdeaNode();
    // A story nobody has written in yet is the one to fill.
    const active = chain.activeStory && projectRef.current.nodes[chain.activeStory.id];
    const blank = active && !hasStoryContent(active) && !active.artifacts?.payoff?.trim();
    const filled = active && (blank || target === 'current') ? active : undefined;
    const created = filled ?? await createNodeForStage('story', parentIdea?.id, direction.title, effectiveBrief(projectRef.current, chain.activeStory ?? parentIdea));
    if (!created) {
      throw new Error('Could not create story variant.');
    }
    await patchStory(created.id, direction.title, {
      ...(created.artifacts ?? {}),
      synopsis: direction.synopsis,
      payoff: direction.payoff ?? '',
      angle: direction.angle ?? '',
      structure: active?.artifacts?.structure ?? 'three_act',
      // The suggestion was written for this feel and pace.
      ...storyTone(active),
    });
    if (filled) {
      if (blank) return;
      toast.success(`“${filled.title}” is now “${direction.title}”.`, undefined, 6000, {
        label: 'Undo',
        onClick: () => void (async () => {
          try {
            if (!(await flushBeforeSwitch())) return;
            await patchStory(filled.id, filled.title, { synopsis: '', payoff: '', angle: '', ...(filled.artifacts ?? {}) });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Could not bring the story back.');
          }
        })(),
      });
      return;
    }
    setSelectedStoryId(created.id);
    setSelectedScriptId(null);
    setScriptSceneIdx(0);
    jump('story');
    toast.success(`Opened “${direction.title}” as a new story. ${active ? `“${active.title}” is kept.` : ''}`.trim(), undefined, 6000,
      active && { label: 'Go back', onClick: () => setSelectedStoryId(active.id) });
  };

  const handleDraftScript = async (storyNodeId: string) => {
    setStepFailed(null);
    setDraftingScript(true);
    try {
      const latestProject = projectRef.current;
      const latestStory = latestProject.nodes[storyNodeId] ?? (await ensureStoryNode());
      if (!latestStory) return;
      const latestChain = resolveWritingChain(latestProject, selectedIdeaId, latestStory.id, selectedScriptId);

      const synopsis = storySynopsis(latestStory).trim();
      const engine = textModelEngine(scriptAction.model?.id);
      if (!scriptAction.ready || !engine) {
        setStepFailed({ step: 'script', reason: scriptAction.unavailableReason || 'Choose a text model to write the script.' });
        return;
      }

      const blank = latestChain.activeScript && !hasScriptContent(latestChain.activeScript) ? latestChain.activeScript : undefined;
      const scriptNode = blank ?? await createNodeForStage(
        'script',
        latestStory.id,
        `Script ${latestChain.scripts.length + 1}`,
      );
      if (!scriptNode) return;
      setSelectedScriptId(scriptNode.id);

      const premise = (
        latestStory.prompt?.trim() ||
        latestChain.activeIdea?.artifacts?.pitch?.trim() ||
        latestStory.title?.trim() ||
        ''
      ).trim();

      const storyContext = [
        'Structure: ' + describeStructure(latestStory.artifacts?.structure),
        latestStory.artifacts?.angle ? `Creative angle: ${latestStory.artifacts.angle}` : '',
        answersText(latestChain.activeIdea?.artifacts.ideaTurns)
          ? `Decisions from the idea:\n${answersText(latestChain.activeIdea?.artifacts.ideaTurns)}`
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
        const brief = effectiveBrief(latestProject, latestStory);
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
              creativeBrief: brief,
              direction: describeTreatment(effectiveTreatment(latestProject, latestStory)),
              premise: (premise || synopsis).slice(0, 4000),
              synopsis: storyText({ synopsis, payoff: latestStory.artifacts?.payoff ?? latestChain.activeIdea?.artifacts.payoff }),
              storyContext,
              ...(storyChars.length ? { characters: storyChars } : {}),
              title: latestProject.name,
              genre: brief.genre || '',
              language: brief.language || 'en',
              targetDurationSec: targetRuntimeSec(latestProject, latestStory),
            },
          }),
        });
        if (!gen.success) throw new Error(gen.error || 'Could not write the script.');
        arriving.current = 'script-written';
        setScriptSceneIdx(0);
        if (gen.project) commitProjectUpdate(gen.project);
      } catch (err) {
        setStepFailed({ step: 'script', reason: err instanceof Error ? err.message : 'Could not write the script.' });
      }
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
      story: ['angle', 'synopsis', 'payoff'],
      script: ['action', 'dialogue'],
      scene: ['notes'],
      edit: ['notes'],
    };
    if (!allowedFields[writingSection].includes(suggestion.targetField)) {
      toast.error(`Suggestion field "${suggestion.targetField}" is not valid for ${writingSection}.`);
      return false;
    }

    const saved = await flushBeforeSwitch();
    if (!saved) {
      toast.error('Could not save current edits before inserting.');
      return false;
    }

    try {
      if (writingSection === 'idea') {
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

      if (writingSection === 'story') {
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
        else {
          patchArtifacts.synopsis = addToMiddle(a.synopsis ?? '', previewText, a.structure ?? 'three_act');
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

      // Script & Scene insertion
      if (writingSection === 'scene' || writingSection === 'edit') {
        const sceneTarget = resolveSceneNodeForScriptScene(
          projectRef.current,
          chain.activeScript,
          activeScriptScene?.id,
        );
        if (!sceneTarget) {
          toast.error('Select a saved scene first.');
          return false;
        }
        const existingNotes = sceneTarget.artifacts?.sceneNotes ?? '';
        const nextNotes = [existingNotes, previewText].filter(Boolean).join('\n\n');
        const res = await apiJson<{ project?: FilmProject }>(
          `/api/projects/${projectRef.current.id}/nodes/${sceneTarget.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              artifacts: {
                ...(sceneTarget.artifacts ?? {}),
                sceneNotes: nextNotes,
              },
            }),
          },
        );
        if (!res.project) {
          toast.error('Could not save Scene note.');
          return false;
        }
        commitProjectUpdate(res.project);
        toast.success('Inserted into Scene notes');
        return true;
      }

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
            const matchingAsset = findAssetByName(projectRef.current.assets, wanted, 'character', chain.activeStory?.id);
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
  const activeScriptScene =
    activeScriptScenes[Math.min(scriptSceneIdx, Math.max(0, activeScriptScenes.length - 1))];
  const activeSceneNode = useMemo(
    () => resolveSceneNodeForScriptScene(project, chain.activeScript, activeScriptScene?.id),
    [project, chain.activeScript, activeScriptScene?.id],
  );
  const flowModel = useMemo(
    () => buildPipelineFlowModel(project, chain.activeScript, projectJobs),
    [project, chain.activeScript, projectJobs],
  );

  const stageActions = useStageActions({
    project,
    latest: projectRef,
    flowModel,
    stage,
    onUpdateProject: commitProjectUpdate,
    onFlush: flushBeforeSwitch,
    onOpenShot: (scene, planId) => void openRoom({ sceneIndex: scene.index, planId, step: 'shots' }),
    onEdit: () => void jumpToSection('edit'),
  });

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
    const direction = briefContext(effectiveBrief(project, writingSection === 'idea' ? chain.activeIdea : chain.activeStory));
    const MAX_CONTEXT_SUMMARY = 12000;
    if (writingSection === 'idea') {
      const a = chain.activeIdea?.artifacts ?? {};
      return [
        direction,
        `Premise: ${a.pitch ?? chain.activeIdea?.prompt ?? ''}`,
        answersText(a.ideaTurns) && `Answered questions:\n${answersText(a.ideaTurns)}`,
        a.dramaticQuestion ? `Dramatic question: ${a.dramaticQuestion}` : '',
        [a.notes, a.formatNotes].filter(Boolean).join('\n\n'),
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_SUMMARY);
    }
    if (writingSection === 'story') {
      const a = chain.activeStory?.artifacts ?? {};
      const treatmentDescription =
        activeSection === 'treatment' && chain.treatment?.treatment
          ? describeTreatment(chain.treatment.treatment)
          : '';
      return [
        direction,
        'Structure: ' + describeStructure(a.structure),
        a.angle ? `Angle: ${a.angle}` : '',
        a.synopsis ? `Synopsis: ${a.synopsis}` : '',
        a.payoff ? `Payoff: ${a.payoff}` : '',
        describeTreatment(storyTone(chain.activeStory, chain.activeIdea)),
        treatmentDescription ? `Look: ${treatmentDescription}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_SUMMARY);
    }
    if (writingSection === 'edit') {
      return [
        direction,
        `Combined Cut: ${flowModel.scenes.length} scenes, ${flowModel.totalShots} shots, ${flowModel.totalCutDurationSec.toFixed(1)}s total (target ${targetRuntimeSec(project)}s).`,
        `Ready takes: ${flowModel.readyShots}/${flowModel.totalShots}`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_SUMMARY);
    }
    if (!activeScriptScene) return direction + '\nEmpty script';

    const speakerNames = activeSceneSpeakers.map((s) => s.name);
    const elementLines = (activeScriptScene.elements ?? []).map((el) => {
      if (el.kind === 'action') return el.description;
      if (el.kind === 'dialogue') return `${el.speaker}: ${el.line}`;
      if (el.kind === 'silence') return `[SILENCE] ${el.beatNote}`;
      return `[${el.cueType.toUpperCase()}] ${el.description}`;
    });

    return [
      direction,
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
    writingSection,
    project,
    chain,
    activeScriptScene,
    activeScriptScenes.length,
    activeSceneSpeakers,
    scriptSceneIdx,
    flowModel.scenes.length,
    flowModel.totalShots,
    flowModel.totalCutDurationSec,
    flowModel.readyShots,
  ]);

  const activeNodeId =
    writingSection === 'idea'
      ? chain.activeIdea?.id
      : writingSection === 'story'
        ? chain.activeStory?.id
        : writingSection === 'script'
          ? chain.activeScript?.id
          : writingSection === 'edit'
            ? project.activeWorkingCutId ?? chain.activeScript?.id
            : activeSceneNode?.id;

  const partnerScopeKey = `${current.id}:${writingSection}:${activeNodeId ?? 'none'}:${
    writingSection === 'script' || writingSection === 'scene'
      ? (activeScriptScene?.id ?? String(scriptSceneIdx))
      : ''
  }`;

  const premise = withAnswers(chain.activeIdea?.artifacts.pitch, chain.activeIdea?.artifacts.ideaTurns);
  const synopsis = storySynopsis(chain.activeStory);
  const storyBlank =
    !chain.activeStory ||
    (!hasStoryContent(chain.activeStory) &&
      !chain.activeStory.artifacts?.payoff?.trim() &&
      !chain.activeStory.artifacts?.angle?.trim());
  const scriptDraftKey = chain.activeScript?.id ?? `new-${chain.activeStory?.id ?? project.id}`;
  const hasLocalScriptDraft = useMemo(() => {
    const draft = loadScriptDraft(project.id, scriptDraftKey);
    return Boolean(draft && draft.scenes.length > 0);
  }, [project.id, scriptDraftKey]);
  const scriptBlank = !hasScriptContent(chain.activeScript) && !hasLocalScriptDraft;
  // An editor that was on the page stays there when its text is cleared to be written again.
  const written = useRef(new Set<string>()).current;
  if (storyId && !storyBlank) written.add(storyId);
  if (scriptId && !scriptBlank) written.add(scriptId);
  const showStoryStart = storyBlank && !opened.story && !written.has(storyId ?? '');
  const showScriptStart = scriptBlank && !opened.script && !written.has(scriptId ?? '');
  const steps = openSteps({
    ...filmFacts(project, flowModel),
    hasStory: !showStoryStart,
    hasTreatment: Boolean(chain.treatment),
    hasScript: !showScriptStart,
  });
  const savedStory: StoryParts = {
    ...splitSynopsis(synopsis, chain.activeStory?.artifacts.structure ?? 'three_act'),
    ending: chain.activeStory?.artifacts.payoff ?? chain.activeIdea?.artifacts.payoff ?? '',
  };
  const ideaGap = gapIn('idea');
  const scriptGap = gapIn('story');
  const scriptReady =
    activeScriptScenes.length > 0 && !scriptDraftNotice && collectScriptDraftIssues(activeScriptScenes).length === 0;
  const beginShots = async (how: 'plan' | 'write') => {
    if (showScriptGap()) return;
    if (await flushBeforeSwitch()) setStartShots(how);
  };
  useEffect(() => {
    // What is saved is what gets planned, so this waits for the scenes and not for a draft kept in the browser.
    if (!startShots || !flowModel.scenes.length || flowModel.scenes.some((scene) => !scene.sceneNode)) return;
    setStartShots(null);
    if (startShots === 'plan') void stageActions.planShots(flowModel.scenes);
    else void stageActions.addShot(flowModel.scenes[0]);
  });
  const planningFilm = startShots === 'plan' || stageActions.busy.size > 0;
  /** Planning failed for every scene, so there is still no Scenes step to say so in. */
  const planFailed = stageActions.planError ?? flowModel.scenes.find((scene) => scene.planning?.state === 'failed')?.planning?.error;
  /** Why a closed step is closed. One that only waits for its button needs nothing. */
  const need = (step: LockableStep) => {
    if (steps[step]) return undefined;
    if ((step === 'story' || step === 'treatment') && !ideaGap) return undefined;
    if (step === 'script' && steps.story && !scriptGap) return undefined;
    if (step === 'scene' && steps.script && scriptReady) return undefined;
    return STEP_NEEDS[step].short;
  };
  const setTreatment = {
    label: 'Choose the look',
    onClick: () => {
      if (!showGap('idea')) void handleCreateTreatment('suggested');
    },
  };
  // Every story has a look. Skipping the choice makes a blank one.
  const storyNext = Boolean(chain.treatment);
  const endMessage = (step: 'idea' | 'story', next: 'story' | 'script') =>
    stepFailed?.step === next ? stepFailed.reason : leftEarly === step ? gapIn(step)?.todo : undefined;
  const premiseWords = countWords(typed.premise ?? premise);
  const answers = chain.activeIdea?.artifacts.ideaTurns?.filter((turn) => turn.answer && !turn.skipped).length ?? 0;
  const ideaDetail = answers
    ? `Premise and ${answers} ${answers === 1 ? 'answer' : 'answers'} are enough to start.`
    : 'The premise is enough to start.';
  // The last step on the page ends in a bar, so nothing is left under it. A short page still reaches the window's edge.
  const docked = showStoryStart || showScriptStart || !steps.scene;
  const ends = (here: boolean) => (here ? 'flex w-full flex-1 flex-col' : 'w-full');
  /** Ends the Idea, or the Treatment once there is one. */
  const beforeStory = showStoryStart && (
    <StepEnd
      onShown={setBarShown}
      to={storyNext ? 'story' : 'treatment story'}
      anchor={hierarchy.length > 1 ? 'story' : undefined}
      next={storyNext ? 'Story' : 'Look'}
      ready={!ideaGap}
      readyTitle={storyNext ? 'This film is ready for a story' : 'This idea is ready for a look'}
      readyDetail={storyNext ? undefined : ideaDetail}
      todo={premiseWords ? `${premiseWords} of ${PREMISE_WORDS} words in the premise` : 'Write a premise first'}
      // Only the first story waits for the premise, as in `writeStep`.
      anyway={storyNext && chain.stories.length > 1 ? { label: 'Write it myself', onClick: () => void writeStep('story') } : undefined}
      working={switchingTreatment ? 'Choosing a look…' : undefined}
      message={endMessage('idea', 'story')}
      primary={
        storyNext
          ? {
              label: 'Choose the story',
              onClick: () => {
                if (!showGap('idea')) void writeStep('story', 'story-suggestions');
              },
            }
          : setTreatment
      }
      others={
        storyNext
          ? [{ label: 'Write it myself', onClick: () => void writeStep('story') }]
          : [{ label: 'Skip to the story', onClick: () => { if (!showGap('idea')) void handleCreateTreatment('skipped'); } }]
      }
    />
  );
  // The page of a new project starts where the writing does.
  useEffect(() => {
    if (Object.keys(projectRef.current.nodes).length === 0) {
      document.getElementById('write-idea-premise')?.focus({ preventScroll: true });
    }
  }, []);

  // The strip lands in the Cut section as the timeline itself, so it steps aside there.
  const showStrip = flowModel.scenes.length > 0;
  const inCut = activeSection === 'edit' || (activeSection === 'scene' && stageStep === 'cut');
  const stripHidden = !room && inCut;
  const stripSpace = showStrip && !stripHidden ? 76 : 0;

  // The cast follows the scene being worked on, until the user picks another scene or the whole film.
  const castScene = room
    ? room.sceneIndex
    : (activeSection === 'script' || (activeSection === 'scene' && !inCut)) && flowModel.scenes.length > 0
      ? Math.min(scriptSceneIdx, flowModel.scenes.length - 1)
      : null;
  const castAt = `${room ? 'room' : activeSection}:${castScene ?? 'film'}`;
  if (castChoice && castChoice.at !== castAt) setCastChoice(null);
  const chosenScope = castChoice?.at === castAt ? castChoice.scope : undefined;
  const castScope = useMemo<CastScope>(
    () => chosenScope ?? (castScene === null ? { kind: 'film' } : { kind: 'scene', sceneIndex: castScene }),
    [chosenScope, castScene],
  );
  const castBoundTo = chain.activeScript?.id ?? chain.activeStory?.id;
  const castEntries = useMemo(
    () => castFor(project, flowModel, castScope, castBoundTo),
    [project, flowModel, castScope, castBoundTo],
  );
  const selectedAssetId = castView && castView.kind !== 'list' ? castView.assetId : null;
  const dimmedPlans = useMemo(
    () => (selectedAssetId ? plansWithout(project, flowModel, selectedAssetId) : undefined),
    [project, flowModel, selectedAssetId],
  );

  const [ringedAssetId, setRingedAssetId] = useState<string | null>(null);
  const castLinks = useMemo<CastLinks>(() => {
    // A name found in a scene is looked at in that scene.
    const inScene = (sceneIndex: number | undefined) => {
      if (sceneIndex === undefined) return;
      setScriptSceneIdx(sceneIndex);
      setCastChoice(null);
    };
    return {
      project,
      flow: flowModel,
      openCard: (assetId, sceneIndex) => { inScene(sceneIndex); setCastView({ kind: 'card', assetId }); },
      openList: (sceneIndex, pick) => { inScene(sceneIndex); setCastView({ kind: 'list', pick }); },
      ring: setRingedAssetId,
    };
  }, [project, flowModel, setCastView]);

  return (
    <CastLinksProvider value={castLinks}>
    <div
      style={getPageBackground()}
      className="relative isolate flex min-h-0 w-screen flex-1 flex-col overflow-hidden text-text-primary"
    >
      <AsciiArt appearance={getDefaultStartAppearance()} exclusionStyle="soft" />

      <WorkspaceHeader
        {...header}
        scriptDraftNotice={scriptDraftNotice}
        onJumpToScriptNotice={() => {
          requestAnimationFrame(() => {
            const notice = scroll.current?.querySelector<HTMLElement>('[data-script-draft-status]');
            if (notice) {
              notice.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else {
              scroll.current?.querySelector('[data-section="script"]')?.scrollIntoView({ behavior: 'smooth' });
            }
          });
        }}
        activeTab="linear"
        onOpenCast={castWidth > 0 ? undefined : () => openAssetPanel(null)}
        onSwitchWorkspace={(tab) => void handleTopSwitch(tab)}
        onExitToProjects={() =>
          void flushBeforeSwitch().then((ok) => {
            if (ok) header.onExitToProjects();
          })
        }
        onUpdateProject={commitProjectUpdate}
      />

      <div className="relative min-h-0 flex-1 overflow-clip">
      {/* The cast column takes its width from the page and the shot room; the film strip runs under both. */}
      <div className="absolute inset-y-0 left-0" style={{ right: castWidth }}>
      <main
        ref={scroll}
        inert={room ? true : undefined}
        aria-label="Writing document"
        className="relative isolate h-full overflow-y-auto overflow-x-clip motion-safe:scroll-smooth"
        onScroll={(e) => {
          const root = e.currentTarget;
          const line = root.getBoundingClientRect().top + 112;
          const visible = Array.from(root.querySelectorAll<HTMLElement>('[data-section]:not([hidden])'));
          const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
          // Whoever is typing is in the section they type in, even on a page too short to bring it to the top.
          const field = root.contains(document.activeElement) ? document.activeElement?.closest('input, textarea, select, [contenteditable="true"]') : null;
          const at = field?.getBoundingClientRect();
          const typing =
            at && at.bottom > line && at.top < root.getBoundingClientRect().bottom
              ? field?.closest<HTMLElement>('[data-section]')
              : null;
          const section = (
            typing ? typing : atEnd ? visible.at(-1) : visible.filter((el) => el.getBoundingClientRect().top <= line).at(-1)
          )?.dataset.section;
          if (section) setActiveSection(section as PageSection);
        }}
      >
        <div
          className={`mx-auto grid w-full max-w-[1640px] grid-cols-1 gap-6 px-4 pt-6 sm:px-6 lg:gap-8 ${docked ? 'min-h-full grid-rows-[auto_1fr] lg:grid-rows-1' : 'pb-6'} ${
            navCollapsed ? 'lg:grid-cols-[36px_minmax(0,1fr)]' : 'lg:grid-cols-[228px_minmax(0,1fr)]'
          }`}
        >
          <WritingLeftPanel
            scrollRef={scroll}
            hidden={Boolean(room)}
            collapsed={navCollapsed}
            onCollapse={collapseNav}
            activeSection={
              inCut ? 'edit' : activeSection === 'scene' && stageStep !== 'shots' ? (stageStep as PanelSectionId) : activeSection
            }
            onSelectSection={(section) => jumpToSection(section)}
            sections={[
              {
                id: 'idea',
                title: 'Idea',
              },
              {
                id: 'treatment',
                title: 'Look',
                need: need('treatment'),
                closed: !steps.treatment,
                variantControl: allTreatments.length > 0 && (
                  <VariantCards
                    stage="look"
                    drafts={looks}
                    current={looks.find((look) => look.active)}
                    busy={switchingTreatment}
                    onPick={(look) => void handlePickTreatment(look.id)}
                    onCreate={() => handleCreateTreatment()}
                    onRename={renameVariant}
                    onDuplicate={duplicateLook}
                    onPreviewDelete={previewDeleteLook}
                    onDelete={deleteLook}
                  />
                ),
              },
              {
                id: 'story',
                title: 'Story',
                need: need('story'),
                closed: !steps.story,
                variantControl: (storyCard || opened.story) && (
                  <VariantCards
                    stage="story"
                    drafts={hierarchy}
                    current={storyCard ? { ...storyCard, scriptId } : undefined}
                    busy={draftingScript}
                    onPick={(d) => void pickDraft(d, 'story')}
                    onFlush={flushBeforeSwitch}
                    onActivate={activateDraft}
                    onCreate={() => createVariant('story')}
                    onRename={renameVariant}
                    onDuplicate={(d) => duplicateVariant(d, 'story')}
                    onPreviewDelete={previewDeleteVariant}
                    onDelete={(d) => deleteVariant(d, 'story')}
                  />
                ),
                alerts: chain.activeStory?.isStale ? (
                  <DraftReminder
                    compact
                    source="Idea"
                    draft="story"
                    onReview={reviewStory}
                    onDismiss={keepStory}
                  />
                ) : undefined,
              },
              {
                id: 'script',
                title: 'Script',
                need: need('script'),
                closed: !steps.script,
                variantControl: storyCard && scriptCard && (
                  <VariantCards
                    stage="script"
                    drafts={storyCard.scripts}
                    current={scriptCard}
                    busy={draftingScript}
                    onPick={(d) => void pickDraft(d, 'script')}
                    onFlush={flushBeforeSwitch}
                    onActivate={activateDraft}
                    onCreate={() => createVariant('script')}
                    onRename={renameVariant}
                    onDuplicate={(d) => duplicateVariant(d, 'script')}
                    onPreviewDelete={previewDeleteVariant}
                    onDelete={(d) => deleteVariant(d, 'script')}
                  />
                ),
                alerts:
                  chain.activeScript?.isStale || scriptDraftNotice ? (
                    <>
                      {chain.activeScript?.isStale && (
                        <DraftReminder
                          compact
                          source="Story"
                          draft="screenplay"
                          onReview={() => {
                            setActiveSection('script');
                            handleAskAiSelection(
                              'Review the screenplay against this story and suggest changes without rewriting it. ' +
                                draftSections(project, current)[1],
                            );
                          }}
                          onDismiss={async () => {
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
                        />
                      )}
                      {scriptDraftNotice && (
                        <ScriptNoticeReminder
                          notice={scriptDraftNotice}
                          onJump={() => {
                            const notice = scroll.current?.querySelector<HTMLElement>('[data-script-draft-status]');
                            notice?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                        />
                      )}
                    </>
                  ) : undefined,
              },
              ...(['scene', 'previs', 'takes'] as const).map((id) => ({
                id,
                title: { scene: 'Scenes', previs: 'Previs', takes: 'Takes' }[id],
                need: need(id),
                closed: !steps[id],
                variantControl: steps[id] && flowModel.scenes.length > 0 && (
                  <ol
                    className="relative -mx-2"
                  >
                    {flowModel.scenes.filter((scene) => {
                      const reach = sceneReach(scene);
                      return id === 'scene' || reach === 'takes' || (id === 'previs' && reach === 'previs');
                    }).map((scene) => (
                      <li key={scene.scriptScene.id}>
                        <button
                          type="button"
                          onClick={() =>
                            void jump('scene', () => stage.current?.showShot(scene.index, id === 'scene' ? 'shots' : id))
                          }
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-text-muted transition-colors duration-fast hover:bg-white/[0.07] hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                        >
                          <span className="w-4 shrink-0 font-mono tabular-nums">{scene.index + 1}</span>
                          <span className="min-w-0 flex-1 truncate">{scene.scriptScene.slugline}</span>
                          <span
                            className="shrink-0 font-mono tabular-nums"
                            title={{ scene: 'Shots', previs: 'Shots with their camera settled', takes: 'Shots with a take in the film' }[id]}
                          >
                            {id === 'previs' && `${scene.shots.filter(cameraSettled).length}/`}
                            {id === 'takes' && `${scene.readyTakeCount}/`}
                            {scene.shots.length}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                ),
              })),
              {
                id: 'edit',
                title: 'Edit',
                need: need('edit'),
                closed: !steps.edit,
                variantControl: flowModel.combinedCut.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span>{flowModel.combinedCut.length} clips</span>
                    <span className="font-mono tabular-nums">
                      {flowModel.totalCutDurationSec.toFixed(1)}s
                    </span>
                  </div>
                ),
              },
            ]}
          />

          {/* The room at the end belongs to this column, so the navigation beside it stays put to the last line. */}
          <div className={cn('writing-column min-w-0 space-y-2 overflow-x-clip', docked ? 'flex flex-col' : 'pb-28')}>
            {/* 01 · IDEA */}
            <section
              data-section="idea"
              aria-label="Idea"
              onFocusCapture={() => setActiveSection('idea')}
              onPointerDownCapture={() => setActiveSection('idea')}
              className={ends(Boolean(beforeStory) && !chain.treatment)}
            >
              <IdeaEditor
                onTyped={typedPremise}
                project={project}
                ideaNode={chain.activeIdea}
                privateStoryId={
                  chain.activeStory?.artifacts.writingIdea && chain.activeStory.id !== project.activeStoryId
                    ? chain.activeStory.id
                    : undefined
                }
                onUpdateProject={commitProjectUpdate}
                onEnsureIdeaNode={ensureIdeaNode}
                onFlushSave={flushBeforeSwitch}
              />
              {!chain.treatment && (beforeStory || (
                <SkippedStep to="treatment" action={setTreatment} ready={!ideaGap}
                  working={switchingTreatment ? 'Choosing a look…' : undefined} />
              ))}
            </section>

            {/* 02 · TREATMENT */}
            <section
              data-section="treatment"
              aria-label="Look"
              hidden={!steps.treatment}
              onFocusCapture={() => setActiveSection('treatment')}
              onPointerDownCapture={() => setActiveSection('treatment')}
              className={ends(Boolean(beforeStory && chain.treatment))}
            >
              <div className="border-t border-subtle" />
              <div className="py-6 lg:py-8">
                {chain.treatment && (
                  <TreatmentSection
                    key={chain.treatment.id}
                    project={project}
                    storyNode={chain.activeStory}
                    treatmentNode={chain.treatment}
                    projectJobs={projectJobs}
                    onUpdateProject={commitProjectUpdate}
                    onEnsureLinked={ensureTreatmentLinked}
                  />
                )}
              </div>
              {chain.treatment && beforeStory}
            </section>

            {/* 03 · STORY */}
            <section
              data-section="story"
              aria-label="Story"
              onFocusCapture={() => setActiveSection('story')}
              onPointerDownCapture={() => setActiveSection('story')}
              hidden={showStoryStart}
              // The last section on the page can still reach the top, where its list has room to open.
              className={cn(ends(!showStoryStart && showScriptStart), showScriptStart && 'min-h-[calc(100vh-7rem)]')}
            >
              <div className="border-t border-subtle" />
              {/* No room above: the suggested stories hang from the line. The story's own text keeps its distance. */}
              <div className="pb-6 lg:pb-8">
                {!showStoryStart && (
                  <>
                  {!premiseReady(premise) && chain.activeStory && (
                    <p data-art-exclusion className={`${PAGE_FLUSH} pt-6 text-sm text-text-muted`}>
                      The premise is under {PREMISE_WORDS} words now. This story stays open.
                    </p>
                  )}
                  <StoryEditor
                    onTyped={typedStory}
                    onChooseDirection={handleCreateStoryFromDirection}
                    choosing={choosingStory}
                    onChoiceShown={storyChoiceShown}
                    storyTitles={chain.stories.map((story) => story.title)}
                    notice={chain.activeStory?.isStale && hasStoryContent(chain.activeStory) && (
                      <IdeaChanged reason={chain.activeStory.staleReason} onReview={reviewStory} onKeep={() => void keepStory()} />
                    )}
                    project={project}
                    storyNode={chain.activeStory}
                    ideaNode={chain.activeIdea}
                    onUpdateProject={commitProjectUpdate}
                    onEnsureStoryNode={ensureStoryNode}
                  />
                  </>
                )}
              </div>
              {!showStoryStart && showScriptStart && (
                <StepEnd
                  onShown={setBarShown}
                  to="script"
                  anchor={storyCard && storyCard.scripts.length > 1 ? 'script' : undefined}
                  next="Script"
                  readyTitle="This story is ready for a script"
                  ready={!scriptGap}
                  todo={storyWords(typed.story ?? savedStory) ? `${storyWords(typed.story ?? savedStory)} of ${SYNOPSIS_WORDS} words` : 'Write the story first'}
                  anyway={chain.activeScript ? { label: 'Write it myself', onClick: () => void writeStep('script') } : undefined}
                  working={draftingScript ? 'Writing the script…' : undefined}
                  message={endMessage('story', 'script')}
                  failed={stepFailed?.step === 'script'}
                  primary={{
                    label: 'Generate the script',
                    onClick: () => {
                      if (showGap('story')) return;
                      void (async () => {
                        if (!(await flushBeforeSwitch())) return;
                        const story = chain.activeStory ?? (await ensureStoryNode());
                        if (story) await handleDraftScript(story.id);
                      })();
                    },
                  }}
                  others={[{ label: 'Write it myself', onClick: () => void writeStep('script') }]}
                />
              )}
            </section>

            {/* 04 · SCREENPLAY */}
            <section
              data-section="script"
              aria-label="Screenplay"
              hidden={showScriptStart}
              onFocusCapture={() => setActiveSection('script')}
              onPointerDownCapture={() => setActiveSection('script')}
              className={cn('relative', ends(!showScriptStart && !steps.scene))}
            >
              <div className="border-t border-subtle" />
              {/* The script puts its scenes' cards here, beside them; the film stage below takes them over. The page
                  starts as far from the top as the cards stay when they stick. */}
              <div ref={setRailHost} data-art-exclusion className="absolute inset-x-0 top-0 z-10 h-0" />
              <div className={`pt-6 pb-6 lg:pb-8 ${PAGE_GRID}`}>
                {!showScriptStart && (
                  <ScriptEditor
                    key={chain.activeStory?.id}
                    story={chain.activeStory}
                    project={project}
                    scriptNode={chain.activeScript}
                    onUpdateProject={commitProjectUpdate}
                    onEnsureScriptNode={ensureScriptNode}
                    railHost={railHost}
                    selectedSceneIndex={scriptSceneIdx}
                    onSelectSceneIndex={setScriptSceneIdx}
                    onRegisterElementTypeHandler={registerScriptElementTypeHandler}
                    onDraftNoticeChange={setScriptDraftNotice}
                    onRegisterDraftState={registerScriptDraftState}
                    startBlank={startScript}
                    onStarted={() => setStartScript(false)}
                  />
                )}
              </div>
              {!showScriptStart && !steps.scene && (
                <StepEnd
                  onShown={setBarShown}
                  to="scene"
                  next="Scenes"
                  readyTitle="This script is ready for its shots"
                  todo={'Finish the script first'}
                  ready={scriptReady}
                  working={planningFilm ? 'Planning the shots…' : undefined}
                  message={planFailed ?? (scriptReady ? undefined : scriptTodo)}
                  failed={Boolean(planFailed)}
                  primary={{
                    label: 'Plan the shots',
                    onClick: () => void beginShots('plan'),
                  }}
                  others={[
                    {
                      label: 'Write it myself',
                      onClick: () => void beginShots('write'),
                    },
                  ]}
                />
              )}
            </section>

            {/* 05 · SCENES: one pinned stage; scrolling walks it from shots to previs to takes and into the cut .
                The section starts where the script ends, though its stage reaches up behind the script. */}
            <section
              data-section="scene"
              aria-label="Scenes"
              hidden={!steps.scene}
              onFocusCapture={() => setActiveSection('scene')}
              onPointerDownCapture={() => setActiveSection('scene')}
              // `flow-root` would show the section even while it is hidden, as a blank stretch of page.
              className={steps.scene ? 'flow-root w-full' : 'w-full'}
            >
              <div data-art-exclusion>
                <FilmStage
                  ref={stage}
                  project={project}
                  withEdit={steps.edit}
                  actions={stageActions}
                  active={!room}
                  flowModel={flowModel}
                  scrollRef={scroll}
                  railHost={railHost}
                  onOpenRoom={(target, from) => void openRoom(target, from)}
                  onOpenScript={jumpToScript}
                  onStep={setStageStep}
                  onChoosePrevis={(id) => void choosePrevis(id)}
                  onFlushScene={flushBeforeSwitch}
                  dimmed={dimmedPlans}
                  renderScene={(scene, { panel, focusDirection }) =>
                    room ? null : panel === 'shots' ? (
                      <SceneShotTools
                        key={scene.sceneNode?.id ?? scene.scriptScene.id}
                        project={project}
                        scriptNode={chain.activeScript}
                        scene={scene}
                        autoFocusDirection={focusDirection}
                        onUpdateProject={commitProjectUpdate}
                      />
                    ) : (
                      <SceneStrip
                        key={scene.sceneNode?.id ?? scene.scriptScene.id}
                        project={project}
                        scriptNode={chain.activeScript}
                        scriptScenes={activeScriptScenes}
                        scene={scene}
                        onUpdateProject={commitProjectUpdate}
                        onEditInScript={jumpToScript}
                        onOpenAsset={openAssetPanel}
                      />
                    )
                  }
                />
              </div>
            </section>

            {/* 06 · COMBINED EDIT & TIMELINE */}
            <section
              data-section="edit"
              aria-label="Edit and Timeline"
              hidden={!steps.edit}
              onFocusCapture={() => setActiveSection('edit')}
              onPointerDownCapture={() => setActiveSection('edit')}
              className="w-full"
            >
              <div className="border-t border-subtle" />
              <div className="py-8 lg:py-10">
                {/* Opening the editor saves a cut, so it waits for a planned scene. */}
                {steps.edit && <CombinedTimelineSection
                  project={project}
                  flowModel={flowModel}
                  forceActivate={timelineActivated || activeSection === 'edit'}
                  request={watch}
                  onUpdateProject={commitProjectUpdate}
                  onInspectSource={(nodeId, beatId) => {
                    const node = project.nodes[nodeId];
                    if (!node) return;
                    if (node.stage === 'script' && beatId) {
                      const sceneIdx = activeScriptScenes.findIndex((sc) =>
                        sc.elements?.some((el) => el.id === beatId),
                      );
                      if (sceneIdx >= 0) {
                        setScriptSceneIdx(sceneIdx);
                        jump('script', `[data-scene-index="${sceneIdx}"]`);
                      } else {
                        jump('script');
                      }
                      return;
                    }
                    const targetShot =
                      node.stage === 'shot'
                        ? node
                        : node.stage === 'footage' && node.parentId
                          ? project.nodes[node.parentId]
                          : undefined;
                    if (targetShot?.stage === 'shot') {
                      const sceneMatch = flowModel.scenes.find((s) =>
                        s.shots.some(
                          (shot) =>
                            shot.shotNode?.id === targetShot.id ||
                            shot.plan?.linkedShotId === targetShot.id,
                        ),
                      );
                      if (sceneMatch) {
                        const shotMatch = sceneMatch.shots.find(
                          (shot) =>
                            shot.shotNode?.id === targetShot.id ||
                            shot.plan?.linkedShotId === targetShot.id,
                        );
                        void openRoom({
                          sceneIndex: sceneMatch.index,
                          planId: shotMatch?.plan?.id ?? null,
                          step: 'shots',
                        });
                        return;
                      }
                    }
                    const sceneMatch = flowModel.scenes.find(
                      (s) => s.sceneNode?.id === node.id || (node.sceneId && s.sceneNode?.sceneId === node.sceneId),
                    );
                    if (sceneMatch) {
                      jumpToScene(sceneMatch.index);
                    }
                  }}
                  onOpenExport={header.onOpenExport}
                />}
              </div>
            </section>
          </div>
        </div>
      </main>
      {room && (
        <ShotRoom
          project={project}
          scriptNode={chain.activeScript}
          scriptScenes={activeScriptScenes}
          flowModel={flowModel}
          target={room}
          settled={roomSettled}
          onTargetChange={(target) => {
            setScriptSceneIdx(target.sceneIndex);
            setRoom(target);
          }}
          onClose={() => void closeRoom()}
          onAskAi={() => setPartnerExpanded(true)}
          onUpdateProject={commitProjectUpdate}
          onFlushSave={flushBeforeSwitch}
          onMediaDrop={onMediaDrop}
          onPlanScene={planScene}
          sceneStrip={
            flowModel.scenes[room.sceneIndex] && (
              <SceneStrip
                project={project}
                scriptNode={chain.activeScript}
                scriptScenes={activeScriptScenes}
                scene={flowModel.scenes[room.sceneIndex]}
                onUpdateProject={commitProjectUpdate}
                onEditInScript={jumpToScript}
                onOpenAsset={openAssetPanel}
              />
            )
          }
        />
      )}
      </div>
      {castWidth > 0 && (
        <CastColumn
          project={project}
          entries={castEntries}
          scope={castScope}
          scenes={flowModel.scenes}
          onScope={(scope) => setCastChoice({ at: castAt, scope })}
          selectedId={selectedAssetId} ringedId={ringedAssetId}
          onSelect={(assetId) => setCastView(assetId === selectedAssetId ? null : { kind: 'card', assetId })}
          listOpen={castView?.kind === 'list'}
          onOpenList={() => setCastView(castView?.kind === 'list' ? null : { kind: 'list' })}
          bottom={stripSpace}
        />
      )}
      <CastPanel
        project={project}
        flow={flowModel}
        scope={castScope}
        view={castView}
        onView={setCastView}
        guard={castGuard}
        kept={castKept}
        actions={castActions}
        onUpdateProject={commitProjectUpdate}
        onOpenShot={(sceneIndex, planId) => void openRoom({ sceneIndex, planId, step: 'plan' })}
        right={castWidth}
        bottom={stripSpace}
      />
      {showStrip && (
        <FilmStrip
          project={project}
          flowModel={flowModel}
          sceneIndex={room?.sceneIndex ?? null}
          planId={room?.planId ?? null}
          hidden={stripHidden}
          dimmed={dimmedPlans}
          onOpenRoom={(target, from) => void openRoom(target, from)}
          onPlanScene={planScene}
          onSelectScene={jumpToScene}
          onWatch={
            steps.edit && !room
              ? () => {
                  setWatch({ play: true });
                  void jump('edit', () => stage.current?.goTo('cut'));
                }
              : undefined
          }
        />
      )}
      </div>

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
        activeSection={writingSection}
        activeNodeId={activeNodeId}
        onAskAi={handleAskAiSelection}
        onChangeScriptElementType={(elementId, kind) => {
          scriptElementTypeHandlerRef.current?.(elementId, kind);
        }}
      />

      <WritingPartnerPanel
        project={project}
        // Beside an open cast panel there is room for both only on a wide screen.
        expanded={partnerExpanded && !(castView && window.innerWidth < 1280)}
        onExpandedChange={setPartnerExpanded}
        activeSection={writingSection}
        activeNodeId={activeNodeId}
        scopeKey={partnerScopeKey}
        contextSummary={contextSummary}
        sceneSpeakers={activeSceneSpeakers}
        onUpdateProject={commitProjectUpdate}
        onInsertSuggestion={handleInsertSuggestion}
        prefillRequest={partnerPrefill}
        raised={showStrip && !stripHidden}
        aboveBar={barShown}
        hideLauncher={room !== null}
        rightInset={castWidth + castPanelSpace(castView)}
      />
    </div>
    </CastLinksProvider>
  );
};

/** The left navigation splits the film stage into its steps. */
type PanelSectionId = PageSection | 'previs' | 'takes';
const PANEL_STEPS: Partial<Record<PanelSectionId, StageStep>> = {
  scene: 'shots',
  previs: 'previs',
  takes: 'takes',
  edit: 'cut',
};

interface WritingPanelSection {
  id: PanelSectionId;
  title: string;
  /** Set while the step is closed: what it waits for. */
  need?: string;
  /** Not reached yet: listed, but faded. */
  closed?: boolean;
  variantControl?: React.ReactNode;
  alerts?: React.ReactNode;
}

const PANEL_ICONS: Record<PanelSectionId, LucideIcon> = {
  idea: Lightbulb,
  story: BookOpen,
  treatment: Palette,
  script: ScrollText,
  scene: LayoutGrid,
  previs: Box,
  takes: Clapperboard,
  edit: Scissors,
};

const NAV_COLLAPSED = 'shotgraph.linearNavCollapsed';
/** Below this the navigation starts collapsed, to leave the room to the page. */
const NAV_OPEN_FROM = '(min-width: 1440px)';
/** Below this it lies above the page instead, always open. */
const NAV_BESIDE = '(min-width: 1024px)';

/** Follows the window until the user picks, then keeps their choice. */
function useNavCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [choice, setChoice] = useState(() => {
    try {
      const saved = localStorage.getItem(NAV_COLLAPSED);
      return saved === null ? null : saved === 'true';
    } catch {
      return null;
    }
  });
  const matches = () => ({
    roomy: window.matchMedia(NAV_OPEN_FROM).matches,
    beside: window.matchMedia(NAV_BESIDE).matches,
  });
  const [screen, setScreen] = useState(matches);
  useEffect(() => {
    const queries = [NAV_OPEN_FROM, NAV_BESIDE].map((query) => window.matchMedia(query));
    const update = () => setScreen(matches());
    queries.forEach((query) => query.addEventListener('change', update));
    return () => queries.forEach((query) => query.removeEventListener('change', update));
  }, []);
  const choose = (collapsed: boolean) => {
    setChoice(collapsed);
    try {
      localStorage.setItem(NAV_COLLAPSED, String(collapsed));
    } catch {
      // Private windows may refuse; the choice then lasts until the page closes.
    }
  };
  return [screen.beside && (choice ?? !screen.roomy), choose];
}

const ICON_BUTTON =
  'rounded-lg text-text-muted transition-colors duration-fast hover:bg-white/[0.07] hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

/** Height of a closed section in the left navigation. */
const NAV_ROW = 42;

/**
 * The left navigation follows the page. A section waits at the foot of the list until its content reaches it,
 * rides up level with the content's top edge, and stays under the sections before it. Its details have the
 * space down to the next section, so they open on the way up and close as the next one arrives.
 */
function WritingLeftPanel({
  scrollRef,
  hidden,
  collapsed,
  onCollapse,
  activeSection,
  onSelectSection,
  sections,
}: {
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Keeps its place under the shot room, which covers the page but not this panel's layer. */
  hidden: boolean;
  /** Down to a strip of icons. */
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  activeSection: PanelSectionId;
  onSelectSection: (section: PanelSectionId) => void;
  sections: WritingPanelSection[];
}) {
  const navRef = useRef<HTMLElement>(null);
  const syncRef = useRef<() => void>(() => {});
  const visible = sections;
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  // Not a layout effect: the page around this panel is attached after it.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const nav = navRef.current;
      if (!nav) return;
      const rows = Array.from(nav.querySelectorAll<HTMLElement>('[data-nav-section]'));
      const bodies = rows.map((row) => row.querySelector<HTMLElement>('[data-nav-body]'));
      if (window.innerWidth < 1024) {
        rows.forEach((row, k) => {
          row.style.transform = '';
          bodies[k]?.removeAttribute('style');
        });
        return;
      }
      const frame = nav.getBoundingClientRect();
      const needs = bodies.map((body) => body?.scrollHeight ?? 0);
      const contents = rows.map((row) => {
        const id = row.dataset.navSection;
        return Array.from(
          scroller.querySelectorAll<HTMLElement>(`[data-step-anchor="${id}"], [data-section="${id}"]`),
        ).find((el) => el.getClientRects().length > 0);
      });
      const wanted = rows.map((row, k) => {
        const content = contents[k];
        if (!content) return undefined;
        const level = content.getBoundingClientRect().top - frame.top;
        // On a page too short to bring the section in use to the top, its details still get their space. So does the
        // list of versions while a blank one is open, whose bar can lie lower than this list ends.
        const kept = content.dataset.stepEnd
          ? needs[k]
          : row.querySelector('[aria-current]')
            ? Math.min(needs[k], Math.max(0, frame.height - level) * 2)
            : 0;
        return Math.min(frame.height - (rows.length - k) * NAV_ROW - kept, level);
      });
      const tops: number[] = [];
      rows.forEach((_, k) => {
        // A step not on the page rides just above the next one that is, or waits at the foot of the list.
        const next = wanted.findIndex((top, i) => i >= k && top !== undefined);
        const top = next < 0 ? frame.height - (rows.length - k) * NAV_ROW : wanted[next]! - (next - k) * NAV_ROW;
        tops.push(k === 0 ? 0 : Math.max(k * NAV_ROW, tops[k - 1] + NAV_ROW, top));
      });
      rows.forEach((row, k) => {
        const room = Math.max(0, (tops[k + 1] ?? frame.height) - tops[k] - NAV_ROW);
        row.style.transform = `translateY(${tops[k].toFixed(1)}px)`;
        row.toggleAttribute('data-open', room > NAV_ROW / 2);
        const body = bodies[k];
        if (!body) return;
        body.style.maxHeight = `${room.toFixed(1)}px`;
        body.style.visibility = room > 8 ? '' : 'hidden';
        // Menus inside may hang out of a section that has all the space it needs.
        body.style.overflowY = needs[k] <= room + 1 ? 'visible' : 'auto';
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };
    syncRef.current = sync;
    sync();
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    scroller.addEventListener('scroll', schedule, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
    };
  }, [scrollRef]);

  // A section's details may have changed size.
  useLayoutEffect(() => syncRef.current());

  return (
    // Above the page beside it, because its menus open over the text.
    <aside data-art-exclusion aria-label="Writing sections" className={`relative lg:sticky lg:top-6 lg:z-20 lg:self-start ${hidden ? 'invisible' : ''}`}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        onClick={() => onCollapse(!collapsed)}
        className={`absolute right-0 top-0 z-10 hidden size-9 items-center lg:flex ${collapsed ? 'justify-center' : 'justify-end'} ${ICON_BUTTON}`}
      >
        <ToggleIcon className="size-4" aria-hidden="true" />
      </button>
      {collapsed ? (
        <nav className="flex flex-col gap-1 pt-11">
          {visible.map((section) => {
            const Icon = PANEL_ICONS[section.id];
            const active = activeSection === section.id;
            return (
              <button
                key={section.id}
                type="button"
                aria-label={section.title}
                aria-current={active ? 'location' : undefined}
                aria-description={section.need}
                title={section.need ? `${section.title}: ${section.need.toLowerCase()}` : section.title}
                onClick={() => onSelectSection(section.id)}
                className={`relative flex size-9 items-center justify-center ${ICON_BUTTON} ${active ? 'bg-white/[0.07]' : ''} ${section.closed ? '' : '!text-text-primary'}`}
              >
                <Icon className="size-4" aria-hidden="true" />
                {section.alerts && (
                  <span role="img" className="absolute right-1 top-1 size-1.5 rounded-full bg-warning" aria-label="Alert" />
                )}
              </button>
            );
          })}
        </nav>
      ) : (
      <nav ref={navRef} className="relative flex flex-col gap-3 lg:block lg:h-[calc(100vh-12.25rem)]">
        {visible.map((section, k) => {
          const active = activeSection === section.id;
          return (
            <div
              key={section.id}
              data-nav-section={section.id}
              style={{ zIndex: visible.length - k }}
              className={`group/nav w-full lg:absolute lg:inset-x-0 lg:top-0 pt-2.5 ${k > 0 ? 'border-t border-subtle' : ''}`}
            >
              <div className={`flex h-6 items-center justify-between gap-2 ${k === 0 ? 'lg:pr-9' : ''}`}>
                <h2 className="min-w-0 flex-1">
                  <button
                    type="button"
                    aria-current={active ? 'location' : undefined}
                    aria-description={section.need}
                    onClick={() => onSelectSection(section.id)}
                    title={section.need}
                    className={`w-full rounded-md text-left text-sm font-medium ${section.closed ? 'text-text-muted' : 'text-text-primary'} transition-colors duration-fast ease-studio hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus group-data-[open]/nav:font-semibold`}
                  >
                    {section.title}
                  </button>
                </h2>
                {section.alerts && (
                  <>
                    <span
                      className="size-1.5 rounded-full bg-warning group-data-[open]/nav:hidden"
                      aria-label="Alert"
                    />
                    <div className="hidden shrink-0 items-center gap-1.5 group-data-[open]/nav:flex">{section.alerts}</div>
                  </>
                )}
              </div>
              <div
                data-nav-body
                className={`[scrollbar-width:thin] lg:max-h-0 lg:overflow-hidden ${active ? '' : 'max-lg:hidden'}`}
              >
                <div className="space-y-3 pb-3 pt-2">
                  {section.variantControl && (
                    <div className="border-t border-subtle/60 pt-2.5">{section.variantControl}</div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </nav>
      )}
    </aside>
  );
}

function ScriptNoticeReminder({
  notice,
  onJump,
}: {
  notice: ScriptDraftNoticeSummary;
  onJump: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const isWarning = notice.tone === 'warning';

  return (
    <div
      ref={rootRef}
      data-script-draft-status={notice.statusKey ?? 'local-draft'}
      className="relative inline-flex items-center"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={notice.label}
        title={notice.label}
        onClick={() => {
          if (notice.detail || (notice.actions && notice.actions.length > 0)) {
            setOpen((v) => !v);
          } else {
            onJump();
          }
        }}
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1.5 font-mono text-xs font-medium tabular-nums transition focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus ${
          isWarning
            ? 'border-warning/35 bg-warning/15 text-warning hover:bg-warning/25'
            : 'border-subtle bg-card text-text-muted hover:bg-hover hover:text-text-primary'
        }`}
      >
        <span>{notice.count ?? 1}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={notice.label}
          className="absolute left-0 top-full z-30 mt-2 w-72 rounded-lg border border-subtle bg-surface p-3 text-xs shadow-dialog"
        >
          <p className="font-medium text-text-primary">
            {notice.detail || notice.label}
          </p>
          {notice.actions && notice.actions.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {notice.actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    action.onClick();
                  }}
                  className={
                    action.primary
                      ? 'rounded-md border border-control bg-card px-2.5 py-1 font-medium text-text-primary transition hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus'
                      : 'rounded-md px-2.5 py-1 font-medium text-text-muted transition hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus'
                  }
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
