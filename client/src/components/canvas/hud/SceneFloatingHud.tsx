import { SceneStage } from './BlockingEditor';
import { describeStagingDirection, effectiveDirection } from '../../../../../server/src/domain/direction';
import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import { useMemo, useRef, useState } from 'react';
import { StoryboardMenuContext, StoryboardTextSettings } from './StoryboardGenerationSettings';
import { ShotListStrip } from './shotList/ShotListStrip';
import { ShotPlanEditor } from './shotList/ShotPlanEditor';
import { useShotListController } from './shotList/useShotListController';
import { Button } from '../../ui/button';
import type {
  LightRig,
  SceneBlocking,
  SceneContinuity,
  SceneEnvironment,
} from '../../../../../server/src/domain/scene';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import type {
  FilmProject,
  NodeDirection,
  ProductionScene,
  VersionNode,
} from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useAppliedDrafts, useSkillGeneration } from '../../../services/useSkillGeneration';
import { useHudDraft } from '../graph/HudDraftContext';
import type { TimelineRequest } from '../workingCuts';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';
import { RefineBar } from './RefineBar';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  FileText,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';

type SceneTab = 'shots' | 'staging' | 'stage' | 'assets' | 'direction';

type SceneRefineField =
  | 'all'
  | 'locationLook'
  | 'timeAndWeather'
  | 'lightingSetup'
  | 'spatialLayout'
  | 'directionNote'
  | 'enteringState'
  | 'exitingState';

type SuggestedSceneAsset = {
  name: string;
  category: 'character' | 'prop' | 'environment' | 'product';
  description: string;
  reason?: string;
};

type SingleSceneField = Exclude<SceneRefineField, 'all'>;

const EMPTY_ENV: SceneEnvironment = {
  locationLook: '',
  timeAndWeather: '',
  lightingSetup: '',
};

const EMPTY_BLOCKING: SceneBlocking = {
  spatialLayout: '',
  directionNote: '',
};

const EMPTY_CONTINUITY: SceneContinuity = {
  enteringState: '',
  exitingState: '',
};

const PACING_SUGGESTIONS = ['Tight & urgent', 'Measured', 'Lingering & still', 'Building tension'];
const MOOD_SUGGESTIONS = ['Tense & claustrophobic', 'Warm & nostalgic', 'Cold & clinical', 'Electric dusk'];

const fieldLabelClass = 'block text-[10px] font-mono uppercase tracking-wider text-text-muted';
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

function cleanDirection(direction: NodeDirection, guardsDraft: string): NodeDirection {
  const next: NodeDirection = {};
  const keys = ['mood', 'tone', 'pacing', 'notes'] as const;
  for (const key of keys) {
    const val = direction[key];
    if (typeof val === 'string' && val.trim()) next[key] = val.trim();
  }
  if (typeof direction.monochrome === 'boolean') next.monochrome = direction.monochrome;
  const guards = guardsDraft
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (guards.length > 0) next.negativeGuards = guards;
  return next;
}

function hasAnyText(obj: Record<string, unknown>): boolean {
  return Object.values(obj).some((v) => typeof v === 'string' && v.trim().length > 0);
}

const DEFAULT_LIGHT_RIG: LightRig = {
  sun: { azimuthDeg: 45, elevationDeg: 35 },
  key: { source: 'window', colorK: 5600, hardness: 'soft' },
  keyToFill: 4,
};

export function SceneFloatingHud({
  scene,
  node,
  project,
  onUpdateProject,
  onClose,
  onOpenAsset,
  onFocusNode,
  focusPlanId,
}: {
  scene?: ProductionScene;
  node: VersionNode;
  pendingTake?: { shotId: string; takeId: string };
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onTimelineRequest?: (req: TimelineRequest) => void;
  onOpenAsset?: (assetId: string) => void;
  onFocusNode?: (nodeId: string, tab?: string) => void;
  focusPlanId?: string;
}) {
  const navigation = useScreenplayNavigation();
  const parentScript = findSceneScript(project, node);
  const savedScriptSceneId = node?.artifacts.scriptSceneId;

  const scriptScenes: ScreenplayScene[] = useMemo(
    () => (Array.isArray(parentScript?.artifacts?.scenes) ? parentScript.artifacts.scenes : []),
    [parentScript?.artifacts?.scenes],
  );

  const boundSceneIdsByOtherNodes = useMemo(() => {
    const set = new Set<string>();
    for (const n of Object.values(project.nodes)) {
      if (n.stage !== 'scene' || n.id === node?.id || !n.artifacts?.scriptSceneId) continue;
      if (parentScript && n.parentId && n.parentId !== parentScript.id) continue;
      const familyId = n.variantFamilyId;
      const selectedId =
        familyId && parentScript?.id ? project.variantChoices?.[parentScript.id]?.[familyId] : undefined;
      const isActive = selectedId ? n.id === selectedId : !n.versionOfId;
      if (isActive) set.add(n.artifacts.scriptSceneId);
    }
    return set;
  }, [project.nodes, project.variantChoices, node?.id, parentScript]);

  const defaultScriptSceneId = useMemo(
    () =>
      node?.artifacts?.scriptSceneId ??
      scriptScenes.find((s) => !boundSceneIdsByOtherNodes.has(s.id))?.id ??
      '',
    [node?.artifacts?.scriptSceneId, scriptScenes, boundSceneIdsByOtherNodes],
  );

  const [scriptSceneId, setScriptSceneId] = useState<string>(defaultScriptSceneId);
  const [environment, setEnvironment] = useState<SceneEnvironment>(() => ({
    ...EMPTY_ENV,
    ...(node?.artifacts?.environment ?? {}),
    ...(!node?.artifacts?.environment && (node?.prompt || node?.artifacts?.textContent)
      ? { locationLook: node?.prompt || node?.artifacts?.textContent || '' }
      : {}),
  }));
  const [blocking, setBlocking] = useState<SceneBlocking>(() => ({
    ...EMPTY_BLOCKING,
    ...(node?.artifacts?.blocking ?? {}),
  }));
  const [continuity, setContinuity] = useState<SceneContinuity>(() => ({
    ...EMPTY_CONTINUITY,
    ...(node?.artifacts?.continuity ?? {}),
  }));
  const [targetDurationSec, setTargetDurationSec] = useState<number>(
    node?.plannedDurationSec ?? scene?.targetDurationSec ?? 15,
  );
  const [direction, setDirection] = useState<NodeDirection>(node?.direction ?? {});
  const [guardsDraft, setGuardsDraft] = useState(() =>
    (node?.direction?.negativeGuards ?? []).join(', '),
  );
  const [practicalsDraft, setPracticalsDraft] = useState(() =>
    (node?.artifacts?.environment?.lightRig?.practicals ?? []).join(', '),
  );

  const [activeTab, setActiveTab] = useState<SceneTab>(() => {
    const tab = navigation?.restore?.tab;
    return tab === 'staging' || tab === 'stage' || tab === 'assets' || tab === 'direction' ? tab : 'shots';
  });
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [activeRefineField, setActiveRefineField] = useState<SingleSceneField | null>(null);
  const [fieldRefinePrompt, setFieldRefinePrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Suggestions from a staging run while their own PATCH is in flight. Apply's save can go out before it comes back,
  // and saving the node's older artifacts then erased them.
  const latestSuggestions = useRef<{ nodeId: string; items: SuggestedSceneAsset[] } | undefined>(undefined);
  const [justApplied, setJustApplied] = useState(false);
  const [showManualFields, setShowManualFields] = useState(false);

  const linkedSceneIdx = useMemo(
    () => scriptScenes.findIndex((s) => s.id === scriptSceneId),
    [scriptScenes, scriptSceneId],
  );
  const linkedScriptScene = linkedSceneIdx >= 0 ? scriptScenes[linkedSceneIdx] : undefined;

  const availableScenes = useMemo(
    () => scriptScenes.filter((s) => s.id === scriptSceneId || !boundSceneIdsByOtherNodes.has(s.id)),
    [scriptScenes, scriptSceneId, boundSceneIdsByOtherNodes],
  );
  const availableIdx = availableScenes.findIndex((s) => s.id === scriptSceneId);
  const canPrevScene = availableIdx > 0;
  const canNextScene = availableIdx >= 0 && availableIdx < availableScenes.length - 1;

  const activeEngine = node?.modelEngine === 'external' ? 'antigravity-cli' : node?.modelEngine || 'antigravity-cli';
  const generation = useSkillGeneration(activeEngine, 'script');
  const drafts = useAppliedDrafts();
  const isGenerating = generation.running;

  const cleanedDirection = useMemo(
    () => cleanDirection(direction, guardsDraft),
    [direction, guardsDraft],
  );

  const currentSignature = useMemo(
    () =>
      JSON.stringify({
        scriptSceneId,
        environment,
        blocking,
        continuity,
        targetDurationSec,
        direction: cleanedDirection,
      }),
    [scriptSceneId, environment, blocking, continuity, targetDurationSec, cleanedDirection],
  );

  const savedSignature = useMemo(
    () =>
      JSON.stringify({
        scriptSceneId: node?.artifacts?.scriptSceneId ?? '',
        environment: {
          ...EMPTY_ENV,
          ...(node?.artifacts?.environment ?? {}),
          ...(!node?.artifacts?.environment && (node?.prompt || node?.artifacts?.textContent)
            ? { locationLook: node?.prompt || node?.artifacts?.textContent || '' }
            : {}),
        },
        blocking: { ...EMPTY_BLOCKING, ...(node?.artifacts?.blocking ?? {}) },
        continuity: { ...EMPTY_CONTINUITY, ...(node?.artifacts?.continuity ?? {}) },
        targetDurationSec: node?.plannedDurationSec ?? scene?.targetDurationSec ?? 15,
        direction: cleanDirection(
          node?.direction ?? {},
          (node?.direction?.negativeGuards ?? []).join(', '),
        ),
      }),
    [node, scene?.targetDurationSec],
  );

  const isDirty = currentSignature !== savedSignature;

  const save = async () => {
    if (!node) return true;
    setIsSaving(true);
    try {
      const appliedDrafts = drafts.list();
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: targetDurationSec,
          direction: cleanedDirection,
          artifacts: {
            ...node.artifacts,
            ...(latestSuggestions.current?.nodeId === node.id ? { suggestedAssets: latestSuggestions.current.items } : {}),
            ...(scriptSceneId ? { scriptSceneId } : {}),
            environment,
            blocking,
            continuity,
          },
          ...(appliedDrafts.length ? { appliedDrafts } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        drafts.clear();
        onUpdateProject(data.project);
        setJustApplied(true);
        setTimeout(() => setJustApplied(false), 2000);
        return true;
      }
      toast.error(data.error || 'Failed to save scene staging');
      return false;
    } catch (err) {
      console.error('Failed to save scene:', err);
      toast.error('Failed to save scene changes');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    drafts.clear();
    setScriptSceneId(node?.artifacts?.scriptSceneId ?? '');
    setEnvironment({
      ...EMPTY_ENV,
      ...(node?.artifacts?.environment ?? {}),
      ...(!node?.artifacts?.environment && (node?.prompt || node?.artifacts?.textContent)
        ? { locationLook: node?.prompt || node?.artifacts?.textContent || '' }
        : {}),
    });
    setBlocking({ ...EMPTY_BLOCKING, ...(node?.artifacts?.blocking ?? {}) });
    setContinuity({ ...EMPTY_CONTINUITY, ...(node?.artifacts?.continuity ?? {}) });
    setTargetDurationSec(node?.plannedDurationSec ?? scene?.targetDurationSec ?? 15);
    setDirection(node?.direction ?? {});
    setGuardsDraft((node?.direction?.negativeGuards ?? []).join(', '));
    setPracticalsDraft((node?.artifacts?.environment?.lightRig?.practicals ?? []).join(', '));
  };

  const isDirectionDirty = useMemo(
    () =>
      JSON.stringify(cleanDirection(node?.direction ?? {}, (node?.direction?.negativeGuards ?? []).join(', '))) !==
      JSON.stringify(cleanedDirection),
    [node?.direction, cleanedDirection],
  );

  const shotList = useShotListController({
    project,
    scene: node,
    parentScript,
    linkedScriptScene,
    productionSceneName: scene?.name,
    targetDurationSec,
    directionDraft: cleanedDirection,
    isDirectionDirty,
    focusPlanId,
    onUpdateProject,
    onFocusNode,
    onOpenShotsTab: () => setActiveTab('shots'),
  });

  const isCombinedDirty = isDirty || shotList.draft.isDirty;
  const saveAll = async () => {
    if (shotList.draft.isDirty && !(await shotList.draft.saveShotList())) return false;
    if (isDirty && !(await save())) return false;
    return true;
  };
  const handleCancelAll = () => {
    handleCancel();
    shotList.draft.cancelShotList();
    shotList.generation.stop();
  };

  useHudDraft(isCombinedDirty, saveAll, { reviewOnClose: true });

  const hasStaging =
    hasAnyText(environment) || Boolean(environment.lightRig) || hasAnyText(blocking) || hasAnyText(continuity);

  const runSceneStaging = async (targetField: SceneRefineField, instruction?: string) => {
    if (!node) return;

    const trimmedInstruction = instruction?.trim();
    const stagingDirection = describeStagingDirection(effectiveDirection(project, { ...node, direction: cleanDirection(direction, guardsDraft) }));
    const res = await generation.run<{
      result: {
        environment?: SceneEnvironment;
        blocking?: SceneBlocking;
        continuity?: SceneContinuity;
        plannedDurationSec?: number;
        suggestedAssets?: SuggestedSceneAsset[];
      };
      project?: FilmProject;
      draftId?: string;
    }>({
      skillId: 'skill-scene-staging',
      projectId: project.id,
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: activeEngine,
      modelName: node.modelName?.trim() || undefined,
      input: {
        ...(linkedScriptScene
          ? {
              scriptScene: {
                id: linkedScriptScene.id,
                slugline: linkedScriptScene.slugline,
                objective: linkedScriptScene.objective,
                elements: linkedScriptScene.elements,
              },
            }
          : {}),
        environment,
        blocking,
        continuity,
        plannedDurationSec: targetDurationSec,
        ...(stagingDirection ? { direction: stagingDirection } : {}),
        ...(targetField === 'all'
          ? {
              existingAssetNames: Object.values(project.assets ?? {}).map((a) => a.name),
            }
          : {}),
        targetField,
        ...(trimmedInstruction ? { instruction: trimmedInstruction } : {}),
      },
      // Trace-only: which node/field each input came from.
      contextSources: {
        scriptScene: { stage: 'script', nodeId: parentScript?.id, path: `artifacts.scenes[${linkedScriptScene?.id ?? 'none'}]` },
        environment: { stage: 'scene', nodeId: node.id, path: 'draft.environment' },
        blocking: { stage: 'scene', nodeId: node.id, path: 'draft.blocking' },
        continuity: { stage: 'scene', nodeId: node.id, path: 'draft.continuity' },
        plannedDurationSec: { stage: 'scene', nodeId: node.id, path: 'draft.plannedDurationSec' },
        direction: { stage: 'direction', nodeId: node.id, path: 'effectiveDirection(scene + draft direction)' },
        existingAssetNames: { stage: 'asset', path: 'project.assets[*].name' },
        ...(trimmedInstruction ? { instruction: { stage: 'user', path: 'refine instruction' } } : {}),
      },
    });

    if (res?.result) {
      if (targetField === 'all') drafts.set(res.draftId);
      else drafts.add(res.draftId);
      if (res.project) onUpdateProject(res.project);
      if (res.result.environment) {
        setEnvironment(res.result.environment);
        setPracticalsDraft((res.result.environment.lightRig?.practicals ?? []).join(', '));
      }
      if (res.result.blocking) setBlocking(res.result.blocking);
      if (res.result.continuity) setContinuity(res.result.continuity);
      if (Array.isArray(res.result.suggestedAssets)) {
        const latestProject = res.project ?? project;
        const existingNames = new Set(
          Object.values(latestProject.assets ?? {}).map((a) => a.name.trim().toLowerCase()),
        );
        const filteredSuggestions = res.result.suggestedAssets.filter(
          (item) => item?.name && !existingNames.has(item.name.trim().toLowerCase()),
        );
        latestSuggestions.current = { nodeId: node.id, items: filteredSuggestions };
        try {
          const patchRes = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              artifacts: {
                ...(latestProject.nodes[node.id]?.artifacts ?? node.artifacts),
                suggestedAssets: filteredSuggestions,
              },
              ...(res.draftId ? { appliedDrafts: [res.draftId] } : {}),
            }),
          });
          const patchData = await patchRes.json();
          if (patchRes.ok && patchData.project) {
            onUpdateProject(patchData.project);
          }
        } catch {
          // Non-fatal: staging draft is still preserved
        } finally {
          // From here the node holds them, and a later dismissal must not be undone by a save.
          latestSuggestions.current = undefined;
        }
      }
      if (typeof res.result.plannedDurationSec === 'number' && res.result.plannedDurationSec > 0) {
        setTargetDurationSec(res.result.plannedDurationSec);
      }
      if (targetField === 'all') {
        setRefinePrompt('');
      } else {
        setActiveRefineField(null);
        setFieldRefinePrompt('');
      }
      toast.success(
        targetField === 'all'
          ? hasStaging
            ? 'Refined scene staging'
            : 'Generated scene staging'
          : `Refined ${targetField}`,
      );
    }
  };

  const handleCopyBrief = () => {
    const slugline = linkedScriptScene?.slugline || node?.title || scene?.name || 'SCENE';
    const sections = [
      `SCENE: ${slugline} (${targetDurationSec}s)`,
      linkedScriptScene?.objective && `OBJECTIVE: ${linkedScriptScene.objective}`,
      environment.locationLook && `LOCATION LOOK: ${environment.locationLook}`,
      environment.timeAndWeather && `TIME & WEATHER: ${environment.timeAndWeather}`,
      environment.lightingSetup && `LIGHTING: ${environment.lightingSetup}`,
      blocking.spatialLayout && `BLOCKING: ${blocking.spatialLayout}`,
      blocking.directionNote && `DIRECTION NOTE: ${blocking.directionNote}`,
      continuity.enteringState && `ENTERING: ${continuity.enteringState}`,
      continuity.exitingState && `EXITING: ${continuity.exitingState}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(sections.join('\n\n'));
    setCopied(true);
    toast.success('Scene staging brief copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const renderFieldHeader = (field: SingleSceneField, label: string) => {
    const isOpen = activeRefineField === field;
    return (
      <div className="mb-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className={fieldLabelClass}>{label}</span>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => {
              setActiveRefineField(isOpen ? null : field);
              setFieldRefinePrompt('');
            }}
            className={cn(
              'p-1 rounded-md transition disabled:opacity-50',
              isOpen
                ? 'bg-card text-text-primary border border-subtle'
                : 'text-text-muted hover:text-text-primary hover:bg-card',
            )}
            title={`Refine ${label}`}
          >
            <Sparkles className="size-3" />
          </button>
        </div>
        {isOpen && (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              disabled={isGenerating}
              value={fieldRefinePrompt}
              onChange={(e) => setFieldRefinePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isGenerating) {
                  e.preventDefault();
                  void runSceneStaging(field, fieldRefinePrompt);
                } else if (e.key === 'Escape') {
                  setActiveRefineField(null);
                  setFieldRefinePrompt('');
                }
              }}
              placeholder={`Refine ${label.toLowerCase()}… (Enter)`}
              className="w-full h-7 pl-2.5 pr-14 rounded-lg bg-canvas border border-subtle text-[11px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
            />
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => void runSceneStaging(field, fieldRefinePrompt)}
              className="absolute right-1 h-5 px-2 rounded bg-surface hover:bg-card border border-subtle text-[10px] font-mono text-text-primary disabled:opacity-50"
            >
              {isGenerating ? <Loader2 className="size-2.5 animate-spin" /> : 'Apply'}
            </button>
          </div>
        )}
      </div>
    );
  };

  const sceneIndexLabel =
    linkedSceneIdx >= 0 ? `${linkedSceneIdx + 1}/${scriptScenes.length}` : undefined;

  return (
    <StoryboardMenuContext.Provider value={{ active: activeMenu, setActive: setActiveMenu }}>
    <div className="w-[460px] max-w-full flex-initial min-h-0 max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-surface border border-subtle shadow-2xl text-text-primary select-none z-30 animate-in fade-in zoom-in-95 duration-150">
      {/* Sticky Header, Strip & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <Clapperboard className="size-3.5" />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-text-primary truncate">Scene</span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopyBrief}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title="Copy scene staging brief"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title="Close HUD"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {node && (
          <ShotListStrip
            project={project}
            scene={node}
            plans={shotList.draft.plans}
            selectedPlanId={shotList.selectedPlan?.id}
            expandedGroup={shotList.expandedGroup}
            onSetExpandedGroup={shotList.setExpandedGroup}
            onSelectPlan={shotList.selectPlan}
            onPatchPlan={shotList.draft.patchPlan}
            onMovePlan={shotList.draft.movePlan}
            onAddPlan={shotList.draft.addPlan}
            onDraftPlan={(gap, instruction) => void shotList.runPlanner('insert', instruction, gap)}
            aspectRatio={shotList.draft.aspectRatio}
            targetDurationSec={targetDurationSec}
            isDirty={isCombinedDirty}
            isSaving={isSaving || shotList.draft.isSaving}
            plannerRunning={shotList.generation.running}
            breakdownModel={shotList.breakdownModel}
            panelJobs={shotList.panelJobs}
            failedFrameUrls={shotList.failedFrameUrls}
            onFrameError={shotList.onFrameError}
            shotStatuses={shotList.shotStatuses}
            onChipSpec={(plan) => {
              setActiveTab('shots');
              shotList.selectPlan(plan.id);
            }}
            onChipPrevis={(plan) => void shotList.handleCreatePrevis(plan)}
            onChipFrames={(plan) => {
              if (plan.linkedShotId) {
                onFocusNode?.(plan.linkedShotId, 'frames');
              } else {
                setActiveTab('shots');
                shotList.selectPlan(plan.id);
              }
            }}
            onPrevisAll={() => void shotList.handlePrevisAll()}
            onUpdateProject={onUpdateProject}
            thumbnailStripRef={shotList.thumbnailStripRef}
            previsFor={shotList.previsFor}
            frameIsOutdated={shotList.frameIsOutdated}
          />
        )}

        <div className="grid grid-cols-5">
          {([
            { id: 'shots', label: 'Shots' },
            { id: 'staging', label: 'Staging' },
            { id: 'stage', label: 'Stage' },
            { id: 'assets', label: 'Assets' },
            { id: 'direction', label: 'Direction' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-2 text-xs font-medium border-b-2 -mb-px transition ${
                activeTab === tab.id
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div data-inspector-scroll className="flex-1 overflow-y-auto px-4 py-3 space-y-3.5">
        {hasStaging && generation.error && (
          <GenerationFeedback {...generation} onStop={generation.stop} />
        )}

        {activeTab === 'shots' && node ? (
          <ShotPlanEditor
            project={project}
            scene={node}
            plans={shotList.draft.plans}
            selectedPlan={shotList.selectedPlan}
            selectedIndex={shotList.selectedIndex}
            aspectRatio={shotList.draft.aspectRatio}
            onAspectRatioChange={shotList.draft.setAspectRatio}
            onSetPlans={shotList.draft.setPlans}
            onPatchPlan={shotList.draft.patchPlan}
            onMovePlan={shotList.draft.movePlan}
            onDuplicatePlan={shotList.draft.duplicatePlan}
            onRemovePlan={shotList.draft.removePlan}
            onAddPlan={shotList.draft.addPlan}
            onSelectPlan={shotList.selectPlan}
            onSetExpandedGroup={shotList.setExpandedGroup}
            onSelectSketchTake={shotList.draft.selectSketchTake}
            onGenerateFrame={shotList.handleGenerateFrame}
            onImportFrame={shotList.handleImportFrame}
            onCreatePrevis={shotList.handleCreatePrevis}
            onOpenOrCreateShot={shotList.handleOpenOrCreateShot}
            previsFor={shotList.previsFor}
            frameIsOutdated={shotList.frameIsOutdated}
            frameModels={shotList.frameModels}
            breakdownModel={shotList.breakdownModel}
            refineModel={shotList.refineModel}
            generation={shotList.generation}
            plannerAction={shotList.plannerAction}
            onRunPlanner={shotList.runPlanner}
            draftPrompt={shotList.draftPrompt}
            onDraftPromptChange={shotList.setDraftPrompt}
            proposal={shotList.proposal}
            onAcceptProposal={() => void shotList.acceptProposal()}
            onDiscardProposal={shotList.discardProposal}
            suggestion={shotList.suggestion}
            onAcceptSuggestion={shotList.acceptSuggestion}
            onDiscardSuggestion={shotList.discardSuggestion}
            panelJobs={shotList.panelJobs}
            failedFrameUrls={shotList.failedFrameUrls}
            onFrameError={shotList.onFrameError}
            spawningPlanId={shotList.spawningPlanId}
            spawningShotPlanId={shotList.spawningShotPlanId}
            isDirty={isCombinedDirty}
            isSaving={isSaving || shotList.draft.isSaving}
          />
        ) : activeTab === 'staging' ? (
          <>
            {/* Linked Script Scene Card */}
            <div className="rounded-xl border border-subtle bg-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-text-muted">
                  <FileText className="size-3" />
                  <span>Script Scene{sceneIndexLabel ? ` · ${sceneIndexLabel}` : ''}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-text-muted">Target</span>
                  <input
                    type="number"
                    min={1}
                    max={3600}
                    step={0.5}
                    aria-label="Target duration seconds"
                    value={targetDurationSec}
                    onChange={(e) => setTargetDurationSec(Math.max(1, Number(e.target.value) || 15))}
                    className="w-14 h-6 rounded-md bg-canvas border border-subtle px-1.5 text-right font-mono text-[11px] text-text-primary focus:border-text-primary focus:outline-none"
                  />
                  <span className="text-[10px] font-mono text-text-muted">s</span>
                </div>
              </div>

              {scriptScenes.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canPrevScene}
                    onClick={() => {
                      const prev = availableScenes[availableIdx - 1];
                      if (prev) setScriptSceneId(prev.id);
                    }}
                    className="size-7 shrink-0 flex items-center justify-center rounded-lg bg-canvas border border-subtle text-text-muted hover:text-text-primary disabled:opacity-30 transition"
                    title="Previous unbound script scene"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                  <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle font-mono text-xs text-text-primary truncate">
                    {linkedScriptScene?.slugline || 'Select scene'}
                  </div>
                  <button
                    type="button"
                    disabled={!canNextScene}
                    onClick={() => {
                      const next = availableScenes[availableIdx + 1];
                      if (next) setScriptSceneId(next.id);
                    }}
                    className="size-7 shrink-0 flex items-center justify-center rounded-lg bg-canvas border border-subtle text-text-muted hover:text-text-primary disabled:opacity-30 transition"
                    title="Next unbound script scene"
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-text-muted">
                  No scenes drafted in parent Script yet. You can still stage this scene manually.
                </p>
              )}

              {navigation && parentScript && savedScriptSceneId && linkedScriptScene?.id === savedScriptSceneId && (
                <button type="button" className="text-xs font-medium text-text-primary hover:underline"
                  onClick={() => navigation.openScript({ scriptNodeId: parentScript.id, sceneId: savedScriptSceneId }, { tab: activeTab })}>
                  Open in Script
                </button>
              )}
              {linkedScriptScene?.objective && (
                <p className="text-xs text-text-muted leading-relaxed">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted/80 mr-1.5">
                    Objective:
                  </span>
                  <span className="text-text-primary">{linkedScriptScene.objective}</span>
                </p>
              )}
            </div>

            {(() => {
              const existingNames = new Set(
                Object.values(project.assets ?? {}).map((a) => a.name.trim().toLowerCase()),
              );
              const pendingSuggestions = (
                Array.isArray(node?.artifacts?.suggestedAssets)
                  ? (node.artifacts.suggestedAssets as SuggestedSceneAsset[])
                  : []
              ).filter(
                (item) => item?.name && !existingNames.has(item.name.trim().toLowerCase()),
              );
              if (pendingSuggestions.length === 0) return null;
              return (
                <button
                  type="button"
                  onClick={() => setActiveTab('assets')}
                  className="w-full flex items-center justify-between gap-2 rounded-xl border border-purple-500/30 bg-purple-950/20 hover:bg-purple-950/35 px-3 py-2 text-left transition"
                >
                  <span className="flex items-center gap-2 text-xs text-purple-200">
                    <Sparkles className="size-3.5 text-purple-300 shrink-0" />
                    <span>
                      {pendingSuggestions.length} new asset
                      {pendingSuggestions.length === 1 ? '' : 's'} suggested for this scene
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-purple-300 shrink-0">
                    View in Assets →
                  </span>
                </button>
              );
            })()}

            {!hasStaging && !showManualFields && (
              <div className="rounded-xl border border-dashed border-subtle bg-canvas/40 px-4 py-5 text-center space-y-2.5">
                {isGenerating ? (
                  <>
                    <div className="mx-auto flex size-8 items-center justify-center rounded-lg bg-card border border-subtle text-text-primary">
                      <Loader2 className="size-4 animate-spin" />
                    </div>
                    <div role="status" className="space-y-0.5">
                      <p className="text-xs font-medium text-text-primary">Staging scene…</p>
                      <p className="text-[11px] font-mono text-text-muted">
                        {generation.elapsedSec}s elapsed
                        {generation.timeoutMs ? ` · ${Math.round(generation.timeoutMs / 1000)}s budget` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={generation.stop}
                      className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary inline-flex items-center transition"
                    >
                      Stop waiting
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-medium text-text-primary">No staging breakdown yet</p>
                    <p className="text-[11px] text-text-muted">
                      Generate physical world, lighting, blocking, and continuity from your Script scene.
                    </p>
                    {generation.error && (
                      <p role="alert" className="text-[11px] text-red-400">
                        {generation.error}
                      </p>
                    )}
                    <div className="flex items-center justify-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void runSceneStaging('all')}
                        className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary inline-flex items-center gap-1.5 transition"
                      >
                        <Sparkles className="size-3" />
                        <span>{generation.error ? 'Retry' : 'Generate'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowManualFields(true)}
                        className="h-7 px-2.5 rounded-lg text-[11px] font-mono text-text-muted hover:text-text-primary transition"
                      >
                        Fill manually
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {(hasStaging || showManualFields) && (
              <>
                {/* Environment & Lighting */}
                <div className="space-y-2.5">
              <div>
                {renderFieldHeader('locationLook', 'Location Look')}
                <textarea
                  rows={2}
                  value={environment.locationLook}
                  onChange={(e) =>
                    setEnvironment((prev) => ({ ...prev, locationLook: e.target.value }))
                  }
                  placeholder="Architectural details, textures, key set dressing…"
                  className={cn(inputClass, 'resize-none leading-relaxed')}
                />
              </div>

              <div>
                {renderFieldHeader('timeAndWeather', 'Time & Weather')}
                <input
                  type="text"
                  value={environment.timeAndWeather}
                  onChange={(e) =>
                    setEnvironment((prev) => ({ ...prev, timeAndWeather: e.target.value }))
                  }
                  placeholder="e.g. Dusk, steady drizzle, wet asphalt"
                  className={inputClass}
                />
              </div>

              <div>
                {renderFieldHeader('lightingSetup', 'Lighting Setup')}
                <textarea
                  rows={2}
                  value={environment.lightingSetup}
                  onChange={(e) =>
                    setEnvironment((prev) => ({ ...prev, lightingSetup: e.target.value }))
                  }
                  placeholder="Key/fill motivation, practicals, contrast & color temp…"
                  className={cn(inputClass, 'resize-none leading-relaxed')}
                />

                {/* Structured Lighting Rig */}
                <div className="mt-2 rounded-lg border border-subtle bg-canvas/50 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
                      Light Rig
                    </span>
                    {environment.lightRig ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPracticalsDraft('');
                          setEnvironment((prev) => {
                            const { lightRig: _removed, ...rest } = prev;
                            return rest;
                          });
                        }}
                        className="text-[10px] font-mono text-text-muted hover:text-text-primary transition"
                      >
                        Clear
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setEnvironment((prev) => ({
                            ...prev,
                            lightRig: { ...DEFAULT_LIGHT_RIG, key: { ...DEFAULT_LIGHT_RIG.key }, sun: { ...DEFAULT_LIGHT_RIG.sun! } },
                          }))
                        }
                        className="text-[10px] font-mono text-text-muted hover:text-text-primary transition"
                      >
                        + Add rig
                      </button>
                    )}
                  </div>

                  {environment.lightRig && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="col-span-2">
                          <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                            Key Source
                          </label>
                          <input
                            type="text"
                            aria-label="Key source"
                            value={environment.lightRig.key.source}
                            onChange={(e) =>
                              setEnvironment((prev) =>
                                prev.lightRig
                                  ? {
                                      ...prev,
                                      lightRig: {
                                        ...prev.lightRig,
                                        key: { ...prev.lightRig.key, source: e.target.value },
                                      },
                                    }
                                  : prev,
                              )
                            }
                            placeholder="window, sun, oil lamp…"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                            Hardness
                          </label>
                          <select
                            aria-label="Key hardness"
                            value={environment.lightRig.key.hardness}
                            onChange={(e) =>
                              setEnvironment((prev) =>
                                prev.lightRig
                                  ? {
                                      ...prev,
                                      lightRig: {
                                        ...prev.lightRig,
                                        key: {
                                          ...prev.lightRig.key,
                                          hardness: e.target.value === 'hard' ? 'hard' : 'soft',
                                        },
                                      },
                                    }
                                  : prev,
                              )
                            }
                            className="w-full h-[30px] rounded-lg bg-canvas border border-subtle px-2 text-xs text-text-primary focus:border-text-primary focus:outline-none"
                          >
                            <option value="soft">Soft</option>
                            <option value="hard">Hard</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                            Color (K)
                          </label>
                          <input
                            type="number"
                            aria-label="Key color temperature"
                            min={1500}
                            max={12000}
                            step={100}
                            value={environment.lightRig.key.colorK ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              const parsed = raw === '' ? undefined : Math.min(12000, Math.max(1500, Number(raw) || 5600));
                              setEnvironment((prev) => {
                                if (!prev.lightRig) return prev;
                                const { colorK: _old, ...restKey } = prev.lightRig.key;
                                return {
                                  ...prev,
                                  lightRig: {
                                    ...prev.lightRig,
                                    key: parsed !== undefined ? { ...restKey, colorK: parsed } : restKey,
                                  },
                                };
                              });
                            }}
                            placeholder="5600"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                            Key : Fill
                          </label>
                          <input
                            type="number"
                            aria-label="Key to fill ratio"
                            min={1}
                            max={32}
                            step={0.5}
                            value={environment.lightRig.keyToFill}
                            onChange={(e) => {
                              const val = Math.min(32, Math.max(1, Number(e.target.value) || 4));
                              setEnvironment((prev) =>
                                prev.lightRig
                                  ? { ...prev, lightRig: { ...prev.lightRig, keyToFill: val } }
                                  : prev,
                              );
                            }}
                            className={inputClass}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-text-muted cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label="No sun"
                            checked={!environment.lightRig.sun}
                            onChange={(e) => {
                              const noSun = e.target.checked;
                              setEnvironment((prev) => {
                                if (!prev.lightRig) return prev;
                                if (noSun) {
                                  const { sun: _removed, ...restRig } = prev.lightRig;
                                  return { ...prev, lightRig: restRig };
                                }
                                return {
                                  ...prev,
                                  lightRig: {
                                    ...prev.lightRig,
                                    sun: { azimuthDeg: 45, elevationDeg: 35 },
                                  },
                                };
                              });
                            }}
                            className="rounded border-subtle bg-canvas"
                          />
                          <span>No sun</span>
                        </label>

                        {environment.lightRig.sun && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                                Sun Azimuth (°)
                              </label>
                              <input
                                type="number"
                                aria-label="Sun azimuth degrees"
                                min={-180}
                                max={360}
                                step={5}
                                value={environment.lightRig.sun.azimuthDeg}
                                onChange={(e) => {
                                  const az = Math.min(360, Math.max(-180, Number(e.target.value) || 0));
                                  setEnvironment((prev) =>
                                    prev.lightRig?.sun
                                      ? {
                                          ...prev,
                                          lightRig: {
                                            ...prev.lightRig,
                                            sun: { ...prev.lightRig.sun, azimuthDeg: az },
                                          },
                                        }
                                      : prev,
                                  );
                                }}
                                className={inputClass}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                                Sun Elevation (°)
                              </label>
                              <input
                                type="number"
                                aria-label="Sun elevation degrees"
                                min={-10}
                                max={90}
                                step={5}
                                value={environment.lightRig.sun.elevationDeg}
                                onChange={(e) => {
                                  const el = Math.min(90, Math.max(-10, Number(e.target.value) || 0));
                                  setEnvironment((prev) =>
                                    prev.lightRig?.sun
                                      ? {
                                          ...prev,
                                          lightRig: {
                                            ...prev.lightRig,
                                            sun: { ...prev.lightRig.sun, elevationDeg: el },
                                          },
                                        }
                                      : prev,
                                  );
                                }}
                                className={inputClass}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono text-text-muted mb-0.5">
                          Practicals (comma-separated)
                        </label>
                        <input
                          type="text"
                          aria-label="Practical lights"
                          value={practicalsDraft}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPracticalsDraft(raw);
                            const items = raw
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            setEnvironment((prev) => {
                              if (!prev.lightRig) return prev;
                              const { practicals: _old, ...restRig } = prev.lightRig;
                              return {
                                ...prev,
                                lightRig: items.length > 0 ? { ...restRig, practicals: items } : restRig,
                              };
                            });
                          }}
                          placeholder="oil lamp, desk lamp…"
                          className={inputClass}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Blocking & Camera Axis */}
            <div className="pt-2 border-t border-subtle space-y-2.5">
              <div>
                {renderFieldHeader('spatialLayout', 'Spatial Blocking')}
                <textarea
                  rows={2}
                  value={blocking.spatialLayout}
                  onChange={(e) =>
                    setBlocking((prev) => ({ ...prev, spatialLayout: e.target.value }))
                  }
                  placeholder="Where characters and key props sit/move in the space…"
                  className={cn(inputClass, 'resize-none leading-relaxed')}
                />
              </div>

              <div>
                {renderFieldHeader('directionNote', 'Direction note')}
                <input
                  type="text"
                  value={blocking.directionNote}
                  onChange={(e) =>
                    setBlocking((prev) => ({ ...prev, directionNote: e.target.value }))
                  }
                  placeholder="Camera axis and screen-direction convention…"
                  className={inputClass}
                />
              </div>
            </div>

            {/* Continuity */}
            <div className="pt-2 border-t border-subtle space-y-2.5">
              <div>
                {renderFieldHeader('enteringState', 'Continuity · Entering')}
                <input
                  type="text"
                  value={continuity.enteringState}
                  onChange={(e) =>
                    setContinuity((prev) => ({ ...prev, enteringState: e.target.value }))
                  }
                  placeholder="Wardrobe, physical condition, props carried in…"
                  className={inputClass}
                />
              </div>

              <div>
                {renderFieldHeader('exitingState', 'Continuity · Exiting')}
                <input
                  type="text"
                  value={continuity.exitingState}
                  onChange={(e) =>
                    setContinuity((prev) => ({ ...prev, exitingState: e.target.value }))
                  }
                  placeholder="State changes by the end of the scene…"
                  className={inputClass}
                />
              </div>
            </div>
              </>
            )}
          </>
        ) : activeTab === 'direction' ? (
          /* Direction Tab */
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">
                Scene Rhythm Override
              </label>
              <input
                type="text"
                value={direction.pacing ?? ''}
                onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
                placeholder="e.g. Measured, lingering on pauses"
                className={inputClass}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {PACING_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDirection({ ...direction, pacing: item })}
                    className="px-2 py-0.5 rounded-full bg-canvas hover:bg-card border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">
                Atmospheric Mood
              </label>
              <input
                type="text"
                value={direction.mood ?? ''}
                onChange={(e) => setDirection({ ...direction, mood: e.target.value })}
                placeholder="e.g. Electric dusk, quiet tension"
                className={inputClass}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {MOOD_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDirection({ ...direction, mood: item })}
                    className="px-2 py-0.5 rounded-full bg-canvas hover:bg-card border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-text-muted mb-1">
                  Color Mode
                </label>
                <select
                  value={direction.monochrome === undefined ? '' : direction.monochrome ? 'yes' : 'no'}
                  onChange={(e) =>
                    setDirection({
                      ...direction,
                      monochrome: e.target.value === '' ? undefined : e.target.value === 'yes',
                    })
                  }
                  className="w-full h-8 rounded-lg bg-canvas border border-subtle px-2 text-xs text-text-primary focus:border-text-primary focus:outline-none"
                >
                  <option value="">Inherit</option>
                  <option value="yes">Black &amp; White</option>
                  <option value="no">Color</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-text-muted mb-1">
                  Negative Guards
                </label>
                <input
                  type="text"
                  value={guardsDraft}
                  onChange={(e) => setGuardsDraft(e.target.value)}
                  placeholder="neon, glossy, CGI…"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">
                Director Notes
              </label>
              <textarea
                rows={3}
                value={direction.notes ?? ''}
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                placeholder="Scene-level performance or camera notes inherited by child shots…"
                className={cn(inputClass, 'resize-none leading-relaxed')}
              />
            </div>
          </div>
        ) : null}

        {node && <SceneStage key={node.id} node={node} project={project} onUpdateProject={onUpdateProject} visible={activeTab === 'stage'} />}
        {activeTab === 'assets' && node && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}

      </div>

      {/* Refine Bar (Shots tab when plans exist) */}
      {node && activeTab === 'shots' && shotList.draft.plans.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              if (!shotList.draft.isSaving && shotList.refinePrompt.trim() && !shotList.generation.running) {
                void shotList.runPlanner('refine', shotList.refinePrompt.trim());
              }
            }}
          >
            <input
              aria-label="Refine shot list"
              value={shotList.refinePrompt}
              onChange={(event) => shotList.setRefinePrompt(event.target.value)}
              placeholder="Refine plans, framing, pacing, or cuts…"
              className={cn(inputClass, 'min-w-0 flex-1')}
            />
            <StoryboardTextSettings
              action="shot list refinement"
              model={shotList.refineModel}
              actionButton={
                <Button
                  type="submit"
                  size="sm"
                  variant="ghost"
                  disabled={
                    shotList.draft.isSaving ||
                    shotList.generation.running ||
                    !shotList.refinePrompt.trim() ||
                    !shotList.refineModel.available
                  }
                >
                  <Sparkles />
                  Refine
                </Button>
              }
            />
          </form>
        </div>
      )}

      {/* Shot List Planner Feedback & Save Errors */}
      {node && (shotList.draft.saveIssue || (shotList.generation.error && !shotList.plannerIssueDismissed) || (shotList.generation.running && shotList.plannerAction !== 'breakdown')) && (
        <div className="max-h-[24vh] shrink-0 space-y-2 overflow-y-auto border-t border-subtle bg-surface px-4 py-2">
          {shotList.generation.error && !shotList.plannerIssueDismissed && (
            <div className="rounded-lg border border-subtle bg-card px-3 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <AlertCircle aria-hidden className="size-4 shrink-0 text-danger" />
                {shotList.plannerAction === 'insert'
                  ? 'Plan draft unavailable'
                  : shotList.plannerAction === 'breakdown'
                    ? 'Scene breakdown unavailable'
                    : 'Shot list refinement unavailable'}
                <button
                  type="button"
                  aria-label="Dismiss generation error"
                  onClick={() => shotList.setPlannerIssueDismissed(true)}
                  className="ml-auto grid size-7 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary focus-visible:outline focus-visible:outline-focus"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </div>
              <GenerationFeedback {...shotList.generation} onStop={shotList.generation.stop} />
              <button
                type="button"
                disabled={
                  shotList.draft.isSaving ||
                  shotList.generation.running ||
                  (shotList.plannerAction === 'breakdown' && shotList.draft.plans.length > 0)
                }
                onClick={() =>
                  void shotList.runPlanner(
                    shotList.plannerAction,
                    shotList.plannerInstruction,
                    shotList.plannerGap,
                    shotList.coverageTarget,
                  )
                }
                className="rounded px-2 py-1 text-xs font-medium underline underline-offset-2 hover:bg-canvas focus-visible:outline focus-visible:outline-focus"
              >
                Retry {shotList.plannerAction === 'insert' ? 'plan draft' : shotList.plannerAction === 'breakdown' ? 'breakdown' : 'refinement'}
              </button>
            </div>
          )}
          {shotList.generation.running && shotList.plannerAction !== 'breakdown' && (
            <GenerationFeedback {...shotList.generation} onStop={shotList.generation.stop} />
          )}
          {shotList.draft.saveIssue && (
            <div role="alert" className="flex gap-2 rounded-lg border border-subtle bg-card px-3 py-2 text-xs">
              <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              <div className="min-w-0 space-y-1 break-words">
                <p className="font-semibold">Shot list changes weren’t saved</p>
                <p className="whitespace-pre-wrap text-text-muted">{shotList.draft.saveIssue.message}</p>
                <p>
                  {shotList.draft.saveIssue.conflict
                    ? 'Your edits are still here. Use the project save controls to review the conflict.'
                    : 'Your edits are still here. Use Apply to retry or Cancel to discard them.'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Refine Bar (Staging tab when staging exists) */}
      {node && activeTab === 'staging' && hasStaging && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <RefineBar
            mode="refine"
            prompt={refinePrompt}
            onPromptChange={setRefinePrompt}
            placeholder="Refine world, lighting, blocking, or continuity…"
            onSubmit={() => void runSceneStaging('all', refinePrompt)}
            running={isGenerating}
            disabled={!refinePrompt.trim()}
            submitLabel="Refine"
            runningLabel={generation.elapsedSec > 0 ? `${generation.elapsedSec}s…` : 'Refining…'}
          />
        </div>
      )}

      {/* Sticky Footer */}
      {node && (
        <div className="shrink-0 flex items-center justify-between gap-2 bg-surface px-4 py-2.5 border-t border-subtle">
          <span className="text-[11px] font-mono text-text-muted">
            {isCombinedDirty ? 'Unsaved changes' : justApplied || shotList.draft.justApplied ? '✓ Applied' : 'Up to date'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!isCombinedDirty || isSaving || shotList.draft.isSaving}
              onClick={handleCancelAll}
              className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-40 disabled:pointer-events-none"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isCombinedDirty || !Number.isFinite(targetDurationSec) || targetDurationSec <= 0 || isSaving || shotList.draft.isSaving || shotList.singleJobsRunning}
              onClick={() => void saveAll()}
              className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition disabled:opacity-40 disabled:pointer-events-none"
            >
              {isSaving || shotList.draft.isSaving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              <span>{isSaving || shotList.draft.isSaving ? 'Applying…' : 'Apply'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
    </StoryboardMenuContext.Provider>
  );
}
