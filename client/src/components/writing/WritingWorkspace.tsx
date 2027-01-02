import { describeStructure, storyText } from '../../../../server/src/domain/story';
import { evaluateProjectReadiness } from '../../../../server/src/domain/readiness';
import { SetCameras } from './SetCameras';
import { StepNotice } from './StepNotice';
import { FloatingTools, type ToolPlay } from './FloatingTools';
import { LeftToDo } from './LeftToDo';
import { Users } from 'lucide-react';
import { filmFinds, type FindItem } from '../palette/findItems';
import { exportGaps, leftToDo, type LeftToDoAction } from './filmLeft';
import { shotStatus } from './shotStatus';
import { useScriptCards } from './useScriptCards';
import type { ExportFix } from '../export/ExportPopover';
import { stopAudition } from '../../services/audioAudition';
import { UndoButtons } from '../project/UndoButtons';
import { useProjectUndo } from '../project/useProjectUndo';
import { StepOutline, type OutlineStep } from './StepOutline';
import { RULER_HEIGHT } from './outlineRuler';
import { IdeaChanged } from './IdeaChanged';
import { briefContext, effectiveBrief, targetRuntimeSec, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { briefChanges } from './briefChanges';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { scriptLook, storyLook, treatmentLook } from '../variants/variantLooks';
import { StepTitle, VariantPill } from '../variants/VariantPill';
import { draftSections, lookVariants, writingHierarchy, type WritingDraft, type WritingVariant } from './writingBranches';
import { answersText, withAnswers } from '../../../../server/src/domain/idea';
import type { FilmProject, VersionNode } from '../../types';
import { projectSaveState } from '../../services/projectSaveState';
import { apiJson } from '../../services/api';
import { switchVariant } from '../../services/switchVariant';
import { branchVariant, deleteVariant, describeDeletion, previewDeletion, renameVariant } from '../../services/variants';
import { storyScript } from '../../../../server/src/domain/activeChoices';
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
import { ScriptEditor, type ScriptDraftState, type ScriptTools } from './ScriptEditor'; import { findAssetByName } from './scriptDraftValidation';
import { ShotRoom } from './ShotRoom';
import { cn } from '../ui/cn';
import { usePhone } from '../ui/usePhone';
import { PhoneViews, viewOf, type PhoneView } from './PhoneViews';
import { PAGE_COLUMN, PAGE_FLUSH, PAGE_GRID } from './pageGrid';
import { FilmStage, type FilmStageHandle, type RoomTarget } from './FilmStage';
import type { StageStep } from './stageLayout';
import { SkippedStep, StepEnd } from './StepEnd';
import { suggestedTreatment } from './suggestedLook';
import type { TreatmentFields } from '../../../../server/src/domain/treatment';
import { clearScriptDraft, loadScriptDraft } from './scriptDraftStorage';
import {
  countWords,
  filmFacts,
  firstClosed,
  nextUp,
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
import { sceneGap } from './sceneSteps';
import { useStageActions } from './useStageActions';
import { SceneShotTools } from './scene/SceneShotTools';
import { SceneStrip } from './scene/SceneStrip';
import { morphRoom } from './roomMorph';
import type { ProjectJob } from '../activity/projectJobs';
import { CombinedTimelineSection } from './CombinedTimelineSection';
import { buildPipelineFlowModel, type SceneFlowEntry } from './pipelineFlowModel';
import { CastColumn, useCastWidth } from '../cast/CastColumn';
import { CastPanel, castPanelSpace, useCastView } from '../cast/CastPanel';
import type { NamedAsset } from '../../../../server/src/domain/assetMentions';
import { nameIndex } from '../../../../server/src/domain/nameSuggestions';
import { placeJobPhaseForPlace } from '../places/placeModel';
import { castFor, plansWithout, type CastScope } from '../cast/castModel';
import { HoverCardProvider } from '../cast/AssetHoverCard';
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
  onOpenNode?: (nodeId: string) => void;
  onMediaDrop?: (nodeId: string, file: File) => void;
  projectJobs?: readonly ProjectJob[];
  /** Where the page puts what Find can list of this film. */
  findRef?: React.RefObject<(() => FindItem[]) | null>;
}

const PlaceViewer = lazy(() => import('../places/PlaceViewer'));

export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
  project,
  header,
  onUpdateProject,
  onSwitchWorkspace,
  onOpenNode,
  onMediaDrop,
  projectJobs,
  findRef,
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

  const [namesToCheck, setNamesToCheck] = useState(0);
  const scriptTools = useRef<ScriptTools | null>(null);
  const registerScriptTools = useCallback((tools: ScriptTools | null) => { scriptTools.current = tools; }, []);
  /** The 3D set being looked around in. */
  const [openPlaceId, setOpenPlaceId] = useState<string | null>(null);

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
  const [scriptPlay, setScriptPlay] = useState<ToolPlay>();
  const [cutPlay, setCutPlay] = useState<ToolPlay>();
  const [editToolsHost, setEditToolsHost] = useState<HTMLElement | null>(null);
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
    () => resolveWritingChain(project),
    [project],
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
  useEffect(() => setScriptTodo(undefined), [project.activeScriptId]);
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
  useScriptCards(scroll, railHost);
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
    // A second story can be started from any idea, so only the first waits for the step before it.
    const another = step === 'story' && chain.stories.length > 1;
    if (!another && showGap(step === 'story' ? 'idea' : 'story')) return;
    if (!(await flushBeforeSwitch())) return;
    setLeftEarly(null);
    setStepFailed(null);
    if (step === 'script') setStartScript(true);
    arriving.current = arrival;
    if (step === 'story') setChoosingStory(arrival === 'story-suggestions');
    setOpened((prev) => ({ ...prev, [step]: true }));
  };
  const jumpToSection = (id: PageSection) => {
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
      const scene = flowModel.scenes.find((entry) => sceneGap(entry, 'shots'));
      return void jump('scene', () => {
        if (scene) stageActions.showGap(scene, 'shots');
        else if (flowModel.scenes.length) stageActions.showScene(flowModel.scenes[0]);
      });
    }
    const step = PANEL_STEPS[id];
    const onStage = step && flowModel.scenes.length > 0;
    return jump(id, onStage ? () => stage.current?.goTo(step) : undefined);
  };
  const phone = usePhone();
  /** Where each view of the phone was left. */
  const leftAt = useRef<Record<PhoneView, { section: PageSection; top: number }>>({
    write: { section: 'idea', top: 0 }, shots: { section: 'scene', top: 0 }, film: { section: 'edit', top: 0 },
  });
  const goToView = (view: PhoneView) => {
    const main = scroll.current;
    if (view === phoneView && !room) return main?.scrollTo({ top: 0 });
    const { section, top } = leftAt.current[view];
    if (section !== 'idea' && !steps[section]) return jumpToSection(section);
    if (room && view === phoneView) return void closeRoom();
    if (main) leftAt.current[phoneView] = { section: activeSection, top: main.scrollTop };
    const back = () => scroll.current?.scrollTo({ top, behavior: 'instant' });
    void jump(section, () => {
      back();
      // Fields that fit their height to their text do so once they are on screen, which moves the page.
      requestAnimationFrame(() => requestAnimationFrame(back));
    });
  };
  /** The clip of a shot in the Edit step, or the one the playhead is on. */
  const clipInHand = (planId?: string | null) => {
    const edit = scroll.current?.querySelector<HTMLElement>('[data-section="edit"]');
    return (planId && edit?.querySelector<HTMLElement>(`[data-clip-plan="${CSS.escape(planId)}"]`))
      || edit?.querySelector<HTMLElement>('[data-in-hand]') || null;
  };
  /** The room was opened from Edit, so closing it leads back there. */
  const roomFromEdit = useRef(false);
  const openRoom = async (target: RoomTarget, from?: HTMLElement | null) => {
    if (!(await flushBeforeSwitch())) return;
    // The room hides the tools, and with them the way to stop.
    stopAudition();
    setScriptSceneIdx(target.sceneIndex);
    if (room) {
      setRoom(target);
      return;
    }
    roomFromEdit.current = Boolean(from?.closest('[data-section="edit"]'));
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
    await morphRoom(() => {
      if (!roomFromEdit.current) stage.current?.revealShot(room.sceneIndex, room.planId);
      setRoom(null);
    }, {
      // Fold back into the frame of the shot that was open last, wherever the user went meanwhile.
      after: () => {
        if (roomFromEdit.current) {
          setActiveSection('edit');
          const clip = clipInHand(room.planId);
          clip?.querySelector('button')?.focus({ preventScroll: true });
          return clip;
        }
        const main = scroll.current;
        const lane = main?.querySelector<HTMLElement>(`[data-lane-index="${room.sceneIndex}"]`);
        const frame = room.planId
          ? lane?.querySelector<HTMLElement>(`[data-shot-frame="${CSS.escape(room.planId)}"]`)
          : null;
        const button = frame?.closest('button') ?? lane?.querySelector('button');
        // Shows the frame itself before the room lands on it, and puts the focus there.
        stage.current?.showShot(room.sceneIndex, room.planId ?? undefined, false, 'instant');
        button?.focus({ preventScroll: true });
        return frame;
      },
    });
  };
  const storyId = chain.activeStory?.id;
  const scriptId = chain.activeScript?.id;
  const hierarchy = writingHierarchy(project, chain.stories);
  const storyCard = hierarchy.find((item) => item.id === storyId);
  const scriptCard = storyCard?.scripts.find((item) => item.id === scriptId);
  const current: WritingDraft = scriptCard ?? storyCard ?? { id: 'main', name: project.name, active: true };
  /** A picked variant is in use at once, with its own later steps. Returns whether it is. */
  const pickVariant = async (id: string): Promise<boolean> => {
    try {
      const updated = await switchVariant(projectRef.current.id, id);
      if (!updated) return false;
      commitProjectUpdate(updated);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not switch the variant.');
      return false;
    }
  };
  /** Leaves what belonged to the story or script that was on the page. */
  const openWriting = (section: 'story' | 'script') => {
    setScriptSceneIdx(0);
    setPartnerExpanded(false);
    setSelection(null);
    setOpened({ story: false, script: false });
    setStartScript(false);
    setStepFailed(null);
    void jump(section);
  };
  const pickWriting = async (id: string, section: 'story' | 'script') => {
    if (await pickVariant(id)) openWriting(section);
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
      const { treatment } = resolveWritingChain(latest);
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
            // A new story or script is the one on the page.
            activate: stage !== 'ideation',
            ...(changes && Object.keys(changes).length ? { creativeBrief: changes } : {}),
            ...(parentId ? { parentId } : {}),
            title: title || (stage === 'ideation' ? latest.name : stage === 'story' ? 'Story' : 'Script'),
          }),
        },
      );
      if (res.project) commitProjectUpdate(res.project);

      if (stage === 'story' && res.node) {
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
    [commitProjectUpdate],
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
    const currentChain = resolveWritingChain(projectRef.current);
    if (currentChain.activeIdea) return currentChain.activeIdea;
    return createOnce('ideation', async () => {
      return createNodeForStage('ideation', null, projectRef.current.name);
    });
  }, [createNodeForStage, createOnce]);

  const ensureStoryNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const idea = await ensureIdeaNode();
    const currentChain = resolveWritingChain(projectRef.current);
    if (currentChain.activeStory) return currentChain.activeStory;
    return createOnce('story', async () => {
      return createNodeForStage('story', idea?.id, 'Story');
    });
  }, [ensureIdeaNode, createNodeForStage, createOnce]);

  const ensureScriptNode = useCallback(async (): Promise<VersionNode | undefined> => {
    const story = await ensureStoryNode();
    const currentChain = resolveWritingChain(projectRef.current);
    if (currentChain.activeScript) return currentChain.activeScript;
    return createOnce('script', async () => {
      return createNodeForStage('script', story?.id, 'Script');
    });
  }, [ensureStoryNode, createNodeForStage, createOnce]);

  const allTreatments = useMemo(() => listStageNodes(project, 'treatment'), [project]);
  const looks = useMemo(() => lookVariants(allTreatments, chain.treatment?.id), [allTreatments, chain.treatment?.id]);
  const [switchingTreatment, setSwitchingTreatment] = useState(false);
  const [barShown, setBarShown] = useState(false);

  const ensureTreatmentLinked = useCallback(async (): Promise<boolean> => {
    const latest = projectRef.current;
    const latestChain = resolveWritingChain(latest);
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
  }, [commitProjectUpdate, ensureStoryNode]);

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
      if (!(await ensureStoryNode())) return;
      if (await pickVariant(treatmentId)) void jump('treatment');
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
    openWriting(stage);
  };

  const saveFirst = async () => {
    if (!(await flushBeforeSwitch())) throw new Error('Save the current edit first.');
  };

  const rename = async (id: string, name: string) => {
    await saveFirst();
    commitProjectUpdate(await renameVariant(projectRef.current.id, projectRef.current.nodes[id], name));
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
      : storyScript(latest, story.id)?.id;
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
    toast.success(`Switched to “${name}”. “${story.title}” is kept.`);
    if (edit) setPartnerExpanded(false);
    else openWriting('story');
    return res;
  };

  const copyNameOf = (variant: WritingVariant, siblings: readonly WritingVariant[]) => {
    const used = new Set(siblings.map((d) => d.name.trim().toLowerCase()));
    const first = `${variant.name} copy`;
    let name = first;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${first} ${n}`;
    return name;
  };

  /** A copy is in use at once, as everything made here is. */
  const copyNode = async (variant: WritingVariant, siblings: readonly WritingVariant[]) => {
    const { id, nodes } = projectRef.current;
    commitProjectUpdate((await branchVariant(id, nodes[variant.id], copyNameOf(variant, siblings))).project);
  };

  const duplicateWriting = async (variant: WritingVariant, stage: 'story' | 'script') => {
    await saveFirst();
    if (stage === 'story') {
      await branchDraft(copyNameOf(variant, hierarchy), undefined, { storyId: variant.id, scriptId: variant.scriptId });
      return;
    }
    await copyNode(variant, storyCard?.scripts ?? []);
    openWriting('script');
  };

  const duplicateLook = async (look: WritingVariant) => {
    await saveFirst();
    if (await ensureStoryNode()) await copyNode(look, looks);
  };

  const storiesWithLook = (lookId: string) =>
    Object.values(projectRef.current.edges ?? {})
      .filter((edge) => edge.type === 'treatment' && edge.sourceNodeId === lookId)
      .map((edge) => edge.targetNodeId);

  /** A film past its look always has one, so deleting the last leaves a blank one in its place. */
  const needsLook = (storyIds: readonly string[]) =>
    storyIds.some((id) => hasStoryContent(projectRef.current.nodes[id]) || (id === storyId && !showStoryStart));

  /** What deleting one says first: what goes with it, and what the film uses instead. */
  const previewDelete = async (variant: WritingVariant, siblings: readonly WritingVariant[]) => {
    await saveFirst();
    const latest = projectRef.current;
    const impact = await previewDeletion(latest.id, variant.id);
    const look = latest.nodes[variant.id]?.stage === 'treatment';
    const stories = storiesWithLook(variant.id);
    return describeDeletion(latest, variant.id, impact, {
      active: variant.active,
      nameOf: (id) => siblings.find((item) => item.id === id)?.name ?? '',
      note: look && stories.length && siblings.length < 2
        ? needsLook(stories)
          ? 'A default look with no preset will take its place. The story and everything after it stay.'
          : 'You will choose a new one before the story.'
        : undefined,
    });
  };

  const deleteLook = async (look: WritingVariant) => {
    await saveFirst();
    const stories = storiesWithLook(look.id);
    // Another look takes over by itself. The blank one comes first, so a failed step never leaves the film without one.
    if (looks.length < 2 && needsLook(stories)) await createLook(stories);
    commitProjectUpdate(await deleteVariant(projectRef.current.id, look.id));
  };

  const deleteWriting = async (variant: WritingVariant, stage: 'story' | 'script') => {
    await saveFirst();
    const { id: projectId } = projectRef.current;
    const deletedScriptIds = stage === 'script' ? [variant.id] : variant.scripts.map((s) => s.id);
    const updated = await deleteVariant(projectId, variant.id);
    for (const id of deletedScriptIds) clearScriptDraft(projectId, id);
    commitProjectUpdate(updated);
    if (stage === 'story' && storyId === variant.id) {
      setScriptSceneIdx(0);
      setOpened({ story: false, script: false });
      setStartScript(false);
    } else if (stage === 'script' && scriptId === variant.id) {
      setScriptSceneIdx(0);
      // With no other script to show, its empty page stays, to start the next one from.
      setOpened({ story: false, script: true });
      setStartScript(false);
      setStepFailed(null);
      jump('script');
    }
  };

  const named = (list: readonly WritingVariant[], id: string) => {
    const found = list.find((item) => item.id === id);
    if (!found) throw new Error('This variant is no longer in the project.');
    return found;
  };
  const lookPill = looks.length > 0 && (
    <VariantPill
      kind="look"
      variants={looks.map(({ id, name }) => ({ id, name, ...treatmentLook(project.nodes[id]) }))}
      currentId={chain.treatment?.id}
      busy={switchingTreatment}
      onPick={(id) => handlePickTreatment(id)}
      onCreate={() => handleCreateTreatment()}
      onRename={rename}
      onDuplicate={(id) => duplicateLook(named(looks, id))}
      onPreviewDelete={(id) => previewDelete(named(looks, id), looks)}
      onDelete={(id) => deleteLook(named(looks, id))}
    />
  );
  const writingPill = (stage: 'story' | 'script', list: readonly WritingVariant[], currentId?: string) => list.length > 0 && (
    <VariantPill
      kind={stage === 'story' ? 'story' : 'screenplay'}
      variants={list.map(({ id, name }) => ({ id, name, ...(stage === 'story' ? storyLook : scriptLook)(project.nodes[id]) }))}
      currentId={currentId}
      busy={draftingScript}
      onPick={(id) => pickWriting(id, stage)}
      onCreate={() => createVariant(stage)}
      onRename={rename}
      onDuplicate={(id) => duplicateWriting(named(list, id), stage)}
      onPreviewDelete={(id) => previewDelete(named(list, id), list)}
      onDelete={(id) => deleteWriting(named(list, id), stage)}
    />
  );
  const storyPill = writingPill('story', hierarchy, storyId);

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

  const reviewScript = () => {
    setActiveSection('script');
    handleAskAiSelection(
      'Review the screenplay against this story and suggest changes without rewriting it. ' + draftSections(project, current)[1],
    );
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
    setScriptSceneIdx(0);
    jump('story');
    toast.success(`Opened “${direction.title}” as a new story. ${active ? `“${active.title}” is kept.` : ''}`.trim(), undefined, 6000,
      active && { label: 'Go back', onClick: () => void pickWriting(active.id, 'story') });
  };

  const handleDraftScript = async (storyNodeId: string) => {
    setStepFailed(null);
    setDraftingScript(true);
    try {
      const latestProject = projectRef.current;
      const latestStory = latestProject.nodes[storyNodeId] ?? (await ensureStoryNode());
      if (!latestStory) return;
      const latestChain = resolveWritingChain(latestProject);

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
      // Its empty page says that it is being written, or why it could not be.
      arriving.current = 'script';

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
  // Only a story that never had a script ends in the bar that makes one. A blank script has its own empty page.
  const showScriptStart =
    scriptBlank && !opened.script && !written.has(scriptId ?? '') && (showStoryStart || !chain.activeScript);
  const generateScript = () => {
    if (showGap('story')) return;
    void (async () => {
      if (!(await flushBeforeSwitch())) return;
      const story = chain.activeStory ?? (await ensureStoryNode());
      if (story) await handleDraftScript(story.id);
    })();
  };
  const steps = openSteps({
    ...filmFacts(project, flowModel),
    hasStory: !showStoryStart,
    hasTreatment: Boolean(chain.treatment),
    hasScript: !showScriptStart,
  });
  const phoneView: PhoneView = room ? 'shots' : activeSection === 'edit' && steps.edit ? 'film'
    : (activeSection === 'scene' || activeSection === 'edit') && steps.scene ? 'shots' : 'write';
  /** A phone keeps the other views out of the page. */
  const away = (section: PageSection) => phone && viewOf(section) !== phoneView;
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
  /** Planning failed for every scene, so there is still no Shots step to say so in. */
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
  // Edit lies over the end of the columns and closes the page itself: room left under them would show below its timeline.
  const roomBelow = !docked && !steps.edit;
  const ends = (here: boolean) => (here ? 'flex w-full flex-1 flex-col' : 'w-full');
  /** Ends the Idea, or the Treatment once there is one. */
  const beforeStory = showStoryStart && (
    <StepEnd
      onShown={setBarShown}
      to={storyNext ? 'story' : 'treatment story'}
      pill={(hierarchy.length > 1 || (!chain.treatment && looks.length > 0)) && (
        <span className="flex min-w-0 flex-wrap gap-2">
          {!chain.treatment && lookPill}
          {hierarchy.length > 1 && storyPill}
        </span>
      )}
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

  const inCut = activeSection === 'edit' || (activeSection === 'scene' && stageStep === 'cut');
  const activeCastWidth = castWidth > 0 && (!inCut || Boolean(room)) ? castWidth : 0;
  const undo = useProjectUndo({
    project,
    flush: flushBeforeSwitch,
    scriptDraftState: () => readScriptDraft.current?.() ?? 'saved',
    onUpdate: commitProjectUpdate,
  });
  /** What the ruler takes from the top. The room covers it. */
  const rulerHeight = phone ? 0 : RULER_HEIGHT;
  const overPage = room ? 0 : rulerHeight;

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

  const openPlace = openPlaceId ? project.builtPlaces?.[openPlaceId] : undefined;
  const [ringedAssetId, setRingedAssetId] = useState<string | null>(null);
  // Most saves leave the names alone, and the index remembers every line it has read.
  const nameKeys = JSON.stringify([
    Object.values(project.assets ?? {}).map(({ id, name, category, aliases }) => ({ id, name, category, aliases })),
    project.ignoredNames,
  ]);
  const names = useMemo(() => {
    const [assets, ignored] = JSON.parse(nameKeys) as [NamedAsset[], string[] | null];
    return nameIndex(assets, ignored ?? []);
  }, [nameKeys]);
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
      openCard: (assetId, sceneIndex, focus) => { inScene(sceneIndex); setCastView({ kind: 'card', assetId, focus }); },
      openList: (sceneIndex, pick) => { inScene(sceneIndex); setCastView({ kind: 'list', pick }); },
      editPlace: assetId => setCastView({ kind: 'editor', assetId }),
      openPlace: setOpenPlaceId,
      setPlace: (sceneId, assetId) => scriptTools.current?.setPlace(sceneId, assetId),
      names,
      scriptScenes: () => scriptTools.current?.scenes() ?? [],
      chooseName: castActions.chooseName,
      ring: setRingedAssetId,
    };
  }, [project, flowModel, setCastView, names, castActions.chooseName]);

  const keepScript = async () => {
    if (!(await flushBeforeSwitch())) return;
    try {
      const res = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${chain.activeScript!.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isStale: false, staleReason: null }),
      });
      commitProjectUpdate(res.project);
    } catch {
      toast.error('Could not mark script reviewed.');
    }
  };
  const scriptReminders = (
    <>
      {chain.activeScript?.isStale && (
        <StepNotice
          label="Story updated"
          detail="The story changed. Your screenplay is unchanged."
          actions={[
            {
              label: 'Preview AI review prompt',
              primary: true,
              onClick: reviewScript,
            },
            { label: 'Keep as-is', onClick: () => void keepScript() },
          ]}
        />
      )}
      {namesToCheck > 0 && (
        <StepNotice
          muted
          label={namesToCheck === 1 ? '1 name to check' : `${namesToCheck} names to check`}
          onOpen={() => scriptTools.current?.checkNames()}
        />
      )}
      {scriptDraftNotice && (
        <StepNotice
          label={scriptDraftNotice.label}
          detail={scriptDraftNotice.detail}
          muted={scriptDraftNotice.tone === 'muted'}
          status={scriptDraftNotice.statusKey ?? 'local-draft'}
          actions={scriptDraftNotice.actions}
          onOpen={() => {
            const inScript = scroll.current?.querySelectorAll<HTMLElement>('[data-script-draft-status]');
            inScript?.[inScript.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      )}
    </>
  );
  const outline: OutlineStep<PageSection>[] = [
    { id: 'idea', title: 'Idea' },
    ...(['treatment', 'story', 'script', 'scene', 'edit'] as const).map((id) => ({
      id,
      title: STEP_NAMES[id],
      need: need(id),
      closed: !steps[id],
      alert: id === 'script' ? scriptDraftNotice?.label : undefined,
    })),
  ];
  const upNext = nextUp(steps, flowModel);
  const goToStep = (target: { step: LockableStep; scene?: SceneFlowEntry; planId?: string }) => {
    const { step, scene, planId } = target;
    if (!scene || step !== 'scene') return void jumpToSection(step);
    void jump('scene', () => {
      if (planId) stage.current?.showShot(scene.index, planId);
      else stageActions.showGap(scene, 'shots');
    });
  };
  const goNext = () => {
    if (upNext) goToStep(upNext);
  };

  const filmCast = useMemo(
    () => castFor(project, flowModel, { kind: 'film' }, castBoundTo),
    [project, flowModel, castBoundTo],
  );
  const readinessReport = useMemo(
    () => evaluateProjectReadiness(project as Parameters<typeof evaluateProjectReadiness>[0]),
    [project],
  );
  const leftToDoGroups = useMemo(
    () =>
      leftToDo({
        project,
        open: steps,
        model: flowModel,
        filmCast,
        report: readinessReport,
        activeStoryId: chain.activeStory?.id,
        activeScriptId: chain.activeScript?.id,
      }),
    [project, steps, flowModel, filmCast, readinessReport, chain.activeStory?.id, chain.activeScript?.id],
  );
  const handleLeftToDoAction = (action: LeftToDoAction) => {
    switch (action.kind) {
      case 'keep-story':
        void keepStory();
        break;
      case 'review-story':
        reviewStory();
        break;
      case 'keep-script':
        void keepScript();
        break;
      case 'review-script':
        reviewScript();
        break;
      case 'go-next': {
        const scene =
          action.sceneIndex !== undefined
            ? flowModel.scenes.find((entry) => entry.index === action.sceneIndex)
            : undefined;
        goToStep({ step: action.step, scene, planId: action.planId });
        break;
      }
      case 'open-asset':
        openAssetPanel(action.assetId);
        break;
      case 'open-cast':
        openAssetPanel(null);
        break;
      case 'open-node':
        onOpenNode?.(action.nodeId);
        break;
    }
  };

  useEffect(() => {
    if (!findRef) return;
    findRef.current = () => [
      ...(upNext ? [{ id: 'film:next', group: 'Do' as const, title: upNext.label, note: 'Next in this film', suggested: true, run: goNext }] : []),
      ...filmFinds(project, flowModel, {
        shot: (sceneIndex, planId) => {
          const shot = flowModel.scenes[sceneIndex]?.shots.find((entry) => entry.plan?.id === planId);
          if (shot) void openRoom({ sceneIndex, planId, step: shotStatus(shot).step });
        },
        scene: (sceneIndex) => (steps.scene ? void jump('scene', () => stage.current?.showScene(sceneIndex)) : jumpToScript(sceneIndex)),
        asset: openAssetPanel,
        line: (sceneIndex, beatId) => {
          setScriptSceneIdx(sceneIndex);
          void jump('script', () => {
            const line = scroll.current?.querySelector<HTMLElement>(`[data-beat-id="${CSS.escape(beatId)}"]`);
            line?.scrollIntoView({ block: 'center' });
            line?.querySelector<HTMLElement>('textarea, input, [contenteditable="true"]')?.focus({ preventScroll: true });
          });
        },
      }),
      ...outline.map((step) => ({ id: `step:${step.id}`, group: 'Steps' as const, title: step.title, note: step.need, suggested: true, run: () => void jumpToSection(step.id) })),
      { id: 'film:cast', group: 'Do', title: 'Cast and places', words: 'people characters props assets', picture: { icon: Users }, suggested: true, run: () => openAssetPanel(null) },
      { id: 'film:ask', group: 'Do', title: 'Ask AI', words: 'writing partner chat', suggested: true, run: () => setPartnerExpanded(true) },
    ];
    return () => { findRef.current = null; };
  });

  const gaps = exportGaps(flowModel, filmCast);
  const exportFixes: ExportFix[] = [
    ...(gaps.unplanned ? [{ id: 'plan', text: gaps.unplanned.text, label: 'Plan', go: () => goToStep({ step: 'scene', scene: gaps.unplanned!.scene }) }] : []),
    ...(gaps.takes ? [{ id: 'takes', text: gaps.takes.text, label: 'Make', go: () => {
      const { sceneIndex, shot } = gaps.takes!;
      void openRoom({ sceneIndex, planId: shot.plan?.id ?? null, step: shotStatus(shot).step });
    } }] : []),
    ...(gaps.voices ? [{ id: 'voices', text: gaps.voices.text, label: 'Choose', go: () => openAssetPanel(gaps.voices!.entries.length === 1 ? gaps.voices!.entries[0].asset.id : null) }] : []),
  ];

  // Whatever is heard can be stopped from any step.
  const play = [scriptPlay, cutPlay].find((player) => player?.playing)
    ?? (activeSection === 'script' ? scriptPlay : undefined);

  return (
    <CastLinksProvider value={castLinks}>
    <HoverCardProvider>
    <div
      style={getPageBackground()}
      className="relative isolate flex min-h-0 w-screen flex-1 flex-col overflow-hidden text-text-primary"
    >
      <AsciiArt appearance={getDefaultStartAppearance()} exclusionStyle="soft" />

      {/* On a phone the open shot has a header of its own. */}
      <div className={room && phone ? 'hidden' : 'contents'}>
      <WorkspaceHeader
        {...header}
        exportFixes={exportFixes}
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
        undoControl={!room && <UndoButtons history={undo.history} />}
        steps={(!phone || phoneView === 'write') &&
          <StepOutline
            scrollRef={scroll}
            ruler={!room && !phone}
            active={room ? 'scene' : inCut ? 'edit' : activeSection}
            steps={phone ? outline.filter((step) => viewOf(step.id) === 'write') : outline}
            onSelect={(section) => void jumpToSection(section)}
          />
        }
        onOpenCast={activeCastWidth > 0 ? undefined : () => openAssetPanel(null)}
        onSwitchWorkspace={(tab) => void handleTopSwitch(tab)}
        onExitToProjects={() =>
          void flushBeforeSwitch().then((ok) => {
            if (ok) header.onExitToProjects();
          })
        }
        onUpdateProject={commitProjectUpdate}
      />
      </div>

      <div className="relative min-h-0 flex-1 overflow-clip">
      <div className="absolute inset-x-0 bottom-0" style={{ top: rulerHeight }}>
      <main
        ref={scroll}
        inert={room || undo.busy ? true : undefined}
        aria-label="Writing document"
        className="relative isolate h-full overflow-y-auto overflow-x-clip motion-safe:scroll-smooth"
        onScroll={(e) => {
          const root = e.currentTarget;
          const line = root.getBoundingClientRect().top + 112;
          const visible = Array.from(root.querySelectorAll<HTMLElement>('[data-section]:not([hidden])'));
          // Edit lies over the film stage until the frames have landed in it. While the stage is hidden its anchor has no place.
          const starts = (el: HTMLElement) => {
            const anchor = el.dataset.section === 'edit' && root.querySelector('[data-step-anchor="edit"]');
            return anchor && anchor.getClientRects().length > 0 ? anchor : null;
          };
          const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
          // Whoever is typing is in the section they type in, even on a page too short to bring it to the top.
          const field = root.contains(document.activeElement) ? document.activeElement?.closest('input, textarea, select, [contenteditable="true"]') : null;
          const at = field?.getBoundingClientRect();
          const typing =
            at && at.bottom > line && at.top < root.getBoundingClientRect().bottom
              ? field?.closest<HTMLElement>('[data-section]')
              : null;
          const section = (
            typing ? typing : atEnd ? visible.at(-1) : visible.filter((el) => (starts(el) ?? el).getBoundingClientRect().top <= line).at(-1)
          )?.dataset.section;
          if (section) setActiveSection(section as PageSection);
        }}
      >
        <div
          className={cn('mx-auto w-full max-w-[1640px] px-4 pt-6 sm:px-6 lg:pr-[100px]', docked && 'flex min-h-full flex-col', roomBelow && 'pb-6', phone && phoneView === 'film' && 'hidden', phone && phoneView === 'shots' && 'pt-0')}
        >
          <div className={cn('writing-column min-w-0 space-y-2 overflow-x-clip has-[[data-film-stage]]:overflow-x-visible', docked && 'flex flex-1 flex-col', roomBelow && 'pb-28')}>
            {/* 01 · IDEA */}
            <section
              data-section="idea"
              hidden={away('idea')}
              aria-label="Idea"
              onFocusCapture={() => setActiveSection('idea')}
              onPointerDownCapture={() => setActiveSection('idea')}
              className={cn('scroll-mt-6', ends(Boolean(beforeStory) && !chain.treatment))}
            >
              <IdeaEditor
                onTyped={typedPremise}
                project={project}
                ideaNode={chain.activeIdea}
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
              hidden={!steps.treatment || away('treatment')}
              onFocusCapture={() => setActiveSection('treatment')}
              onPointerDownCapture={() => setActiveSection('treatment')}
              className={ends(Boolean(beforeStory && chain.treatment))}
            >
              <div className="border-t border-subtle" />
              <div className="py-6 lg:py-8">
                <div data-art-exclusion className="px-3 sm:px-6 [@container_(min-width:620px)]:px-0">
                  <StepTitle pill={lookPill}>Look</StepTitle>
                </div>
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
              hidden={showStoryStart || away('story')}
              // The last section on the page can still reach the top, where its list has room to open.
              className={cn(ends(!showStoryStart && showScriptStart), showScriptStart && 'min-h-[calc(100vh-6.125rem)]')}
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
                    heading={
                      <StepTitle pill={storyPill} status={chain.activeStory?.isStale && hasStoryContent(chain.activeStory) && (
                        <IdeaChanged reason={chain.activeStory.staleReason} onReview={reviewStory} onKeep={() => void keepStory()} />
                      )}>Story</StepTitle>
                    }
                    onTyped={typedStory}
                    onChooseDirection={handleCreateStoryFromDirection}
                    choosing={choosingStory}
                    onChoiceShown={storyChoiceShown}
                    storyTitles={chain.stories.map((story) => story.title)}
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
                  next="Script"
                  readyTitle="This story is ready for a script"
                  ready={!scriptGap}
                  todo={storyWords(typed.story ?? savedStory) ? `${storyWords(typed.story ?? savedStory)} of ${SYNOPSIS_WORDS} words` : 'Write the story first'}
                  working={draftingScript ? 'Writing the script…' : undefined}
                  message={endMessage('story', 'script')}
                  failed={stepFailed?.step === 'script'}
                  primary={{
                    label: 'Generate the script',
                    onClick: generateScript,
                  }}
                  others={[{ label: 'Write it myself', onClick: () => void writeStep('script') }]}
                />
              )}
            </section>

            {/* 04 · SCREENPLAY */}
            <section
              data-section="script"
              aria-label="Screenplay"
              hidden={showScriptStart || away('script')}
              onFocusCapture={() => setActiveSection('script')}
              onPointerDownCapture={() => setActiveSection('script')}
              className={cn('relative', ends(!showScriptStart && !steps.scene))}
            >
              <div className="border-t border-subtle" />
              {/* The script puts its scenes' cards here, beside them. The page starts as far from the top as the cards
                  stay when they stick. */}
              <div ref={setRailHost} data-art-exclusion className="absolute inset-x-0 top-0 z-10 h-0" />
              {!showScriptStart && (
                <div data-art-exclusion className={`${PAGE_COLUMN} pt-6`}>
                  <StepTitle className="mb-5" pill={writingPill('script', storyCard?.scripts ?? [], scriptId)} status={scriptReminders}>Script</StepTitle>
                </div>
              )}
              <div className={`pb-6 lg:pb-8 ${PAGE_GRID}`}>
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
                    onRegisterTools={registerScriptTools}
                    onNamesToCheck={setNamesToCheck}
                    onPlayChange={setScriptPlay}
                    onDraftNoticeChange={setScriptDraftNotice}
                    onRegisterDraftState={registerScriptDraftState}
                    startBlank={startScript}
                    onStarted={() => setStartScript(false)}
                    onGenerate={generateScript}
                    generating={draftingScript}
                    generateError={stepFailed?.step === 'script' ? stepFailed.reason : undefined}
                  />
                )}
              </div>
              {!showScriptStart && !steps.scene && (
                <StepEnd
                  onShown={setBarShown}
                  to="scene"
                  next="Shots"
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

            {/* 05 · SHOTS: the map of the film grows into the cut. */}
            <section
              data-section="scene"
              aria-label="Shots"
              hidden={!steps.scene || away('scene')}
              onFocusCapture={() => setActiveSection('scene')}
              onPointerDownCapture={() => setActiveSection('scene')}
              // `flow-root` would show the section even while it is hidden, as a blank stretch of page.
              className={steps.scene && !away('scene') ? 'flow-root w-full' : 'w-full'}
            >
              <div data-art-exclusion>
                <FilmStage
                  ref={stage}
                  project={project}
                  withEdit={steps.edit && !phone}
                  actions={stageActions}
                  nextScene={upNext?.scene?.index}
                  active={!room && !away('scene')}
                  flowModel={flowModel}
                  scrollRef={scroll}
                  onOpenRoom={(target, from) => void openRoom(target, from)}
                  onOpenScript={jumpToScript}
                  onStep={setStageStep}
                  onNearEdit={() => setTimelineActivated(true)}
                  onUpdateProject={commitProjectUpdate}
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
          </div>
        </div>
        {/* 06 · COMBINED EDIT & TIMELINE. Outside the columns, so it has the whole width to itself. It is pinned over the
            film stage for as long as the map takes to grow into it: the stage sets the overlap, and shows its parts. */}
        <div key={phone ? 'phone' : 'wide'} data-edit-lap hidden={!steps.edit || away('edit')} className="pointer-events-none relative z-[1]">
        <section
          data-section="edit"
          aria-label="Edit and Timeline"
          hidden={!steps.edit || away('edit')}
          onFocusCapture={() => setActiveSection('edit')}
          onPointerDownCapture={() => setActiveSection('edit')}
          className={cn('pointer-events-auto w-full', !phone && 'sticky top-0')}
        >
          {steps.edit && <CombinedTimelineSection
            project={project}
            onPlayChange={setCutPlay}
            onToolsHost={setEditToolsHost}
            onExport={header.onOpenExport}
            flowModel={flowModel}
            actions={stageActions}
            forceActivate={timelineActivated || activeSection === 'edit'}
            onUpdateProject={commitProjectUpdate}
            onOpenRoom={(target) => void openRoom(target, clipInHand())}
            onOpenScript={jumpToScript}
          />}
        </section>
        <div data-edit-room aria-hidden="true" />
        </div>
      </main>
      </div>
      {/* The room lies over the outline and the page, beside the cast. */}
      {room && activeCastWidth > 0 && <div className="absolute inset-y-0 right-0 bg-app" style={{ width: activeCastWidth }} />}
      <div className={cn('absolute inset-y-0 left-0', !room && 'pointer-events-none')} style={{ right: activeCastWidth }}>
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
          undoing={undo.busy}
          onUndo={undo.history.undo?.run}
          undoHistory={undo.history}
          jobs={projectJobs}
          onAskAi={() => setPartnerExpanded(true)}
          onFind={header.onOpenCommands}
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
      {activeCastWidth > 0 && (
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
          top={overPage}
          bottom={room ? 0 : TOOLS_SPACE}
        />
      )}
      {!room && inCut && editToolsHost && createPortal(
        <FloatingTools
          inline
          leftToDo={<LeftToDo inline project={project} groups={leftToDoGroups} onAction={handleLeftToDoAction} />}
          asking={partnerExpanded}
          onAsk={() => setPartnerExpanded(!partnerExpanded)}
        />,
        editToolsHost,
      )}
      {!room && !inCut && !(phone && phoneView !== 'write') && !(activeCastWidth === 0 && (partnerExpanded || castView)) && (
        <FloatingTools
          play={play}
          leftToDo={<LeftToDo project={project} groups={leftToDoGroups} onAction={handleLeftToDoAction} />}
          // A phone has its own way to the shots, and little room beside the text.
          next={phone ? undefined : upNext && { ...upNext, run: goNext }}
          asking={partnerExpanded}
          onAsk={() => setPartnerExpanded(!partnerExpanded)}
          // The bar that ends a step has its buttons there, where the page has no gutter for the tools.
          bottom={12 + (barShown ? 100 : 0)}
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
        actions={undo.busy ? { ...castActions, busy: true } : castActions}
        onUpdateProject={commitProjectUpdate}
        onOpenShot={(sceneIndex, planId) => void openRoom({ sceneIndex, planId, step: 'plan' })}
        right={activeCastWidth}
        top={overPage}
      />
      </div>

      <SetCameras project={project} flowModel={flowModel} onFlush={flushBeforeSwitch} onUpdateProject={commitProjectUpdate} onOpenRoom={(target) => void openRoom(target)} />

      {/* The shot room has a way back of its own, and needs the space. */}
      {phone && !room && <PhoneViews view={phoneView} onView={goToView} />}

      {openPlace && (
        <Suspense fallback={null}>
          <PlaceViewer
            open
            onOpenChange={(open) => { if (!open) setOpenPlaceId(null); }}
            projectId={project.id}
            place={openPlace}
            activeJobPhase={placeJobPhaseForPlace(projectJobs ?? [], openPlace.id)}
            busy={castActions.busy}
            onRebuildPart={(zoneId, ask) => castActions.rebuildPlacePart(openPlace.id, zoneId, { ask })}
            onSetLocked={(locked) => castActions.patchPlace(openPlace.id, { locked })}
            onSaveBookmarks={(bookmarks) => castActions.patchPlace(openPlace.id, { bookmarks })}
          />
        </Suspense>
      )}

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
        aboveBar={barShown}
        rightInset={activeCastWidth + castPanelSpace(castView)}
      />
    </div>
    </HoverCardProvider>
    </CastLinksProvider>
  );
};

const PANEL_STEPS: Partial<Record<PageSection, StageStep>> = {
  scene: 'shots',
  edit: 'cut',
};
const STEP_NAMES: Record<Exclude<PageSection, 'idea'>, string> = {
  treatment: 'Look', story: 'Story', script: 'Script', scene: 'Shots', edit: 'Edit',
};
/** Height of the tools in the corner (54px bar + 12px bottom + 8px gap), which the cast stops above. */
const TOOLS_SPACE = 74;
