import { needsNoCamera } from "../../../../server/src/domain/shotSpec";
import React, { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
import { usePhone } from "../ui/usePhone";
import { IconButton } from "../ui/button";
import { DropdownMenuItem } from "../ui/dropdown-menu";
import { BranchPill } from "../variants/BranchPill";
import type { ProjectJob } from "../activity/projectJobs";
import type { RoomTarget } from "./FilmStage";
import type { PipelineFlowModel } from "./pipelineFlowModel";
import { ROOM_MORPH_NAME } from "./roomMorph";
import { useHudDraft } from "../canvas/graph/HudDraftContext";
import { mergePlans } from "../canvas/hud/shotList/mergePlans";
import { useShotListController } from "../canvas/hud/shotList/useShotListController";
import { closedTab, coveredLines, filmStops, roomTab, shotAngles, TAB_NAME, tabState, takesOfPlan, type RoomTab } from "./shotRoomModel";
import { FilmMap } from "./FilmMap";
import { sceneColor } from "./filmMapModel";
import { stageTones } from "./StageBars";
import { nextShotInLine, shotStages, STAGE_NAME, type NextShot, type StageState } from "./shotStages";
import { shotStatus } from "./shotStatus";
import { Filmstrip } from "./room/Filmstrip";
import { PlanStep } from "./room/plan/PlanStep";
import { waitsForYou } from "./shotFilter";
import { NextWaiting } from "./room/layout/NextWaiting";
import { CameraStep } from "./room/camera/CameraStep";
import { FrameAndTake } from "./room/FrameAndTake";
import { SceneShots } from "./room/SceneShots";
import { ShotTitleMenu } from "./room/ShotTitleMenu";
import { useKeyboard } from "./room/useKeyboard";
import { ShotPicture } from "./ShotFrame";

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
  /** An undo is on its way: nothing here may change until it has arrived. */
  undoing: boolean;
  /** Undoes the last saved change; missing when there is none. */
  onUndo?: () => void;
  jobs?: readonly ProjectJob[];
  onAskAi: () => void;
  onFind: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onFlushSave: () => Promise<boolean>;
  onMediaDrop?: (nodeId: string, file: File) => void;
}

const TABS: RoomTab[] = ["plan", "camera", "frame", "take"];
/** Where the work of a tab is done. */
const PLACE: Record<RoomTab, Pick<RoomTarget, "step" | "view" | "opened">> = {
  plan: { step: "plan" },
  camera: { step: "previs", opened: "asked" },
  frame: { step: "shots", view: "frame" },
  take: { step: "shots", view: "take" },
};

const quietButton =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-text-muted transition-colors duration-fast hover:bg-white/[0.06] hover:text-text-primary disabled:pointer-events-none disabled:opacity-35 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus";
const primaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-md bg-text-primary px-3 text-xs font-medium text-app transition-opacity duration-fast hover:opacity-90 disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus";

const STATE_WORDS: Record<StageState, string> = { done: "Done", review: "Needs a look", next: "Next to do", later: "Not done" };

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
          All shots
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
  undoing,
  onUndo,
  jobs,
  onAskAi,
  onFind,
  onUpdateProject,
  onFlushSave,
  onMediaDrop,
}) => {
  const phone = usePhone();
  const roomRef = useRef<HTMLElement>(null);
  const typing = useKeyboard(roomRef, phone);
  const { sceneIndex, step, view } = target;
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
    onFocusNode: (_id, _tab, id) => {
      if (id && latest.current.planId === id)
        void latest.current.go({ step: "previs", planId: id });
      else if (!id) void handleFocusNode(_id);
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

  const [activeCodeTakeId, setActiveCodeTakeId] = useState<string | null>(null);
  const creatingPrevis = controller.spawningPlanId === planId;
  const [creatingShotPlanId, setCreatingShotPlanId] = useState<string | null>(
    null,
  );

  const go = useCallback(
    async (patch: Partial<RoomTarget>) => {
      if (!(await onFlushSave())) return;
      onTargetChange({
        sceneIndex,
        planId,
        step,
        // Another step opens on its own view.
        ...(patch.step ? {} : { view }),
        ...patch,
      });
    },
    [onFlushSave, onTargetChange, sceneIndex, planId, step, view],
  );
  // Closing unmounts the strip's fields, so their edits are saved first.
  const closeStrip = useCallback(async () => {
    if (await onFlushSave()) setStripOpen(false);
  }, [onFlushSave]);
  const leadId = planId ? (shotAngles(scenePlans, planId)[0]?.id ?? planId) : null;
  /** Goes to a shot of the film and stays on the same tab, unless the shot is not that far. */
  const openShot = useCallback(
    (toScene: number, toPlan: string) => {
      const shot = flowModel.scenes[toScene]?.shots.find((item) => item.plan?.id === toPlan);
      const tab = roomTab(step, view, shot);
      const stay = !shot || !closedTab(tab, shot);
      void go({ sceneIndex: toScene, planId: toPlan, ...(stay ? {} : { step: shotStatus(shot).step }) });
    },
    [flowModel.scenes, go, step, view],
  );
  const [before, after] = useMemo(() => {
    const stops = filmStops(flowModel.scenes);
    const at = stops.findIndex((stop) => stop.sceneIndex === sceneIndex && stop.planId === leadId);
    return at >= 0
      ? [stops[at - 1], stops[at + 1]]
      : [stops.filter((stop) => stop.sceneIndex < sceneIndex).at(-1), stops.find((stop) => stop.sceneIndex > sceneIndex)];
  }, [flowModel.scenes, sceneIndex, leadId]);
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
    if (saved) onTargetChange({ sceneIndex, step, view, planId: next });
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
      onTargetChange({ sceneIndex, step, view, planId: next });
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
      const pad = document.querySelector("[data-room-overlay]");
      if (event.key === "Escape") {
        if (activeCodeTakeId) setActiveCodeTakeId(null);
        else if (pad)
          document.querySelector<HTMLButtonElement>("[data-room-cancel]")?.click();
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
          'input,textarea,select,[contenteditable],canvas,[role="slider"],[role="tablist"],[role="tab"],[role="combobox"],[role="textbox"],[aria-label="Previs viewport"],[data-room-strip],[data-room-overlay]',
        )
      )
        return;
      const stop = event.key === "ArrowLeft" ? before : event.key === "ArrowRight" ? after : undefined;
      if (!stop) return;
      event.preventDefault();
      openShot(stop.sceneIndex, stop.planId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeCodeTakeId,
    changing,
    after,
    before,
    closeStrip,
    onClose,
    openShot,
    stripOpen,
  ]);

  /** The step panels ask to open other nodes; in here that means another step or shot. */
  const handleFocusNode = async (
    nodeId: string,
    requestedPlanId?: string,
  ) => {
    const node = project.nodes[nodeId];
    if (node?.stage === "previs") {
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

  const skipsCamera = selectedPlan && needsNoCamera(selectedPlan);
  const hasCamera = Boolean(
    previsNode && selectedShot && selectedShot.rehearsalState !== "none" && !skipsCamera,
  );
  const handleInitializePrevis = async () => {
    if (!selectedPlan) return;
    if (!selectedPlan.action.trim() && !hasCamera) {
      if (step !== "plan") await go({ step: "plan" });
      setFailure({ id: selectedPlan.id, error: NEEDS_ACTION });
      requestAnimationFrame(() =>
        document.getElementById("room-plan-action")?.focus(),
      );
      return;
    }
    setFailure(undefined);
    await go(PLACE.camera);
  };

  /** Shoots from the plan alone. Setting up a camera later undoes it. */
  const handleNoCamera = async () => {
    if (!selectedPlan) return;
    if (!selectedPlan.action.trim()) return handleInitializePrevis();
    if (!(await onFlushSave())) return;
    const saved = await draft.saveShotList({
      shotList: scenePlans.map(plan => plan.id === planId ? { ...plan, noCamera: true } : plan),
    });
    if (!saved) return;
    await handleCreateShotDirectly(selectedPlan.id);
    onTargetChange({ sceneIndex, planId, step: "shots" });
  };

  /** Takes "no camera needed" back, and sets one up. */
  const handleNeedsCamera = async () => {
    const saved = await draft.saveShotList({
      shotList: scenePlans.map((plan) => plan.id === planId ? { ...plan, noCamera: false } : plan),
    });
    if (saved) await go(PLACE.camera);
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
  const tab = roomTab(step, view, selectedShot);
  const number = (activeScene?.shots.findIndex((shot) => shot.plan?.id === leadId) ?? -1) + 1;
  const inLine = nextShotInLine(flowModel.scenes, sceneIndex, leadId);
  const goTo = ({ shot, stage, sceneIndex: scene, planId }: NextShot) => {
    const place = closedTab(stage, shot) ? { step: shotStatus(shot).step } : PLACE[stage];
    // Going on to the next shot is passing by: nothing is set up until somebody asks for it there.
    void go({ sceneIndex: scene, planId, ...place, opened: undefined });
  };
  const next = inLine
    ? {
        to: inLine.sceneIndex === sceneIndex ? `to shot ${inLine.number}` : `to scene ${inLine.sceneIndex + 1}, shot ${inLine.number}`,
        why: `Next in line: ${inLine.shot.plan?.label || `shot ${inLine.number}`} ${inLine.review ? "needs a look" : `needs a ${STAGE_NAME[inLine.stage].toLowerCase()}`}`,
        go: () => goTo(inLine),
      }
    : { to: "back to all shots", why: "Every shot has its take.", go: onClose };

  // Only a shot with something to decide waits for somebody. Without one, the next thing to make is named, and not called waiting.
  const waiting = nextShotInLine(flowModel.scenes, sceneIndex, leadId, waitsForYou);
  const upNext = waiting ?? inLine;
  const nextShot = upNext && {
    heading: `${waiting ? "Next waiting" : "Next to do"}${upNext.sceneIndex === sceneIndex ? "" : `, scene ${upNext.sceneIndex + 1}`}`,
    shot: upNext.shot, number: upNext.number, go: () => goTo(upNext),
  };
  // On a phone it is behind the shot's name.
  const nextWaiting = !phone && nextShot && <NextWaiting heading={nextShot.heading} number={nextShot.number} label={nextShot.shot.plan?.label}
              picture={<ShotPicture project={project} shot={nextShot.shot} className="size-full object-cover" />} onSkip={nextShot.go} />;

  const stages = selectedShot && shotStages(selectedShot);
  const tones = selectedShot && stageTones(selectedShot);
  const titleMenu = selectedPlan && (
    <ShotTitleMenu
      key={selectedPlan.id}
      number={number || undefined}
      plan={selectedPlan}
      plans={scenePlans}
      takes={takesOfPlan(project, sceneNode.id, selectedPlan.id)}
      onDelete={(next) => void deletePlan(selectedPlan.id, next)}
      disabled={changing}
      rename={(label) => draft.patchPlan(selectedPlan.id, { label })}
      select={(id) => void go({ planId: id })}
      commit={commit}
      title={phone && activeScene && (
        <SceneShots project={project} scene={activeScene} number={number} label={selectedPlan.label || "Untitled shot"} planId={leadId} disabled={changing}
          next={nextShot}
          onOpen={(id) => openShot(sceneIndex, id)} />
      )}
    >
      {phone && <>
        <DropdownMenuItem onSelect={onFind}>Find</DropdownMenuItem>
        <DropdownMenuItem onSelect={onAskAi}>Ask AI</DropdownMenuItem>
      </>}
    </ShotTitleMenu>
  );

  const [ratioWidth, ratioHeight] = (selectedPlan?.aspectRatio ?? project.aspectRatio).split(":").map(Number);
  const shotRatio = ratioWidth / ratioHeight || 16 / 9;

  const busy = creatingShotPlanId !== null && creatingShotPlanId === planId;

  return (
    <section
      ref={roomRef}
      aria-label="Shot room"
      data-art-exclusion
      data-typing={typing || undefined}
      style={{ viewTransitionName: ROOM_MORPH_NAME, "--shot-ratio": shotRatio } as CSSProperties}
      className="group/room absolute inset-x-0 bottom-0 top-0 isolate z-10 flex flex-col bg-app text-text-primary data-[typing]:fixed data-[typing]:bottom-auto data-[typing]:top-[var(--view-top)] data-[typing]:h-[var(--view-height)]"
    >
      {!phone && (
        <div className="shrink-0 px-7 pt-3">
          <FilmMap project={project} flow={flowModel} current={sceneIndex} planId={leadId} away={changing}
            onScene={(index) => {
              const first = flowModel.scenes[index]?.shots.find((shot) => shot.plan)?.plan;
              if (first) openShot(index, first.id);
            }}
            onShot={openShot} />
        </div>
      )}
      {!phone && activeScene && (
        <div aria-hidden="true" className="absolute -right-[200px] left-0 top-[72px] -z-10 h-[300px]"
          style={{ background: `linear-gradient(180deg, ${sceneColor(activeScene)}8c 0, ${sceneColor(activeScene)}33 132px, ${sceneColor(activeScene)}00 300px)` }} />
      )}
      {phone ? (
        <header className="shrink-0 px-1 pb-1.5 group-has-[[data-compare]]/room:hidden group-data-[typing]/room:hidden"
          style={activeScene && { background: `linear-gradient(180deg, ${sceneColor(activeScene)}66, ${sceneColor(activeScene)}1f)` }}>
          <div className="grid h-14 grid-cols-[44px_minmax(0,1fr)_44px] items-center">
            <IconButton variant="quiet" label="All shots" className="size-11" disabled={changing} onClick={onClose}><ArrowLeft className="size-4" /></IconButton>
            {titleMenu ?? <span className="col-span-2" />}
          </div>
          <div role="tablist" aria-label="Shot steps" className="grid grid-cols-4 gap-1 px-1.5">
            {TABS.map((item) => {
              const closed = item === tab ? undefined : closedTab(item, selectedShot, selectedPlan);
              const state = item === "plan" ? (tabState(item, selectedShot, selectedPlan) === "done" ? "done" : "next") : stages?.[item] ?? "later";
              return (
                <button key={item} type="button" role="tab" title={closed} disabled={changing} aria-disabled={closed ? true : undefined} aria-selected={tab === item}
                  aria-description={closed ?? STATE_WORDS[state]} onClick={() => { if (!closed) void go(PLACE[item]); }}
                  className={cn("flex h-11 items-center justify-center gap-1.5 rounded-md text-sm font-semibold focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus", tab === item ? "bg-text-primary/20 text-text-primary" : state === "done" || state === "review" ? "text-text-primary" : "text-text-muted", closed && "opacity-50")}>
                  {state === "done" ? <Check aria-hidden className="size-3.5" /> : item !== "plan" && tones?.[item] === "waiting" ? <span aria-hidden className="size-[7px] rounded-full bg-warning" /> : null}
                  {TAB_NAME[item]}
                </button>
              );
            })}
          </div>
        </header>
      ) : (
        <header className="mt-2 flex shrink-0 flex-wrap items-center gap-x-2 px-5 lg:grid lg:h-[52px] lg:grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)]">
          <div className="flex h-12 min-w-0 items-center gap-1 max-lg:flex-1">
            <button className={cn(quietButton, "shrink-0")} disabled={changing} onClick={onClose}>
              <ArrowLeft className="size-4" />
              All shots
            </button>
            <button
              className="flex min-w-0 items-center gap-1.5 rounded px-2 py-1 font-screenplay text-sm font-bold uppercase hover:bg-hover"
              aria-label={title}
              aria-expanded={stripOpen}
              onClick={() => (stripOpen ? void closeStrip() : setStripOpen(true))}
            >
              <span className="truncate">{sceneIndex + 1} <span className="max-sm:hidden">{activeScene?.scriptScene.slugline}</span></span>
              <ChevronDown className="size-4 shrink-0" />
            </button>
            {step !== "shots" && (
              <BranchPill
                key={step}
                project={project}
                node={(step === "previs" && previsNode) || sceneNode}
                of={`scene ${sceneIndex + 1}`}
                onUpdateProject={onUpdateProject}
                className="max-w-40 max-sm:hidden"
              />
            )}
          </div>
          <div className="flex h-12 min-w-0 items-center gap-1">
            <IconButton size="icon-sm" variant="quiet" label="Previous shot" disabled={!before || changing} onClick={() => before && openShot(before.sceneIndex, before.planId)}><ChevronLeft /></IconButton>
            {titleMenu}
            <IconButton size="icon-sm" variant="quiet" label="Next shot" disabled={!after || changing} onClick={() => after && openShot(after.sceneIndex, after.planId)}><ChevronRight /></IconButton>
          </div>
          <div className="flex h-11 items-center justify-end gap-1 max-lg:w-full max-lg:justify-between">
            <div role="tablist" aria-label="Shot steps" className="flex gap-1">
              {TABS.map((item) => {
                const state = tabState(item, selectedShot, selectedPlan);
                const closed = item === tab ? undefined : closedTab(item, selectedShot, selectedPlan);
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-description={closed ?? (state === "done" ? "Done" : state === "review" ? "Needs a look" : "Not done")}
                    title={closed}
                    disabled={changing}
                    aria-disabled={closed ? true : undefined}
                    aria-selected={tab === item}
                    onClick={() => { if (!closed) void go(PLACE[item]); }}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors duration-fast focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus",
                      tab === item ? "bg-text-primary/15 text-text-primary" : closed ? "cursor-default text-text-muted opacity-50" : state === "review" ? "text-text-primary hover:bg-hover" : "text-text-muted hover:text-text-primary",
                    )}
                  >
                    {state === "done" ? <Check aria-hidden className="size-3.5" /> : item !== "plan" && tones?.[item] === "waiting" ? <span aria-hidden className="size-[7px] rounded-full bg-warning" /> : null}
                    {TAB_NAME[item]}
                  </button>
                );
              })}
            </div>
            <IconButton size="icon-sm" variant="quiet" label="Ask AI" onClick={onAskAi}><Sparkles /></IconButton>
          </div>
        </header>
      )}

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
        data-room-tab={tab}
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
          <PlanStep
            key={selectedPlan.id}
            project={project}
            scene={sceneNode} sceneIndex={sceneIndex}
            previs={previsNode}
            elements={scriptScenes[sceneIndex]?.elements ?? []}
            controller={controller}
            plan={selectedPlan}
            jobs={jobs}
            hasCamera={hasCamera}
            busy={busy || creatingPrevis}
            flush={onFlushSave}
            buildError={buildError}
            next={nextWaiting}
            onCamera={() => void handleInitializePrevis()}
            onFrame={() => void go(PLACE.frame)}
            onUndo={onUndo}
            onUpdateProject={onUpdateProject}
          />
        ) : step === "previs" && planId && selectedShot ? (
          <CameraStep
            key={sceneNode.id}
            project={project}
            scene={sceneNode}
            previs={previsNode}
            shot={selectedShot}
            planId={planId}
            jobs={jobs}
            asked={target.opened ? target : undefined}
            picture={<ShotPicture project={project} shot={selectedShot} className="size-full object-contain" />}
            next={nextWaiting}
            onUpdateProject={onUpdateProject}
            onFlushSave={onFlushSave}
            onUndo={onUndo}
            onGoToFrame={() => void go(PLACE.frame)}
            onNoCamera={selectedShot.rehearsalState === "approved" ? undefined : () => void handleNoCamera()}
            onNeedsCamera={handleNeedsCamera}
            onChangeShot={() => void go(PLACE.plan)}
          />
        ) : step === "shots" && selectedShotNode && selectedPlan ? (
          <FrameAndTake
            key={selectedShotNode.id}
            plan={selectedPlan}
            node={selectedShotNode}
            project={project}
            onUpdateProject={onUpdateProject}
            onMediaDrop={onMediaDrop}
            view={tab === "frame" ? "frame" : "take"}
            onView={(view) => onTargetChange({ sceneIndex, planId, step, view })}
            next={next}
            nextWaiting={nextWaiting}
            jobs={jobs}
            lines={coveredLines(scriptScenes[sceneIndex]?.elements ?? [], selectedPlan.beatIds)}
            onOpenCamera={() => void go(PLACE.camera)}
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
                    (skipsCamera
                      ? "This shot needs no camera. Its frame comes straight from the plan."
                      : "Set up this shot’s camera first. That decides its framing for the takes.")}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {skipsCamera && step === "shots" && (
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
                    className={skipsCamera ? quietButton : primaryButton}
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
      {settled && !phone && <Filmstrip project={project} flow={flowModel} sceneIndex={sceneIndex} planId={leadId} onOpen={openShot} />}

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
