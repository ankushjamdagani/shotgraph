import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Box, Camera, ChevronLeft, ChevronRight, Loader2, Sparkles, X } from 'lucide-react';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import { inCut } from '../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../types';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { createPanelPrevis } from '../../services/createPanelPrevis';
import { toast } from '../../services/toastService';
import { PrevisFloatingHud } from '../canvas/hud/PrevisFloatingHud';
import { ShotFloatingHud, type ShotHudTab } from '../canvas/hud/ShotFloatingHud';
import { MotionWorkspace } from '../timeline/MotionWorkspace';
import { cn } from '../ui/cn';
import type { RoomTarget } from './FilmStage';
import type { PipelineFlowModel, SceneRailStation } from './pipelineFlowModel';
import { ROOM_MORPH_NAME } from './roomMorph';
import { SceneSectionEditor } from './SceneSectionEditor';
import { ShotPicture } from './ShotFrame';

interface ShotRoomProps {
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  flowModel: PipelineFlowModel;
  target: RoomTarget;
  /** False while the frame is still growing into the room; the tools mount once it has landed. */
  settled: boolean;
  onTargetChange: (target: RoomTarget) => void;
  onClose: () => void;
  onAskAi: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onFlushSave: () => Promise<boolean>;
  onOpenAsset?: (assetId: string) => void;
  onJumpToScriptScene?: (index: number) => void;
  onMediaDrop?: (nodeId: string, file: File) => void;
}

const STEPS: Array<{ id: SceneRailStation; label: string }> = [
  { id: 'plan', label: 'Plan' },
  { id: 'previs', label: 'Previs' },
  { id: 'shots', label: 'Shoot' },
];

const quietButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-text-muted transition-colors duration-fast hover:bg-white/[0.06] hover:text-text-primary disabled:pointer-events-none disabled:opacity-35 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';
const primaryButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md bg-text-primary px-3 text-xs font-medium text-app transition-opacity duration-fast hover:opacity-90 disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** One shot at full size: its plan, its camera, its takes. A shot's frame on the board grows into this. */
export const ShotRoom: React.FC<ShotRoomProps> = ({
  project,
  scriptNode,
  scriptScenes,
  flowModel,
  target,
  settled,
  onTargetChange,
  onClose,
  onAskAi,
  onUpdateProject,
  onFlushSave,
  onOpenAsset,
  onJumpToScriptScene,
  onMediaDrop,
}) => {
  const { sceneIndex, step } = target;
  const activeScene = flowModel.scenes[sceneIndex];
  const sceneNode = activeScene?.sceneNode;
  const previsNode = activeScene?.previsNode;
  const scenePlans = useMemo(() => sceneNode?.shotList ?? [], [sceneNode?.shotList]);
  const planId = scenePlans.some((plan) => plan.id === target.planId)
    ? target.planId
    : ((scenePlans.find(inCut) ?? scenePlans[0])?.id ?? null);
  const selectedPlan = scenePlans.find((plan) => plan.id === planId);
  const selectedShot = activeScene?.shots.find((shot) => shot.plan?.id === planId);
  const selectedShotNode =
    (selectedPlan?.linkedShotId ? project.nodes[selectedPlan.linkedShotId] : undefined) ?? selectedShot?.shotNode;

  const [previsTab, setPrevisTab] = useState<{ tab?: 'spline' | 'stage' | 'lighting'; seq: number }>({ seq: 0 });
  const [shotTab, setShotTab] = useState<{ tab?: ShotHudTab; seq: number }>({ seq: 0 });
  const [activeCodeTakeId, setActiveCodeTakeId] = useState<string | null>(null);
  const [creatingPrevis, setCreatingPrevis] = useState(false);
  const [creatingShotPlanId, setCreatingShotPlanId] = useState<string | null>(null);

  const go = useCallback(
    async (patch: Partial<RoomTarget>) => {
      if (!(await onFlushSave())) return;
      onTargetChange({ sceneIndex, planId, step, ...patch });
    },
    [onFlushSave, onTargetChange, sceneIndex, planId, step],
  );
  // The step's own shot picker already moved; only record it.
  const recordPlan = useCallback(
    (id: string) => {
      if (id !== target.planId) onTargetChange({ sceneIndex, planId: id, step });
    },
    [onTargetChange, sceneIndex, step, target.planId],
  );

  /** Previous and next run through the whole film, across scene ends. */
  const stops = useMemo<Array<Pick<RoomTarget, 'sceneIndex' | 'planId'>>>(
    () =>
      flowModel.scenes.flatMap((scene) =>
        scene.shots.length
          ? scene.shots.map((shot) => ({ sceneIndex: scene.index, planId: shot.plan?.id ?? null }))
          : [{ sceneIndex: scene.index, planId: null }],
      ),
    [flowModel.scenes],
  );
  const at = Math.max(
    stops.findIndex((stop) => stop.sceneIndex === sceneIndex && stop.planId === planId),
    stops.findIndex((stop) => stop.sceneIndex === sceneIndex),
  );
  const previous = stops[at - 1];
  const next = stops[at + 1];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const el = event.target as HTMLElement | null;
      if (event.key === 'Escape') {
        if (activeCodeTakeId) setActiveCodeTakeId(null);
        else if (el?.closest('input,textarea,select,[contenteditable="true"]')) el.blur();
        else if (!document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) onClose();
        return;
      }
      if (!event.altKey || activeCodeTakeId || el?.closest('input,textarea,select,[contenteditable="true"]')) return;
      const stop = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined;
      if (!stop) return;
      event.preventDefault();
      void go(stop);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCodeTakeId, go, next, onClose, previous]);

  /** The step panels ask to open other nodes; in here that means another step or shot. */
  const handleFocusNode = async (nodeId: string, tab?: string, requestedPlanId?: string) => {
    const node = project.nodes[nodeId];
    if (node?.stage === 'previs') {
      if (tab === 'spline' || tab === 'stage' || tab === 'lighting') {
        setPrevisTab((prev) => ({ tab, seq: prev.seq + 1 }));
      }
      await go({ step: 'previs', ...(requestedPlanId ? { planId: requestedPlanId } : {}) });
    } else if (node?.stage === 'shot') {
      const linked = scenePlans.find(
        (plan) => plan.linkedShotId === node.id || plan.id === node.artifacts?.metadata?.planId,
      );
      setShotTab((prev) => ({
        tab: tab === 'generate' || tab === 'bundle' || tab === 'takes' ? tab : undefined,
        seq: prev.seq + 1,
      }));
      await go({ step: 'shots', ...(linked ? { planId: linked.id } : {}) });
    } else if (node?.stage === 'scene') {
      await go({ step: 'plan' });
    }
  };

  const handleInitializePrevis = async () => {
    if (!sceneNode || !selectedPlan) return;
    if (!(await onFlushSave())) return;
    setCreatingPrevis(true);
    try {
      const res = await createPanelPrevis(project, sceneNode, selectedPlan);
      if (res.project) onUpdateProject(res.project);
      toast.success('3D Previs ready for this scene');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open Previs for this scene.');
    } finally {
      setCreatingPrevis(false);
    }
  };

  const handleCreateShotDirectly = async (planId: string) => {
    if (!sceneNode) return;
    if (!(await onFlushSave())) return;
    setCreatingShotPlanId(planId);
    try {
      const response = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: 'shot',
          parentId: sceneNode.id,
          planId,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.node) {
        throw new Error(result.error || 'Could not create Shot for this plan.');
      }
      if (result.project) onUpdateProject(result.project);
      setShotTab((prev) => ({ tab: undefined, seq: prev.seq + 1 }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create Shot.');
    } finally {
      setCreatingShotPlanId(null);
    }
  };

  const handlePlaceTake = async (take: VersionNode) => {
    if (!(await onFlushSave())) return;
    try {
      let current = project;
      let videoId = current.activeWorkingCutId;
      if (!videoId || !current.timelines?.[videoId]?.filmSources) {
        const opened = await apiJson<{ project: FilmProject }>(
          `/api/projects/${encodeURIComponent(current.id)}/film-timeline`,
          { method: 'POST' },
        );
        current = opened.project;
        videoId = current.activeWorkingCutId;
      }
      if (!videoId) return;
      const saved = await apiJson<{ project: FilmProject }>(
        `/api/projects/${encodeURIComponent(current.id)}/nodes/${encodeURIComponent(take.id)}/use-in-video`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId,
            revision: projectRevision(current.id) || current.revision || 0,
          }),
        },
      );
      onUpdateProject(saved.project);
      toast.success('Take placed in Edit Timeline');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add take to timeline.');
    }
  };

  const activeCodeTake = activeCodeTakeId ? project.nodes[activeCodeTakeId] : undefined;
  const title = activeScene?.scriptScene.slugline || `Scene ${sceneIndex + 1}`;
  const shotNumber = (activeScene?.shots.findIndex((shot) => shot.plan?.id === planId) ?? -1) + 1;
  const busy = creatingShotPlanId !== null && creatingShotPlanId === planId;

  return (
    <section
      aria-label="Shot room"
      data-art-exclusion
      style={{ viewTransitionName: ROOM_MORPH_NAME }}
      className="absolute inset-x-0 bottom-[76px] top-0 z-10 flex flex-col bg-surface text-text-primary"
    >
      <header className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-subtle px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" onClick={onClose} className={quietButton} title="Back to the film (Esc)">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Film
          </button>
          <button
            type="button"
            aria-label="Previous shot"
            title="Previous shot (Alt ←)"
            disabled={!previous}
            onClick={() => previous && void go(previous)}
            className={cn(quietButton, 'px-1.5')}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next shot"
            title="Next shot (Alt →)"
            disabled={!next}
            onClick={() => next && void go(next)}
            className={cn(quietButton, 'px-1.5')}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
          <p className="ml-1 min-w-0 truncate text-[13px]">
            <span className="text-text-muted">
              {sceneIndex + 1} {title}
            </span>
            {selectedPlan && (
              <span className="ml-2 font-medium">
                {shotNumber > 0 ? `${shotNumber} ` : ''}
                {selectedPlan.label || 'Untitled shot'}
              </span>
            )}
          </p>
        </div>

        <div role="tablist" aria-label="Shot steps" className="flex rounded-lg bg-white/[0.05] p-0.5">
          {STEPS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={step === item.id}
              onClick={() => void go({ step: item.id })}
              className={cn(
                'h-7 rounded-md px-4 text-xs font-medium transition-colors duration-fast focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
                step === item.id ? 'bg-white/[0.14] text-text-primary' : 'text-text-muted hover:text-text-primary',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex justify-end">
          <button type="button" onClick={onAskAi} className={quietButton}>
            <Sparkles className="size-3.5" aria-hidden="true" />
            Ask AI
          </button>
        </div>
      </header>

      <div data-room-step={step} className="min-h-0 flex-1 overflow-hidden">
        {!settled ? (
          <div className="flex h-full items-center justify-center bg-black">
            {selectedShot && <ShotPicture project={project} shot={selectedShot} className="size-full object-contain" />}
          </div>
        ) : step === 'plan' ? (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto w-full max-w-[1280px] px-5 py-8">
              <SceneSectionEditor
                compact
                hideSceneSelector
                tabbedSections
                project={project}
                scriptNode={scriptNode}
                scriptScenes={scriptScenes}
                selectedSceneIndex={sceneIndex}
                onSelectSceneIndex={(index) => void go({ sceneIndex: index, planId: null })}
                sceneNode={sceneNode}
                onUpdateProject={onUpdateProject}
                onOpenAsset={onOpenAsset}
                onJumpToScriptScene={onJumpToScriptScene}
                onFocusNode={(nodeId, tab, id) => void handleFocusNode(nodeId, tab, id)}
                focusPlanId={planId ?? undefined}
                onSelectPlanId={recordPlan}
                onStagePrevis={() => void go({ step: 'previs' })}
              />
            </div>
          </div>
        ) : step === 'previs' && previsNode && scenePlans.length > 0 ? (
          <PrevisFloatingHud
            key={previsNode.id}
            node={previsNode}
            project={project}
            onUpdateProject={onUpdateProject}
            layout="workspace"
            focusPlanId={planId ?? undefined}
            onPlanChange={recordPlan}
            initialTab={previsTab.tab}
            tabRequestId={previsTab.seq}
            onFocusNode={(nodeId, tab) => void handleFocusNode(nodeId, tab)}
          />
        ) : step === 'shots' && selectedShotNode ? (
          <ShotFloatingHud
            key={selectedShotNode.id}
            expanded
            node={selectedShotNode}
            project={project}
            onUpdateProject={onUpdateProject}
            initialTab={shotTab.tab}
            tabRequestId={shotTab.seq}
            onMediaDrop={onMediaDrop}
            onOpenPrevis={(_previsId, id, tool) => {
              if (tool) setPrevisTab((prev) => ({ tab: tool, seq: prev.seq + 1 }));
              void go({ step: 'previs', ...(id ? { planId: id } : {}) });
            }}
            onFocusNode={(id: string) => void handleFocusNode(id)}
            onOpenCodeTake={setActiveCodeTakeId}
            onPlaceTake={handlePlaceTake}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
            {selectedShot && (
              <ShotPicture project={project} shot={selectedShot} className="max-h-[45%] rounded-lg object-contain" />
            )}
            {!selectedPlan ? (
              <>
                <p className="text-sm text-text-secondary">This scene has no shots yet.</p>
                <button type="button" onClick={() => void go({ step: 'plan' })} className={primaryButton}>
                  Plan the shots
                </button>
              </>
            ) : step === 'previs' ? (
              <>
                <p className="max-w-md text-sm leading-relaxed text-text-secondary">
                  Build a 3D set for this scene, with a camera for each planned shot.
                </p>
                <button
                  type="button"
                  disabled={creatingPrevis}
                  onClick={() => void handleInitializePrevis()}
                  className={primaryButton}
                >
                  {creatingPrevis ? <Loader2 className="size-3.5 animate-spin" /> : <Box className="size-3.5" />}
                  {creatingPrevis ? 'Building the set…' : 'Build the 3D set'}
                </button>
              </>
            ) : (
              <>
                <p className="max-w-md text-sm leading-relaxed text-text-secondary">
                  Approve this shot’s camera in Previs to lock its framing, or shoot it straight from the plan.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => void go({ step: 'previs' })} className={primaryButton}>
                    <Box className="size-3.5" aria-hidden="true" />
                    Set up the camera
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => planId && void handleCreateShotDirectly(planId)}
                    className={quietButton}
                  >
                    {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                    {busy ? 'Creating the shot…' : 'Shoot without previs'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Inline Code Take Editor Overlay (MotionWorkspace) */}
      {activeCodeTake && activeCodeTake.type === 'source.motion' && (
        <div
          role="dialog"
          aria-label={`Code take editor: ${activeCodeTake.title}`}
          className="fixed inset-0 z-50 flex flex-col bg-app text-text-primary"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-subtle bg-surface px-4 py-2">
            <span className="text-xs font-medium text-text-muted">
              Code Take Studio · {activeCodeTake.title}
            </span>
            <button
              type="button"
              onClick={() => setActiveCodeTakeId(null)}
              className="inline-flex items-center gap-1 rounded-md border border-subtle px-2.5 py-1 text-xs text-text-primary hover:bg-card"
            >
              <X className="size-3.5" />
              <span>Close</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <MotionWorkspace
              key={activeCodeTake.id}
              project={project}
              node={activeCodeTake}
              onUpdateProject={onUpdateProject}
              onSelectNode={(id) => {
                if (project.nodes[id]?.type === 'source.motion') setActiveCodeTakeId(id);
              }}
              returnToEditor={() => setActiveCodeTakeId(null)}
            >
              <div className="flex h-full items-center justify-center bg-surface p-6 text-center text-xs text-text-muted">
                Edit parameters, preview frames, and render output in the panel on the right.
              </div>
            </MotionWorkspace>
          </div>
        </div>
      )}
    </section>
  );
};
