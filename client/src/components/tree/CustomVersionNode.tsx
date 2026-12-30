import { approvedCameraOf, shotCameraOf } from '../../../../server/src/domain/shotCameras';
import { MarkdownText } from '../ui/markdown-text';
import { plainProse } from '../../utils/markdown';
import { shotBuiltPlace } from '../../../../server/src/domain/placeStaging';
import { shotLight, shotLayout } from '../../../../server/src/domain/shotSet';
import { currentGenerationRehearsal } from '../../../../server/src/services/rehearsalContext';
import { lookPreset } from '../../../../server/src/domain/lookPresets';
import { BLACK_AND_WHITE } from '../../../../server/src/domain/treatment';
import type { ShotCamera } from '../../../../server/src/services/projectService';
import { effectiveOptics } from '../../../../server/src/domain/previs/camera';
import { previsRenderConfigFor } from '../../utils/three/previsRenderConfigFor';
import { DEFAULT_PREVIS_DETAIL } from '../../../../server/src/domain/previsDetail';
import { activeTake } from '../../../../server/src/domain/activeChoices';
import { inCut, type ShotPlan } from '../../../../server/src/domain/storyboard';
import { seedPrevisShot, rehearsalPanelAspectRatio, type RehearsalMove } from '../../../../server/src/domain/rehearsalIntent';
import type { FilmProject } from '../../types.js';
import { rehearsalCameraDefaults, rehearsalDuration } from '../../../../server/src/domain/shotRehearsal';
import { usableShotTakes, type NodeStatus } from '../canvas/graph/nodeStatus.js';
import React, { useState, useMemo } from "react";
import { NodeResizeControl, ResizeControlVariant } from "@xyflow/react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Edit2,
  Film,
  Layers,
  Pause,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { cn } from "../ui/cn.js";
import { resolveMediaPreviewSrc } from "../../utils/storyboardPreview";
import { VersionNode } from "../../types.js";
import {
  GraphNodeActions,
  type GraphVersion,
} from "../canvas/graph/GraphNodeActions.js";
import { GraphNodeCard } from "../canvas/graph/GraphNodeCard.js";
import {
  GraphNodeWorkflow,
} from "../canvas/graph/GraphNodeControls.js";
import {
  GraphNodePorts,
  type GraphPort,
} from "../canvas/graph/GraphNodePorts.js";
import { graphChildren } from "../canvas/graph/graphCreation.js";
import { PrevisViewport3D } from "../canvas/graph/PrevisViewport3D.js";
import { AssetPills } from "../assets/AssetPills.js";
import {
  SceneNodePreview,
  ScriptNodePreview,
  ScrollableNodeText,
  StoryCardPreview,
} from "../canvas/graph/StagePreviews.js";

interface CustomVersionNodeProps {
  data: {
    node: VersionNode;
    ports?: GraphPort[];
    variantStatus?: string;
    hasVariants?: boolean;
    onChangeWorkflow?: (id: string) => Promise<void>;
    projectId: string;
    projectAspectRatio?: string;
    effectiveAspectRatio?: string;
    isActiveCut: boolean;
    isSelected: boolean;
    isHudOpen?: boolean;
    isDimmed?: boolean;
    onSelect: (nodeId: string) => void;
    onToggleHud?: (nodeId: string) => void;
    /** Shot only: usable takes, indexed once per project by the canvas. */
    shotTakes?: VersionNode[];
    onOpenVoice?: (nodeId: string, beatId?: string) => void;
    onBranch: (nodeId: string) => void;
    onDelete?: (nodeId: string) => void;
    onRename?: (nodeId: string, newTitle: string) => void;
    onColorTag?: (nodeId: string, color: VersionNode["colorTag"]) => void;
    onMediaDrop: (nodeId: string, file: File) => void;
    onResyncStale?: (nodeId: string) => void;
    onResize?: (nodeId: string, width: number) => void;
    onAutoAddNextStage?: (nodeId: string, nextStage: string, planId?: string) => void;
    sceneCode?: string;
    sceneDurationSec?: number;
    sceneIndexLabel?: string;
    sceneSlugline?: string;
    sceneObjective?: string;
    fps?: number;
    status?: NodeStatus;
    onOpenInPanel?: (nodeId: string, tab?: string, planId?: string) => void;
    onUseTake?: () => void;
    onChooseTake?: () => void;
    onReuseTake?: () => void;
    onPreview?: () => void;
    shotRows?: readonly {
      id: string;
      placementId?: string;
      placed?: boolean;
      title: string;
      duration: number;
      covered: boolean;
      outdated: boolean;
    }[];
    onFocusShot?: (id: string) => void;
    versions?: readonly GraphVersion[];
    onSelectVersion?: (versionId: string) => void;
    project?: FilmProject;
    isAssetHighlighted?: boolean;
    onOpenAsset?: (assetId: string) => void;
    onBindDroppedAsset?: (nodeId: string, payload: { assetId?: string; assetIds?: string[] }) => void;
  };
}

const CustomVersionNodeComponent: React.FC<CustomVersionNodeProps> = ({
  data,
}) => {
  const {
    node,
    isActiveCut,
    isSelected,
    isHudOpen,
    isDimmed,
    onSelect,
    onToggleHud,
    onBranch,
    onDelete,
    onRename,
    onColorTag,
    onMediaDrop,
    onResyncStale,
    onResize,
    onAutoAddNextStage,
    sceneCode,
    versions,
    onSelectVersion,
    onUseTake,
    onChooseTake,
    onReuseTake,
  } = data;

  const [scriptSceneOffset, setScriptSceneOffset] = useState(0);

  const [paused, setPaused] = useState(false);
  const [activePlan, setActivePlan] = useState<string>();
  const cut = data.project?.nodes[node.parentId ?? ""]?.shotList?.filter(inCut);
  const [isPrevisPlaying, setIsPrevisPlaying] = useState(false);

  const [isDragOver, setIsDragOver] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title);

  const nextStages = graphChildren[node.stage];

  const handleCommitRename = () => {
    if (titleDraft.trim() && titleDraft !== node.title && onRename) {
      onRename(node.id, titleDraft.trim());
    }
    setIsEditingTitle(false);
  };

  const handleCancelRename = () => {
    setTitleDraft(node.title);
    setIsEditingTitle(false);
  };

  // Node Stage Specific Preview Body
  const stagePreview = useMemo(() => {
    if (node.stage === "treatment" || node.type === "treatment") {
      const t = node.treatment ?? {};
      const presetLabel = t.lookPresetId ? (lookPreset(t.lookPresetId)?.name ?? t.lookPresetId) : undefined;
      const referenceImages = (node.images ?? []).slice(0, 3);
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-text-secondary">
            {Array.isArray(t.palette) && t.palette.map((colour, idx) => (
              <span
                key={idx}
                className="size-3.5 shrink-0 rounded border border-subtle"
                style={{ backgroundColor: colour }}
                title={colour}
              />
            ))}
            {t.palette === BLACK_AND_WHITE && (
              <span className="shrink-0 rounded border border-subtle px-1 text-[10px] font-mono">B&amp;W</span>
            )}
            <span className="truncate">{presetLabel || t.lookWords?.trim() || "No look set"}</span>
          </div>
          {referenceImages.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {referenceImages.map((image) => (
                <img
                  key={image.id}
                  src={resolveMediaPreviewSrc(data.projectId, image.path)}
                  alt={image.name ?? "Reference image"}
                  className="aspect-video w-full rounded border border-subtle bg-card object-cover"
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    // 4. Script Screenplay Card
    if (node.stage === "script") {
      const scenes = node.artifacts?.scenes ?? [];
      if (scenes.length > 0) {
        return <ScriptNodePreview scenes={scenes} offset={scriptSceneOffset} />;
      }
      const fallback = node.prompt || node.artifacts?.textContent || "";
      if (fallback) {
        return <ScrollableNodeText text={fallback} placeholder="" />;
      }
      return (
        <div className="min-h-[168px] flex flex-col items-center justify-center rounded-lg border border-dashed border-white/10 bg-black/30 px-3 py-4 text-center space-y-1">
          <p className="text-[11px] font-medium text-zinc-300">No screenplay yet</p>
          <p className="text-[10px] text-zinc-500">Draft from Story or write scenes</p>
        </div>
      );
    }


    // Shot production status and take preview
    if (node.stage === "shot") {
      const project = data.project;
      const takes = data.shotTakes ?? (project ? usableShotTakes(project, node.id) : []);
      const preview = (project && takes.find(take => take.id === activeTake(project, node.id)?.id)) ?? takes.at(-1);
      const previewSrc = resolveMediaPreviewSrc(data.projectId, preview?.artifacts.mediaUrl);
      const start = node.keyframes?.takes?.find(take => take.id === node.keyframes?.approval?.startFrameId);
      const working=node.keyframes?.takes?.find(t=>t.id===node.keyframes?.selection?.startFrameId) ?? node.keyframes?.takes?.filter(t=>t.which!=='end').at(-1);
      const reference = resolveMediaPreviewSrc(data.projectId, start?.mediaUrl ?? working?.mediaUrl ?? node.sourceRehearsal?.frames?.startUrl ?? node.sourceRehearsal?.referenceUrl);
      const label=start?'Approved start frame':working?'Review start frame':node.sourceRehearsal?.frames?.startUrl?'3D rehearsal':'Sketch reference';
      const inCutNow=preview && project?.timelines?.[project.activeWorkingCutId??'']?.sequence.some(clip=>clip.sourceId===preview.id);
      return (
        <div className="space-y-2.5">
          {previewSrc ? (
            <video className="nodrag nopan aspect-video w-full rounded-md bg-black object-contain" src={previewSrc}
              preload="metadata" muted playsInline controls aria-label={preview?.title || "Video take"} />
          ) : reference && (
            <figure className="overflow-hidden rounded-md border border-white/10 bg-black">
              <img src={reference} alt={label} className="aspect-video w-full object-contain" />

            </figure>
          )}
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>{previewSrc ? inCutNow ? "In cut" : preview?.title : reference ? label : "Create start frame"}</span>
            <span className="font-mono">{node.plannedDurationSec != null && `${node.plannedDurationSec}s · `}{takes.length} {takes.length === 1 ? "take" : "takes"}</span>
          </div>
          {node.prompt?.trim() && <p className="line-clamp-2 break-words text-xs leading-relaxed text-zinc-200">{node.prompt}</p>}
        </div>
      );
    }

    // 7. Stage 7 Previs 3D Staging Viewport
    if (node.stage === "previs") {
      const board = data.project?.nodes[node.parentId ?? ""];
      const plans = (board?.shotList ?? []).filter(inCut);
      const panel = plans.find(plan => plan.id === activePlan) ?? plans[0];
      const next = plans[plans.indexOf(panel) + 1];
      const camera = (plan: ShotPlan) => data.project && shotCameraOf(data.project, node, plan.id);
      const record: Pick<ShotCamera, 'camera' | 'plannedDurationSec' | 'lightRig'> | undefined = panel ? camera(panel) ?? seedPrevisShot(panel, board?.artifacts.metadata?.aspectRatio, data.project?.aspectRatio) : undefined;
      const approved = new Set(plans.filter(plan=>data.project && currentGenerationRehearsal(data.project,node,plan.id)).map(plan=>plan.id));
      const approvedCount = approved.size;
      const overrides = record?.camera || {};
      const moveType = (overrides.cameraMovement || "static") as RehearsalMove;
      const ratio = rehearsalPanelAspectRatio(panel, overrides.aspectRatio ?? board?.artifacts.metadata?.aspectRatio, data.projectAspectRatio);
      const reference = resolveMediaPreviewSrc(data.projectId, panel && data.project ? currentGenerationRehearsal(data.project,node,panel.id)?.frames?.startUrl : undefined);
      const duration = (panel && rehearsalDuration(panel, record)) || 3.5;
      const cameraDefaults = rehearsalCameraDefaults(panel || undefined, overrides);
      const lens = overrides.lensFocalLength || cameraDefaults.lens || "35mm Prime";
      const aperture = overrides.aperture || cameraDefaults.aperture || "f/2.8";

      const stagedPlace = data.project ? shotBuiltPlace(data.project, node, panel) : undefined;

      return (
        <div className="space-y-2.5">
          <div className="relative grid aspect-video overflow-hidden rounded-md bg-black">
          {panel && (!reference || activePlan || paused || isPrevisPlaying || isSelected) ? <PrevisViewport3D fill showOverlay={false}
            key={panel.id}
            place={stagedPlace && data.project ? { projectId: data.project.id, ...stagedPlace } : undefined}
            placeLight={shotLight(node, panel?.locationId, record)}
            onEnded={() => {
              if (!next) setIsPrevisPlaying(false);
              setActivePlan(next?.id);
            }}
            renderConfig={previsRenderConfigFor(data.project, shotLight(node, panel?.locationId, record))}
            blocking={panel && data.project ? shotLayout(data.project, node, board?.shotList, panel.id) : node.previsBlocking}
            detailLevel={node.previsDetailLevel}
            path={overrides.path}
            cameraOffset={overrides.cameraOffset}
            targetOffset={overrides.targetOffset}
            moveType={moveType}
            shotType={overrides.shotType}
            durationSec={duration}
            viewMode="viewfinder"
            isPlaying={isPrevisPlaying}
            optics={effectiveOptics(data.project?.camera, overrides.cameraBody, ratio, lens)}
            lensLabel={lens}
            apertureLabel={aperture}
            aspectRatio={ratio}
          /> : reference ? (
            <img src={reference} alt="Rehearsal start" className="absolute size-full object-contain" />
          ) : <p className="self-center p-3 text-xs text-text-secondary">Add shot plans in Scene to rehearse this cut.</p>}
          {panel && <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/75 px-2 py-1 font-mono text-xs text-white">{String(plans.indexOf(panel)+1).padStart(2,'0')} / {plans.length}</span>}
          </div>
          <div className="flex justify-between text-xs text-text-secondary">
            <strong>{plans.length} {plans.length === 1 ? "shot" : "shots"}</strong>
            <span>{plans.length ? `${approvedCount}/${plans.length} approved` : node.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL}</span>
          </div>
          <div className="nodrag nopan nowheel relative flex gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            {plans.map((plan, index) => (
              <button key={plan.id} type="button" aria-pressed={panel === plan}
                ref={el => {
                  if (el && panel === plan && el.parentElement) {
                    const list = el.parentElement;
                    const left = el.offsetLeft;
                    if (left < list.scrollLeft) list.scrollLeft = left;
                    else if (left + el.offsetWidth > list.scrollLeft + list.clientWidth) {
                      list.scrollLeft = left + el.offsetWidth - list.clientWidth;
                    }
                  }
                }}
                title={plan.label}
                className="grid w-28 shrink-0 grid-cols-[1fr_auto_auto] items-center gap-1 rounded-md border border-subtle bg-card px-2 py-1.5 text-left text-xs text-text-secondary hover:border-text-muted aria-pressed:border-amber-400/60 aria-pressed:bg-amber-500/10 aria-pressed:text-amber-300"
                onClick={event => { event.stopPropagation(); setPaused(false); setActivePlan(plan.id); }}>
                <span className="font-mono">{String(index + 1).padStart(2, '0')}</span>
                <span className="col-span-3 row-start-2 truncate">{plan.label || "Untitled shot"}</span>
                {approved.has(plan.id) ? <Check aria-label="Approved" className="size-3 text-success" /> : data.project && approvedCameraOf(data.project, node, plan.id) ? <span aria-label="Stale" className="text-warning">!</span> : <span aria-label="Draft" className="text-text-muted">○</span>}
                <span className="col-start-3 row-start-1 tabular-nums">{rehearsalDuration(plan, camera(plan)) ?? 4}s</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    // 7. Scene Staging & Child Shots Preview
    if (node.stage === "scene") {
      return (
        <SceneNodePreview
          slugline={data.sceneSlugline || node.title || "SCENE"}
          sceneIndexLabel={data.sceneIndexLabel}
          objective={data.sceneObjective}
          weather={node.artifacts?.environment?.weather}
          durationSec={node.plannedDurationSec ?? data.sceneDurationSec}
          shots={data.shotRows ?? []}
          onFocusShot={data.onFocusShot}
        />
      );
    }

    // 8. General Text Previews for Ideation / Story / Taste / VFX / Assembly
    if (node.stage === "ideation") {
      const pitch = node.artifacts?.pitch ?? node.prompt;
      const logLine = node.artifacts?.logLine;
      const dramaticQuestion = node.artifacts?.dramaticQuestion;
      const tags = Array.isArray(node.artifacts?.tags) ? node.artifacts.tags : [];
      return (
        <div className="space-y-2">
          <ScrollableNodeText
            text={logLine || pitch}
            placeholder="Enter core idea or pitch..."
          />
          {dramaticQuestion && (
            <p className="text-[11px] leading-snug text-text-muted border-l-2 border-subtle pl-2 line-clamp-2">
              {dramaticQuestion}
            </p>
          )}
          {node.artifacts?.payoff && (
            <p className="text-[11px] leading-snug text-text-muted line-clamp-2">Story payoff: <MarkdownText>{node.artifacts.payoff}</MarkdownText></p>
          )}
          {node.artifacts?.formatNotes && (
            <p className="text-[11px] leading-snug text-text-muted line-clamp-2">Format notes: {node.artifacts.formatNotes}</p>
          )}
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {tags.map((tag) => (
                <span key={tag} className="rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-text-muted">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (node.stage === "story") {
      const structureLabels: Record<string, string> = {
        three_act: "Three-Act",
        slow_burn: "Slow Burn",
        fast_escalation: "Fast Escalation",
        twist_reveal: "Twist Reveal",
        loop: "Loop",
        heros_journey: "Hero's Journey",
        problem_solution: "Problem-Solution",
        viral_hook: "Viral Hook",
        rhythmic_pulse: "Rhythmic Pulse",
      };
      const structureLabel = node.artifacts?.structure
        ? structureLabels[node.artifacts.structure]
        : undefined;
      return (
        <StoryCardPreview
          synopsis={node.artifacts?.synopsis || node.artifacts?.textContent}
          payoff={node.artifacts?.payoff}
          cast={(node.artifacts?.characters ?? []).map(character => character.name.trim()).filter(Boolean)}
          structure={structureLabel}
        />
      );
    }

    return null;
  }, [
    node,
    scriptSceneOffset,
    data.sceneIndexLabel,
    data.sceneObjective,
    data.sceneSlugline,
    data.shotTakes,
    data.project,
    isSelected,
    isHudOpen,
    data.projectId,
    data.projectAspectRatio,
    data.shotRows,
    data.sceneDurationSec,
    data.onFocusShot,
    paused,
    activePlan,
    isPrevisPlaying,
  ]);

  const hasVariants = Boolean(data.hasVariants);
  const isActiveVariant =
    hasVariants && Boolean(data.variantStatus?.includes("Active"));
  const variantLabel =
    node.variantLabel ??
    (data.variantStatus ? data.variantStatus.split(" · ")[0] : "Variant");

  const isModernNode =
    [
      "ideation",
      "story",
      "script",
      "scene",
      "shot",
      "previs",
      "footage",
      "assets",
      "treatment",
    ].includes(node.stage) ||
    [
      "source.motion",
      "treatment",
    ].includes(node.type || "");

  const otherActions = [
    ...(data.onPreview
      ? [
          {
            label: node.stage === "scene" ? "Play Scene Cut" : "Preview",
            icon: Play,
            run: data.onPreview,
          },
        ]
      : []),
    ...(node.stage === "ideation" && onAutoAddNextStage
      ? [
          {
            label: "Story",
            icon: Plus,
            run: () => onAutoAddNextStage(node.id, "story"),
          },
        ]
      : []),
    ...(node.stage === "previs" && cut?.length
      ? [
          {
            label: isPrevisPlaying ? "Pause" : paused ? "Resume" : "Play all",
            icon: isPrevisPlaying ? Pause : Play,
            run: () => {
              if (!paused && !isPrevisPlaying) setActivePlan(cut[0].id);
              setPaused(isPrevisPlaying);
              setIsPrevisPlaying(!isPrevisPlaying);
            },
          },
          {
            label: "Open workspace",
            icon: Maximize2,
            run: () => data.onOpenInPanel?.(node.id,"workspace",activePlan),
          },
        ]
      : []),
    ...(onUseTake
      ? [{ label: "Use in cut", icon: Check, run: onUseTake }]
      : []),
  ];

  const renderCard = (voiceBody?: React.ReactNode, voiceFooter?: React.ReactNode) => (
    <GraphNodeCard
      stage={node.stage}
      type={node.type}
      title={node.title}
      sceneCode={sceneCode}
      sceneLabel={node.stage === "scene" || !node.sceneId ? undefined
        : data.project?.scenes?.find(scene => scene.id === node.sceneId)?.name}
      versionLabel={variantLabel}
      hasVariants={hasVariants}
      isActiveVariant={isActiveVariant}
      onActivateVariant={
        onSelectVersion ? () => onSelectVersion(node.id) : undefined
      }
      versions={versions}
      onSelectVersion={onSelectVersion ?? onSelect}
      colorTag={node.colorTag}
      onColorTag={
        onColorTag ? (color) => onColorTag(node.id, color) : undefined
      }
      width={node.width}
      isActiveCut={isActiveCut}
      isHudOpen={isHudOpen}
      titleExtra={
        node.stage === "script" && (node.artifacts?.scenes?.length ?? 0) > 3 ? (
          <div
            className="nodrag flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={scriptSceneOffset === 0}
              onClick={() => setScriptSceneOffset((o) => Math.max(0, o - 1))}
              className="size-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-card disabled:opacity-30 transition"
              title="Previous scene"
            >
              <ChevronLeft className="size-3" />
            </button>
            <button
              type="button"
              disabled={scriptSceneOffset >= Math.max(0, (node.artifacts?.scenes?.length ?? 0) - 3)}
              onClick={() =>
                setScriptSceneOffset((o) =>
                  Math.min(Math.max(0, (node.artifacts?.scenes?.length ?? 0) - 3), o + 1),
                )
              }
              className="size-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-card disabled:opacity-30 transition"
              title="Next scene"
            >
              <ChevronRight className="size-3" />
            </button>
          </div>
        ) : undefined
      }
      status={data.status}
      summary={
        node.stage === "story" && node.artifacts?.angle ? (
          <p className="truncate" title={plainProse(node.artifacts.angle)}>
            <MarkdownText>{node.artifacts.angle}</MarkdownText>
          </p>
        ) : undefined
      }
      takeCount={node.stage === "shot" ? (data.shotTakes ?? (data.project ? usableShotTakes(data.project, node.id) : [])).length : undefined}
      onResyncStale={onResyncStale ? () => onResyncStale(node.id) : undefined}
      onOpenInPanel={data.onOpenInPanel}
      selected={isSelected}
      isDimmed={isDimmed && !data.isAssetHighlighted}
      isDragOver={isDragOver || Boolean(data.isAssetHighlighted)}
      onSelect={() => onSelect(node.id)}
      onEdit={onToggleHud ? () => onToggleHud(node.id) : undefined}
      onDelete={onDelete ? () => onDelete(node.id) : undefined}
      onBranch={["ideation", "voice", "shot"].includes(node.stage) ? undefined : () => onBranch(node.id)}
      isEditingTitle={isEditingTitle}
      titleDraft={titleDraft}
      onChangeTitleDraft={setTitleDraft}
      onStartRename={() => {
        setTitleDraft(node.title);
        setIsEditingTitle(true);
      }}
      onCommitRename={handleCommitRename}
      onCancelRename={handleCancelRename}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const droppedAssetId = e.dataTransfer.getData("application/x-shotgraph-asset");
        const droppedAssetsJson = e.dataTransfer.getData("application/x-shotgraph-assets");
        let droppedAssetIds: string[] | undefined;
        if (droppedAssetsJson) {
          try {
            const parsed = JSON.parse(droppedAssetsJson);
            if (Array.isArray(parsed)) droppedAssetIds = parsed.filter((x): x is string => typeof x === "string");
          } catch {
            // ignore malformed payload
          }
        }
        if ((droppedAssetId || droppedAssetIds?.length) && data.onBindDroppedAsset) {
          data.onBindDroppedAsset(node.id, {
            ...(droppedAssetId ? { assetId: droppedAssetId } : {}),
            ...(droppedAssetIds?.length ? { assetIds: droppedAssetIds } : {}),
          });
          return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          onMediaDrop(node.id, e.dataTransfer.files[0]);
        }
      }}
      resizeControls={
        isSelected ? (
          <>
            <NodeResizeControl
              position="right"
              variant={ResizeControlVariant.Line}
              minWidth={156}
              maxWidth={560}
              className="!border-r !border-subtle hover:!border-subtle"
              onResizeEnd={(_e, params) => {
                if (onResize) onResize(node.id, params.width);
              }}
            />
            <NodeResizeControl
              position="left"
              variant={ResizeControlVariant.Line}
              minWidth={156}
              maxWidth={560}
              className="!border-l !border-subtle hover:!border-subtle"
              onResizeEnd={(_e, params) => {
                if (onResize) onResize(node.id, params.width);
              }}
            />
          </>
        ) : undefined
      }
      body={
        <>
          {voiceBody ?? stagePreview}
          {data.project &&
            ["story", "script", "scene", "previs"].includes(
              node.stage,
            ) && (
              <AssetPills
                project={data.project}
                nodeId={node.id}
                onOpenAsset={data.onOpenAsset}
              />
            )}
        </>
      }
      footer={
        node.stage === "shot" ? undefined : voiceFooter ||
        data.onChangeWorkflow ||
        (isModernNode && otherActions.length > 0) ? (
          <div className="space-y-1.5">
            {voiceFooter}
            {data.onChangeWorkflow && (
              <GraphNodeWorkflow
                projectId={data.projectId}
                kind="image"
                workflowId={node.comfyWorkflowId}
                onChange={data.onChangeWorkflow}
              />
            )}
            {isModernNode && otherActions.length > 0 && (
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center justify-end gap-1.5 flex-wrap ml-auto">
                    {otherActions.map(({ label, icon: Icon, run }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          run();
                        }}
                        className={cn(
                          "nodrag h-6 inline-flex items-center gap-1 rounded-md border border-subtle bg-card px-2 text-[10px] font-mono text-text-muted transition hover:bg-surface hover:text-text-primary active:scale-95",
                      node.stage === "ideation" &&
                        "hover:border-amber-400/40 hover:text-amber-200",
                      node.stage === "story" &&
                        "hover:border-sky-400/40 hover:text-sky-200",
                      node.stage === "script" &&
                        "hover:border-emerald-400/40 hover:text-emerald-200",
                      node.stage === "scene" &&
                        "hover:border-purple-400/40 hover:text-purple-200",
                    )}
                  >
                    <Icon className="size-3" />
                    <span>{label}</span>
                  </button>
                    ))}
                  </div>
              </div>
            )}
          </div>
        ) : undefined
      }
      ports={
        <GraphNodePorts
          variants={data.hasVariants}
          ports={data.ports}
          childrenTypes={nextStages}
          onAdd={
            onAutoAddNextStage
              ? (stage) => onAutoAddNextStage(node.id, stage)
              : undefined
          }
        />
      }
      actions={
        isModernNode ? undefined : (
          <GraphNodeActions
            versions={versions ?? []}
            onSelectVersion={onSelectVersion ?? onSelect}
            onCreateVariant={
              ["ideation", "shot"].includes(node.stage) ? undefined : () => onBranch(node.id)
            }
            secondary={[
              ...(onRename
                ? [
                    {
                      label: "Rename",
                      icon: Edit2,
                      run: () => {
                        setTitleDraft(node.title);
                        setIsEditingTitle(true);
                      },
                    },
                  ]
                : []),
              ...(onDelete
                ? [
                    {
                      label: "Delete",
                      icon: Trash2,
                      run: () => onDelete(node.id),
                    },
                  ]
                : []),
            ]}
            actions={[
              ...(data.onPreview
                ? [
                    {
                      label: node.stage === "scene" ? "Play scene" : "Preview",
                      icon: Play,
                      run: data.onPreview,
                    },
                  ]
                : []),
              ...(onChooseTake
                ? [{ label: "Choose take", icon: Film, run: onChooseTake }]
                : []),
              ...(onReuseTake
                ? [
                    {
                      label: "Reuse in another shot",
                      icon: Layers,
                      run: onReuseTake,
                    },
                  ]
                : []),
              ...(onUseTake
                ? [{ label: "Use in cut", icon: Check, run: onUseTake }]
                : []),
            ]}
          />
        )
      }
    />
  );
  return renderCard();

};

export const CustomVersionNode = React.memo(
  CustomVersionNodeComponent,
  (prev, next) => {
    return (
      prev.data.node.id === next.data.node.id &&
      prev.data.node.modelEngine === next.data.node.modelEngine &&
      prev.data.node.modelName === next.data.node.modelName &&
      prev.data.node.comfyWorkflowId === next.data.node.comfyWorkflowId &&
      prev.data.ports === next.data.ports &&
      prev.data.node.versionLabel === next.data.node.versionLabel &&
      prev.data.node.title === next.data.node.title &&
      prev.data.node.prompt === next.data.node.prompt &&
      prev.data.node.plannedDurationSec === next.data.node.plannedDurationSec &&
      prev.data.onAutoAddNextStage === next.data.onAutoAddNextStage &&
      prev.data.node.status === next.data.node.status &&
      prev.data.node.isDirty === next.data.node.isDirty &&
      prev.data.node.position?.x === next.data.node.position?.x &&
      prev.data.node.position?.y === next.data.node.position?.y &&
      prev.data.node.width === next.data.node.width &&
      prev.data.node.shotContextOverrides === next.data.node.shotContextOverrides &&
      prev.data.isSelected === next.data.isSelected &&
      prev.data.isActiveCut === next.data.isActiveCut &&
      prev.data.isHudOpen === next.data.isHudOpen &&
      prev.data.isDimmed === next.data.isDimmed &&
      prev.data.node.artifacts === next.data.node.artifacts &&
      prev.data.status?.state === next.data.status?.state &&
      prev.data.status?.label === next.data.status?.label &&
      prev.data.status?.detail === next.data.status?.detail &&
      prev.data.status?.next?.label === next.data.status?.next?.label &&
      prev.data.status?.next?.nodeId === next.data.status?.next?.nodeId &&
      prev.data.status?.next?.tab === next.data.status?.next?.tab &&
      prev.data.onOpenInPanel === next.data.onOpenInPanel &&
      (!["shot", "previs"].includes(next.data.node.stage) || prev.data.project?.nodes === next.data.project?.nodes) &&
      (next.data.node.stage !== "shot" || prev.data.project?.timelines === next.data.project?.timelines) &&
      prev.data.node.metadata === next.data.node.metadata &&
      prev.data.project?.styleTokens === next.data.project?.styleTokens &&
      prev.data.projectAspectRatio === next.data.projectAspectRatio &&
      prev.data.effectiveAspectRatio === next.data.effectiveAspectRatio &&
      prev.data.sceneCode === next.data.sceneCode &&
      prev.data.sceneDurationSec === next.data.sceneDurationSec &&
      prev.data.shotRows === next.data.shotRows &&
      prev.data.variantStatus === next.data.variantStatus &&
      prev.data.hasVariants === next.data.hasVariants &&
      prev.data.versions === next.data.versions &&
      prev.data.isAssetHighlighted === next.data.isAssetHighlighted &&
      prev.data.project?.assets === next.data.project?.assets &&
      prev.data.project?.scenes === next.data.project?.scenes &&
      prev.data.node.assetBindings === next.data.node.assetBindings &&
      prev.data.node.excludedAssetIds === next.data.node.excludedAssetIds
    );
  },
);
