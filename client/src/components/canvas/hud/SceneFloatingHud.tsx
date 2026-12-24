import { activeShot } from '../../../../../server/src/domain/activeChoices';
import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import { LookShiftSection } from './LookShiftSection';
import { ChipListEditor } from './ChipListEditor';
import { SceneSoundSection } from './SceneSoundSection';
import { useEffect, useMemo, useState } from 'react';
import { StoryboardMenuContext } from './StoryboardGenerationSettings';
import { AiActionButton } from '../../ai/AiActionButton';
import { ShotListStrip } from './shotList/ShotListStrip';
import { ShotPlanEditor } from './shotList/ShotPlanEditor';
import { useShotListController } from './shotList/useShotListController';
import type { SceneContinuity, SceneEnvironment } from '../../../../../server/src/domain/scene';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import type {
  FilmProject,
  ProductionScene,
  TreatmentFields,
  VersionNode,
} from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useHudDraft } from '../graph/HudDraftContext';
import type { TimelineRequest } from '../workingCuts';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';
import { Button } from '../../ui/button';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clapperboard,
  Copy,
  Loader2,
  X,
} from 'lucide-react';

type SceneTab = 'shots' | 'setting' | 'continuity' | 'sound' | 'direction' | 'assets';
const SCENE_TABS: ReadonlyArray<{ id: SceneTab; label: string }> = [
  { id: 'shots', label: 'Shots' },
  { id: 'setting', label: 'Setting' },
  { id: 'continuity', label: 'Continuity' },
  { id: 'sound', label: 'Sound' },
  { id: 'direction', label: 'Direction' },
  { id: 'assets', label: 'Assets' },
];

const fieldLabelClass = 'mb-1 block text-[11px] font-medium text-text-secondary';
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

type SceneDraft = {
  weather: string;
  practicals: string[];
  continuity: SceneContinuity;
  sceneNotes: string;
  targetDurationSec: number;
  lookShift: Partial<TreatmentFields>;
};

function savedDraft(node: VersionNode, scene?: ProductionScene): SceneDraft {
  return {
    weather: node.artifacts?.environment?.weather ?? '',
    practicals: node.artifacts?.environment?.practicals ?? [],
    continuity: { enteringState: '', exitingState: '', ...(node.artifacts?.continuity ?? {}) },
    sceneNotes: node.artifacts?.sceneNotes ?? '',
    targetDurationSec: node.plannedDurationSec ?? scene?.targetDurationSec ?? 15,
    lookShift: node.lookShift ?? {},
  };
}

/** The Scene node bound to the Script scene before this one: its "Leaves with" is what this scene enters with. */
function previousSceneNode(project: FilmProject, script: VersionNode | undefined, scriptScenes: ScreenplayScene[], index: number) {
  if (!script || index <= 0) return undefined;
  const previousId = scriptScenes[index - 1]?.id;
  return Object.values(project.nodes).find(
    (candidate) => candidate.stage === 'scene' && candidate.parentId === script.id && !candidate.orphaned && candidate.artifacts?.scriptSceneId === previousId,
  );
}

export function SceneFloatingHud({
  scene,
  node,
  project,
  onUpdateProject,
  onOpenAsset,
  onFocusNode,
  onRequestDelete,
  focusPlanId,
}: {
  scene?: ProductionScene;
  node: VersionNode;
  pendingTake?: { shotId: string; takeId: string };
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onTimelineRequest?: (req: TimelineRequest) => void;
  onOpenAsset?: (assetId: string) => void;
  onFocusNode?: (nodeId: string, tab?: string, planId?: string) => void;
  /** Opens the graph deletion review for this node. */
  onRequestDelete?: (nodeId: string) => void;
  focusPlanId?: string;
}) {
  const navigation = useScreenplayNavigation();
  const parentScript = findSceneScript(project, node);
  const scriptScenes: ScreenplayScene[] = useMemo(
    () => (Array.isArray(parentScript?.artifacts?.scenes) ? parentScript.artifacts.scenes : []),
    [parentScript?.artifacts?.scenes],
  );
  // Bound by the server when the Script scene is created; edited only in the Script.
  const scriptSceneId = node.artifacts.scriptSceneId ?? '';
  const linkedSceneIdx = scriptScenes.findIndex((s) => s.id === scriptSceneId);
  const linkedScriptScene = linkedSceneIdx >= 0 ? scriptScenes[linkedSceneIdx] : undefined;
  const location = linkedScriptScene?.locationId ? project.assets?.[linkedScriptScene.locationId] : undefined;
  const previousScene = previousSceneNode(project, parentScript, scriptScenes, linkedSceneIdx);
  const carriedIn = previousScene?.artifacts?.continuity?.exitingState?.trim() ?? '';

  const saved = useMemo(() => savedDraft(node, scene), [node, scene]);
  const [draft, setDraft] = useState<SceneDraft>(saved);
  const patchDraft = (patch: Partial<SceneDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const patchContinuity = (patch: Partial<SceneContinuity>) =>
    setDraft((prev) => ({ ...prev, continuity: { ...prev.continuity, ...patch } }));

  // The timeline focuses a Scene by a shot plan id or by one of its sound items.
  const focusSoundItemId = node.soundItems?.some((item) => item.id === focusPlanId) ? focusPlanId : undefined;
  const [activeTab, setActiveTab] = useState<SceneTab>(() => {
    if (focusSoundItemId) return 'sound';
    const tab = navigation?.restore?.tab;
    return SCENE_TABS.some((item) => item.id === tab) ? (tab as SceneTab) : 'shots';
  });
  useEffect(() => { if (focusSoundItemId) setActiveTab('sound'); }, [focusSoundItemId]);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [justApplied, setJustApplied] = useState(false);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const isLookShiftDirty = JSON.stringify(saved.lookShift) !== JSON.stringify(draft.lookShift);

  const save = async () => {
    setIsSaving(true);
    try {
      const environment: SceneEnvironment = {
        weather: draft.weather.trim(),
        practicals: draft.practicals,
      };
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: draft.targetDurationSec,
          lookShift: draft.lookShift,
          artifacts: {
            ...node.artifacts,
            environment,
            continuity: draft.continuity,
            sceneNotes: draft.sceneNotes.trim(),
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        setJustApplied(true);
        setTimeout(() => setJustApplied(false), 2000);
        return true;
      }
      toast.error(data.error || 'Could not save the scene.');
      return false;
    } catch (err) {
      console.error('Failed to save scene:', err);
      toast.error('Could not save the scene.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const shotList = useShotListController({
    project,
    scene: node,
    parentScript,
    linkedScriptScene,
    targetDurationSec: draft.targetDurationSec,
    lookShiftDraft: draft.lookShift,
    isLookShiftDirty,
    focusPlanId: focusSoundItemId ? undefined : focusPlanId,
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
    setDraft(saved);
    shotList.draft.cancelShotList();
    shotList.generation.stop();
  };

  useHudDraft(isCombinedDirty, saveAll, { reviewOnClose: true });

  const handleCopyBrief = () => {
    const slugline = linkedScriptScene?.slugline || node.title || scene?.name || 'SCENE';
    const sections = [
      `SCENE: ${slugline} (${draft.targetDurationSec}s)`,
      linkedScriptScene?.objective && `OBJECTIVE: ${linkedScriptScene.objective}`,
      location && `LOCATION: ${[location.name, location.coreDescription].filter(Boolean).join(' — ')}`,
      linkedScriptScene?.timeOfDay && `TIME OF DAY: ${linkedScriptScene.timeOfDay}`,
      draft.weather && `WEATHER: ${draft.weather}`,
      draft.practicals.length > 0 && `PRACTICALS: ${draft.practicals.join(', ')}`,
      draft.continuity.enteringState && `ENTERS WITH: ${draft.continuity.enteringState}`,
      draft.continuity.exitingState && `LEAVES WITH: ${draft.continuity.exitingState}`,
      draft.sceneNotes && `NOTES: ${draft.sceneNotes}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(sections.join('\n\n'));
    setCopied(true);
    toast.success('Scene brief copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const sceneIndexLabel =
    linkedSceneIdx >= 0 ? `${linkedSceneIdx + 1}/${scriptScenes.length}` : undefined;
  const targetDurationSec = draft.targetDurationSec;

  return (
    <StoryboardMenuContext.Provider value={{ active: activeMenu, setActive: setActiveMenu }}>
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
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
              title="Copy scene brief"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5 border-b border-subtle px-4 py-3">
          <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
            <span className="font-mono tabular-nums">Scene {sceneIndexLabel}</span>
            <label className="flex items-center gap-1.5 pt-0.5 text-[11px] text-text-muted">
              Target
              <input
                type="number"
                min={1}
                max={3600}
                step={0.5}
                aria-label="Target duration seconds"
                value={targetDurationSec}
                onChange={(e) => patchDraft({ targetDurationSec: Math.max(1, Number(e.target.value) || 15) })}
                className="h-6 w-14 rounded-md border border-subtle bg-canvas px-1.5 text-right font-mono text-[11px] text-text-primary focus:border-text-primary focus:outline-none"
              />
              s
            </label>
            {navigation && parentScript && linkedScriptScene && (
              <button
                type="button"
                className="shrink-0 text-xs font-medium text-text-primary hover:underline"
                onClick={() => navigation.openScript({ scriptNodeId: parentScript.id, sceneId: linkedScriptScene.id }, { tab: activeTab })}
              >
                Edit in Script
              </button>
            )}
          </div>
          <h3 className="text-sm font-semibold leading-5 text-text-primary">{linkedScriptScene?.slugline || node.title}</h3>
          {linkedScriptScene?.objective && (
            <p className="text-xs leading-5 text-text-secondary">{linkedScriptScene.objective}</p>
          )}

        </div>

        {node.orphaned && (
          <div role="status" className="mx-4 my-2.5 space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div className="min-w-0 text-xs text-text-primary">
                <p className="font-medium">Orphan scene</p>
                <p className="text-[11px] text-text-muted">
                  Its Script scene was deleted. It is not on the timeline. Keep it for reference or delete it with its shots.
                </p>
              </div>
            </div>
            {onRequestDelete && (
              <Button type="button" size="sm" variant="secondary" onClick={() => onRequestDelete(node.id)}>
                Delete scene
              </Button>
            )}
          </div>
        )}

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
            breakdownAction={shotList.breakdownAction}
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
              const shot = activeShot(project, node.id, plan.id);
              if (shot) {
                onFocusNode?.(shot.id, 'frames');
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

        <div role="tablist" aria-label="Scene sections" className="flex overflow-x-auto px-2">
          {SCENE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 px-2.5 py-2 text-xs font-medium border-b-2 -mb-px transition ${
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
            sketchAction={shotList.sketchAction}
            sketchStyleFor={shotList.sketchStyleFor}
            onSketchStyleChange={shotList.setSketchStyle}
            breakdownAction={shotList.breakdownAction}
            refineAction={shotList.refineAction}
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
        ) : activeTab === 'setting' ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2.5 rounded-xl border border-subtle bg-card px-3 py-2.5">
              <dt className="text-[11px] text-text-muted">Location</dt>
              <dd className="min-w-0 text-xs">
                {location ? (
                  <button
                    type="button"
                    onClick={() => onOpenAsset?.(location.id)}
                    disabled={!onOpenAsset}
                    className="max-w-full truncate text-left font-medium text-text-primary hover:underline disabled:no-underline"
                    title={location.coreDescription || location.name}
                  >
                    {location.name}
                  </button>
                ) : (
                  <span className="text-text-muted">Not set</span>
                )}
                {location?.coreDescription && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-text-muted">{location.coreDescription}</p>
                )}
              </dd>
              <dt className="text-[11px] text-text-muted">Time of day</dt>
              <dd className="text-xs font-medium">{linkedScriptScene?.timeOfDay || <span className="font-normal text-text-muted">Not set</span>}</dd>
            </dl>
            <p className="-mt-2 text-[11px] text-text-muted">Location and time of day come from the Script scene.</p>

            <label className="block">
              <span className={fieldLabelClass}>Weather</span>
              <input
                type="text"
                aria-label="Weather"
                value={draft.weather}
                onChange={(e) => patchDraft({ weather: e.target.value })}
                placeholder="Steady drizzle, wet asphalt"
                className={inputClass}
              />
            </label>

            <div>
              <span className={fieldLabelClass}>Practical lights in the set</span>
              <ChipListEditor
                value={draft.practicals}
                onChange={(practicals) => patchDraft({ practicals })}
                placeholder="Desk lamp, neon sign…"
                inputLabel="Add practical light"
              />
            </div>
          </div>
        ) : activeTab === 'continuity' ? (
          <div className="space-y-4">
            <label className="block">
              <span className={fieldLabelClass}>Enters with</span>
              <textarea
                rows={2}
                aria-label="Enters with"
                value={draft.continuity.enteringState}
                onChange={(e) => patchContinuity({ enteringState: e.target.value })}
                placeholder={carriedIn || 'Wardrobe, props carried in, physical condition'}
                className={cn(inputClass, 'resize-none leading-relaxed')}
              />
            </label>
            {carriedIn && draft.continuity.enteringState.trim() !== carriedIn && (
              <div className="-mt-2 flex items-start justify-between gap-3 text-[11px] text-text-muted">
                <span className="min-w-0">
                  Previous scene leaves with: <span className="text-text-secondary">{carriedIn}</span>
                </span>
                <button
                  type="button"
                  onClick={() => patchContinuity({ enteringState: carriedIn })}
                  className="shrink-0 font-medium text-text-primary hover:underline"
                >
                  Use
                </button>
              </div>
            )}
            <label className="block">
              <span className={fieldLabelClass}>Leaves with</span>
              <textarea
                rows={2}
                aria-label="Leaves with"
                value={draft.continuity.exitingState}
                onChange={(e) => patchContinuity({ exitingState: e.target.value })}
                placeholder="What changed by the end of the scene"
                className={cn(inputClass, 'resize-none leading-relaxed')}
              />
            </label>
          </div>
        ) : activeTab === 'sound' ? (
          <SceneSoundSection node={node} project={project} onUpdateProject={onUpdateProject} focusItemId={focusSoundItemId} />
        ) : activeTab === 'direction' ? (
          <div className="space-y-4">
            <LookShiftSection
              project={project}
              sceneNode={node}
              lookShift={draft.lookShift}
              onChangeLookShift={(lookShift) => patchDraft({ lookShift })}
              onUpdateProject={onUpdateProject}
            />
            <label className="block">
              <span className={fieldLabelClass}>Scene notes</span>
              <textarea
                rows={4}
                aria-label="Scene notes"
                value={draft.sceneNotes}
                onChange={(e) => patchDraft({ sceneNotes: e.target.value })}
                placeholder="What this scene must feel like, what to protect, what to avoid"
                className={cn(inputClass, 'resize-y leading-relaxed')}
              />
            </label>
          </div>
        ) : null}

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
            <AiActionButton
              action={shotList.refineAction}
              label="Refine"
              busy={shotList.generation.running}
              disabled={shotList.draft.isSaving || !shotList.refinePrompt.trim()}
              size="sm"
              onClick={() => void shotList.runPlanner('refine', shotList.refinePrompt.trim())}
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
                {shotList.draft.hasConflict && (
                  <p className="flex gap-3">
                    <button type="button" className="underline underline-offset-2" onClick={shotList.draft.useSavedVersion}>
                      Use the saved version
                    </button>
                    <button type="button" className="underline underline-offset-2" onClick={shotList.draft.keepMine}>
                      Keep mine
                    </button>
                  </p>
                )}
                <p>
                  {shotList.draft.hasConflict
                    ? 'Your edits are still here. Nothing is saved until you choose.'
                    : shotList.draft.saveIssue.conflict
                    ? 'Your edits are still here. Use the project save controls to review the conflict.'
                    : 'Your edits are still here. Use Apply to retry or Cancel to discard them.'}
                </p>
              </div>
            </div>
          )}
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

