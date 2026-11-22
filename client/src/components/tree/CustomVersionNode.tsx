import { DirectionNodeChoices } from '../canvas/graph/DirectionNodeChoices';
import { GraphNodeModel, GraphNodeWorkflow, graphColor } from '../canvas/graph/GraphNodeControls';
import { GraphNodeHeaderActions } from '../canvas/graph/GraphNodeHeaderActions';
import { graphChildren } from '../canvas/graph/graphCreation';
import { graphNodeTypes, type GraphNodeKind } from '../canvas/graph/GraphNodeCard';
import React, { useState } from 'react';
import { NodeResizeControl, ResizeControlVariant } from '@xyflow/react';
import { type ModelEngine, VersionNode } from '../../types.js';
import { GraphNodePorts, type GraphPort } from '../canvas/graph/GraphNodePorts';
import {
  Star,
  FileText,
  Camera,
  User,
  Lightbulb,
  Sliders,
  Film,
  Sparkles,
  Trash2,
  Edit2,
  Check,
  AlertTriangle,
  RotateCw,
  Play,
  Volume2,
  Clapperboard,
  Layers,
} from 'lucide-react';
import { GraphNodeActions, type GraphVersion } from '../canvas/graph/GraphNodeActions.js';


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
    onColorTag?: (nodeId: string, color: VersionNode['colorTag']) => void;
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
    shotRows?: readonly { id: string; placementId?: string; title: string; duration: number; covered: boolean; outdated: boolean }[];
    onFocusShot?: (id: string) => void;
    versions?: readonly GraphVersion[];
    onSelectVersion?: (versionId: string) => void;
  };
}

const CustomVersionNodeComponent: React.FC<CustomVersionNodeProps> = ({ data }) => {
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

  // Stage Design Configurations (Unified Dark Graphite Chassis + Subtle Semantic Icons)
  const getStageDesign = (stage: string) => {
    switch (stage) {
      case 'ideation':
        return {
          label: 'Idea',
          icon: <Lightbulb className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'taste':
        return {
          label: node.type === 'direction.mood' ? 'Mood' : node.type === 'direction.look' ? 'Visual Look' : 'Taste DNA',
          icon: <Sliders className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'script':
        return {
          label: 'Script',
          icon: <FileText className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'assets':
        return {
          label: 'Asset',
          icon: <User className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'story':
      case 'scene':
      case 'storyboard':
        return { label: stage === 'storyboard' ? 'Storyboard' : stage === 'scene' ? 'Scene' : 'Story', icon: <FileText className="w-3.5 h-3.5 text-text-muted shrink-0" /> };
      case 'shot':
        return {
          label: 'Shot',
          icon: <Camera className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'motion_take':
        return { label: 'Motion Take', icon: <Clapperboard className="w-3.5 h-3.5 text-text-muted shrink-0" /> };
      case 'motion':
        return { label: 'Motion', icon: <Layers className="w-3.5 h-3.5 text-text-muted shrink-0" /> };
      case 'footage':
        return {
          label: node.type === 'source.motion' ? 'Motion' : 'Video Take',
          icon: <Clapperboard className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'vfx':
        return {
          label: 'VFX / Motion',
          icon: <Sparkles className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      case 'assembly':
        return {
          label: 'Video',
          icon: <Film className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
      default:
        return {
          label: stage.toUpperCase(),
          icon: <Film className="w-3.5 h-3.5 text-text-muted shrink-0" />,
        };
    }
  };

  const tagColor = graphColor(node.colorTag);
  const getNodeBorderState = () => {
    if (isSelected) {
      return 'border-white ring-1 ring-white/40';
    }

    if (isActiveCut) {
      return 'border-amber-400/90 ring-1 ring-amber-400/40';
    }

    if (isHudOpen) {
      return 'border-zinc-400 ring-1 ring-white/20';
    }

    return 'border-subtle hover:border-zinc-500/80';
  };

  const handleCommitRename = () => {
    if (titleDraft.trim() && titleDraft !== node.title && onRename) {
      onRename(node.id, titleDraft.trim());
    }
    setIsEditingTitle(false);
  };

  const stage = getStageDesign(node.stage);
  const kind = ({
    ideation: 'idea', story: 'story', script: 'script', scene: 'scene', storyboard: 'storyboard',
    shot: 'shot', footage: 'take', motion_take: 'motionTake', motion: 'motion', assets: 'asset', taste: 'look', voice: 'sound',
    vfx: 'effect', assembly: 'workingCut', render: 'workingCut',
  } as Record<string, GraphNodeKind>)[node.type === 'direction.mood' ? 'mood' : node.stage] ?? (node.type === 'direction.mood' ? 'mood' : undefined);
  const isMasterAnchor = node.assetMetadata?.isMasterStyleAnchor;

  return (
    <div
      data-node-stage={node.stage}
      style={{ width: node.width ?? (kind ? graphNodeTypes[kind].width : 232), borderInlineStartColor: tagColor, borderInlineStartWidth: tagColor ? 3 : undefined }}
      onClick={() => onSelect(node.id)}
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
      className={`group ${isSelected ? 'graph-card-selected' : ''} relative overflow-visible rounded-xl bg-surface transition-colors duration-150 cursor-grab active:cursor-grabbing border ${
        isDimmed ? 'opacity-65 hover:opacity-100' : 'opacity-100'
      } ${getNodeBorderState()} ${
        isDragOver ? 'ring-2 ring-emerald-400/80 bg-emerald-950/20' : ''
      }`}
    >
      {isSelected && (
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
      )}

      {/* DISCIPLINED GRAPHITE STAGE HEADER */}
      <div className="px-3 py-2 rounded-t-xl border-b border-subtle flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          {stage.icon}
          <span className="text-[11px] font-medium text-text-muted truncate">
            {stage.label}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0 ml-2">
          <GraphNodeHeaderActions onEdit={onToggleHud ? () => onToggleHud(node.id) : undefined}
            colorTag={node.colorTag} onColorTag={onColorTag ? color => onColorTag(node.id, color) : undefined} />

          {isMasterAnchor && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold tracking-wider uppercase bg-purple-500/10 text-purple-300 border border-purple-500/30">
              <Star className="w-2.5 h-2.5 fill-purple-300 text-purple-300" />
              ANCHOR
            </span>
          )}
          {isActiveCut && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold tracking-wider uppercase bg-amber-400/15 text-amber-300 border border-amber-400/30">
              <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
              CUT
            </span>
          )}
          {isHudOpen && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold tracking-wider uppercase bg-card text-text-primary border border-subtle">
              HUD
            </span>
          )}
        </div>
      </div>

      {/* SOFT INVALIDATION (STALE FLAGGING) WARNING BAR */}
      {node.isStale && (
        <div className="px-3 py-1 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between text-[10px] text-amber-300 font-mono">
          <div className="flex items-center gap-1.5 truncate">
            <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate">{node.staleReason || 'Upstream ancestor modified'}</span>
          </div>
          {onResyncStale && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onResyncStale(node.id);
              }}
              className="nodrag flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-[9px] font-bold text-amber-200 transition active:scale-95 shrink-0 cursor-pointer"
              title="Review upstream changes"
            >
              <RotateCw className="w-2.5 h-2.5" />
              <span>Review</span>
            </button>
          )}
        </div>
      )}

      {data.jobLabel && <p className="border-t border-subtle px-3 py-1 text-xs text-text-muted">{data.jobLabel}</p>}
      {/* NODE BODY CONTENT */}
      <div className="p-3 space-y-2.5">
        {/* Title & Version Slug */}
        <div>
          {isEditingTitle ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommitRename();
                  if (e.key === 'Escape') setIsEditingTitle(false);
                }}
                autoFocus
                className="nodrag w-full px-2 py-1 rounded bg-card border border-subtle text-xs text-text-primary font-mono focus:outline-none focus:border-subtle"
              />
              <button
                onClick={handleCommitRename}
                className="nodrag p-1 rounded bg-white text-black hover:bg-zinc-200 active:scale-95 transition cursor-pointer"
              >
                <Check className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="flex items-baseline justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold tracking-tight text-text-primary">
                <span className="truncate">{node.title}</span>
              </div>
              {sceneCode && (
                <span className="shrink-0 rounded-sm bg-hover px-1 font-mono text-[10px] text-text-muted">
                  {sceneCode}
                </span>
              )}
            </div>
          )}
          <div className="text-[10px] font-mono text-text-muted flex items-center justify-between mt-1">
            <span className="bg-white/[0.04] px-1.5 py-0.5 rounded border border-subtle text-text-primary tracking-wider">
              {node.variantLabel ?? node.versionLabel}
            </span>
            {node.sceneId && (
              <span className="text-text-muted tracking-widest text-[9px] uppercase font-mono">
                {node.sceneId}
              </span>
            )}
          </div>
        </div>

        {(node.type === 'direction.mood' || node.type === 'direction.look') &&
          <DirectionNodeChoices kind={node.type === 'direction.mood' ? 'mood' : 'look'}
            options={node.artifacts.metadata?.options ?? []} selected={node.artifacts.metadata?.selected} onChoose={data.onChooseDirection} />}
        {node.type === 'editor.motion' && <p className="text-xs text-text-muted">{node.artifacts.metadata?.motionSequence?.length ?? 0} Motion Takes · {Number(node.artifacts.metadata?.motion?.durationSec ?? 0).toFixed(2)}s</p>}
        {node.type === 'source.motion' && <p className="text-xs text-text-muted">Editable {node.artifacts.metadata?.motion?.runtime === 'remotion' ? 'Remotion' : 'web'} source · {Number(node.artifacts.metadata?.motion?.durationSec ?? 0).toFixed(2)}s</p>}
        {/* BESPOKE CONTENT BASED ON STAGE */}
        {/* 1. Asset Anchor: Precision Studio Portrait Monitor */}
        {node.stage === 'assets' && (
          <div className="relative rounded-lg overflow-hidden border border-subtle h-32 bg-card flex items-center justify-center group/monitor">
            {/* Corner Reticles */}
            <div className="absolute inset-0 pointer-events-none z-10">
              <div className="absolute top-1 left-1 w-2 h-2 border-t border-l border-subtle" />
              <div className="absolute top-1 right-1 w-2 h-2 border-t border-r border-subtle" />
              <div className="absolute bottom-1 left-1 w-2 h-2 border-b border-l border-subtle" />
              <div className="absolute bottom-1 right-1 w-2 h-2 border-b border-r border-subtle" />
            </div>

            {node.artifacts?.mediaUrl || node.assetMetadata?.styleReferenceAssetUrl ? (
              <img
                src={`/api/projects/${data.projectId}/media/${(
                  node.artifacts?.mediaUrl || node.assetMetadata?.styleReferenceAssetUrl || ''
                ).replace(/^\//, '')}`}
                alt={node.title}
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-text-muted gap-1.5 text-[9px] font-mono uppercase tracking-widest">
                <div className="w-7 h-7 rounded bg-white/[0.03] border border-subtle flex items-center justify-center">
                  <User className="w-3.5 h-3.5 text-text-muted stroke-[1.5]" />
                </div>
                <span className="text-[9px] text-text-muted font-medium">Style Anchor</span>
              </div>
            )}

            <div className="absolute top-1.5 right-1.5 z-10 bg-black/80 backdrop-blur-sm px-1.5 py-0.5 rounded text-[8px] font-mono tabular-nums text-text-muted border border-subtle">
              {data.fps ?? 30} FPS
            </div>

            {node.artifacts?.mediaUrl && (
              <div className="absolute bottom-1.5 right-1.5 z-10 bg-black/80 backdrop-blur-sm px-1.5 py-0.5 rounded text-[8px] font-mono text-text-muted border border-subtle opacity-0 group-hover/monitor:opacity-100 transition-opacity duration-150 flex items-center gap-1">
                <Play className="w-2 h-2 fill-zinc-400 text-text-muted" />
                <span>PLAY</span>
              </div>
            )}
          </div>
        )}

        {/* 3. Script Beat: Screenplay Beat Card */}
        {node.stage === 'script' && (
          <div className="p-2.5 rounded-lg bg-card border border-subtle text-xs space-y-1.5">
            <div className="text-[9px] font-mono font-medium tracking-[0.12em] uppercase text-text-muted flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <FileText className="w-3 h-3 text-text-muted" />
                <span>Dialogue Beat</span>
              </span>
              {node.artifacts?.audioUrl && (
                <span className="flex items-center gap-1 text-[8px] text-text-muted bg-white/[0.05] px-1 py-0.5 rounded border border-subtle">
                  <Volume2 className="w-2.5 h-2.5 text-text-muted" />
                  <span>STEM</span>
                </span>
              )}
            </div>
            <div className="line-clamp-2 leading-relaxed italic text-text-primary text-[11px] border-l-2 border-zinc-700/80 pl-2">
              "{node.artifacts?.textContent || node.prompt || 'Dialogue text line...'}"
            </div>
          </div>
        )}

        {/* 4. Shot Optics: Lens Specs & Camera Motion */}
        {(node.stage === 'shot' || node.stage === 'storyboard') && (
          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
            <div className="bg-card p-2 rounded-lg border border-subtle">
              <span className="text-[8px] font-mono uppercase tracking-widest text-text-muted block">Lens</span>
              <span className="text-text-primary font-semibold truncate block mt-0.5">
                {node.shotContextOverrides?.lensFocalLength || '35mm Prime'}
              </span>
            </div>
            <div className="bg-card p-2 rounded-lg border border-subtle">
              <span className="text-[8px] font-mono uppercase tracking-widest text-text-muted block">Motion</span>
              <span className="text-text-primary font-semibold truncate block mt-0.5">
                {node.shotContextOverrides?.cameraMovement || 'Slow Push-In'}
              </span>
            </div>
          </div>
        )}

        {/* Fallback Text excerpt for Ideation/Taste/VFX */}
        {['ideation', 'taste', 'vfx', 'assembly', 'render'].includes(node.stage) && !node.type?.startsWith('direction.') && (
          <div className="bg-card rounded-lg p-2.5 border border-subtle text-[10px] text-text-primary line-clamp-2 leading-relaxed">
            {node.artifacts?.textContent || node.prompt || 'Awaiting generation prompt...'}
          </div>
        )}

        {node.stage === 'scene' && data.shotRows && data.shotRows.length > 0 && <div className="space-y-1 text-[10px]">
          {data.shotRows.map(shot => <button type="button" key={shot.placementId ?? shot.id}
            className="nodrag flex w-full gap-2 rounded px-1.5 py-1 text-left hover:bg-hover"
            onClick={event => { event.stopPropagation(); data.onFocusShot?.(shot.id); }}>
            <span className="min-w-0 flex-1 truncate">{shot.title}</span>
            <span className="shrink-0 text-text-muted" title={shot.outdated ? 'Out of date' : shot.covered ? 'Take selected' : 'Needs take'}>{Number(shot.duration.toFixed(2))}s</span>
          </button>)}
        </div>}
        {node.stage === 'storyboard' && panel && <div className="space-y-1 text-[10px]">
          <p>{panel.beat || 'Untitled panel'}</p>
          <p className="text-text-muted">{panel.notes}</p>
        </div>}
        {data.onChangeWorkflow && <GraphNodeWorkflow projectId={data.projectId} kind={node.stage === 'shot' ? 'video' : 'image'}
          workflowId={node.comfyWorkflowId} onChange={data.onChangeWorkflow} />}
        {data.onChangeEngine && <GraphNodeModel engine={node.modelEngine} model={node.modelName} onChange={data.onChangeEngine} />}
      </div>

      <GraphNodePorts variants={data.hasVariants} ports={data.ports} childrenTypes={nextStages}
        onAdd={onAutoAddNextStage ? stage => onAutoAddNextStage(node.id, stage) : undefined} />
      {data.variantStatus && <div className="px-3 py-1 text-xs text-text-muted" aria-label="Variant status">{data.variantStatus}</div>}
      <GraphNodeActions
              versions={versions ?? []}
              onSelectVersion={onSelectVersion ?? onSelect}
              onCreateVariant={node.stage === 'ideation' ? undefined : () => onBranch(node.id)}
              secondary={[
                ...(onRename ? [{ label: 'Rename', icon: Edit2, run: () => { setTitleDraft(node.title); setIsEditingTitle(true); } }] : []),
                ...(onDelete ? [{ label: 'Delete', icon: Trash2, run: () => onDelete(node.id) }] : []),
              ]}
              actions={[
                ...(data.hasVariants && !data.variantStatus?.includes('Active') ? [{ label: 'Use this variant', icon: Check, run: () => onSelectVersion?.(node.id) }] : []),
                ...(data.onPreview ? [{ label: node.stage === 'scene' ? 'Play scene' : 'Preview', icon: Play, run: data.onPreview }] : []),
                ...(panels.length > 1 ? [{ label: 'Next storyboard panel', icon: Layers, run: () => setPanelIndex(index => index + 1) }] : []),
                ...(onChooseTake ? [{ label: 'Choose take', icon: Film, run: onChooseTake }] : []),
                ...(onReuseTake ? [{ label: 'Reuse in another shot', icon: Layers, run: onReuseTake }] : []),
                ...(onUseTake ? [{ label: 'Use in cut', icon: Check, run: onUseTake }] : []),
              ]}
      />
    </div>
  );
};

export const CustomVersionNode = React.memo(CustomVersionNodeComponent, (prev, next) => {
  return (
    prev.data.node.id === next.data.node.id &&
    prev.data.node.modelEngine === next.data.node.modelEngine &&
    prev.data.node.modelName === next.data.node.modelName &&
    prev.data.node.comfyWorkflowId === next.data.node.comfyWorkflowId &&
    JSON.stringify(prev.data.ports) === JSON.stringify(next.data.ports) &&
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
});
