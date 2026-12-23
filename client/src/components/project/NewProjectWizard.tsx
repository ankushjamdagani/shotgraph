import { SUPPORTED_PROJECT_FPS } from '../../../../server/src/domain/timebase';
import { cachedPreflight, invalidatePreflight } from '../../services/preflightCache';
import { ProjectIdeaInput, type ProjectIdeaInputVariant } from '../ui/project-idea-input';
import { EmptyProjectAction } from '../ui/empty-project-action';
import { setupDefaults } from '../ui/setup-defaults';
import { toast } from '../../services/toastService';
import { SetupFlow, isSideSetupFlow, isSplitSetupFlow, type SetupFlowVariant } from '../ui/setup-flow';
import type { StoryConcept, StoryContentVariant } from '../ui/story-content';
import { SetupHeader, type SetupHeaderVariant } from '../ui/setup-header';
import { Input, SetupInputContext, type SetupInputVariant } from '../ui/input';
import { ReferenceLinks } from '../ui/reference-links';
import { SetupReview } from '../ui/setup-review';
import type { VisualListVariant } from '../ui/visual-choice-list';
import { StoryDeck, type StoryPresentationVariant } from '../ui/story-deck';
import { LookPicker, visualLooks } from '../ui/look-picker';
import { presetMoods, MoodPicker } from '../ui/mood-picker';
import { ProjectTitleField } from '../ui/project-title-field';
import { SetupActions, type SetupActionsVariant } from '../ui/setup-actions';
import { StepIndicator, type StepIndicatorVariant } from '../ui/step-indicator';
import { Dialog as Primitive } from 'radix-ui';
import { Button, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '../ui';
import { ProjectSettingsFields } from '../ui/project-settings-fields';
import { AsciiArt } from '../ui/ascii-art';
import { getDefaultStartAppearance } from '../ui/page-background';
import { getPageBackground } from '../ui/page-background';
import { apiFetch, apiJson, postSse, type ApiRequestInit, type SseStatusEvent } from '../../services/api';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Check, Film, FolderOpen, Loader2, X } from 'lucide-react';
import {
  collectIdeaAnswers,
  EMPTY_IDEA_FIELDS,
  IdeaAnswer,
  IdeaFieldsEditor,
  IdeaQuestion,
  IdeaQuestionsCard,
  IdeaStructuredFields,
} from '../idea/IdeaSharpenFlow';
import {
  GENRE_SUGGESTIONS,
  PACING_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from '../canvas/hud/directionSuggestions';
import { cn } from '../ui/cn';
import { AspectRatio, FilmProject, ModelEngine, RenderStyle } from '../../types';
import { treatmentText } from '../../../../server/src/domain/styleTreatment';
import { inferAspectRatio } from '../../utils/inferAspectRatio';

const DRAFT_STORAGE_KEY = 'shotgraph_create_project_draft_v1:v8';

interface StylePresetSummary {
  id: string;
  name: string;
  description: string;
  archetype: string;
}

const LOOK_PRESET_MAP: Record<string, string> = {
  'Naturalistic Daylight': 'naturalist_doc',
  'Warm 35mm Film': 'editorial_grain',
  'Gritty 16mm': 'analog_16mm',
  'Moody Chiaroscuro': 'cinema_noir',
  'Atmospheric Neon & Haze': 'cinema_noir',
  'Crisp Studio Digital': 'hyper_clean',
  'Graphic / Illustrated': 'kinetic_type',
  'Monochrome Silver': 'cinema_noir',
  'Stylised 3D Animation': 'hyper_clean',
  '2D Illustrated': 'pop_bold',
  'Stop-Motion': 'analog_16mm',
};

export type WizardWidth = 'compact' | 'balanced' | 'wide' | 'full';

export const WIZARD_WIDTH_CLASSES: Record<WizardWidth, string> = {
  compact: 'max-w-[832px]',
  balanced: 'max-w-[1024px]',
  wide: 'max-w-[1240px]',
  full: 'max-w-[1440px]',
};

interface NewProjectWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onProjectCreated: (project: FilmProject, options?: { workspace?: 'linear' | 'nodes' }) => void;
  addToProject?: {
    projectId: string;
    revision: number;
    onIdeaAdded: (result: { project: FilmProject; ideaNodeId: string }) => void;
  };
}

interface StoryVariation extends StoryConcept {
  id: number;
  title: string;
  summary?: string;
  story?: string;
  durationLabel: string;
}

interface AIMoodOption {
  key: string;
  title: string;
  desc: string;
  isRecommended: boolean;
}

const loadSavedDraft = () => {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Failed to parse saved project draft:', err);
    return null;
  }
};

export const NewProjectWizard: React.FC<NewProjectWizardProps> = (props) => {
  const [draft] = useState(() => (props.addToProject ? null : loadSavedDraft()));
  const [choice, setChoice] = useState<'resume' | 'fresh'>();
  if (draft && !choice && !props.addToProject) {
    return (
      <Primitive.Root open={props.isOpen} onOpenChange={open => { if (!open) props.onClose(); }}>
        <Primitive.Portal>
          <Primitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Primitive.Content className="fixed left-1/2 top-1/2 z-50 w-[min(26rem,90vw)] -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border border-subtle bg-surface p-5 text-text-primary">
            <Primitive.Title className="font-semibold">Continue your project draft?</Primitive.Title>
            <Primitive.Description className="text-sm text-text-muted">Start fresh replaces the current wizard draft.</Primitive.Description>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setChoice('fresh')}>Start fresh</Button>
              <Button onClick={() => setChoice('resume')}>Resume draft</Button>
            </div>
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    );
  }
  return <ProjectWizardForm {...props} initialDraft={choice === 'resume' ? draft : null} />;
};

const ProjectWizardForm: React.FC<NewProjectWizardProps & { initialDraft: ReturnType<typeof loadSavedDraft> }> = ({
  isOpen,
  onClose,
  onProjectCreated,
  addToProject,
  initialDraft,
}) => {
  const isAddMode = Boolean(addToProject);
  const [guidedMode, setGuidedMode] = useState<boolean>(() =>
    Boolean(initialDraft?.guidedMode || (initialDraft?.currentStep && initialDraft.currentStep > 1)),
  );
  const showGuidedFlow = isAddMode || guidedMode;
  const [draftId] = useState(() => initialDraft?.draftId ?? crypto.randomUUID());
  const wizardHeaders = useCallback((init?: ApiRequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('x-studio-draft', draftId);
    return { ...init, headers };
  }, [draftId]);
  const wizardFetch = useCallback((url: string, init?: ApiRequestInit) => apiFetch(url, wizardHeaders(init)), [wizardHeaders]);
  const wizardJson = useCallback(<T,>(url: string, init?: ApiRequestInit) => apiJson<T>(url, wizardHeaders(init)), [wizardHeaders]);
  const wizardSse = useCallback(<T,>(url: string, body: unknown, options?: Parameters<typeof postSse<T>>[2]) =>
    postSse<T>(url, body, { ...options, headers: { 'x-studio-draft': draftId } }), [draftId]);
  const draftActive = useRef(true);

  // Navigation & Variant
  const visualListVariant: VisualListVariant = setupDefaults.cardLayout;
  const [currentStep, setCurrentStep] = useState<number>(() => {
    if (
      initialDraft?.currentStep &&
      typeof initialDraft.currentStep === 'number' &&
      initialDraft.currentStep >= 1 &&
      initialDraft.currentStep <= 7
    ) {
      return initialDraft.currentStep;
    }
    return 1;
  });
  const [furthestStep, setFurthestStep] = useState<number>(() => {
    return typeof initialDraft?.furthestStep === 'number'
      ? initialDraft.furthestStep
      : 1;
  });
  const [isExiting, setIsExiting] = useState(false);
  const [emptySetupFrom, setEmptySetupFrom] = useState<number | undefined>(initialDraft?.emptySetupFrom);

  // Step 1: Creative Concept & Location
  const [defaultLocation, setDefaultLocation] = useState<{
    path: string;
    separator: string;
  } | null>(null);
  const [locationError, setLocationError] = useState(false);

  useEffect(() => {
    if (isAddMode) return;
    const controller = new AbortController();
    wizardFetch('/api/projects/default-location', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Location unavailable');
        return response.json();
      })
      .then((data) => {
        if (typeof data.path !== 'string') throw new Error('Location unavailable');
        setDefaultLocation(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLocationError(true);
      });
    return () => controller.abort();
  }, [isAddMode, wizardFetch]);

  const [prompt, setPrompt] = useState<string>(() => initialDraft?.prompt || '');
  const [ideaFields, setIdeaFields] = useState<IdeaStructuredFields>(
    () => ({ ...EMPTY_IDEA_FIELDS, ...(initialDraft?.ideaFields ?? {}) }),
  );
  const [sharpenQuestions, setSharpenQuestions] = useState<IdeaQuestion[]>(
    () => (Array.isArray(initialDraft?.sharpenQuestions) ? initialDraft.sharpenQuestions : []),
  );
  const [sharpenSelected, setSharpenSelected] = useState<Record<number, string>>(
    () => (initialDraft?.sharpenSelected && typeof initialDraft.sharpenSelected === 'object' ? initialDraft.sharpenSelected : {}),
  );
  const [sharpenCustom, setSharpenCustom] = useState<Record<number, string>>(
    () => (initialDraft?.sharpenCustom && typeof initialDraft.sharpenCustom === 'object' ? initialDraft.sharpenCustom : {}),
  );
  const [isSharpening, setIsSharpening] = useState(false);
  const [isLoadingNextQuestion, setIsLoadingNextQuestion] = useState(false);
  const [isSynthesizingIdea, setIsSynthesizingIdea] = useState(false);
  const [sharpenElapsed, setSharpenElapsed] = useState(0);
  const [sharpenError, setSharpenError] = useState('');
  const [ssePhase, setSsePhase] = useState<SseStatusEvent['phase'] | null>(null);
  const [sseStreamPreview, setSseStreamPreview] = useState('');
  const [title, setTitle] = useState<string>(() => initialDraft?.title || '');
  const [titleEdited, setTitleEdited] = useState<boolean>(() => initialDraft?.titleEdited ?? Boolean(initialDraft?.title));
  const [folderPath, setFolderPath] = useState<string>(() => initialDraft?.folderPath || '');
  const [isPickingDir, setIsPickingDir] = useState(false);

  // Background engine verification
  const [selectedModel, setSelectedModel] = useState<ModelEngine>(
    () => ['antigravity-cli', 'claude-cli', 'ollama'].includes(initialDraft?.selectedModel) ? initialDraft.selectedModel : 'antigravity-cli',
  );
  useEffect(() => {
    if (!showGuidedFlow || initialDraft?.selectedModel) return;
    const controller = new AbortController();
    void wizardJson<{ defaults: { Text?: string } }>('/api/ai/providers/preferences', { signal: controller.signal, errorToast: false })
      .then(preferences => {
        const engine = preferences.defaults.Text?.slice('engine:'.length);
        if (!controller.signal.aborted && (engine === 'ollama' || engine === 'claude-cli' || engine === 'antigravity-cli')) setSelectedModel(engine);
      }).catch(() => {});
    return () => controller.abort();
  }, [showGuidedFlow, initialDraft?.selectedModel]);
  const [verifiedModel, setVerifiedModel] = useState<ModelEngine | null>(
    () => null,
  );
  const [engineError, setEngineError] = useState('');
  const engineTest = useRef<AbortController | null>(null);
  useEffect(() => () => engineTest.current?.abort(), []);
  const customDirective = '';

  // Step 3: Format & Specs
  const [selectedAspect, setSelectedAspect] = useState<AspectRatio>(
    () => initialDraft?.selectedAspect || '16:9',
  );
  const [aspectEdited, setAspectEdited] = useState(false);
  const [selectedDuration, setSelectedDuration] = useState<number>(
    () => initialDraft?.selectedDuration || 30,
  );
  const [selectedFps, setSelectedFps] = useState<number>(
    () => initialDraft?.selectedFps || 24,
  );
  const [selectedKind, setSelectedKind] = useState<string>(() => initialDraft?.selectedKind || '');
  const [selectedStyle, setSelectedStyle] = useState<string>(() => initialDraft?.selectedStyle || '');
  const [selectedGenre, setSelectedGenre] = useState<string>(
    () => initialDraft?.selectedGenre || '',
  );
  const [customSpecs, setCustomSpecs] = useState<string>(
    () => initialDraft?.customSpecs || '',
  );

  // Step 4: Story Directions & Ambient Loading
  const [isAmbientGenerating, setIsAmbientGenerating] = useState(false);
  const [storyElapsed, setStoryElapsed] = useState(0);
  useEffect(() => {
    if (!isAmbientGenerating) return;
    const started = Date.now();
    setStoryElapsed(0);
    const timer = window.setInterval(() => setStoryElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [isAmbientGenerating]);
  const [selectedCards, setSelectedCards] = useState<Set<number>>(() => {
    if (
      Array.isArray(initialDraft?.selectedCards) &&
      initialDraft.selectedCards.length > 0
    ) {
      return new Set<number>(initialDraft.selectedCards.slice(0, 1));
    }
    return new Set();
  });
  const [customVariations, setCustomVariations] = useState<StoryVariation[]>(
    () => initialDraft?.customVariations || [],
  );
  const [initialVariations, setInitialVariations] = useState<StoryVariation[]>(
    () => initialDraft?.initialVariations || [],
  );
  const [refinePrompt, setRefinePrompt] = useState<string>(
    () => initialDraft?.refinePrompt || '',
  );

  // Step 5: Emotional Mood & Real AI Analysis
  const [selectedMood, setSelectedMood] = useState<string>(
    () => initialDraft?.selectedMood || '',
  );
  const [customMood, setCustomMood] = useState<string>(
    () => initialDraft?.customMood || '',
  );
  const [selectedTone, setSelectedTone] = useState<string>(
    () => initialDraft?.selectedTone || '',
  );
  const [selectedPacing, setSelectedPacing] = useState<string>(
    () => initialDraft?.selectedPacing || '',
  );
  const [aiMoods, setAiMoods] = useState<AIMoodOption[]>(
    () => initialDraft?.aiMoods || [],
  );
  const [isAiAnalyzingMood, setIsAiAnalyzingMood] = useState(false);
  const [aiMoodError, setAiMoodError] = useState<string | null>(null);

  // Step 6: Visual Aesthetic
  const [branchAesthetics, setBranchAesthetics] = useState<Record<number, string>>(
    () =>
      initialDraft?.branchAesthetics || {
        1: 'Warm 35mm Film',
        2: 'Naturalistic Daylight',
        3: 'Moody Chiaroscuro',
      },
  );
  const [customAesthetics, setCustomAesthetics] = useState<Record<number, string>>(
    () => initialDraft?.customAesthetics || {},
  );

  // Reference URLs per step
  const [stepUrls, setStepUrls] = useState<Record<number, string[]>>(
    () =>
      initialDraft?.stepUrls || {
        1: [],
        2: [],
        3: [],
        4: [],
        5: [],
      },
  );

  // Form Width state (compact: 832px, balanced: 1024px, wide: 1240px, full: 1440px)
  const wizardWidth: WizardWidth = setupDefaults.formWidth;

  const activeWidthClass = WIZARD_WIDTH_CLASSES[wizardWidth];

  // Steps indicator variant state (dots, numbered, segments, pills)
  const stepIndicatorVariant: StepIndicatorVariant = setupDefaults.stepIndicator;

  const storyContent: StoryContentVariant = setupDefaults.storyContent;
  const storyPresentation: StoryPresentationVariant = setupDefaults.storyPresentation;
  const headerVariant: SetupHeaderVariant = setupDefaults.headerLayout;
  const inputVariant: SetupInputVariant = setupDefaults.inputStyle;
  const ideaInputVariant: ProjectIdeaInputVariant = setupDefaults.ideaInput;
  const flowVariant = setupDefaults.flowLayout as SetupFlowVariant;
  const footerVariant: SetupActionsVariant = setupDefaults.footerLayout;
  const [waitingForEngine, setWaitingForEngine] = useState(false);
  const navigationRun = useRef(0);
  const lastSharpenSigRef = useRef<string | null>(null);
  const lastSynthesizeSigRef = useRef<string | null>(null);
  const lastMoodSigRef = useRef<string | null>(null);
  const lastStorySigRef = useRef<string | null>(null);
  const enginePromise = useRef<Promise<boolean> | null>(null);

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  useEffect(() => { if (errorMsg) toast.error(errorMsg); }, [errorMsg]);
  useEffect(() => { if (engineError) toast.error(engineError); }, [engineError]);

  // Input Refs for Auto-Focus
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);

  const generation = useRef<AbortController | null>(null);
  const moodGeneration = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      generation.current?.abort();
      moodGeneration.current?.abort();
    },
    [],
  );

  const allVariations = [...initialVariations, ...customVariations];
  const chosenStory = allVariations.find(item => selectedCards.has(item.id));
  const chosenStoryIds = chosenStory ? [chosenStory.id] : [];
  const primaryAesthetic =
    emptySetupFrom === undefined
      ? branchAesthetics[chosenStory?.id ?? 0] || 'Warm 35mm Film'
      : 'Warm 35mm Film';
  const customLookText =
    emptySetupFrom === undefined ? customAesthetics[chosenStory?.id ?? 0] || '' : '';
  const lookText = (primaryAesthetic === 'Custom look' && customLookText) || primaryAesthetic;
  const customMoodText = selectedMood === 'Custom prompt' ? customMood : '';
  const deriveInputText = treatmentText(lookText, selectedMood, customMoodText);

  const [stylePresets, setStylePresets] = useState<StylePresetSummary[]>([]);
  const styleRequest = JSON.stringify({ text: deriveInputText, style: selectedStyle.trim() || undefined });
  const [styleResult, setStyleResult] = useState<{ request: string; presetId: string; renderStyle: RenderStyle } | null>(null);
  const derivedStyle = styleResult?.request === styleRequest ? styleResult : null;
  const [isResolvingStyle, setIsResolvingStyle] = useState(false);
  const [deriveError, setDeriveError] = useState('');
  const [presetOverrideId, setPresetOverrideId] = useState<string | null>(null);

  useEffect(() => {
    if (isAddMode || !guidedMode) return;
    const controller = new AbortController();
    wizardFetch('/api/style-presets', { signal: controller.signal, errorToast: false })
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load style presets');
        return res.json() as Promise<StylePresetSummary[]>;
      })
      .then((presets) => {
        if (!controller.signal.aborted && Array.isArray(presets)) {
          setStylePresets(presets);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isAddMode, guidedMode, wizardFetch]);

  useEffect(() => {
    setPresetOverrideId(null);
  }, [primaryAesthetic, deriveInputText, selectedStyle]);

  useEffect(() => {
    if (isAddMode || !guidedMode) return;
    const controller = new AbortController();
    setIsResolvingStyle(true);
    setDeriveError('');
    setStyleResult(null);
    wizardFetch('/api/style/derive', {
      signal: controller.signal,
      errorToast: false,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: styleRequest,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.presetId || !data.renderStyle) {
          throw new Error(data.error || 'Could not derive style preset.');
        }
        if (!controller.signal.aborted) {
          setStyleResult({ request: styleRequest, presetId: data.presetId, renderStyle: data.renderStyle });
        }
      })
      .catch((err: any) => {
        if (!controller.signal.aborted) {
          setDeriveError(err?.message || 'Could not derive style preset.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsResolvingStyle(false);
        }
      });
    return () => controller.abort();
  }, [isAddMode, guidedMode, styleRequest, wizardFetch]);

  const resolvedPresetId =
    presetOverrideId ||
    (primaryAesthetic === 'Custom look'
      ? derivedStyle?.presetId ?? null
      : LOOK_PRESET_MAP[primaryAesthetic] ?? null);
  const resolvedRenderStyle = derivedStyle?.renderStyle ?? null;
  const resolvedPreset = stylePresets.find((preset) => preset.id === resolvedPresetId);

  const projectTitle = titleEdited ? title : chosenStory?.title || '';
  const defaultFolderName = (projectTitle.trim() || 'Untitled Video Project').toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'untitled_project';
  const displayedLocation = folderPath.trim() || (defaultLocation
    ? defaultLocation.path + defaultLocation.separator + defaultFolderName
    : locationError ? 'Location unavailable — choose a folder' : 'Loading save location…');


  // Persist while editing; closing must not let late responses recreate the draft.
  useEffect(() => {
    if (!draftActive.current) return;
    try {
      const draft = {
        draftId,
        guidedMode,
        currentStep,
        furthestStep,
        emptySetupFrom,
        title,
        titleEdited,
        prompt,
        folderPath,
        selectedAspect,
        selectedDuration,
        selectedFps,
        selectedKind,
        selectedStyle,
        selectedGenre,
        selectedTone,
        selectedPacing,
        customSpecs,
        selectedModel,
        selectedCards: Array.from(selectedCards),
        customVariations,
        initialVariations,
        selectedMood,
        customMood,
        aiMoods,
        branchAesthetics,
        customAesthetics,
        stepUrls,
        refinePrompt,
        ideaFields,
        sharpenQuestions,
        sharpenSelected,
        sharpenCustom,
        updatedAt: Date.now(),
      };
      if (!isAddMode) localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {}
  }, [
    draftId,
    guidedMode,
    currentStep,
    furthestStep,
    emptySetupFrom,
    title,
    titleEdited,
    prompt,
    folderPath,
    selectedAspect,
    selectedDuration,
    selectedFps,
    selectedKind,
    selectedStyle,
    selectedGenre,
    selectedTone,
    selectedPacing,
    customSpecs,
    selectedModel,
    selectedCards,
    customVariations,
    initialVariations,
    selectedMood,
    customMood,
    aiMoods,
    branchAesthetics,
    customAesthetics,
    stepUrls,
    refinePrompt,
    ideaFields,
    isAddMode,
    sharpenQuestions,
    sharpenSelected,
    sharpenCustom,
  ]);

  const closeAndDiscard = () => {
    if (isSubmitting) return;
    draftActive.current = false;
    ++navigationRun.current;
    generation.current?.abort();
    moodGeneration.current?.abort();
    engineTest.current?.abort();
    if (!isAddMode) {
      try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
    }
    onClose();
  };

  // Helper: Extract URLs from text
  const extractUrls = (text: string) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const matches = text.match(urlRegex) || [];
    return [...new Set(matches.map(url => url.replace(/[.,;!?)\]]+$/, '')))].filter(url => {
      try { return !!new URL(url).hostname; } catch { return false; }
    });
  };

  const handleTextChangeWithUrlExtraction = (
    stepNum: number,
    text: string,
    setText: (s: string) => void,
  ) => {
    setText(text);
    const urls = extractUrls(text);
    setStepUrls((prev) => ({ ...prev, [stepNum]: urls }));
  };

  const removeUrl = (stepNum: number, urlToRemove: string) => {
    setStepUrls((prev) => ({
      ...prev,
      [stepNum]: (prev[stepNum] || []).filter((u) => u !== urlToRemove),
    }));
  };

  // Auto-focus on primary input when step changes
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      if (currentStep === 1) promptInputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [currentStep, isOpen]);

  // Real AI Mood Call with caching
  const triggerAiMoodAnalysis = async (premisePrompt: string) => {
    const engine = selectedModel;
    const textToAnalyze = premisePrompt.trim() || 'A high-impact cinematic film concept';

    moodGeneration.current?.abort();
    const controller = new AbortController();
    moodGeneration.current = controller;
    setIsAiAnalyzingMood(true);
    setAiMoodError(null);
    try {
      const res = await wizardFetch('/api/ai/suggest-moods', {
        errorToast: false,
        signal: controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          prompt: textToAnalyze,
          modelEngine: engine,
        }),
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (res.ok && data.success && Array.isArray(data.moods) && data.moods.length > 0) {
        setAiMoods(data.moods);
        lastMoodSigRef.current = JSON.stringify({ moodContext: textToAnalyze, model: engine });
      } else {
        setAiMoodError(data.error || 'Failed to extract mood with AI runner.');
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setAiMoodError(err.message || 'Network error connecting to AI runner.');
    } finally {
      if (!controller.signal.aborted) setIsAiAnalyzingMood(false);
    }
  };

  // Skip direct to studio
  const skipDirectToStudio = () => {
    ++navigationRun.current;
    generation.current?.abort();
    engineTest.current?.abort();
    setWaitingForEngine(false);
    setIsAmbientGenerating(false);
    setIsSharpening(false);
    setIsSynthesizingIdea(false);
    setEmptySetupFrom(currentStep);
    advanceToStep(7);
  };

  // Fetch story directions for the current brief and format
  const fetchStoryDirections = useCallback(
    async (
      isUserExplicit = false,
      engineOverride?: ModelEngine,
    ): Promise<StoryVariation[]> => {
      const engine = engineOverride || selectedModel;
      const textBrief = ideaFields.pitch.trim() || prompt.trim() || title.trim() || 'A cinematic film concept';
      const hasIdeaFields = Boolean(
        ideaFields.pitch.trim() ||
        ideaFields.logLine.trim() ||
        ideaFields.dramaticQuestion.trim() ||
        ideaFields.payoff.trim() ||
        ideaFields.formatNotes.trim() ||
        ideaFields.tags.length > 0,
      );
      if (isUserExplicit) {
        setIsAmbientGenerating(true);
      }
      setErrorMsg('');
      generation.current?.abort();
      const controller = new AbortController();
      generation.current = controller;

      const promise = (async () => {
        try {
          setSsePhase('starting');
          setSseStreamPreview('');
          const data = await wizardSse<{ success?: boolean; directions?: any[]; error?: string }>(
            '/api/ai/story-directions',
            {
              draftId,
              prompt: textBrief,
              duration: selectedDuration,
              modelEngine: engine,
              mood: customMood || selectedMood,
              genre: selectedGenre.trim() || undefined,
              tone: selectedTone.trim() || undefined,
              pacing: selectedPacing.trim() || undefined,
              directive: customDirective,
              idea: hasIdeaFields ? ideaFields : undefined,
            },
            {
              signal: controller.signal,
              onStatus: (status) => setSsePhase(status.phase),
              onChunk: (text) => setSseStreamPreview((prev) => (prev + text).slice(-240)),
            },
          );
          if (controller.signal.aborted) throw new Error('Generation canceled.');
          if (!Array.isArray(data.directions) || !data.directions.length) {
            throw new Error(
              data.error ||
                'No story directions returned. Try again or create a blank project.',
            );
          }
          const directions: StoryVariation[] = data.directions.map(
            (item: any, index: number) => ({
              ...item,
              id: index + 1,
              summary:
                item.summary ||
                'A cinematic narrative journey.',
              story:
                item.story ||
                '',
              durationLabel: 'Story concept',
            }),
          );
          setInitialVariations(directions);
          setSelectedCards((prev) => new Set([directions.find(item => prev.has(item.id))?.id ?? directions[0].id]));
          lastStorySigRef.current = JSON.stringify({
            prompt: prompt.trim(),
            title: title.trim(),
            duration: selectedDuration,
            model: engine,
            mood: customMood || selectedMood,
            genre: selectedGenre.trim(),
            tone: selectedTone.trim(),
            pacing: selectedPacing.trim(),
            directive: customDirective,
            idea: ideaFields,
          });
          return directions;
        } catch (error: any) {
          if (!controller.signal.aborted && isUserExplicit) {
            setErrorMsg(error.message);
          }
          throw error;
        } finally {
          if (!controller.signal.aborted && isUserExplicit) {
            setIsAmbientGenerating(false);
          }
        }
      })();

      return promise;
    },
    [draftId, wizardSse, prompt, title, selectedDuration, selectedModel, customMood, selectedMood, selectedGenre, selectedTone, selectedPacing, customDirective, ideaFields],
  );

  // Ambient breathing generation
  const triggerAmbientGeneration = async () => {
    const run = ++navigationRun.current;
    advanceToStep(5);
    setWaitingForEngine(true);
    setIsAmbientGenerating(true);
    enginePromise.current = testEngine();
    const ready = await enginePromise.current;
    if (run !== navigationRun.current) return;
    setWaitingForEngine(false);
    if (!ready) { setIsAmbientGenerating(false); return; }
    setIsAmbientGenerating(true);
    try { await fetchStoryDirections(true); }
    catch (error) { if (run === navigationRun.current) setErrorMsg((error as Error).message); }
    finally { if (run === navigationRun.current) setIsAmbientGenerating(false); }
  };

  const toggleCardPick = (id: number) => {
    setSelectedCards(new Set([id]));
  };

  const addCustomVariation = () => {
    if (!refinePrompt.trim()) return;
    const newId = 100 + customVariations.length + 1;
    const newVar: StoryVariation = {
      id: newId,
      title:
        refinePrompt.slice(0, 32) + (refinePrompt.length > 32 ? '…' : ''),
      durationLabel: 'Your story',
      story: refinePrompt.trim(),
      summary: refinePrompt.trim().slice(0, 120),
    };
    setCustomVariations((prev) => [...prev, newVar]);
    setSelectedCards(new Set([newId]));
    setBranchAesthetics((prev) => ({ ...prev, [newId]: 'Warm 35mm Film' }));
    setRefinePrompt('');
  };

  const handlePickDirectory = async () => {
    setIsPickingDir(true);
    setErrorMsg('');
    try {
      const res = await wizardFetch('/api/projects/pick-directory', {
        errorToast: false,
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Folder picker unavailable');
      if (data.path) {
        setFolderPath(data.path);
      }
    } catch {
      toast.error(
        'Could not open the folder picker. Enter a location manually or try again.',
      );
    } finally {
      setIsPickingDir(false);
    }
  };

  const advanceToStep = (step: number) => {
    if (currentStep === 1 && step !== 1 && !aspectEdited) {
      const inferred = inferAspectRatio(prompt);
      if (inferred) setSelectedAspect(inferred);
    }
    setCurrentStep(step);
    setFurthestStep((previous) => Math.max(previous, step));
    setErrorMsg('');
    dialogRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  };

  useEffect(() => {
    if (!isSharpening && !isSynthesizingIdea) {
      setSharpenElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => setSharpenElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(timer);
  }, [isSharpening, isSynthesizingIdea]);

  const startSharpenQuestions = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Enter your idea first, or click Skip to enter details manually.');
      return;
    }
    setSharpenError('');
    setErrorMsg('');
    setSharpenQuestions([]);
    setSharpenSelected({});
    setSharpenCustom({});
    setSsePhase('starting');
    setSseStreamPreview('');
    setIsSharpening(true);
    advanceToStep(2);
    try {
      const data = await wizardSse<{ success?: boolean; result?: { question?: IdeaQuestion; done?: boolean }; error?: string }>(
        '/api/ai/sharpen-idea',
        {
          draftId,
          mode: 'next_question',
          rawIdea: prompt.trim(),
          genre: selectedGenre.trim() || undefined,
          answers: [],
          modelEngine: selectedModel,
        },
        {
          onStatus: (status) => setSsePhase(status.phase),
          onChunk: (text) => setSseStreamPreview((prev) => (prev + text).slice(-240)),
        },
      );
      if (data.result?.done) {
        setIsSharpening(false);
        await startSynthesizeIdea([]);
        return;
      }
      if (data.result?.question) {
        setSharpenQuestions([data.result.question]);
        lastSharpenSigRef.current = JSON.stringify({
          prompt: prompt.trim(),
          genre: selectedGenre.trim(),
          model: selectedModel,
        });
      } else {
        throw new Error(data.error || 'Could not generate questions.');
      }
    } catch (err: any) {
      setSharpenError(err?.message || 'Could not sharpen idea.');
    } finally {
      setIsSharpening(false);
      setSsePhase(null);
      setSseStreamPreview('');
    }
  };

  const nextQuestionAbortRef = useRef<AbortController | null>(null);

  const requestNextSharpenQuestion = async (
    answersSoFar: IdeaAnswer[],
    fromIndex: number,
  ): Promise<'next' | 'done' | 'error'> => {
    nextQuestionAbortRef.current?.abort();
    const controller = new AbortController();
    nextQuestionAbortRef.current = controller;
    setSharpenError('');
    setIsLoadingNextQuestion(true);
    try {
      const data = await wizardSse<{ success?: boolean; result?: { question?: IdeaQuestion; done?: boolean }; error?: string }>(
        '/api/ai/sharpen-idea',
        {
          draftId,
          mode: 'next_question',
          rawIdea: prompt.trim(),
          genre: selectedGenre.trim() || undefined,
          answers: answersSoFar,
          modelEngine: selectedModel,
        },
        { signal: controller.signal },
      );
      if (data.result?.done || !data.result?.question) {
        return 'done';
      }
      setSharpenQuestions((prev) => [...prev.slice(0, fromIndex + 1), data.result!.question!]);
      return 'next';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'error';
      setSharpenError(err?.message || 'Could not load next question.');
      return 'error';
    } finally {
      if (nextQuestionAbortRef.current === controller) {
        nextQuestionAbortRef.current = null;
        setIsLoadingNextQuestion(false);
      }
    }
  };

  const startSynthesizeIdea = async (explicitAnswers?: IdeaAnswer[]) => {
    // A follow-up question still loading is moot once the idea is synthesized; its late failure would land on this step.
    nextQuestionAbortRef.current?.abort();
    setSharpenError('');
    setErrorMsg('');
    setSsePhase('starting');
    setSseStreamPreview('');
    setIsSynthesizingIdea(true);
    advanceToStep(3);
    try {
      const answers = explicitAnswers ?? collectIdeaAnswers(sharpenQuestions, sharpenSelected, sharpenCustom);
      const data = await wizardSse<{ success?: boolean; result?: { idea?: IdeaStructuredFields }; error?: string }>(
        '/api/ai/sharpen-idea',
        {
          draftId,
          mode: 'synthesize',
          rawIdea: prompt.trim(),
          genre: selectedGenre.trim() || undefined,
          answers,
          modelEngine: selectedModel,
        },
        {
          onStatus: (status) => setSsePhase(status.phase),
          onChunk: (text) => setSseStreamPreview((prev) => (prev + text).slice(-240)),
        },
      );
      if (data.result?.idea) {
        setIdeaFields({ ...EMPTY_IDEA_FIELDS, ...data.result.idea });
        lastSynthesizeSigRef.current = JSON.stringify({
          prompt: prompt.trim(),
          genre: selectedGenre.trim(),
          model: selectedModel,
          answers,
        });
      } else {
        throw new Error(data.error || 'Could not synthesize idea.');
      }
    } catch (err: any) {
      setSharpenError(err?.message || 'Could not synthesize idea.');
    } finally {
      setIsSynthesizingIdea(false);
      setSsePhase(null);
      setSseStreamPreview('');
    }
  };

  const goBack = () => {
    ++navigationRun.current;
    setWaitingForEngine(false);
    if (currentStep === 7 && emptySetupFrom !== undefined) {
      setCurrentStep(emptySetupFrom);
      setEmptySetupFrom(undefined);
      return;
    }
    if (currentStep === 3) {
      setCurrentStep(sharpenQuestions.length > 0 ? 2 : 1);
      dialogRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    } else if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      dialogRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  const handleQuickCreate = async (mode: 'write' | 'blank') => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg('');
    const ideaText = prompt.trim();
    const allUrls = [...new Set([...Object.values(stepUrls).flat(), ...extractUrls(ideaText)])];
    const derivedTitle =
      projectTitle.trim() ||
      (ideaText ? ideaText.split(/[\n.!?]/)[0].trim().slice(0, 48) : '') ||
      'Untitled Video Project';

    try {
      const res = await wizardFetch('/api/projects/create', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: derivedTitle,
          path: folderPath.trim() || undefined,
          aspectRatio: selectedAspect,
          fps: selectedFps,
          targetDurationSec: selectedDuration,
          basePresetId: resolvedPresetId || 'naturalist_doc',
          emptyDAG: true,
          ...(mode === 'write'
            ? {
                ideaPrompt: ideaText || derivedTitle,
                ideaArtifacts: {
                  pitch: ideaText,
                },
                ...(allUrls.length > 0 ? { genesisConfig: { referenceUrls: allUrls } } : {}),
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.project) {
        draftActive.current = false;
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {}
        setIsExiting(true);
        setTimeout(() => {
          onProjectCreated(data.project, { workspace: mode === 'write' ? 'linear' : 'nodes' });
        }, 200);
      } else {
        setErrorMsg(data.error || 'Failed to create project.');
        toast.error(data.error || 'Failed to create project.');
        setIsSubmitting(false);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Server connection error.');
      toast.error(err.message || 'Server connection error.');
      setIsSubmitting(false);
    }
  };

  const handleStartProduction = async (emptyDAG = false) => {
    if (isSubmitting) return;
    if (!emptyDAG && !chosenStory) {
      setCurrentStep(5);
      setErrorMsg('Choose one story direction before creating your project.');
      return;
    }
    if (!isAddMode && (!resolvedPresetId || !resolvedRenderStyle)) {
      toast.error('Resolve or choose a style preset before creating your project.');
      return;
    }
    ++navigationRun.current;
    setWaitingForEngine(false);
    generation.current?.abort();
    setIsSubmitting(true);
    setErrorMsg('');
    const projectName = projectTitle.trim() || chosenStory?.title || 'Untitled Video Project';

    const selectedBranch = chosenStory;
    const branchesData = selectedBranch
      ? [
          {
            id: selectedBranch.id,
            title: selectedBranch.title || `Track #${selectedBranch.id}`,
            aesthetic: branchAesthetics[selectedBranch.id] || 'Warm 35mm Film',
            customLook: branchAesthetics[selectedBranch.id] === 'Custom look' ? customAesthetics[selectedBranch.id] || '' : '',
            summary: selectedBranch.summary || '',
            story: selectedBranch.story || selectedBranch.summary || '',
            ...(selectedBranch.payoff ? { payoff: selectedBranch.payoff } : {}),
            ...(selectedBranch.pitch ? { pitch: selectedBranch.pitch } : {}),
            ...(selectedBranch.angle || selectedBranch.distinction
              ? { angle: selectedBranch.angle || selectedBranch.distinction }
              : {}),
            ...(selectedBranch.characters?.length ? { characters: selectedBranch.characters } : {}),
          },
        ]
      : [];
    const allUrls = Object.values(stepUrls).flat();
    const pitchText = prompt.trim() || projectName;
    const nextIdeaArtifacts = {
      ...ideaFields,
      pitch: ideaFields.pitch || pitchText,
      logLine: ideaFields.logLine || pitchText,
      payoff: ideaFields.payoff || chosenStory?.payoff?.trim() || '',
      formatNotes: ideaFields.formatNotes || customSpecs.trim(),
    };
    const nextGenesisConfig = {
      mood: selectedMood,
      moodOptions: [...presetMoods.map(option => ({ title: option.label, description: option.description })),
        ...aiMoods.map(option => ({ title: option.title, description: option.desc }))],
      lookOptions: visualLooks.map(option => ({ title: option.value, description: option.description })),
      customMood: customMoodText,
      ...(emptyDAG ? { look: lookText } : {}),
      ...(selectedTone.trim() ? { tone: selectedTone.trim() } : {}),
      ...(selectedPacing.trim() ? { pacing: selectedPacing.trim() } : {}),
      modelEngine: selectedModel,
      directorDirective: customDirective,
      branches: emptyDAG ? [] : branchesData,
      referenceUrls: allUrls,
      customSpecs,
    };

    try {
      if (addToProject) {
        const res = await wizardFetch(`/api/projects/${addToProject.projectId}/ideas`, {
          errorToast: false,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: addToProject.revision,
            ideaPrompt: pitchText,
            ideaArtifacts: nextIdeaArtifacts,
            targetDurationSec: selectedDuration,
            projectIntent: {
              ...(selectedKind.trim() ? { kind: selectedKind.trim() } : {}),
              ...(selectedStyle.trim() ? { style: selectedStyle.trim() } : {}),
              ...(selectedGenre.trim() ? { genre: selectedGenre.trim() } : {}),
              language: 'en',
            },
            genesisConfig: nextGenesisConfig,
          }),
        });
        const data = await res.json();
        if (res.ok && data.success && data.project) {
          setIsExiting(true);
          setTimeout(() => {
            addToProject.onIdeaAdded({ project: data.project, ideaNodeId: data.ideaNodeId });
          }, 320);
        } else {
          toast.error(data.error || 'Failed to add idea branch.');
          setIsSubmitting(false);
        }
        return;
      }

      const res = await wizardFetch('/api/projects/create', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: projectName,
          path: folderPath.trim() || undefined,
          aspectRatio: selectedAspect,
          fps: selectedFps,
          targetDurationSec: selectedDuration,
          projectIntent: {
            ...(selectedKind.trim() ? { kind: selectedKind.trim() } : {}),
            ...(selectedStyle.trim() ? { style: selectedStyle.trim() } : {}),
            ...(selectedGenre.trim() ? { genre: selectedGenre.trim() } : {}),
            language: 'en',
          },
          basePresetId: resolvedPresetId,
          ideaPrompt: emptyDAG ? undefined : pitchText,
          ideaArtifacts: emptyDAG ? undefined : nextIdeaArtifacts,
          emptyDAG,
          genesisConfig: nextGenesisConfig,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.project) {
        // Clear saved draft since project was successfully created
        draftActive.current = false;
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {}

        setIsExiting(true);
        setTimeout(() => {
          onProjectCreated(data.project);
        }, 320);
      } else {
        toast.error(data.error || 'Failed to create project.');
        setIsSubmitting(false);
      }
    } catch (err: any) {
      toast.error(err.message || 'Server connection error.');
      setIsSubmitting(false);
    }
  };

  const testEngine = async () => {
    engineTest.current?.abort();
    const controller = new AbortController();
    engineTest.current = controller;
    setVerifiedModel(null);
    setEngineError('');
    try {
      const preferences = await wizardJson<{ ollamaModel?: string; models: Record<string, { enabled: boolean; allowed: string[] }> }>(
        '/api/ai/providers/preferences', { signal: controller.signal, errorToast: false },
      );
      if (controller.signal.aborted) return false;
      const model = selectedModel === 'ollama' ? preferences.ollamaModel ?? 'auto' : 'default';
      const access = preferences.models?.['engine:' + selectedModel];
      const config = JSON.stringify([access?.enabled ?? true, [...(access?.allowed ?? ['Text'])].sort()]);
      await cachedPreflight(selectedModel, model, config, async () => {
        const data = await wizardJson<{ success?: boolean; engine?: string; error?: string }>('/api/ai/test-connection', {
          errorToast: false,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelEngine: selectedModel }),
        });
        if (!data.success || data.engine !== selectedModel) throw new Error(data.error || 'Connection test failed.');
      });
      if (controller.signal.aborted) return false;
      setVerifiedModel(selectedModel);
      return true;
    } catch (error) {
      if (!controller.signal.aborted) {
        invalidatePreflight(selectedModel);
        setEngineError((error as Error).message);
      }
      return false;
    }
  };

  const moodContext = [
    prompt,
    ...allVariations
      .filter((item) => selectedCards.has(item.id))
      .map((item) => item.title + ': ' + (item.story || item.summary || '')),
  ]
    .filter(Boolean)
    .join('\n');

  const visibleSteps = [1, 2, 3, 4, 5, 6, 7];
  const stepNames = ['Brief', 'Sharpen', 'Idea', 'Mood', 'Story', 'Look', 'Review'];
  const headings = [
    'Start with an idea.',
    'Sharpen your idea.',
    'Shape the story core.',
    'Set the mood.',
    'Find your story direction.',
    'Define the visual language.',
    'Ready for the studio.',
  ];
  const descriptions = [
    'Describe what you want to make. The details can follow.',
    'Answer a few quick questions to lock down conflict, stakes, and ending.',
    'Distilling your pitch and answers into a logline, conflict, and dramatic question.',
    'Choose the emotional register, tone, and pacing that will shape your story.',
    'Exploring distinct ways to tell your story—choose one or write your own.',
    'Choose a visual look for your story.',
    'Review your setup before creating the project.',
  ];

  const canContinue =
    !isSubmitting &&
    !isAmbientGenerating &&
    !waitingForEngine &&
    !isSharpening &&
    !isSynthesizingIdea &&
    (currentStep !== 5 || Boolean(chosenStory)) &&
    (currentStep !== 7 || isAddMode || (Boolean(resolvedPresetId && resolvedRenderStyle) && !isResolvingStyle));

  const next = () => {
    if (!canContinue) return;
    setErrorMsg('');
    if (currentStep === 1) {
      const sharpenSig = JSON.stringify({
        prompt: prompt.trim(),
        genre: selectedGenre.trim(),
        model: selectedModel,
      });
      if (sharpenQuestions.length > 0 && lastSharpenSigRef.current === sharpenSig) {
        advanceToStep(2);
      } else {
        void startSharpenQuestions();
      }
    } else if (currentStep === 2) {
      const answers = collectIdeaAnswers(sharpenQuestions, sharpenSelected, sharpenCustom);
      const synthSig = JSON.stringify({
        prompt: prompt.trim(),
        genre: selectedGenre.trim(),
        model: selectedModel,
        answers,
      });
      if ((ideaFields.logLine || ideaFields.dramaticQuestion) && lastSynthesizeSigRef.current === synthSig) {
        advanceToStep(3);
      } else {
        void startSynthesizeIdea(answers);
      }
    } else if (currentStep === 3) {
      const moodSig = JSON.stringify({
        moodContext: moodContext.trim() || 'A high-impact cinematic film concept',
        model: selectedModel,
      });
      if (moodContext.trim() && (aiMoods.length === 0 || lastMoodSigRef.current !== moodSig)) {
        void triggerAiMoodAnalysis(moodContext);
      }
      advanceToStep(4);
    } else if (currentStep === 4) {
      const storySig = JSON.stringify({
        prompt: prompt.trim(),
        title: title.trim(),
        duration: selectedDuration,
        model: selectedModel,
        mood: customMood || selectedMood,
        genre: selectedGenre.trim(),
        tone: selectedTone.trim(),
        pacing: selectedPacing.trim(),
        directive: customDirective,
        idea: ideaFields,
      });
      if (initialVariations.length > 0 && lastStorySigRef.current === storySig) {
        advanceToStep(5);
      } else {
        void triggerAmbientGeneration();
      }
    } else if (currentStep === 7) void handleStartProduction(emptySetupFrom !== undefined);
    else advanceToStep(currentStep + 1);
  };

  // Reattach to the same draft request: the server shares running work and persists successes.
  useEffect(() => {
    if (!showGuidedFlow) return;
    if (initialDraft?.currentStep === 2 && !sharpenQuestions.length && prompt.trim()) {
      void startSharpenQuestions();
    } else if (initialDraft?.currentStep === 5 && !allVariations.length) {
      void fetchStoryDirections(true).catch(() => {});
    }
  }, []);

  const stepIntroduction = (
    <div data-art-exclusion className={cn('mx-auto w-full shrink-0 space-y-1.5 px-2 pb-3 pt-1 sm:px-4 text-center', activeWidthClass)}>
      <Primitive.Title className="text-2xl font-semibold tracking-tight sm:text-3xl">
        {headings[currentStep - 1]}
      </Primitive.Title>
      <Primitive.Description id="create-description" className={currentStep === 1 ? 'sr-only' : 'text-xs leading-relaxed text-text-muted sm:text-sm'}>
        {descriptions[currentStep - 1]}
      </Primitive.Description>
    </div>
  );

  return (
    <SetupInputContext.Provider value={inputVariant}><Primitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          closeAndDiscard();
        }
      }}
    >
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 bg-app" />
        <Primitive.Content
          aria-describedby="create-description"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            promptInputRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (isSubmitting) event.preventDefault();
          }}
          className={`fixed inset-0 z-50 isolate flex flex-col overflow-clip text-text-primary outline-none transition-opacity duration-normal motion-reduce:transition-none ${
            isExiting ? 'pointer-events-none opacity-0' : ''
          }`}
          style={getPageBackground()}
        >

          <form className="flex min-h-0 flex-1 flex-col"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!showGuidedFlow) {
                    void handleQuickCreate('write');
                  } else {
                    next();
                  }
                }}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault();
                    if (!showGuidedFlow) {
                      void handleQuickCreate('write');
                    } else {
                      next();
                    }
                  }
                }}
              >
                {!showGuidedFlow ? (
                  <div className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden">
                    <AsciiArt appearance={getDefaultStartAppearance()} exclusionStyle="soft" />

                    {/* Compact Header matching Guided Setup */}
                    <header className="relative z-10 shrink-0 px-4 sm:px-8">
                      <div
                        data-art-exclusion
                        className="mx-auto flex min-h-16 w-full max-w-[832px] items-center justify-between gap-3 px-2 sm:px-4"
                      >
                        <div className="flex items-center gap-3">
                          <Film className="size-5" aria-hidden />
                          <span className="text-sm font-semibold tracking-tight">Shotgraph</span>
                        </div>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={closeAndDiscard}
                          aria-label="Close new project dialog"
                          className="flex size-8 items-center justify-center rounded-lg text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    </header>

                    {/* Centered Quiet Column */}
                    <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 sm:px-8 sm:py-10">
                      <div data-art-exclusion className="mx-auto my-auto w-full max-w-[832px] space-y-6 px-2 sm:px-4">
                        <div className="space-y-1.5 text-center">
                          <Primitive.Title className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
                            Start with an idea.
                          </Primitive.Title>
                          <Primitive.Description id="create-description" className="sr-only">
                            Jot down your initial idea to open the Write workspace, or begin on a blank canvas.
                          </Primitive.Description>
                        </div>

                        {/* Primary Idea Framed Canvas */}
                        <div className="space-y-3 rounded-dialog border border-subtle bg-surface p-4 sm:p-6">
                          <Label htmlFor="quick-idea-input" className="sr-only">
                            Idea
                          </Label>
                          <textarea
                            id="quick-idea-input"
                            ref={promptInputRef}
                            rows={4}
                            value={prompt}
                            onChange={(e) => handleTextChangeWithUrlExtraction(1, e.target.value, setPrompt)}
                            placeholder="A story, a scene, a character. What do you have in mind?"
                            className="block min-h-40 w-full resize-none border-0 bg-transparent p-0 text-xl leading-relaxed text-text-primary placeholder:text-text-muted/60 focus:outline-none sm:min-h-48 sm:text-2xl"
                          />
                          <ReferenceLinks urls={stepUrls[1] || []} onRemove={(url) => removeUrl(1, url)} />
                          <p className="text-xs text-text-muted">
                            Include reference links, or start with just a thought.
                          </p>
                        </div>

                        {/* Optional Title & Location */}
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="quick-project-title" className="text-xs font-medium text-text-muted">
                              Project name
                            </Label>
                            <Input
                              id="quick-project-title"
                              value={titleEdited ? title : ''}
                              onChange={(e) => {
                                setTitleEdited(true);
                                setTitle(e.target.value);
                              }}
                              placeholder={
                                prompt.trim()
                                  ? prompt.trim().split(/[\n.!?]/)[0].trim().slice(0, 40) || 'Untitled Video Project'
                                  : 'Untitled Video Project'
                              }
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="quick-project-location" className="text-xs font-medium text-text-muted">
                              Location
                            </Label>
                            <div className="flex items-center gap-1.5">
                              <Input
                                id="quick-project-location"
                                value={folderPath}
                                onChange={(e) => setFolderPath(e.target.value)}
                                placeholder={displayedLocation}
                                className="min-w-0 flex-1 text-xs font-mono"
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isPickingDir || isSubmitting}
                                onClick={() => void handlePickDirectory()}
                                title="Choose folder"
                              >
                                <FolderOpen className="size-3.5" />
                              </Button>
                            </div>
                          </div>
                        </div>

                        <details className="text-sm text-text-muted">
                          <summary className="cursor-pointer">Production defaults · {selectedAspect} · {selectedFps} fps</summary>
                          <div className="mt-3 flex flex-wrap gap-4">
                            <label>Aspect ratio
                              <select className="ml-2 rounded-lg border border-control bg-card p-2" value={selectedAspect}
                                onChange={event => { setSelectedAspect(event.target.value as AspectRatio); setAspectEdited(true); }}>
                                {['16:9','9:16','1:1','4:3','2.39:1'].map(ratio => <option key={ratio}>{ratio}</option>)}
                              </select>
                            </label>
                            <label>Frame rate
                              <select className="ml-2 rounded-lg border border-control bg-card p-2" value={selectedFps}
                                onChange={event => setSelectedFps(Number(event.target.value))}>
                                {SUPPORTED_PROJECT_FPS.map(fps => <option key={fps} value={fps}>{fps} fps</option>)}
                              </select>
                            </label>
                          </div>
                        </details>

                        {errorMsg && (
                          <p role="alert" className="text-xs text-red-400">
                            {errorMsg}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Restrained Footer */}
                    <footer
                      data-art-exclusion
                      className="relative z-10 shrink-0 border-t border-subtle bg-app px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-10"
                    >
                      <div className="mx-auto flex w-full max-w-[832px] flex-wrap items-center justify-between gap-3 px-2 sm:px-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={isSubmitting}
                            onClick={() => void handleQuickCreate('blank')}
                          >
                            Blank Canvas
                          </Button>
                          <Button
                            type="button"
                            variant="quiet"
                            disabled={isSubmitting}
                            onClick={() => setGuidedMode(true)}
                          >
                            Guided setup
                          </Button>
                        </div>
                        <Button
                          type="submit"
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? (
                            <>
                              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                              Creating…
                            </>
                          ) : (
                            'Start Writing'
                          )}
                        </Button>
                      </div>
                    </footer>
                  </div>
                ) : (
                <SetupFlow
                  variant={flowVariant}
                  background={<AsciiArt appearance={getDefaultStartAppearance()} exclusionStyle="soft" />}
                  columnClassName={activeWidthClass}
                  disabled={isSubmitting}
                  header={<SetupHeader showProjectLabel={flowVariant !== 'Quiet focus'} variant={headerVariant} step={stepNames[visibleSteps.indexOf(currentStep)]} position={visibleSteps.indexOf(currentStep) + 1} total={visibleSteps.length} disabled={isSubmitting} onClose={closeAndDiscard} className={['Original', 'Aligned bands', 'Quiet focus'].includes(flowVariant) ? activeWidthClass : undefined}/>}
                  progress={<StepIndicator steps={stepNames} currentStep={visibleSteps.indexOf(currentStep) + 1} furthestStep={visibleSteps.filter(step => step <= furthestStep).length} variant={isSideSetupFlow(flowVariant) ? 'chapters' : stepIndicatorVariant} disabled={isSubmitting || isAmbientGenerating || waitingForEngine} onStepClick={step => advanceToStep(visibleSteps[step - 1])} vertical={isSideSetupFlow(flowVariant)} appearance={['Split sidebar', 'Split workspace'].includes(flowVariant) ? 'rows' : 'plain'}/>}
                  introduction={isSplitSetupFlow(flowVariant) ? stepIntroduction : null}
                  actions={
                  <div
                    data-art-exclusion
                    className={cn("w-full mx-auto px-2 sm:px-4 shrink-0 pt-3", activeWidthClass)}
                  >
                    <SetupActions
                      back={currentStep > 1}

                      variant={footerVariant}
                      vertical={flowVariant === 'Action rail'}
                      disabled={!canContinue}
                      loading={isSubmitting}
                      onBack={goBack}
                      middle={flowVariant === 'Original' &&
                        <StepIndicator
                          steps={stepNames}
                          currentStep={visibleSteps.indexOf(currentStep) + 1}
                          furthestStep={visibleSteps.filter((step) => step <= furthestStep).length}
                          variant={stepIndicatorVariant}
                          disabled={isSubmitting || isAmbientGenerating || waitingForEngine}
                          onStepClick={(step) => advanceToStep(visibleSteps[step - 1])}
                        />
                      }
                      extra={
                        currentStep === 1 ? (
                          <Button
                            type="button"
                            variant="quiet"
                            disabled={isSubmitting || isSharpening}
                            onClick={() => advanceToStep(3)}
                          >
                            Skip
                          </Button>
                        ) : undefined
                      }
                      primary={
                        currentStep === 7
                          ? (isAddMode ? 'Add Idea' : 'Create project')
                          : currentStep === 1
                            ? 'Sharpen Idea'
                            : currentStep === 2
                              ? 'Review Idea'
                              : currentStep === 4
                                ? 'Generate Story'
                                : 'Continue'
                      }
                    />
                  </div>
                  }
                >
                  {/* Scrollable Stage Area (Only the step content scrolls) */}
                  <div
                    ref={dialogRef}
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable_both-edges]"
                  >
                    <div className={cn('flex min-h-full flex-col px-1 py-4', currentStep === 7 && 'pb-28')}>
                    <div data-step-content className="my-auto w-full shrink-0 space-y-6">
                    {!isSplitSetupFlow(flowVariant) &&
                      !(currentStep === 2 && !isSharpening && sharpenQuestions.length > 0) &&
                      stepIntroduction}
                    {/* Step 1: Creative brief */}
                    {currentStep === 1 && (
                      <div
                        data-art-exclusion
                        className={cn("w-full mx-auto px-2 sm:px-4 space-y-5", activeWidthClass)}
                      >
                        <ProjectIdeaInput ref={promptInputRef} variant={ideaInputVariant} value={prompt} onChange={value => handleTextChangeWithUrlExtraction(1, value, setPrompt)} />
                        <div className="space-y-1.5">
                          <Label htmlFor="wizard-genre" className="text-xs text-text-muted">Genre (optional)</Label>
                          <Input
                            id="wizard-genre"
                            value={selectedGenre}
                            onChange={(e) => setSelectedGenre(e.target.value)}
                            placeholder="e.g. Sci-fi thriller, intimate drama, documentary"
                          />
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {GENRE_SUGGESTIONS.map((item) => (
                              <button
                                key={item}
                                type="button"
                                onClick={() => setSelectedGenre(item)}
                                className={cn(
                                  'rounded-full border px-2 py-0.5 text-[11px] transition',
                                  selectedGenre.toLowerCase() === item.toLowerCase()
                                    ? 'border-focus bg-hover text-text-primary'
                                    : 'border-subtle text-text-muted hover:border-focus/60 hover:text-text-primary',
                                )}
                              >
                                {item}
                              </button>
                            ))}
                          </div>
                        </div>
                        <ReferenceLinks urls={stepUrls[1] || []} onRemove={(url) => removeUrl(1, url)} />
                      </div>
                    )}

                    {/* Step 2: Sharpen Idea (Q&A) */}
                    {currentStep === 2 && (
                      <div data-art-exclusion className={cn("w-full mx-auto px-2 sm:px-4 space-y-6", activeWidthClass)}>
                        {isSharpening ? (
                          <div
                            role="status"
                            className="mx-auto w-full max-w-lg space-y-4 text-left animate-in fade-in duration-300"
                          >
                            <ol className="space-y-2.5 border-t border-subtle pt-4 text-xs" aria-label="Idea sharpening progress">
                              {[
                                {
                                  label: 'Starting creative engine',
                                  detail: selectedModel,
                                  state: ssePhase === 'generating' || ssePhase === 'parsing' ? ('done' as const) : ('active' as const),
                                },
                                {
                                  label: 'Generating tailored questions',
                                  detail: 'Checking conflict, stakes, ending',
                                  state: ssePhase === 'parsing' ? ('done' as const) : ssePhase === 'generating' ? ('active' as const) : ('pending' as const),
                                },
                                {
                                  label: 'Formatting questionnaire',
                                  detail: 'Preparing interactive choices',
                                  state: ssePhase === 'parsing' ? ('active' as const) : ('pending' as const),
                                },
                              ].map((step) => (
                                <li key={step.label} className="flex items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full',
                                      step.state === 'done'
                                        ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                                        : step.state === 'active'
                                          ? 'text-accent-primary'
                                          : 'border border-subtle bg-surface text-text-muted/50',
                                    )}
                                  >
                                    {step.state === 'done' ? (
                                      <Check className="size-2.5 stroke-[2.5]" />
                                    ) : step.state === 'active' ? (
                                      <Loader2 className="size-3.5 motion-safe:animate-spin" />
                                    ) : (
                                      <span className="size-1.5 rounded-full bg-current" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                                    <span className={cn('font-medium', step.state === 'pending' ? 'text-text-muted' : 'text-text-primary')}>
                                      {step.label}
                                    </span>
                                    <span className="text-[11px] text-text-muted truncate">{step.detail}</span>
                                  </div>
                                </li>
                              ))}
                            </ol>
                            <p className="border-t border-subtle pt-3 text-[11px] text-text-muted flex items-center justify-between">
                              <span>Elapsed</span>
                              <span aria-hidden="true" className="font-mono tabular-nums">{sharpenElapsed}s</span>
                            </p>
                            {sseStreamPreview && (
                              <pre className="max-h-24 overflow-hidden rounded-lg border border-subtle bg-surface/50 p-2.5 text-[11px] font-mono text-text-muted whitespace-pre-wrap break-words">
                                {sseStreamPreview}
                              </pre>
                            )}
                          </div>
                        ) : sharpenQuestions.length > 0 ? (
                          <IdeaQuestionsCard
                            rawIdea={prompt.trim()}
                            questions={sharpenQuestions}
                            isLoadingNext={isLoadingNextQuestion}
                            isSynthesizing={isSynthesizingIdea}
                            error={sharpenError}
                            initialSelected={sharpenSelected}
                            initialCustom={sharpenCustom}
                            onAnswersStateChange={(sel, cust) => {
                              setSharpenSelected(sel);
                              setSharpenCustom(cust);
                            }}
                            onRequestNextQuestion={requestNextSharpenQuestion}
                            onTruncateAfter={(idx) => setSharpenQuestions((prev) => prev.slice(0, idx + 1))}
                            hideApplyButton
                            onComplete={(answers) => void startSynthesizeIdea(answers)}
                            onSkipRemaining={() => {
                              nextQuestionAbortRef.current?.abort();
                              setIsLoadingNextQuestion(false);
                              void startSynthesizeIdea(
                                collectIdeaAnswers(sharpenQuestions, sharpenSelected, sharpenCustom, false),
                              );
                            }}
                          />
                        ) : (
                          <div className="mx-auto max-w-md rounded-xl border border-subtle bg-card p-5 space-y-3 text-center">
                            <p className="text-sm text-text-primary">
                              {sharpenError || 'Could not load questions for this idea.'}
                            </p>
                            <div className="flex items-center justify-center gap-2">
                              <Button type="button" variant="secondary" size="sm" onClick={() => void startSharpenQuestions()}>
                                Retry
                              </Button>
                              <Button type="button" variant="ghost" size="sm" onClick={() => advanceToStep(3)}>
                                Enter details manually
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 3: Review Idea */}
                    {currentStep === 3 && (
                      <div data-art-exclusion className={cn("w-full mx-auto px-2 sm:px-4 space-y-6", activeWidthClass)}>
                        {isSynthesizingIdea ? (
                          <div
                            role="status"
                            className="mx-auto w-full max-w-lg space-y-4 text-left animate-in fade-in duration-300"
                          >
                            <ol className="space-y-2.5 border-t border-subtle pt-4 text-xs" aria-label="Idea review progress">
                              {[
                                {
                                  label: 'Starting creative engine',
                                  detail: selectedModel,
                                  state: ssePhase === 'generating' || ssePhase === 'parsing' ? ('done' as const) : ('active' as const),
                                },
                                {
                                  label: 'Drafting logline & dramatic question',
                                  detail: 'Distilling logline, conflict, stakes',
                                  state: ssePhase === 'parsing' ? ('done' as const) : ssePhase === 'generating' ? ('active' as const) : ('pending' as const),
                                },
                                {
                                  label: 'Preparing editable review',
                                  detail: 'Formatting fields for story generation',
                                  state: ssePhase === 'parsing' ? ('active' as const) : ('pending' as const),
                                },
                              ].map((step) => (
                                <li key={step.label} className="flex items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full',
                                      step.state === 'done'
                                        ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                                        : step.state === 'active'
                                          ? 'text-accent-primary'
                                          : 'border border-subtle bg-surface text-text-muted/50',
                                    )}
                                  >
                                    {step.state === 'done' ? (
                                      <Check className="size-2.5 stroke-[2.5]" />
                                    ) : step.state === 'active' ? (
                                      <Loader2 className="size-3.5 motion-safe:animate-spin" />
                                    ) : (
                                      <span className="size-1.5 rounded-full bg-current" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                                    <span className={cn('font-medium', step.state === 'pending' ? 'text-text-muted' : 'text-text-primary')}>
                                      {step.label}
                                    </span>
                                    <span className="text-[11px] text-text-muted truncate">{step.detail}</span>
                                  </div>
                                </li>
                              ))}
                            </ol>
                            <p className="border-t border-subtle pt-3 text-[11px] text-text-muted flex items-center justify-between">
                              <span>Elapsed</span>
                              <span aria-hidden="true" className="font-mono tabular-nums">{sharpenElapsed}s</span>
                            </p>
                            {sseStreamPreview && (
                              <pre className="max-h-24 overflow-hidden rounded-lg border border-subtle bg-surface/50 p-2.5 text-[11px] font-mono text-text-muted whitespace-pre-wrap break-words">
                                {sseStreamPreview}
                              </pre>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-5">
                            {sharpenError && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-surface p-3 text-xs">
                                <span className="text-red-400">{sharpenError}</span>
                                <Button type="button" variant="secondary" size="sm" onClick={() => void startSynthesizeIdea()}>
                                  Retry
                                </Button>
                              </div>
                            )}
                            <IdeaFieldsEditor
                              value={ideaFields}
                              onChange={setIdeaFields}
                              onResharpen={() => void startSharpenQuestions()}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 4: Mood & Tone */}
                    {currentStep === 4 && (
                      <div data-art-exclusion className="space-y-6">
                        {isAiAnalyzingMood && <p role="status" className="text-center text-sm text-text-muted">Mood suggestions are still loading. Continue skips this optional choice.</p>}
                        <div className="w-full mx-auto px-2">
                          <MoodPicker
                            variant={visualListVariant}
                            genre={selectedGenre.trim() || prompt}
                            value={selectedMood}
                            customMood={customMood}
                            onChange={(selectedTitle) => {
                              setSelectedMood(selectedTitle);
                            }}
                            onCustomMoodChange={(val) =>
                              handleTextChangeWithUrlExtraction(3, val, setCustomMood)
                            }
                            suggestion={
                              aiMoods.find((mood) => mood.isRecommended) || aiMoods[0]
                            }
                            loading={isAiAnalyzingMood}
                            error={!!aiMoodError}
                            hasIdea={!!moodContext.trim()}
                            onRetry={() => triggerAiMoodAnalysis(moodContext)}
                            extraOptions={(
                              <div className="mx-auto max-w-[832px] px-2 sm:px-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-subtle pt-4">
                                <div className="space-y-1.5">
                                  <Label htmlFor="wizard-tone" className="text-xs text-text-muted">Tone / Feel (optional)</Label>
                                  <Input
                                    id="wizard-tone"
                                    value={selectedTone}
                                    onChange={(e) => setSelectedTone(e.target.value)}
                                    placeholder="e.g. Grounded, dry-wry, restrained"
                                  />
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    {TONE_SUGGESTIONS.map((item) => (
                                      <button
                                        key={item}
                                        type="button"
                                        onClick={() => setSelectedTone(item)}
                                        className={cn(
                                          'rounded-full border px-2 py-0.5 text-[11px] transition',
                                          selectedTone.toLowerCase() === item.toLowerCase()
                                            ? 'border-focus bg-hover text-text-primary'
                                            : 'border-subtle text-text-muted hover:border-focus/60 hover:text-text-primary',
                                        )}
                                      >
                                        {item}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="wizard-pacing" className="text-xs text-text-muted">Pacing / Rhythm (optional)</Label>
                                  <Input
                                    id="wizard-pacing"
                                    value={selectedPacing}
                                    onChange={(e) => setSelectedPacing(e.target.value)}
                                    placeholder="e.g. Unhurried & contemplative, kinetic"
                                  />
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    {PACING_SUGGESTIONS.map((item) => (
                                      <button
                                        key={item}
                                        type="button"
                                        onClick={() => setSelectedPacing(item)}
                                        className={cn(
                                          'rounded-full border px-2 py-0.5 text-[11px] transition',
                                          selectedPacing.toLowerCase() === item.toLowerCase()
                                            ? 'border-focus bg-hover text-text-primary'
                                            : 'border-subtle text-text-muted hover:border-focus/60 hover:text-text-primary',
                                        )}
                                      >
                                        {item}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          />
                          <ReferenceLinks urls={stepUrls[3] || []} onRemove={(url) => removeUrl(3, url)} />
                        </div>
                      </div>
                    )}

                    {/* Step 5: Story Directions */}
                    {currentStep === 5 && (
                      <div data-art-exclusion className="space-y-6">
                        {isAmbientGenerating ? (
                          <div
                            role="status"
                            className={cn('w-full mx-auto px-2 sm:px-4 space-y-4 text-left animate-in fade-in duration-300', activeWidthClass)}
                          >
                            <div className="mx-auto max-w-lg space-y-4">
                              <ol className="space-y-2.5 border-t border-subtle pt-4 text-xs" aria-label="Story generation progress">
                                {(
                                  [
                                    {
                                      label: 'Creative brief captured',
                                      detail: prompt.trim() ? 'Idea and references ready' : 'Using default concept brief',
                                      state: 'done' as const,
                                    },
                                    {
                                      label: waitingForEngine
                                        ? 'Checking creative engine'
                                        : verifiedModel === selectedModel
                                          ? 'Creative engine connected'
                                          : 'Language engine selected',
                                      detail: waitingForEngine
                                        ? 'Testing model availability'
                                        : verifiedModel === selectedModel
                                          ? 'Language engine ready'
                                          : 'Resuming with selected engine',
                                      state: waitingForEngine ? ('active' as const) : ('done' as const),
                                    },
                                    {
                                      label: waitingForEngine ? 'Generate story directions' : 'Generating story directions',
                                      detail: waitingForEngine ? 'Queued until engine check completes' : 'Drafting 3 story options',
                                      state: waitingForEngine ? ('pending' as const) : ('active' as const),
                                    },
                                  ]
                                ).map((step) => (
                                  <li key={step.label} className="flex items-start gap-2.5">
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full',
                                        step.state === 'done'
                                          ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                                          : step.state === 'active'
                                            ? 'text-accent-primary'
                                            : 'border border-subtle bg-surface text-text-muted/50',
                                      )}
                                    >
                                      {step.state === 'done' ? (
                                        <Check className="size-2.5 stroke-[2.5]" />
                                      ) : step.state === 'active' ? (
                                        <Loader2 className="size-3.5 motion-safe:animate-spin" />
                                      ) : (
                                        <span className="size-1.5 rounded-full bg-current" />
                                      )}
                                    </span>
                                    <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                                      <span
                                        className={cn(
                                          'font-medium',
                                          step.state === 'pending' ? 'text-text-muted' : 'text-text-primary',
                                        )}
                                      >
                                        {step.label}
                                      </span>
                                      <span className="text-[11px] text-text-muted truncate">
                                        {step.detail}
                                      </span>
                                    </div>
                                  </li>
                                ))}
                              </ol>

                              <p className="border-t border-subtle pt-3 text-[11px] text-text-muted flex items-center justify-between">
                                <span>Elapsed</span>
                                <span aria-hidden="true" className="font-mono tabular-nums">{storyElapsed}s</span>
                              </p>
                              <Button variant="secondary" onClick={() => {
                                ++navigationRun.current;
                                engineTest.current?.abort();
                                generation.current?.abort();
                                setWaitingForEngine(false);
                                setIsAmbientGenerating(false);
                              }}>Stop waiting and write a direction</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="w-full mx-auto px-2 space-y-4">
                            {(errorMsg || engineError || allVariations.length === 0) && (
                              <div className="mx-auto max-w-[832px] space-y-3 px-5">
                                <div role="status" className="space-y-2 text-sm">
                                  <p className="text-text-primary">{errorMsg || engineError ? 'Story generation failed. Retry or write your own direction below.' : 'Your story directions aren’t available yet. Generate directions or write your own below.'}</p>
                                  {(errorMsg || engineError) && <p className="break-words text-text-muted">{errorMsg || engineError}</p>}
                                </div>
                                <Button variant="secondary" onClick={() => void triggerAmbientGeneration()}>{errorMsg || engineError ? 'Retry story directions' : 'Get story directions'}</Button>
                              </div>
                            )}
                            <StoryDeck
                              directions={allVariations}
                              selected={selectedCards}
                              onToggle={toggleCardPick}
                              presentation={storyPresentation}
                              contentVariant={storyContent}
                              customPrompt={refinePrompt}
                              onCustomPromptChange={(val) =>
                                handleTextChangeWithUrlExtraction(
                                  5,
                                  val,
                                  setRefinePrompt,
                                )
                              }
                              onAddCustomDirection={addCustomVariation}
                            />
                            <ReferenceLinks urls={stepUrls[5] || []} onRemove={(url) => removeUrl(5, url)} />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 6: Visual Looks - Cards carousel is the main focus, with custom look integrated as card */}
                    {currentStep === 6 && (
                      <div data-art-exclusion className="space-y-8">
                        {chosenStoryIds.map((id) => (
                          <section key={id} className="space-y-4">
                            {/* Cards Visual List */}
                            <div className="w-full mx-auto px-2">
                              <LookPicker
                                variant={visualListVariant}
                                genre={selectedGenre.trim() || prompt}
                                label="Visual look"
                                value={branchAesthetics[id] || 'Warm 35mm Film'}
                                customLook={customAesthetics[id] || ''}
                                onChange={(value) =>
                                  setBranchAesthetics((prev) => ({
                                    ...prev,
                                    [id]: value,
                                  }))
                                }
                                onCustomLookChange={(val) =>
                                  setCustomAesthetics((prev) => ({
                                    ...prev,
                                    [id]: val,
                                  }))
                                }
                              />
                            </div>
                          </section>
                        ))}
                      </div>
                    )}

                    {/* Step 7: Review */}
                    {currentStep === 7 && (
                      <div
                        data-art-exclusion
                        className={cn("w-full mx-auto px-2 sm:px-4", activeWidthClass)}
                      >
                        {!isAddMode && (
                          <div className="mb-8 space-y-5 border-b border-subtle pb-6">
                            <ProjectTitleField value={projectTitle} onChange={value => { setTitle(value); setTitleEdited(true); }} />
                            <div className="space-y-2">
                              <Label htmlFor="project-folder" className="text-xs text-text-muted">Project folder</Label>
                              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                                <Input id="project-folder" value={folderPath} onChange={event => setFolderPath(event.target.value)} placeholder={displayedLocation} aria-describedby="project-folder-help" />
                                <Button variant="secondary" borderTone="subtle" loading={isPickingDir} onClick={handlePickDirectory}><FolderOpen />Choose folder</Button>
                              </div>
                              <p id="project-folder-help" className="break-all text-xs text-text-muted">Save to: {displayedLocation}</p>
                            </div>
                          </div>
                        )}
                        {emptySetupFrom === undefined && chosenStory && (
                          <div className="mb-6 space-y-1.5">
                            <Label htmlFor="wizard-story-payoff" className="text-xs text-text-muted">Ending</Label>
                            <Textarea
                              id="wizard-story-payoff"
                              rows={3}
                              value={chosenStory.payoff ?? ''}
                              onChange={event => {
                                const payoff = event.target.value;
                                const updatePayoff = (variations: StoryVariation[]) =>
                                  variations.map(variation => variation.id === chosenStory.id ? { ...variation, payoff } : variation);
                                if (initialVariations.some(variation => variation.id === chosenStory.id)) {
                                  setInitialVariations(updatePayoff);
                                } else {
                                  setCustomVariations(updatePayoff);
                                }
                              }}
                            />
                          </div>
                        )}
                        {!isAddMode && (
                          <>
                            <ProjectSettingsFields
                              aspect={selectedAspect}
                              onAspectChange={(aspect) => {
                                setSelectedAspect(aspect);
                                setAspectEdited(true);
                              }}
                              duration={selectedDuration}
                              onDurationChange={setSelectedDuration}
                              fps={selectedFps}
                              onFpsChange={setSelectedFps}
                              kind={selectedKind}
                              onKindChange={setSelectedKind}
                              style={selectedStyle}
                              onStyleChange={setSelectedStyle}
                              notes={customSpecs}
                              onNotesChange={value => handleTextChangeWithUrlExtraction(2, value, setCustomSpecs)}
                              references={<ReferenceLinks urls={stepUrls[2] || []} onRemove={url => removeUrl(2, url)} />}
                            />
                            <div className="mt-6 rounded-lg border border-subtle bg-card/60 p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <div className="text-xs font-medium text-text-muted">Resolved Style</div>
                                  <div className="text-sm font-semibold text-text-primary">
                                    {isResolvingStyle
                                      ? 'Resolving style preset…'
                                      : resolvedPreset?.name || resolvedPresetId || 'Unresolved'}
                                  </div>
                                </div>
                                <span className="rounded-full border border-subtle bg-surface px-2.5 py-0.5 text-xs font-mono text-text-muted">
                                  {resolvedRenderStyle ? resolvedRenderStyle.replace(/_/g, ' ') : '—'}
                                </span>
                              </div>
                              {deriveError && (
                                <p role="alert" className="text-xs text-red-400">
                                  {deriveError}
                                </p>
                              )}
                              <div className="space-y-1.5">
                                <Label htmlFor="wizard-style-preset" className="text-xs text-text-muted">
                                  Style preset
                                </Label>
                                <Select
                                  value={resolvedPresetId ?? ''}
                                  onValueChange={(value) => setPresetOverrideId(value)}
                                  disabled={stylePresets.length === 0}
                                >
                                  <SelectTrigger id="wizard-style-preset" aria-label="Style preset">
                                    <SelectValue placeholder={isResolvingStyle ? 'Resolving preset…' : 'Select a style preset'} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {stylePresets.map((preset) => (
                                      <SelectItem key={preset.id} value={preset.id}>
                                        {preset.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                          </>
                        )}
                        {emptySetupFrom === undefined && <SetupReview
                          name={projectTitle.trim() || chosenStory?.title || 'Untitled Video Project'}
                          showProjectDetails={false}
                          location={displayedLocation}
                          genre={selectedGenre.trim() || prompt}
                          engine={selectedModel}
                          mood={selectedMood || (customMood.trim() || selectedTone || selectedPacing ? 'Custom direction' : '')}
                          moodNotes={[selectedMood === 'Custom prompt' ? customMood : '', selectedTone, selectedPacing].filter(Boolean).join(' · ')}
                          directions={chosenStoryIds.map((id) => ({
                            id,
                            title:
                              allVariations.find((item) => item.id === id)?.title ||
                              `Direction ${id}`,
                            look: branchAesthetics[id] || 'Warm 35mm Film',
                            customLook: branchAesthetics[id] === 'Custom look' ? customAesthetics[id] || '' : '',
                          }))}
                        />}
                      </div>
                    )}
                    </div>
                    </div>
                  </div>

                </SetupFlow>
                )}
              </form>

          {!isAddMode && guidedMode && emptySetupFrom === undefined && <EmptyProjectAction disabled={isSubmitting} onClick={skipDirectToStudio} />}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root></SetupInputContext.Provider>
  );
};
