import React, { useState, useMemo } from "react";
import { NodeResizeControl, ResizeControlVariant } from "@xyflow/react";
import { Check, Edit2, Film, Layers, Play, Trash2 } from "lucide-react";
import { type ModelEngine, VersionNode } from "../../types.js";
import {
  GraphNodeActions,
  type GraphVersion,
} from "../canvas/graph/GraphNodeActions.js";
import { GraphNodeCard } from "../canvas/graph/GraphNodeCard.js";
import {
  GraphNodeModel,
  GraphNodeWorkflow,
} from "../canvas/graph/GraphNodeControls.js";
import {
  GraphNodePorts,
  type GraphPort,
} from "../canvas/graph/GraphNodePorts.js";
import { DirectionNodeChoices } from "../canvas/graph/DirectionNodeChoices.js";
import { graphChildren } from "../canvas/graph/graphCreation.js";
import {
  AssetMonitorPreview,
  MotionPreview,
  PromptTextPreview,
  SceneShotsPreview,
  ScriptBeatPreview,
  ShotOpticsPreview,
  StoryboardPanelPreview,
  VideoTakePreview,
} from "../canvas/graph/StagePreviews.js";

interface CustomVersionNodeProps {
  data: {
    node: VersionNode;
    ports?: GraphPort[];
    variantStatus?: string;
    hasVariants?: boolean;
    onChangeWorkflow?: (id: string) => Promise<void>;
    onChangeEngine?: (engine: ModelEngine) => Promise<void>;
    projectId: string;
    onChooseDirection?: (title: string) => Promise<void>;
    isActiveCut: boolean;
    isSelected: boolean;
    isHudOpen?: boolean;
    isDimmed?: boolean;
    onSelect: (nodeId: string) => void;
    onToggleHud?: (nodeId: string) => void;
    onBranch: (nodeId: string) => void;
    onDelete?: (nodeId: string) => void;
    onRename?: (nodeId: string, newTitle: string) => void;
    onColorTag?: (nodeId: string, color: VersionNode["colorTag"]) => void;
    onMediaDrop: (nodeId: string, file: File) => void;
    onResyncStale?: (nodeId: string) => void;
    onResize?: (nodeId: string, width: number) => void;
    onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
    sceneCode?: string;
    fps?: number;
    jobLabel?: string;
    onUseTake?: () => void;
    onChooseTake?: () => void;
    onReuseTake?: () => void;
    onPreview?: () => void;
    shotRows?: readonly {
      id: string;
      placementId?: string;
      title: string;
      duration: number;
      covered: boolean;
      outdated: boolean;
    }[];
    onFocusShot?: (id: string) => void;
    versions?: readonly GraphVersion[];
    onSelectVersion?: (versionId: string) => void;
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

  const [panelIndex, setPanelIndex] = useState(0);
  const panels = node.storyboardPanels ?? [];
  const panel = panels[panelIndex % Math.max(1, panels.length)];
  const [isDragOver, setIsDragOver] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title);

  const nextStages = graphChildren[node.stage];
  const isMasterAnchor = Boolean(node.assetMetadata?.isMasterStyleAnchor);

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
    // 1. Direction Mood & Look
    if (node.type === "direction.mood" || node.type === "direction.look") {
      return (
        <DirectionNodeChoices
          kind={node.type === "direction.mood" ? "mood" : "look"}
          options={node.artifacts.metadata?.options ?? []}
          selected={node.artifacts.metadata?.selected}
          onChoose={data.onChooseDirection}
        />
      );
    }

    // 2. Motion Runtime Descriptors
    if (node.stage === "motion" || node.type === "editor.motion") {
      return <MotionPreview isComposition={true} prompt={node.prompt} />;
    }
    if (node.stage === "motion_take" || node.type === "source.motion") {
      const runtime =
        node.artifacts.metadata?.motion?.runtime === "remotion"
          ? "Remotion"
          : "web";
      const duration = Number(
        node.artifacts.metadata?.motion?.durationSec ?? 0,
      );
      return (
        <MotionPreview
          isComposition={false}
          runtime={runtime}
          durationSec={duration}
          prompt={node.prompt}
        />
      );
    }

    // 3. Asset Studio Portrait Monitor
    if (node.stage === "assets") {
      return (
        <AssetMonitorPreview
          projectId={data.projectId}
          mediaUrl={node.artifacts?.mediaUrl}
          styleReferenceAssetUrl={node.assetMetadata?.styleReferenceAssetUrl}
          title={node.title}
          fps={data.fps}
        />
      );
    }

    // 4. Script Screenplay Beat Card
    if (node.stage === "script") {
      return (
        <ScriptBeatPreview
          text={node.artifacts?.textContent || node.prompt}
          hasAudio={Boolean(node.artifacts?.audioUrl)}
        />
      );
    }

    // 5. Shot / Storyboard Camera Specs
    if (node.stage === "shot" || node.stage === "storyboard") {
      return (
        <div className="space-y-2">
          <ShotOpticsPreview
            lens={node.shotContextOverrides?.lensFocalLength}
            motion={node.shotContextOverrides?.cameraMovement}
          />
          {node.stage === "storyboard" && panel && (
            <StoryboardPanelPreview beat={panel.beat} notes={panel.notes} />
          )}
        </div>
      );
    }

    // 6. Footage / Video Take
    if (node.stage === "footage") {
      return (
        <VideoTakePreview
          mediaUrl={node.artifacts?.mediaUrl}
          durationSec={
            node.artifacts?.metadata?.durationSec ?? node.plannedDurationSec
          }
          prompt={node.prompt}
        />
      );
    }

    // 7. Scene Shot Coverage Breakdown
    if (node.stage === "scene" && data.shotRows && data.shotRows.length > 0) {
      return (
        <SceneShotsPreview
          shots={data.shotRows}
          onFocusShot={data.onFocusShot}
        />
      );
    }

    // 8. General Text Previews for Ideation / Story / Taste / VFX / Assembly
    if (
      ["ideation", "story", "taste", "vfx", "assembly", "render"].includes(
        node.stage,
      )
    ) {
      return (
        <PromptTextPreview
          text={node.artifacts?.textContent || node.prompt}
          label={
            node.stage === "ideation"
              ? "Core Premise"
              : node.stage === "story"
                ? "Story Beat"
                : node.stage === "vfx"
                  ? "VFX Prompt"
                  : node.stage === "assembly"
                    ? "Sequence Cut"
                    : undefined
          }
          placeholder={
            node.stage === "ideation"
              ? "Enter core idea or premise..."
              : "Awaiting generation prompt..."
          }
        />
      );
    }

    return null;
  }, [
    node.type,
    node.stage,
    node.artifacts,
    node.prompt,
    node.assetMetadata,
    node.shotContextOverrides,
    data.projectId,
    data.fps,
    data.onChooseDirection,
    data.shotRows,
    data.onFocusShot,
    panel,
  ]);

  const hasVariants = Boolean(data.hasVariants);
  const isActiveVariant =
    hasVariants && Boolean(data.variantStatus?.includes("Active"));
  const variantLabel =
    node.variantLabel ??
    (data.variantStatus ? data.variantStatus.split(" · ")[0] : "Variant");

  return (
    <GraphNodeCard
      stage={node.stage}
      type={node.type}
      title={node.title}
      sceneCode={sceneCode}
      sceneId={node.sceneId}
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
      isMasterAnchor={isMasterAnchor}
      isActiveCut={isActiveCut}
      isHudOpen={isHudOpen}
      isStale={node.isStale}
      staleReason={node.staleReason}
      onResyncStale={onResyncStale ? () => onResyncStale(node.id) : undefined}
      jobLabel={data.jobLabel}
      selected={isSelected}
      isDimmed={isDimmed}
      isDragOver={isDragOver}
      onSelect={() => onSelect(node.id)}
      onEdit={onToggleHud ? () => onToggleHud(node.id) : undefined}
      isEditingTitle={isEditingTitle}
      titleDraft={titleDraft}
      onChangeTitleDraft={setTitleDraft}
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
      body={stagePreview}
      footer={
        data.onChangeWorkflow || data.onChangeEngine ? (
          <div className="space-y-1.5">
            {data.onChangeWorkflow && (
              <GraphNodeWorkflow
                projectId={data.projectId}
                kind={node.stage === "shot" ? "video" : "image"}
                workflowId={node.comfyWorkflowId}
                onChange={data.onChangeWorkflow}
              />
            )}
            {data.onChangeEngine && (
              <GraphNodeModel
                engine={node.modelEngine}
                model={node.modelName}
                onChange={data.onChangeEngine}
              />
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
        <GraphNodeActions
          versions={versions ?? []}
          onSelectVersion={onSelectVersion ?? onSelect}
          onCreateVariant={
            node.stage === "ideation" ? undefined : () => onBranch(node.id)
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
            ...(panels.length > 1
              ? [
                  {
                    label: "Next storyboard panel",
                    icon: Layers,
                    run: () => setPanelIndex((index) => index + 1),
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
      }
    />
  );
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
      prev.data.node.status === next.data.node.status &&
      prev.data.node.isDirty === next.data.node.isDirty &&
      prev.data.node.position?.x === next.data.node.position?.x &&
      prev.data.node.position?.y === next.data.node.position?.y &&
      prev.data.node.width === next.data.node.width &&
      prev.data.isSelected === next.data.isSelected &&
      prev.data.isActiveCut === next.data.isActiveCut &&
      prev.data.isHudOpen === next.data.isHudOpen &&
      prev.data.isDimmed === next.data.isDimmed &&
      prev.data.node.artifacts === next.data.node.artifacts &&
      prev.data.node.metadata === next.data.node.metadata &&
      prev.data.sceneCode === next.data.sceneCode &&
      prev.data.variantStatus === next.data.variantStatus &&
      prev.data.hasVariants === next.data.hasVariants &&
      prev.data.versions === next.data.versions
    );
  },
);
