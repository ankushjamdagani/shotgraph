import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  MapPin,
  Sparkles,
  SunMedium,
  X,
} from 'lucide-react';
import type { SceneContinuity, SceneEnvironment } from '../../../../server/src/domain/scene';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, TreatmentFields, VersionNode } from '../../types';
import { apiFetch } from '../../services/api';
import { toast } from '../../services/toastService';
import { AiActionButton } from '../ai/AiActionButton';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { ChipListEditor } from '../canvas/hud/ChipListEditor';
import { LookShiftSection } from '../canvas/hud/LookShiftSection';
import { SceneSoundSection } from '../canvas/hud/SceneSoundSection';
import { StoryboardMenuContext } from '../canvas/hud/StoryboardGenerationSettings';
import { ShotListStrip } from '../canvas/hud/shotList/ShotListStrip';
import { ShotPlanEditor } from '../canvas/hud/shotList/ShotPlanEditor';
import { useShotListController } from '../canvas/hud/shotList/useShotListController';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { useSyncedDraft } from './useSyncedDraft';

type SceneSectionAnchor = 'shots' | 'setting' | 'continuity' | 'sound' | 'direction';

const editorialInputClass =
  'w-full border-b border-subtle/60 bg-transparent pb-1.5 text-[17px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:border-text-primary focus:outline-none transition-colors';
const editorialTextareaClass =
  'w-full [field-sizing:content] min-h-20 resize-y bg-transparent text-[17px] leading-[1.65] text-text-primary placeholder:text-text-muted/50 focus:outline-none';
const sectionLabelClass = 'block text-sm font-medium text-text-muted';
const refineInputClass =
  'w-full rounded-lg border border-subtle bg-card px-3 py-2 text-sm text-text-primary placeholder:text-text-muted/60 focus:border-text-primary focus:outline-none transition';

type SceneDraft = {
  weather: string;
  practicals: string[];
  continuity: SceneContinuity;
  sceneNotes: string;
  targetDurationSec: number;
  lookShift: Partial<TreatmentFields>;
};

function readSceneDraft(node: VersionNode): SceneDraft {
  return {
    weather: node.artifacts?.environment?.weather ?? '',
    practicals: node.artifacts?.environment?.practicals ?? [],
    continuity: { enteringState: '', exitingState: '', ...(node.artifacts?.continuity ?? {}) },
    sceneNotes: node.artifacts?.sceneNotes ?? '',
    targetDurationSec: node.plannedDurationSec ?? 15,
    lookShift: node.lookShift ?? {},
  };
}

function previousSceneNode(
  project: FilmProject,
  script: VersionNode | undefined,
  scriptScenes: ScreenplayScene[],
  index: number,
) {
  if (!script || index <= 0) return undefined;
  const previousId = scriptScenes[index - 1]?.id;
  return Object.values(project.nodes).find(
    (candidate) =>
      candidate.stage === 'scene' &&
      candidate.parentId === script.id &&
      !candidate.orphaned &&
      candidate.artifacts?.scriptSceneId === previousId,
  );
}

interface SceneSectionEditorProps {
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  selectedSceneIndex: number;
  onSelectSceneIndex: (index: number) => void;
  sceneNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset?: (assetId: string) => void;
  onJumpToScriptScene?: (index: number) => void;
  onFocusNode?: (nodeId: string, tab?: string, planId?: string) => void;
  focusPlanId?: string;
  onSelectPlanId?: (planId: string) => void;
  onStagePrevis?: () => void;
  tabbedSections?: boolean;
  hideSceneSelector?: boolean;
  compact?: boolean;
}

const BoundSceneEditor: React.FC<{
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  linkedSceneIdx: number;
  linkedScriptScene?: ScreenplayScene;
  node: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset?: (assetId: string) => void;
  onJumpToScriptScene?: (index: number) => void;
  onFocusNode?: (nodeId: string, tab?: string, planId?: string) => void;
  focusPlanId?: string;
  onSelectPlanId?: (planId: string) => void;
  onStagePrevis?: () => void;
  tabbedSections?: boolean;
  compact?: boolean;
}> = ({
  project,
  scriptNode,
  scriptScenes,
  linkedSceneIdx,
  linkedScriptScene,
  node,
  onUpdateProject,
  onOpenAsset,
  onJumpToScriptScene,
  onFocusNode,
  focusPlanId,
  onSelectPlanId,
  onStagePrevis,
  tabbedSections = false,
}) => {
  const location = linkedScriptScene?.locationId
    ? project.assets?.[linkedScriptScene.locationId]
    : undefined;
  const previousScene = previousSceneNode(project, scriptNode, scriptScenes, linkedSceneIdx);
  const carriedIn = previousScene?.artifacts?.continuity?.exitingState?.trim() ?? '';

  const saved = useMemo(() => readSceneDraft(node), [node]);
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    node.id,
    saved,
    project.id,
  );

  const [durationText, setDurationText] = useState(String(saved.targetDurationSec));
  useEffect(() => {
    setDurationText(String(draft.targetDurationSec));
  }, [draft.targetDurationSec]);

  const patchDraft = (patch: Partial<SceneDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const patchContinuity = (patch: Partial<SceneContinuity>) =>
    setDraft((prev) => ({ ...prev, continuity: { ...prev.continuity, ...patch } }));

  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showScriptBeats, setShowScriptBeats] = useState(false);
  const [activeSubSection, setActiveSubSection] = useState<SceneSectionAnchor>('shots');
  const scriptElements = linkedScriptScene?.elements ?? [];
  const [isSaving, setIsSaving] = useState(false);

  const shotsRef = useRef<HTMLDivElement>(null);
  const settingRef = useRef<HTMLDivElement>(null);
  const continuityRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<HTMLDivElement>(null);
  const directionRef = useRef<HTMLDivElement>(null);

  const scrollToSection = (section: SceneSectionAnchor) => {
    if (tabbedSections) {
      setActiveSubSection(section);
      return;
    }
    const map: Record<SceneSectionAnchor, React.RefObject<HTMLDivElement | null>> = {
      shots: shotsRef,
      setting: settingRef,
      continuity: continuityRef,
      sound: soundRef,
      direction: directionRef,
    };
    map[section].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const isLookShiftDirty = JSON.stringify(saved.lookShift) !== JSON.stringify(draft.lookShift);

  const save = async (): Promise<boolean> => {
    const snapshot = draftRef.current;
    const normalized: SceneDraft = {
      ...snapshot,
      weather: snapshot.weather.trim(),
      sceneNotes: snapshot.sceneNotes.trim(),
    };
    const savingSignature = JSON.stringify(snapshot);
    setIsSaving(true);
    try {
      const environment: SceneEnvironment = {
        weather: normalized.weather,
        practicals: normalized.practicals,
      };
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: normalized.targetDurationSec,
          lookShift: normalized.lookShift,
          artifacts: {
            ...node.artifacts,
            environment,
            continuity: normalized.continuity,
            sceneNotes: normalized.sceneNotes,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        const updatedNode = data.project.nodes?.[node.id];
        acceptSavedValue(
          node.id,
          updatedNode ? readSceneDraft(updatedNode) : normalized,
          savingSignature,
        );
        onUpdateProject(data.project);
        return true;
      }
      toast.error(data.error || 'Could not save scene.');
      return false;
    } catch (err) {
      console.error('Failed to save scene:', err);
      toast.error('Could not save scene.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const shotList = useShotListController({
    project,
    scene: node,
    parentScript: scriptNode,
    linkedScriptScene,
    targetDurationSec: draft.targetDurationSec,
    lookShiftDraft: draft.lookShift,
    isLookShiftDirty,
    focusPlanId,
    onUpdateProject,
    onFocusNode,
    onOpenShotsTab: () => scrollToSection('shots'),
  });

  useEffect(() => {
    if (shotList.selectedPlan?.id) {
      onSelectPlanId?.(shotList.selectedPlan.id);
    }
  }, [shotList.selectedPlan?.id, onSelectPlanId]);

  const isCombinedDirty = isDirty || shotList.draft.isDirty;
  const saveAll = async () => {
    if (shotList.draft.isDirty && !(await shotList.draft.saveShotList())) return false;
    if (isDirty && !(await save())) return false;
    return true;
  };
  const handleCancelAll = () => {
    setDraft(saved);
    setDurationText(String(saved.targetDurationSec));
    shotList.draft.cancelShotList();
    shotList.generation.stop();
  };

  useHudDraft(isCombinedDirty, saveAll, {
    signature: `${draftSignature}|${shotList.draft.isDirty}`,
    reviewOnClose: true,
  });

  const handleCopyBrief = () => {
    const slugline = linkedScriptScene?.slugline || node.title || 'SCENE';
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

  const soundCount = node.soundItems?.length ?? 0;

  return (
    <StoryboardMenuContext.Provider value={{ active: activeMenu, setActive: setActiveMenu }}>
      <div className="space-y-9">
        {/* Editorial Scene Heading */}
        <header className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-3xl font-semibold tracking-tight text-text-primary sm:text-4xl">
                {linkedScriptScene?.slugline || node.title || 'Untitled Scene'}
              </h2>
              {linkedScriptScene?.objective && (
                <p className="max-w-2xl text-[17px] leading-[1.6] text-text-muted">
                  {linkedScriptScene.objective}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="flex items-center gap-1.5 rounded-full border border-subtle bg-card/60 px-3 py-1 text-xs text-text-muted">
                <span>Target</span>
                <input
                  type="number"
                  min={1}
                  max={600}
                  step={0.5}
                  aria-label="Target duration seconds"
                  value={durationText}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setDurationText(raw);
                    const val = Number(raw);
                    if (raw.trim() !== '' && Number.isFinite(val) && val > 0) {
                      patchDraft({ targetDurationSec: val });
                    }
                  }}
                  onBlur={() => {
                    const val = Number(durationText);
                    if (!Number.isFinite(val) || val <= 0) {
                      setDurationText(String(draft.targetDurationSec));
                    }
                  }}
                  className="w-11 bg-transparent text-right font-mono text-text-primary focus:outline-none"
                />
                <span>s</span>
              </label>

              {onJumpToScriptScene && linkedSceneIdx >= 0 && (
                <button
                  type="button"
                  onClick={() => onJumpToScriptScene(linkedSceneIdx)}
                  className="rounded-full border border-subtle px-3 py-1 text-xs text-text-muted transition hover:bg-card hover:text-text-primary"
                >
                  Edit in Script
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyBrief}
                className="inline-flex items-center gap-1.5 rounded-full border border-subtle px-3 py-1 text-xs text-text-muted transition hover:bg-card hover:text-text-primary"
                title="Copy scene brief"
              >
                {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                <span>{copied ? 'Copied' : 'Copy brief'}</span>
              </button>

              {isCombinedDirty && (
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={handleCancelAll} disabled={isSaving}>
                    Discard
                  </Button>
                  <Button size="sm" onClick={() => void saveAll()} disabled={isSaving}>
                    {isSaving ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Quiet Scene Metadata + Quick Section Jump Links */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4 text-xs text-text-muted">
            <div className="flex flex-wrap items-center gap-4">
              {location && (
                <button
                  type="button"
                  onClick={() => onOpenAsset?.(location.id)}
                  disabled={!onOpenAsset}
                  className="inline-flex items-center gap-1.5 text-text-secondary transition hover:text-text-primary disabled:hover:text-text-secondary"
                >
                  <MapPin className="size-3.5 text-text-muted" aria-hidden="true" />
                  <span className="font-medium">{location.name}</span>
                </button>
              )}
              {linkedScriptScene?.timeOfDay && (
                <span className="inline-flex items-center gap-1.5">
                  <SunMedium className="size-3.5 text-text-muted" aria-hidden="true" />
                  <span>{linkedScriptScene.timeOfDay}</span>
                </span>
              )}
            </div>

            <nav aria-label="Scene sections" className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'shots' as const,
                    label: `Shots${shotList.draft.plans.length > 0 ? ` (${shotList.draft.plans.length})` : ''}`,
                  },
                  { id: 'setting' as const, label: 'Setting' },
                  { id: 'continuity' as const, label: 'Continuity' },
                  {
                    id: 'sound' as const,
                    label: `Sound${soundCount > 0 ? ` (${soundCount})` : ''}`,
                  },
                  { id: 'direction' as const, label: 'Direction' },
                ] as const
              ).map((tab) => {
                const isSelected = tabbedSections && activeSubSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={tabbedSections ? isSelected : undefined}
                    onClick={() => scrollToSection(tab.id)}
                    className={cn(
                      'rounded-full px-2.5 py-1 transition',
                      tabbedSections
                        ? isSelected
                          ? 'bg-text-primary font-medium text-surface'
                          : 'border border-subtle/70 text-text-muted hover:text-text-primary'
                        : 'hover:text-text-primary',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {scriptElements.length > 0 && (
          <div className="rounded-xl border border-subtle bg-card/30">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <button
                type="button"
                aria-expanded={showScriptBeats}
                onClick={() => setShowScriptBeats((prev) => !prev)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-text-secondary transition hover:text-text-primary"
              >
                <FileText className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                <span>Script beats</span>
                <span className="rounded-full border border-subtle bg-card px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                  {scriptElements.length}
                </span>
                <ChevronDown
                  className={cn(
                    'size-3.5 shrink-0 text-text-muted transition-transform',
                    showScriptBeats && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
              {onJumpToScriptScene && linkedSceneIdx >= 0 && (
                <button
                  type="button"
                  onClick={() => onJumpToScriptScene(linkedSceneIdx)}
                  className="shrink-0 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
                >
                  Edit in Script ↗
                </button>
              )}
            </div>
            {showScriptBeats && (
              <div
                style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace' }}
                className="max-h-64 space-y-2.5 overflow-y-auto border-t border-subtle px-4 py-3 text-[13px] leading-relaxed text-text-primary"
              >
                {scriptElements.map((el) => {
                  if (el.kind === 'dialogue') {
                    const speaker =
                      (el.speakerId && project.assets?.[el.speakerId]?.name) ||
                      el.speaker ||
                      'CHARACTER';
                    return (
                      <div key={el.id} className="pl-6">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
                          {speaker}
                        </div>
                        {el.line && <p className="whitespace-pre-wrap text-text-primary">{el.line}</p>}
                      </div>
                    );
                  }
                  if (el.kind === 'silence') {
                    return (
                      <div key={el.id} className="text-xs italic text-text-muted">
                        <span className="mr-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider not-italic text-text-muted">
                          [silence]
                        </span>
                        {el.beatNote}
                      </div>
                    );
                  }
                  if (el.kind === 'cue') {
                    return (
                      <div key={el.id} className="text-xs italic text-text-muted">
                        <span className="mr-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider not-italic text-text-muted">
                          [{el.cueType}]
                        </span>
                        {el.description}
                      </div>
                    );
                  }
                  return (
                    <p key={el.id} className="whitespace-pre-wrap text-text-secondary">
                      {el.description}
                    </p>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 1: Shots */}
        <section
          ref={shotsRef}
          aria-label="Shot list"
          hidden={tabbedSections && activeSubSection !== 'shots'}
          className="scroll-mt-24 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-medium text-text-muted">
              Shot list
              {shotList.draft.plans.length > 0 && (
                <span className="ml-2 font-mono text-xs text-text-muted/70">
                  {shotList.draft.plans.length}
                </span>
              )}
            </h3>
            <div className="flex items-center gap-2">
              {shotList.draft.plans.length === 0 && (
                <AiActionButton
                  action={shotList.breakdownAction}
                  label="Generate shot list"
                  busy={shotList.generation.running}
                  size="sm"
                  onClick={() => void shotList.runPlanner('breakdown')}
                />
              )}
              {onStagePrevis && shotList.draft.plans.length > 0 && (
                <button
                  type="button"
                  onClick={onStagePrevis}
                  className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-card px-3 py-1 text-xs font-medium text-text-primary transition hover:border-control hover:bg-hover"
                >
                  <span>Stage in 3D Previs</span>
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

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
            targetDurationSec={draft.targetDurationSec}
            isDirty={isCombinedDirty}
            isSaving={isSaving || shotList.draft.isSaving}
            plannerRunning={shotList.generation.running}
            breakdownAction={shotList.breakdownAction}
            panelJobs={shotList.panelJobs}
            failedFrameUrls={shotList.failedFrameUrls}
            onFrameError={shotList.onFrameError}
            shotStatuses={shotList.shotStatuses}
            onChipSpec={(plan) => shotList.selectPlan(plan.id)}
            onChipPrevis={(plan) => void shotList.handleCreatePrevis(plan)}
            onChipFrames={(plan) => shotList.selectPlan(plan.id)}
            onPrevisAll={() => void shotList.handlePrevisAll()}
            onUpdateProject={onUpdateProject}
            thumbnailStripRef={shotList.thumbnailStripRef}
            previsFor={shotList.previsFor}
            frameIsOutdated={shotList.frameIsOutdated}
          />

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

          {shotList.draft.plans.length > 0 && (
            <form
              className="flex gap-2 pt-1"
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
                className={cn(refineInputClass, 'min-w-0 flex-1')}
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
          )}

          {shotList.generation.error && !shotList.plannerIssueDismissed && (
            <div className="flex items-center gap-2 rounded-lg border border-subtle bg-card px-3 py-2 text-xs">
              <AlertCircle aria-hidden className="size-4 shrink-0 text-danger" />
              <span>{shotList.generation.error}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => shotList.setPlannerIssueDismissed(true)}
                className="ml-auto rounded p-1 text-text-muted hover:text-text-primary"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* Section 2: Setting & Atmosphere */}
        <section
          ref={settingRef}
          aria-label="Setting and atmosphere"
          hidden={tabbedSections && activeSubSection !== 'setting'}
          className={cn(
            'scroll-mt-24 space-y-6',
            !tabbedSections && 'border-t border-subtle pt-8',
          )}
        >
          <div className="grid gap-8 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="write-scene-weather" className={sectionLabelClass}>
                Weather & atmosphere
              </label>
              <input
                id="write-scene-weather"
                type="text"
                aria-label="Weather"
                value={draft.weather}
                onChange={(e) => patchDraft({ weather: e.target.value })}
                placeholder="Steady drizzle, wet asphalt…"
                className={editorialInputClass}
              />
              {location?.coreDescription && (
                <p className="pt-1 text-xs leading-relaxed text-text-muted">
                  {location.coreDescription}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <span className={sectionLabelClass}>Practical lights in the set</span>
              <ChipListEditor
                value={draft.practicals}
                onChange={(practicals) => patchDraft({ practicals })}
                placeholder="Desk lamp, neon sign…"
                inputLabel="Add practical light"
              />
            </div>
          </div>
        </section>

        {/* Section 3: Continuity */}
        <section
          ref={continuityRef}
          aria-label="Continuity"
          hidden={tabbedSections && activeSubSection !== 'continuity'}
          className={cn(
            'scroll-mt-24 space-y-4',
            !tabbedSections && 'border-t border-subtle pt-8',
          )}
        >
          <div className="grid gap-8 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="write-scene-enters" className={sectionLabelClass}>
                  Enters with
                </label>
                {carriedIn && draft.continuity.enteringState.trim() !== carriedIn && (
                  <button
                    type="button"
                    onClick={() => patchContinuity({ enteringState: carriedIn })}
                    className="text-xs font-medium text-text-primary hover:underline"
                  >
                    Use from previous scene
                  </button>
                )}
              </div>
              <textarea
                id="write-scene-enters"
                rows={3}
                aria-label="Enters with"
                value={draft.continuity.enteringState}
                onChange={(e) => patchContinuity({ enteringState: e.target.value })}
                placeholder={carriedIn || 'Wardrobe, props carried in, physical condition…'}
                className={editorialTextareaClass}
              />
              {carriedIn && draft.continuity.enteringState.trim() !== carriedIn && (
                <p className="text-xs text-text-muted">
                  Previous scene leaves with: <span className="text-text-secondary">{carriedIn}</span>
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="write-scene-leaves" className={sectionLabelClass}>
                Leaves with
              </label>
              <textarea
                id="write-scene-leaves"
                rows={3}
                aria-label="Leaves with"
                value={draft.continuity.exitingState}
                onChange={(e) => patchContinuity({ exitingState: e.target.value })}
                placeholder="What changed by the end of the scene…"
                className={editorialTextareaClass}
              />
            </div>
          </div>
        </section>

        {/* Section 4: Sound */}
        <section
          ref={soundRef}
          aria-label="Sound"
          hidden={tabbedSections && activeSubSection !== 'sound'}
          className={cn(
            'scroll-mt-24 space-y-4',
            !tabbedSections && 'border-t border-subtle pt-8',
          )}
        >
          <h3 className={sectionLabelClass}>Sound & score</h3>
          <SceneSoundSection node={node} project={project} onUpdateProject={onUpdateProject} />
        </section>

        {/* Section 5: Direction & Scene Notes */}
        <section
          ref={directionRef}
          aria-label="Direction and notes"
          hidden={tabbedSections && activeSubSection !== 'direction'}
          className={cn(
            'scroll-mt-24 space-y-6',
            !tabbedSections && 'border-t border-subtle pt-8',
          )}
        >
          <LookShiftSection
            project={project}
            sceneNode={node}
            lookShift={draft.lookShift}
            onChangeLookShift={(lookShift) => patchDraft({ lookShift })}
            onUpdateProject={onUpdateProject}
          />
          <div className="space-y-2">
            <label htmlFor="write-scene-notes" className={sectionLabelClass}>
              Scene notes
            </label>
            <textarea
              id="write-scene-notes"
              data-selection-prose="true"
              rows={3}
              aria-label="Scene notes"
              value={draft.sceneNotes}
              onChange={(e) => patchDraft({ sceneNotes: e.target.value })}
              placeholder="What this scene must feel like, what to protect, what to avoid…"
              className="w-full [field-sizing:content] min-h-24 resize-y bg-transparent text-[18px] leading-[1.65] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[19px]"
            />
          </div>
        </section>
      </div>
    </StoryboardMenuContext.Provider>
  );
};

export const SceneSectionEditor: React.FC<SceneSectionEditorProps> = ({
  project,
  scriptNode,
  scriptScenes,
  selectedSceneIndex,
  onSelectSceneIndex,
  sceneNode,
  onUpdateProject,
  onOpenAsset,
  onJumpToScriptScene,
  onFocusNode,
  focusPlanId,
  onSelectPlanId,
  onStagePrevis,
  tabbedSections = false,
  hideSceneSelector = false,
  compact = false,
}) => {
  const safeIndex = Math.min(Math.max(0, selectedSceneIndex), Math.max(0, scriptScenes.length - 1));
  const linkedScriptScene = scriptScenes[safeIndex];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      <div className={compact ? 'px-0 pt-2 pb-6' : 'px-6 pt-5 pb-12 sm:px-8'}>
        <div
          data-art-exclusion
          data-writing-editor="scene"
          className={cn(
            'group/doc relative mx-auto w-full space-y-8',
            compact ? 'max-w-none' : 'max-w-[1040px]',
          )}
        >
          {!hideSceneSelector && scriptScenes.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-text-muted">
                <span className="font-mono uppercase tracking-wider">
                  Scene {String(safeIndex + 1).padStart(2, '0')} /{' '}
                  {String(scriptScenes.length).padStart(2, '0')}
                </span>
                {scriptScenes.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous scene"
                      disabled={safeIndex <= 0}
                      onClick={() => onSelectSceneIndex(safeIndex - 1)}
                      className="rounded-md p-1 text-text-muted transition hover:bg-card hover:text-text-primary disabled:opacity-30"
                    >
                      <ChevronLeft className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next scene"
                      disabled={safeIndex >= scriptScenes.length - 1}
                      onClick={() => onSelectSceneIndex(safeIndex + 1)}
                      className="rounded-md p-1 text-text-muted transition hover:bg-card hover:text-text-primary disabled:opacity-30"
                    >
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {scriptScenes.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Script scenes">
                  {scriptScenes.map((sc, i) => {
                    const active = i === safeIndex;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={`Scene ${i + 1}: ${sc.slugline || 'Untitled scene'}`}
                        title={sc.slugline || `Scene ${i + 1}`}
                        onClick={() => onSelectSceneIndex(i)}
                        className={cn(
                          'flex items-center justify-center rounded-full font-mono text-[11px] tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-focus',
                          active
                            ? 'size-6 bg-text-primary font-bold text-surface shadow-sm ring-2 ring-accent-primary/35'
                            : 'size-5 border border-subtle bg-card text-text-muted hover:border-control hover:text-text-primary',
                        )}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {sceneNode ? (
            <BoundSceneEditor
              key={sceneNode.id}
              project={project}
              scriptNode={scriptNode}
              scriptScenes={scriptScenes}
              linkedSceneIdx={safeIndex}
              linkedScriptScene={linkedScriptScene}
              node={sceneNode}
              onUpdateProject={onUpdateProject}
              onOpenAsset={onOpenAsset}
              onJumpToScriptScene={onJumpToScriptScene}
              onFocusNode={onFocusNode}
              focusPlanId={focusPlanId}
              onSelectPlanId={onSelectPlanId}
              onStagePrevis={onStagePrevis}
              tabbedSections={tabbedSections}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-subtle bg-card/30 px-6 py-12 text-center">
              <Sparkles className="mx-auto mb-2 size-5 text-text-muted" aria-hidden="true" />
              <p className="text-sm font-medium text-text-primary">
                {linkedScriptScene
                  ? `${linkedScriptScene.slugline || 'Untitled scene'} is not saved yet`
                  : 'No scene selected yet'}
              </p>
              <p className="mt-1 text-xs text-text-muted">
                {linkedScriptScene
                  ? 'Save the screenplay above to unlock this scene’s shot list, setting, continuity, and sound.'
                  : 'Add or save a scene in the Screenplay above to unlock its shot list, setting, continuity, and sound.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
