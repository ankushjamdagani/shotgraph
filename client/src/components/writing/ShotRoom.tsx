import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Box,
  Camera,
  ChevronDown,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import type { ScreenplayScene } from "../../../../server/src/domain/screenplay";
import { inCut, type ShotPlan } from "../../../../server/src/domain/storyboard";
import type { FilmProject, VersionNode } from "../../types";
import { apiFetch, apiJson, latestProject, projectRevision } from "../../services/api";

import { useProjectEditor } from "../../services/projectEditing";
import { toast } from "../../services/toastService";
import { MotionWorkspace } from "../timeline/MotionWorkspace";
import { cn } from "../ui/cn";
import { BranchPill, TakePill } from "../variants/BranchPill";
import type { RoomTarget } from "./FilmStage";
import type { PipelineFlowModel, SceneRailStation } from "./pipelineFlowModel";
import { ROOM_MORPH_NAME } from "./roomMorph";
import { useHudDraft } from "../canvas/graph/HudDraftContext";
import { mergePlans } from "../canvas/hud/shotList/mergePlans";
import { useShotListController } from "../canvas/hud/shotList/useShotListController";
import { filmStops, shotAngles, stepDot, takesOfPlan } from "./shotRoomModel";
import { RoomPlan } from "./room/RoomPlan";
import { RoomPrevis } from "./room/RoomPrevis";
import { RoomShoot } from "./room/RoomShoot";
import { ShotTitleMenu } from "./room/ShotTitleMenu";
import { ShotPicture } from "./ShotFrame";
import { UndoButtons } from "../project/UndoButtons";
import type { ToolHistory } from "./FloatingTools";

interface ShotRoomProps {
  sceneStrip?: React.ReactNode;
  onPlanScene?: (sceneIndex: number) => void;
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  flowModel: PipelineFlowModel;
  target: RoomTarget;
  /** False while the frame is still growing into the room; the tools mount once it has landed. */
  settled: boolean;
  onTargetChange: (target: RoomTarget) => void;
  onClose: () => void;
  /** Undo and redo of the whole film. */
  history: ToolHistory;
  /** An undo is on its way: nothing here may change until it has arrived. */
  undoing: boolean;
  onAskAi: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onFlushSave: () => Promise<boolean>;
  onMediaDrop?: (nodeId: string, file: File) => void;
}

const STEPS: Array<{ id: SceneRailStation; label: string }> = [
  { id: "plan", label: "Plan" },
  { id: "previs", label: "Previs" },
  { id: "shots", label: "Shoot" },
];

const quietButton =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-text-muted transition-colors duration-fast hover:bg-white/[0.06] hover:text-text-primary disabled:pointer-events-none disabled:opacity-35 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus";
const primaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-md bg-text-primary px-3 text-xs font-medium text-app transition-opacity duration-fast hover:opacity-90 disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus";

const NEEDS_ACTION = "Describe what this shot shows first.";

/** One shot at full size: its plan, its camera, its takes. A shot's frame on the board grows into this. */
export function ShotRoom(props: ShotRoomProps) {
  const { onClose } = props;
  const scene = props.flowModel.scenes[props.target.sceneIndex]?.sceneNode;
  useEffect(() => {
    if (scene) return;
    const close = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [scene, onClose]);
  if (!scene)
    return (
      <section
        aria-label="Shot room"
        className="absolute inset-x-0 bottom-0 top-0 z-10 flex flex-col items-center justify-center gap-4 bg-surface"
      >
        <button className={quietButton} onClick={onClose}>
          Back to film
        </button>
        <p>This scene has no shots yet</p>
        <button
          className={primaryButton}
          onClick={() =>
            props.onPlanScene
              ? props.onPlanScene(props.target.sceneIndex)
              : onClose()
          }
        >
          Plan the shots
        </button>
      </section>
    );
  return <SceneRoom key={scene.id} {...props} sceneNode={scene} />;
}

const SceneRoom: React.FC<ShotRoomProps & { sceneNode: VersionNode }> = ({
  sceneNode,
  sceneStrip,
  onPlanScene,
  project,
  scriptNode,
  scriptScenes,
  flowModel,
  target,
  settled,
  onTargetChange,
  onClose,
  history,
  undoing,
  onAskAi,
  onUpdateProject,
  onFlushSave,
  onMediaDrop,
}) => {
  const { sceneIndex, step } = target;
  const activeScene = flowModel.scenes[sceneIndex];

  const previsNode = activeScene?.previsNode;
  const editor = useProjectEditor();
  const [stripOpen, setStripOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [retry, setRetry] = useState<() => void>();
  const [failure, setFailure] = useState<{ id: string; error: string }>();
  const controller = useShotListController({
    project,
    scene: sceneNode,
    parentScript: scriptNode,
    linkedScriptScene: scriptScenes[sceneIndex],
    targetDurationSec: sceneNode.plannedDurationSec ?? 15,
    lookShiftDraft: sceneNode.lookShift ?? {},
    isLookShiftDirty: false,
    focusPlanId: target.planId ?? undefined,
    onUpdateProject,
    onOpenShotsTab: () => {},
    // A newly built node isn't in this render's project yet.
    onFocusNode: (_id, tab, id) => {
      if (id && latest.current.planId === id)
        void latest.current.go({ step: "previs", planId: id });
      else if (!id) void handleFocusNode(_id, tab);
    },
  });
  const { draft } = controller;
  const scenePlans = draft.plans;
  useHudDraft(draft.isDirty, draft.saveShotList, {
    signature: JSON.stringify([scenePlans, draft.sketchSelections]),
    valid: !draft.hasConflict,
  });
  const planId = scenePlans.some((plan) => plan.id === target.planId)
    ? target.planId
    : ((scenePlans.find(inCut) ?? scenePlans[0])?.id ?? null);
  const selectedPlan = scenePlans.find((plan) => plan.id === planId);
  const buildError =
    failure?.id === planId &&
    !(failure.error === NEEDS_ACTION && selectedPlan?.action.trim())
      ? failure.error
      : undefined;
  const selectedShot = activeScene?.shots.find(
    (shot) => shot.plan?.id === planId,
  );
  const selectedShotNode =
    selectedShot?.shotNode;

  const [previsTab, setPrevisTab] = useState<{
    tab?: "spline" | "stage" | "lighting";
    seq: number;
  }>({ seq: 0 });
  const [activeCodeTakeId, setActiveCodeTakeId] = useState<string | null>(null);
  const creatingPrevis = controller.spawningPlanId === planId;
  const [creatingShotPlanId, setCreatingShotPlanId] = useState<string | null>(
    null,
  );

  const go = useCallback(
    async (patch: Partial<RoomTarget>) => {
      if (!(await onFlushSave())) return;
      onTargetChange({ sceneIndex, planId, step, ...patch });
    },
    [onFlushSave, onTargetChange, sceneIndex, planId, step],
  );
  // Closing unmounts the strip's fields, so their edits are saved first.
  const closeStrip = useCallback(async () => {
    if (await onFlushSave()) setStripOpen(false);
  }, [onFlushSave]);
  const latest = useRef({ controller, planId, go });
  latest.current = { controller, planId, go };
  /** `plans` was made from `from`; what was saved since then is kept. */
  const commit = async (plans: ShotPlan[], next: string, from = scenePlans) => {
    if (!(await onFlushSave())) return;
    setChanging(true);
    setRetry(undefined);
    // Read the draft after React has applied the flushed project.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    const { draft: now } = latest.current.controller;
    const saved = await now.saveShotList({
      shotList: mergePlans(from, plans, now.plans).plans,
    });
    setChanging(false);
    if (saved) onTargetChange({ sceneIndex, step, planId: next });
    else {
      const error = editor?.getSnapshot().error;
      setRetry(() => () => {
        const state = editor?.getSnapshot();
        if (state?.status === "error" && state.error === error)
          editor?.clearFailure();
        void commit(plans, next, from);
      });
    }
  };

  /** Its camera, frames and takes go with it, in one step that can be undone. */
  const deletePlan = async (id: string, next: string) => {
    if (!(await onFlushSave())) return;
    setChanging(true);
    try {
      const result = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${sceneNode.id}/shots/${id}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          prepare: () => {
            const revision = latestProject(project.id)?.revision ?? project.revision ?? 0;
            return { revision, body: JSON.stringify({ revision }) };
          },
        },
      );
      onUpdateProject(result.project);
      onTargetChange({ sceneIndex, step, planId: next });
    } catch {
      // The request already said why.
    } finally {
      setChanging(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || changing || event.isComposing) return;
      const el = event.target instanceof Element ? event.target : null;
      if (
        el?.closest('[role="menu"],[role="listbox"]') ||
        (!activeCodeTakeId && el?.closest('[role="dialog"]'))
      )
        return;
      const pad = document.querySelector("[data-sketch-pad]");
      if (event.key === "Escape") {
        if (activeCodeTakeId) setActiveCodeTakeId(null);
        else if (pad)
          pad.querySelector<HTMLButtonElement>("[data-cancel-sketch]")?.click();
        else if (stripOpen) void closeStrip();
        else if (
          !document.querySelector(
            '[role="dialog"],[role="menu"],[role="listbox"]',
          )
        )
          onClose();
        return;
      }
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        activeCodeTakeId ||
        el?.closest(
          'input,textarea,select,[contenteditable],canvas,[role="slider"],[role="tablist"],[role="tab"],[role="combobox"],[role="textbox"],[aria-label="Previs viewport"],[data-room-strip],[data-sketch-pad]',
        )
      )
        return;
      const direction =
        event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!direction) return;
      const stops = filmStops(flowModel.scenes);
      const lead = planId && shotAngles(scenePlans, planId)[0]?.id;
      const at = stops.findIndex(
        (stop) => stop.sceneIndex === sceneIndex && stop.planId === lead,
      );
      const stop =
        at >= 0
          ? stops[at + direction]
          : direction > 0
            ? stops.find((item) => item.sceneIndex > sceneIndex)
            : stops.reverse().find((item) => item.sceneIndex < sceneIndex);
      if (!stop) return;
      event.preventDefault();
      void go(stop);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeCodeTakeId,
    changing,
    closeStrip,
    flowModel.scenes,
    go,
    onClose,
    planId,
    sceneIndex,
    scenePlans,
    stripOpen,
  ]);

  /** The step panels ask to open other nodes; in here that means another step or shot. */
  const handleFocusNode = async (
    nodeId: string,
    tab?: string,
    requestedPlanId?: string,
  ) => {
    const node = project.nodes[nodeId];
    if (node?.stage === "previs") {
      if (tab === "spline" || tab === "stage" || tab === "lighting") {
        setPrevisTab((prev) => ({ tab, seq: prev.seq + 1 }));
      }
      await go({
        step: "previs",
        ...(requestedPlanId ? { planId: requestedPlanId } : {}),
      });
    } else if (node?.stage === "shot") {
      const linked = scenePlans.find(
        (plan) =>
          plan.id === node.artifacts?.metadata?.planId,
      );
      await go({ step: "shots", ...(linked ? { planId: linked.id } : {}) });
    } else if (node?.stage === "scene") {
      await go({ step: "plan" });
    }
  };

  const hasCamera = Boolean(
    previsNode && selectedShot && selectedShot.rehearsalState !== "none" && !selectedPlan?.noCamera,
  );
  const handleInitializePrevis = async () => {
    if (!selectedPlan) return;
    if (hasCamera) return go({ step: "previs" });
    if (!selectedPlan.action.trim()) {
      if (step !== "plan") await go({ step: "plan" });
      setFailure({ id: selectedPlan.id, error: NEEDS_ACTION });
      requestAnimationFrame(() =>
        document.getElementById("room-plan-action")?.focus(),
      );
      return;
    }
    // Asking for a camera after all.
    if (selectedPlan.noCamera && !(await setNoCamera(false))) return;
    if (!(await onFlushSave())) return;
    setFailure(undefined);
    // Read the controller after React has applied the flushed project.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    if (latest.current.planId === selectedPlan.id)
      await latest.current.controller.handleCreatePrevis(
        selectedPlan,
        (error) => {
          setFailure({ id: selectedPlan.id, error });
          const state = editor?.getSnapshot();
          if (state?.status === "error" && state.error === error)
            editor?.clearFailure();
        },
      );
  };

  const setNoCamera = (noCamera: boolean) =>
    draft.saveShotList({
      shotList: scenePlans.map(({ noCamera: _, ...plan }) =>
        plan.id === planId && noCamera ? { ...plan, noCamera } : plan.id === planId || !_ ? plan : { ...plan, noCamera: _ },
      ),
    });
  /** Shoots from the plan alone. Setting up a camera later undoes it. */
  const handleNoCamera = async () => {
    if (!selectedPlan) return;
    if (!selectedPlan.action.trim()) return handleInitializePrevis();
    if (!(await onFlushSave()) || !(await setNoCamera(true))) return;
    await handleCreateShotDirectly(selectedPlan.id);
    onTargetChange({ sceneIndex, planId, step: "shots" });
  };

  const handleCreateShotDirectly = async (planId: string) => {
    if (!sceneNode) return;
    if (!(await onFlushSave())) return;
    setCreatingShotPlanId(planId);
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/nodes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stage: "shot",
            parentId: sceneNode.id,
            planId,
          }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.node) {
        throw new Error(result.error || "Could not create Shot for this plan.");
      }
      if (result.project) onUpdateProject(result.project);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not create Shot.",
      );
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
          { method: "POST" },
        );
        current = opened.project;
        videoId = current.activeWorkingCutId;
      }
      if (!videoId) return;
      const saved = await apiJson<{ project: FilmProject }>(
        `/api/projects/${encodeURIComponent(current.id)}/nodes/${encodeURIComponent(take.id)}/use-in-video`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId,
            revision: projectRevision(current.id) || current.revision || 0,
          }),
        },
      );
      onUpdateProject(saved.project);
      toast.success("Take placed in Edit Timeline");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not add take to timeline.",
      );
    }
  };

  const activeCodeTake = activeCodeTakeId
    ? project.nodes[activeCodeTakeId]
    : undefined;
  const title = [`Scene ${sceneIndex + 1}`, activeScene?.scriptScene.slugline]
    .filter(Boolean)
    .join(" · ");

  // A step the shot has not reached is not offered: the step before it ends with the action that opens it.
  const steps = STEPS.filter(
    ({ id }) =>
      id === step ||
      id === "plan" ||
      (id === "previs"
        ? hasCamera
        : selectedShotNode || selectedPlan?.noCamera || selectedShot?.dots.take),
  );
  const busy = creatingShotPlanId !== null && creatingShotPlanId === planId;

  return (
    <section
      aria-label="Shot room"
      data-art-exclusion
      style={{ viewTransitionName: ROOM_MORPH_NAME }}
      className="absolute inset-x-0 bottom-0 top-0 z-10 flex flex-col bg-surface text-text-primary"
    >
      <header className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-2 border-b border-subtle px-2">
        <div className="flex min-w-0 items-center gap-1">
          <button className={quietButton} disabled={changing} onClick={onClose}>
            <ArrowLeft className="size-4" />
            Back to film
          </button>
          <button
            className="flex min-w-0 items-center gap-1 rounded px-2 py-1 text-xs hover:bg-hover"
            aria-expanded={stripOpen}
            onClick={() => (stripOpen ? void closeStrip() : setStripOpen(true))}
          >
            <span className="truncate">{title}</span>
            <ChevronDown className="size-4 shrink-0" />
          </button>
          {step !== "shots" && (
            <BranchPill
              key={step}
              project={project}
              node={(step === "previs" && previsNode) || sceneNode}
              of={`scene ${sceneIndex + 1}`}
              onUpdateProject={onUpdateProject}
              className="max-w-40"
            />
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1">
          {selectedPlan && (
            <ShotTitleMenu
              key={selectedPlan.id}
              plan={selectedPlan}
              plans={scenePlans}
              takes={takesOfPlan(project, sceneNode.id, selectedPlan.id)}
              onDelete={(next) => void deletePlan(selectedPlan.id, next)}
              disabled={changing}
              rename={(label) => draft.patchPlan(selectedPlan.id, { label })}
              select={(id) => void go({ planId: id })}
              commit={commit}
            />
          )}
          {step === "shots" && selectedShotNode && (
            <TakePill
              project={project}
              shot={selectedShotNode}
              of={selectedPlan?.label || "this shot"}
              onUpdateProject={onUpdateProject}
              className="max-w-40"
            />
          )}
        </div>
        <div className="flex items-center justify-end gap-1">
          <UndoButtons history={history} />
          <div
            role="tablist"
            aria-label="Shot steps"
            className="flex rounded-lg bg-white/[0.05] p-0.5"
          >
            {steps.map((item) => {
              const dot = stepDot(item.id, selectedShot, selectedPlan);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-description={
                    dot === "done"
                      ? "Done"
                      : dot === "review"
                        ? "Needs a look"
                        : "Not done"
                  }
                  disabled={changing}
                  aria-selected={step === item.id}
                  onClick={() => void go({ step: item.id })}
                  className={cn(
                    "inline-flex items-center gap-1.5 h-7 rounded-md px-2 text-xs font-medium transition-colors duration-fast focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus",
                    step === item.id
                      ? "bg-card text-text-primary"
                      : "text-text-muted hover:text-text-primary",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 rounded-full border",
                      dot === "done"
                        ? "bg-success border-success"
                        : dot === "review"
                          ? "bg-warning border-warning"
                          : "border-text-muted",
                    )}
                  />
                  {item.label}
                </button>
              );
            })}
          </div>

          <button type="button" onClick={onAskAi} className={quietButton}>
            <Sparkles className="size-3.5" aria-hidden="true" />
            Ask AI
          </button>
        </div>
      </header>

      {stripOpen && (
        <div
          data-room-strip
          className="max-h-[45%] shrink-0 overflow-auto border-b border-subtle p-5"
        >
          {sceneStrip}
        </div>
      )}
      {draft.saveIssue && (
        <p role="alert" className="px-4 py-2 text-sm text-danger">
          Unsaved · {draft.saveIssue.message}{" "}
          {draft.hasConflict ? (
            <>
              <button className="underline" onClick={draft.useSavedVersion}>
                Use the saved version
              </button>{" "}
              <button className="underline" onClick={draft.keepMine}>
                Keep mine
              </button>
            </>
          ) : (
            <button
              className="underline"
              onClick={
                draft.isDirty || !retry ? () => void onFlushSave() : retry
              }
            >
              Retry
            </button>
          )}
        </p>
      )}
      <div
        inert={changing || undoing}
        onPointerDownCapture={(event) => {
          // A canvas doesn't take keyboard focus on pointer down by default.
          if (event.target instanceof HTMLCanvasElement && step === "previs") {
            event.target.tabIndex = -1;
            event.target.focus({ preventScroll: true });
          }
        }}
        data-room-step={step}
        className="min-h-0 flex-1 overflow-hidden"
      >
        {!settled ? (
          <div className="flex h-full items-center justify-center bg-black">
            {selectedShot && (
              <ShotPicture
                project={project}
                shot={selectedShot}
                className="size-full object-contain"
              />
            )}
          </div>
        ) : step === "plan" && selectedPlan ? (
          <RoomPlan
            key={selectedPlan.id}
            project={project}
            scene={sceneNode} sceneIndex={sceneIndex}
            elements={scriptScenes[sceneIndex]?.elements ?? []}
            controller={controller}
            plan={selectedPlan}
            camera={handleInitializePrevis}
            hasCamera={hasCamera}
            noCamera={selectedShot?.rehearsalState === "approved" ? undefined : () => void handleNoCamera()}
            busy={busy || creatingPrevis}
            flush={onFlushSave}
            buildError={buildError}
          />
        ) : step === "previs" && previsNode && planId ? (
          <RoomPrevis
            key={previsNode.id}
            node={previsNode}
            project={project}
            onUpdateProject={onUpdateProject}
            planId={planId}
            onPlanChange={(id) => {
              if (id !== planId) void go({ planId: id });
            }}
            initialTab={previsTab.tab}
            tabRequestId={previsTab.seq}
            onGoToShoot={() => void go({ step: "shots" })}
            onNoCamera={() => void handleNoCamera()}
          />
        ) : step === "shots" && selectedShotNode && selectedPlan ? (
          <RoomShoot
            key={selectedShotNode.id}
            plan={selectedPlan}
            node={selectedShotNode}
            project={project}
            onUpdateProject={onUpdateProject}
            onMediaDrop={onMediaDrop}
            onOpenPrevis={() => void go({ step: "previs" })}
            onOpenCodeTake={setActiveCodeTakeId}
            onPlaceTake={handlePlaceTake}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
            {selectedShot && (
              <ShotPicture
                project={project}
                shot={selectedShot}
                className="max-h-[45%] rounded-lg object-contain"
              />
            )}
            {!selectedPlan ? (
              <>
                <p className="text-sm text-text-secondary">
                  This scene has no shots yet
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onPlanScene ? onPlanScene(sceneIndex) : onClose()
                  }
                  className={primaryButton}
                >
                  Plan the shots
                </button>
              </>
            ) : (
              <>
                <p className="max-w-md text-sm leading-relaxed text-text-secondary">
                  {buildError ||
                    (selectedPlan.noCamera
                      ? "This shot needs no camera. Its frame comes straight from the plan."
                      : "Set up this shot’s camera first. That decides its framing for the takes.")}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {selectedPlan.noCamera && step === "shots" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCreateShotDirectly(selectedPlan.id)}
                      className={primaryButton}
                    >
                      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                      {busy ? "Opening the shot…" : "Make its frame"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={creatingPrevis}
                    onClick={() => void handleInitializePrevis()}
                    className={selectedPlan.noCamera ? quietButton : primaryButton}
                  >
                    {creatingPrevis ? <Loader2 className="size-3.5 animate-spin" /> : <Box className="size-3.5" />}
                    {creatingPrevis ? "Building the set…" : "Set up the camera"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Inline Code Take Editor Overlay (MotionWorkspace) */}
      {activeCodeTake && activeCodeTake.type === "source.motion" && (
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
                if (project.nodes[id]?.type === "source.motion")
                  setActiveCodeTakeId(id);
              }}
              returnToEditor={() => setActiveCodeTakeId(null)}
            >
              <div className="flex h-full items-center justify-center bg-surface p-6 text-center text-xs text-text-muted">
                Edit parameters, preview frames, and render output in the panel
                on the right.
              </div>
            </MotionWorkspace>
          </div>
        </div>
      )}
    </section>
  );
};
