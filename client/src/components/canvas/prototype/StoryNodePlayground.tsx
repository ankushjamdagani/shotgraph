import { useState, useMemo } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Edit2,
  GitBranch,
  Plus,
  Radio,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { GraphNodeCard } from "../graph/GraphNodeCard";
import { GraphNodePorts } from "../graph/GraphNodePorts";
import { GraphNodeActions } from "../graph/GraphNodeActions";
import { GraphNodeModel } from "../graph/GraphNodeControls";
import { graphChildren } from "../graph/graphCreation";
import { PromptTextPreview } from "../graph/StagePreviews";
import { StoryFloatingHud } from "../hud/StoryFloatingHud";
import type { ModelEngine, FilmProject, VersionNode } from "../../../types";

export interface StoryNodePlaygroundProps {
  onBack?: () => void;
}

export function StoryNodePlayground({ onBack }: StoryNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <StoryNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface StoryVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  prompt: string;
  actSceneTag: string;
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function StoryNodePlaygroundContent({ onBack }: StoryNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 2: STORY / NARRATIVE)
  // =========================================================================
  const [hasVariants, setHasVariants] = useState(true);
  const [activeVariantId, setActiveVariantId] = useState<string>("var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<StoryVariantData[]>([
    {
      id: "var-1",
      label: "v1.0",
      status: "Active",
      title: "Act I · The Infiltration of Sector 7",
      prompt:
        "Kael navigates through the neon rain of the lower district, seeking the signal broadcast origin while evading automated surveillance drones. An unexpected power surge disables his scanner, forcing him into the derelict subway tunnels.",
      actSceneTag: "Act I · Scenes 01-04",
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Primary take · High suspense subterranean infiltration",
    },
    {
      id: "var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Act I · Aerial Rooftop Extraction",
      prompt:
        "Instead of subterranean tunnels, Kael takes to the neon-drenched sky-bridges of Neo-Kyoto, timing his leap across Mag-Lev trains as hostile gunships sweep searchlights across the towering glass facades.",
      actSceneTag: "Act I · Scenes 01-03 (Alt Take)",
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "Alternate take · High kinetic pacing aerial set-piece",
    },
    {
      id: "var-3",
      label: "v2.0",
      status: "Draft",
      title: "Act I · Diplomatic Infiltration (Club Elysium)",
      prompt:
        "Adopting an alias under the cover of an elite cyber-syndicate gala, Kael accesses the executive server node using social engineering and stolen biometric implants.",
      actSceneTag: "Act I · Scenes 01-05 (Experimental)",
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Espionage take · Dialogue and deception focused",
    },
  ]);

  // Inline Rename Editing State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  // ASCII Background States (Sky Blue narrative theme default)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("36");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(200); // 200 = Sky Blue (Story Stage)
  const [asciiSaturation, setAsciiSaturation] = useState<string>("80%");

  // Common Node Interaction States
  const [isDimmed, setIsDimmed] = useState(false);
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [staleReason] = useState("Upstream Idea premise modified");

  const [canvasBg, setCanvasBg] = useState<"grid" | "dots" | "plain">("dots");

  // Helper: Active Variant Data
  const activeVariant = useMemo(
    () => variantsList.find((v) => v.id === activeVariantId) || variantsList[0],
    [variantsList, activeVariantId]
  );

  const mockProject: FilmProject = useMemo(() => ({
    id: "proj-playground",
    name: "Playground Project",
    projectRoot: "/tmp/playground",
    aspectRatio: "16:9",
    targetDurationSec: 60,
    fps: 24,
    revision: 1,
    styleMarkdown: "",
    styleTokens: {} as any,
    nodes: {
      [activeVariant.id]: {
        id: activeVariant.id,
        stage: "story",
        title: activeVariant.title,
        prompt: activeVariant.prompt,
        plannedDurationSec: 30,
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
        versionLabel: "v1.0",
        position: { x: 0, y: 0 },
        metadata: { createdAt: new Date().toISOString() },
        artifacts: {
          textContent: activeVariant.prompt,
          metadata: {
            structure: "three_act",
            pacing: "fast_escalation",
          },
        },
      } as unknown as VersionNode,
    },
    edges: {},
    scenes: [],
    timelines: {},
  }), [activeVariant]);

  // Helper: Format GraphVersion list for Dropdown
  const versionsForBadge: GraphVersion[] = useMemo(
    () =>
      variantsList.map((v) => ({
        id: v.id,
        label: v.label,
        status: v.id === activeVariantId ? "Active" : "Candidate",
      })),
    [variantsList, activeVariantId]
  );

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Action: Activate a Variant
  const handleActivateVariant = (variantId: string) => {
    setActiveVariantId(variantId);
    setVariantsList((prev) =>
      prev.map((v) => ({
        ...v,
        status: v.id === variantId ? "Active" : "Candidate",
      }))
    );
    const target = variantsList.find((v) => v.id === variantId);
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active pipeline take`);
  };

  // Action: Branch a New Variant
  const handleBranchVariant = (sourceId?: string) => {
    const baseVariant =
      variantsList.find((v) => v.id === sourceId) || activeVariant;
    const count = variantsList.length + 1;
    const newId = `var-${count}`;
    const newLabel = `v1.${count - 1}`;
    const newVariant: StoryVariantData = {
      id: newId,
      label: newLabel,
      status: "Candidate",
      title: `${baseVariant.title} (Branch ${count - 1})`,
      prompt: `Branched treatment explore from ${baseVariant.label}: modifying rhythm, character motivation, and escalation path.`,
      actSceneTag: `Act I · Take ${newLabel}`,
      modelEngine: baseVariant.modelEngine,
      modelName: baseVariant.modelName,
      logSummary: `Branch created from ${baseVariant.label}`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    setSelectedCardId(newId);
    showToast(`🌿 Created branch variant ${newLabel}`);
  };

  // Commit Title Rename
  const handleCommitRename = (id: string) => {
    if (titleDraft.trim()) {
      setVariantsList((prev) =>
        prev.map((v) => (v.id === id ? { ...v, title: titleDraft.trim() } : v))
      );
    }
    setEditingTitleId(null);
  };

  // =========================================================================
  // REDESIGNED STORY CARD (STAGE 2 / SKY BLUE THEME)
  // =========================================================================
  const renderRedesignedCard = (
    variant: StoryVariantData,
    scopeOverride?: "full" | "footer",
    forceActiveState?: boolean,
    forceSelectedState?: boolean
  ) => {
    const activeScope = scopeOverride ?? asciiScope;
    const isFullScope = activeScope === "full";
    const isActive =
      forceActiveState !== undefined
        ? forceActiveState
        : variant.id === activeVariantId;
    const isSelected =
      forceSelectedState !== undefined
        ? forceSelectedState
        : selectedCardId === variant.id;
    const isEditingTitle = editingTitleId === variant.id;

    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        className={cn(
          "group relative w-80 rounded-xl border transition-all duration-200 select-none overflow-visible shadow-xl",
          // Selected Neon Ring vs Active Variant Border vs Candidate Subtle Border
          isSelected
            ? "border-sky-400/85 ring-2 ring-sky-400/40 shadow-[0_0_24px_rgba(56,189,248,0.22)]"
            : isActive
            ? "border-sky-400/60 ring-1 ring-sky-400/30 shadow-[0_0_16px_rgba(56,189,248,0.16)]"
            : "border-white/[0.08] hover:border-white/20 opacity-85 hover:opacity-100",
          isDimmed && "opacity-55",
          "bg-gradient-to-b from-sky-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl"
        )}
      >
        {/* Full Node ASCII Art Layer (When in Full Node Scope) */}
        {isFullScope && (
          <div
            className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none"
            style={{
              "--collection-art-hue": asciiHue,
              "--collection-art-saturation": asciiSaturation,
              "--collection-art-lightness": "55%",
            } as React.CSSProperties}
          >
            <AsciiArt
              appearance={{
                "--welcome-ascii-kind": asciiKind,
                "--welcome-ascii-depth": asciiDepth * 0.75,
                "--welcome-motion": asciiMotion,
              }}
            />
          </div>
        )}

        {/* Soft Invalidation / Stale Warning Bar */}
        {isStale && (
          <div className="relative z-10 flex items-center justify-between border-b border-sky-500/25 bg-sky-500/15 px-3 py-1 font-mono text-[9.5px] text-sky-200 rounded-t-xl">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="size-3 text-sky-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-sky-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-sky-100 hover:bg-sky-500/40"
            >
              Sync
            </button>
          </div>
        )}

        {/* Header Strip: Stage Badge & Variant beside it on Left; Actions on Right */}
        <header
          className={cn(
            "relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2",
            isFullScope && "bg-black/40 backdrop-blur-xs rounded-t-xl"
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            {/* Stage Badge (Node Type Label) */}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-400/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-sky-300 shadow-xs shrink-0">
              <BookOpen className="size-3" />
              <span>Story</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label (Same Color as Node) */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="sky"
                stage="story"
                variantLabel={variant.label}
                isActive={isActive}
                versions={versionsForBadge}
                onActivate={() => handleActivateVariant(variant.id)}
                onSelectVersion={(id) => {
                  setSelectedCardId(id);
                  handleActivateVariant(id);
                }}
              />
            )}
          </div>

          {/* Header Right Actions */}
          <div
            className="flex items-center gap-1 nodrag nopan"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleBranchVariant(variant.id)}
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-sky-300 transition active:scale-95"
              title="Branch new story variant"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-sky-400/50 bg-sky-400/25 text-sky-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white"
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete story variant ${variant.label}?`)) {
                  setVariantsList((prev) => prev.filter((v) => v.id !== variant.id));
                  showToast(`Deleted ${variant.label}`);
                }
              }}
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/20 hover:text-red-300 transition active:scale-95"
              title="Delete variant"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        </header>

        {/* Card Body */}
        <div className="relative z-10 p-3.5 space-y-2.5">
          {/* Title Area with inline Rename */}
          <div>
            {isEditingTitle ? (
              <div
                className="flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCommitRename(variant.id);
                    if (e.key === "Escape") setEditingTitleId(null);
                  }}
                  autoFocus
                  className="h-7 w-full rounded-md border border-sky-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400/50"
                />
                <button
                  type="button"
                  onClick={() => handleCommitRename(variant.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-400 text-black hover:bg-sky-300 transition active:scale-95 shadow-xs"
                  title="Save title"
                >
                  <Check className="size-3.5 stroke-[2.5]" />
                </button>
              </div>
            ) : (
              <div className="group/title flex items-center justify-between gap-1.5">
                <div className="flex items-baseline gap-2 truncate flex-1">
                  <h3
                    onDoubleClick={() => {
                      setTitleDraft(variant.title);
                      setEditingTitleId(variant.id);
                    }}
                    className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-sky-200 transition truncate"
                    title="Double-click to rename"
                  >
                    {variant.title}
                  </h3>
                  <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 border border-white/5">
                    {variant.actSceneTag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTitleDraft(variant.title);
                    setEditingTitleId(variant.id);
                  }}
                  className="flex size-5 items-center justify-center rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/10 transition shrink-0 opacity-0 group-hover/title:opacity-100 focus:opacity-100"
                  title="Rename node"
                >
                  <Edit2 className="size-2.5" />
                </button>
              </div>
            )}
          </div>

          {/* Clean Story Beat Box */}
          <div
            className={cn(
              "rounded-lg border border-white/[0.08] p-3 transition-colors",
              isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
            )}
          >
            <p className="text-[11.5px] leading-relaxed text-zinc-300 font-sans">
              {variant.prompt}
            </p>
          </div>
        </div>

        {/* Footer Container: Model Engine */}
        <div
          className={cn(
            "relative select-none min-h-[64px] flex flex-col justify-between px-3 py-2.5 rounded-b-xl border-t border-white/[0.08]",
            isFullScope
              ? "z-10 bg-black/45 backdrop-blur-xs"
              : "isolate overflow-hidden bg-black/60"
          )}
          style={
            !isFullScope
              ? ({
                  "--collection-art-hue": asciiHue,
                  "--collection-art-saturation": asciiSaturation,
                  "--collection-art-lightness": "55%",
                } as React.CSSProperties)
              : undefined
          }
        >
          {!isFullScope && (
            <AsciiArt
              appearance={{
                "--welcome-ascii-kind": asciiKind,
                "--welcome-ascii-depth": asciiDepth,
                "--welcome-motion": asciiMotion,
              }}
            />
          )}

          {/* Foreground: Model Engine Selector */}
          <div className="relative z-10 flex items-center justify-between gap-2 mt-auto">
            <div className="min-w-0 flex-1">
              <GraphNodeModel
                engine={variant.modelEngine}
                model={variant.modelName}
                onChange={async (newEng) => {
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === variant.id ? { ...v, modelEngine: newEng } : v
                    )
                  );
                }}
                className="[&_select]:bg-black/85 [&_select]:text-sky-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
              />
            </div>
          </div>
        </div>

        {/* Child Growth Port Handle: Add Script (Stage 3) */}
        <div className="absolute -right-3 top-1/2 -translate-y-1/2 flex items-center justify-center z-30">
          <div
            className={cn(
              "flex size-6 items-center justify-center rounded-full border transition cursor-pointer shadow-md",
              isActive
                ? "border-sky-400/80 bg-zinc-950 text-sky-300 hover:scale-110 hover:border-sky-300 hover:bg-sky-400 hover:text-black"
                : "border-white/20 bg-zinc-900 text-zinc-400 hover:border-sky-400 hover:text-sky-300"
            )}
            title={
              isActive
                ? "Add Script stage (Active pipeline)"
                : "Branch Script stage from this alternate take"
            }
            onClick={(e) => {
              e.stopPropagation();
              alert(`Spawn Script stage from ${variant.label}`);
            }}
          >
            <Plus className="size-3.5 stroke-[2.5]" />
          </div>
        </div>
      </article>
    );
  };

  // =========================================================================
  // CURRENT LEGACY STORY CARD (For Direct Split Comparison)
  // =========================================================================
  const renderCurrentCard = () => {
    return (
      <div className="w-80 overflow-visible">
        <GraphNodeCard
          stage="story"
          type="narrative.story"
          title={activeVariant.title}
          versionLabel={activeVariant.label}
          hasVariants={hasVariants}
          isActiveVariant={activeVariant.status === "Active"}
          selected={selectedCardId === "legacy"}
          isDimmed={isDimmed}
          isHudOpen={isHudOpen}
          isStale={isStale}
          staleReason={staleReason}
          onSelect={() => setSelectedCardId("legacy")}
          body={
            <PromptTextPreview
              text={activeVariant.prompt}
              label="Story Beat"
              placeholder="Enter story treatment..."
            />
          }
          footer={
            <GraphNodeModel
              engine={activeVariant.modelEngine}
              model={activeVariant.modelName}
              onChange={async (newEng) => {
                setVariantsList((prev) =>
                  prev.map((v) =>
                    v.id === activeVariant.id ? { ...v, modelEngine: newEng } : v
                  )
                );
              }}
            />
          }
          actions={
            <GraphNodeActions
              versions={versionsForBadge}
              onSelectVersion={(id) => handleActivateVariant(id)}
              onCreateVariant={() => handleBranchVariant()}
              secondary={[
                {
                  label: "Rename",
                  icon: Edit2,
                  run: () => {
                    setTitleDraft(activeVariant.title);
                    setEditingTitleId(activeVariant.id);
                  },
                },
                {
                  label: "Delete",
                  icon: Trash2,
                  run: () => alert("Delete node action"),
                },
              ]}
            />
          }
        />
        <GraphNodePorts
          variants={true}
          ports={[{ id: "out", name: "Script", direction: "output", connectable: true }]}
          childrenTypes={graphChildren.story}
          onAdd={(stage) => alert(`Spawn next stage: ${stage}`)}
        />
      </div>
    );
  };

  // =========================================================================
  // REACT FLOW NODES & TYPES (STATE VARIANTS CANVAS)
  // =========================================================================
  const nodeTypes = useMemo(
    () => ({
      // State 1: Active Variant (v1.0)
      activeStoryVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-sky-400/15 px-3 py-1 font-mono text-[10px] font-bold text-sky-300 uppercase tracking-wider border border-sky-400/30 shadow-xs">
              Active State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, false)}
          </div>
        );
      },

      // State 2: Candidate Variant (v1.1)
      candidateStoryVariant: () => {
        const v = variantsList.find((item) => item.id !== activeVariantId) || variantsList[1];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-zinc-800/80 px-3 py-1 font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wider border border-white/10 shadow-xs">
              Candidate State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, false, false)}
          </div>
        );
      },

      // State 3: Selected State (v1.0)
      selectedStoryVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-sky-400/20 px-3 py-1 font-mono text-[10px] font-bold text-sky-300 uppercase tracking-wider border border-sky-400/30 shadow-xs">
              Selected State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, true)}
          </div>
        );
      },

      // State 4: Legacy Comparison
      legacyNode: () => (
        <div className="flex flex-col items-center space-y-2">
          <span className="rounded-full bg-zinc-800 px-3 py-1 font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider border border-white/5 shadow-md">
            Legacy Comparison
          </span>
          {renderCurrentCard()}
        </div>
      ),
    }),
    [
      variantsList,
      activeVariantId,
      selectedCardId,
      hasVariants,
      isDimmed,
      isHudOpen,
      asciiScope,
      asciiKind,
      asciiMotion,
      asciiDepth,
      asciiHue,
      asciiSaturation,
      isStale,
      staleReason,
      editingTitleId,
      titleDraft,
    ]
  );

  const flowNodes: Node[] = useMemo(
    () => [
      {
        id: "active-story-variant",
        type: "activeStoryVariant",
        position: { x: 30, y: 70 },
        data: {},
      },
      {
        id: "candidate-story-variant",
        type: "candidateStoryVariant",
        position: { x: 410, y: 70 },
        data: {},
      },
      {
        id: "selected-story-variant",
        type: "selectedStoryVariant",
        position: { x: 790, y: 70 },
        data: {},
      },
      {
        id: "legacy-node",
        type: "legacyNode",
        position: { x: 1170, y: 70 },
        data: {},
      },
    ],
    [nodeTypes]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090a0f] text-zinc-100 font-sans select-none">
      {/* Top Bar */}
      <header className="flex h-12 items-center justify-between border-b border-white/[0.08] bg-black/60 px-4 backdrop-blur-xl shrink-0 z-40">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white transition"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </button>
          )}
          <span className="flex size-6 items-center justify-center rounded-md bg-sky-400 font-mono font-bold text-xs text-black">
            2
          </span>
          <div>
            <h1 className="text-xs font-bold text-zinc-100 uppercase tracking-wide flex items-center gap-2">
              <span>Story Node Playground (Stage 2)</span>
              <span className="text-[10px] text-sky-300 bg-sky-400/10 border border-sky-400/20 px-1.5 py-0.2 rounded font-mono font-normal">
                State Variants
              </span>
            </h1>
            <p className="text-[10px] text-zinc-400">
              Active · Candidate · Selected State Variants with Full ASCII Background
            </p>
          </div>
        </div>

        {/* Clean Single View Indicator */}
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[10px] text-zinc-300">
          <span className="size-1.5 rounded-full bg-sky-400" />
          <span>Stage 2 · State Variants Canvas</span>
        </div>
      </header>

      {/* Main Split Layout: Left Controls Inspector + Right Live Canvas */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Side: Parameters & State Controller */}
        <aside className="w-80 border-r border-white/[0.08] bg-zinc-950/90 p-4 overflow-y-auto space-y-4 shrink-0 text-xs">
          <div className="border-b border-white/10 pb-3">
            <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center justify-between">
              <span>Story Node Inspector</span>
              <span className="text-[9px] font-mono font-normal text-sky-400 bg-sky-400/10 px-1.5 py-0.5 rounded">
                Stage 2
              </span>
            </h2>
            <p className="text-[10px] text-zinc-400 mt-0.5">
              Live testing parameters for Variants & Active pipeline state
            </p>
          </div>

          {/* =============================================================== */}
          {/* 1. VARIANTS & ACTIVE STATE CONTROLLER */}
          {/* =============================================================== */}
          <div className="space-y-2.5 rounded-xl border border-sky-400/25 bg-sky-950/15 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase font-bold text-sky-300 flex items-center gap-1.5">
                <Radio className="size-3 text-sky-400" />
                <span>Variant System</span>
              </span>
              <button
                type="button"
                onClick={() => setHasVariants(!hasVariants)}
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[9px] border transition",
                  hasVariants
                    ? "bg-sky-400/20 text-sky-300 border-sky-400/40"
                    : "bg-white/5 text-zinc-400 border-white/10"
                )}
              >
                {hasVariants ? "Variants Enabled" : "Disabled"}
              </button>
            </div>

            {hasVariants && (
              <>
                {/* Active Variant Picker */}
                <div className="space-y-1">
                  <label className="text-[9.5px] font-mono text-zinc-400 uppercase flex items-center justify-between">
                    <span>Active Pipeline Variant</span>
                    <span className="text-sky-300 font-bold font-mono text-[9px]">
                      {activeVariant.label} (Active)
                    </span>
                  </label>
                  <div className="space-y-1">
                    {variantsList.map((v) => {
                      const isVActive = v.id === activeVariantId;
                      return (
                        <div
                          key={v.id}
                          onClick={() => handleActivateVariant(v.id)}
                          className={cn(
                            "flex items-center justify-between rounded-lg border p-2 cursor-pointer transition",
                            isVActive
                              ? "border-sky-400/60 bg-sky-400/15 text-sky-200"
                              : "border-white/5 bg-black/40 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                          )}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span
                              className={cn(
                                "flex size-3.5 items-center justify-center rounded-full text-[9px]",
                                isVActive
                                  ? "bg-sky-400 text-black font-bold"
                                  : "border border-zinc-600"
                              )}
                            >
                              {isVActive && <Check className="size-2.5 stroke-[3]" />}
                            </span>
                            <div className="truncate">
                              <div className="font-semibold text-xs truncate flex items-center gap-1.5">
                                <span>{v.label}</span>
                                <span className="font-normal text-[10px] text-zinc-400 truncate">
                                  {v.title}
                                </span>
                              </div>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "text-[8.5px] font-mono uppercase px-1.5 py-0.2 rounded font-semibold shrink-0 ml-1.5",
                              isVActive
                                ? "bg-sky-400/25 text-sky-300 border border-sky-400/40"
                                : "bg-white/5 text-zinc-500"
                            )}
                          >
                            {isVActive ? "Active" : "Candidate"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Branch Variant Quick Button */}
                <button
                  type="button"
                  onClick={() => handleBranchVariant()}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 hover:bg-sky-500/20 py-1.5 font-mono text-[10px] font-semibold text-sky-300 hover:border-sky-400/50 transition active:scale-[0.99]"
                >
                  <GitBranch className="size-3" />
                  <span>+ Branch New Story Variant</span>
                </button>
              </>
            )}
          </div>

          {/* =============================================================== */}
          {/* 2. ACTIVE CARD CONTENT EDITORS */}
          {/* =============================================================== */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase font-bold text-zinc-400">
                Active Card Content ({activeVariant.label})
              </span>
            </div>

            {/* Title Editor */}
            <div className="space-y-1">
              <label className="text-[9.5px] font-mono text-zinc-400 uppercase">
                Title
              </label>
              <input
                type="text"
                value={activeVariant.title}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, title: val } : v
                    )
                  );
                }}
                className="w-full rounded-lg border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-sky-400 focus:outline-none"
              />
            </div>

            {/* Story Prompt Editor */}
            <div className="space-y-1">
              <label className="text-[9.5px] font-mono text-zinc-400 uppercase">
                Story Beat Narrative
              </label>
              <textarea
                rows={3}
                value={activeVariant.prompt}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, prompt: val } : v
                    )
                  );
                }}
                className="w-full rounded-lg border border-white/10 bg-black/60 p-2.5 text-xs text-zinc-200 focus:border-sky-400 focus:outline-none resize-none"
              />
            </div>

            {/* Model Engine Selector */}
            <div className="space-y-1">
              <label className="text-[9.5px] font-mono text-zinc-400 uppercase">
                Model Engine
              </label>
              <select
                value={activeVariant.modelEngine}
                onChange={(e) => {
                  const newEng = e.target.value as ModelEngine;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, modelEngine: newEng } : v
                    )
                  );
                }}
                className="w-full rounded-lg border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-sky-400 focus:outline-none"
              >
                <option value="claude-cli">Claude CLI (Sonnet 3.5)</option>
                <option value="antigravity-cli">Antigravity CLI (Gemini 2.0 Flash)</option>
                <option value="codex-cli">Codex CLI</option>
                <option value="ollama">Ollama (Llama 3 Local)</option>
              </select>
            </div>
          </div>

          {/* =============================================================== */}
          {/* 3. ASCII BACKGROUND CONTROLS */}
          {/* =============================================================== */}
          <div className="space-y-2 pt-2 border-t border-white/10">
            {/* Scope: Full Node vs Footer Only */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1 uppercase">
                ASCII Scope
              </label>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
                <button
                  type="button"
                  onClick={() => setAsciiScope("full")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "full"
                      ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  🌌 Full Node
                </button>
                <button
                  type="button"
                  onClick={() => setAsciiScope("footer")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "footer"
                      ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  📦 Footer Only
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="text-[10px] font-mono text-zinc-400 uppercase">
                ASCII Scene
              </label>
              <span className="text-[9px] font-mono text-sky-300 font-bold uppercase">
                Kind {asciiKind}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
              {[
                { id: "36", label: "🌾 Living Meadow", tag: "Kind 36" },
                { id: "40", label: "🌧️ Rain & Ripples", tag: "Kind 40" },
                { id: "41", label: "〰️ Sine Waves", tag: "Kind 41" },
                { id: "44", label: "✨ Petal Drift", tag: "Kind 44" },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setAsciiKind(v.id as any)}
                  className={cn(
                    "rounded px-2 py-1.5 text-left transition border flex flex-col gap-0.5",
                    asciiKind === v.id
                      ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  <span>{v.label}</span>
                  <span className="text-[8px] opacity-60 font-normal">{v.tag}</span>
                </button>
              ))}
            </div>

            {/* Motion & Depth Controls */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <label className="text-[9px] font-mono text-zinc-400 block mb-1">Motion</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAsciiMotion("running")}
                    className={cn(
                      "flex-1 rounded px-1.5 py-1 text-center font-mono text-[9px] border",
                      asciiMotion === "running"
                        ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    Dynamic
                  </button>
                  <button
                    type="button"
                    onClick={() => setAsciiMotion("paused")}
                    className={cn(
                      "flex-1 rounded px-1.5 py-1 text-center font-mono text-[9px] border",
                      asciiMotion === "paused"
                        ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    Static
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[9px] font-mono text-zinc-400 block mb-1">Depth</label>
                <div className="flex gap-1">
                  {[
                    { label: "Subtle", val: 0.5 },
                    { label: "Norm", val: 0.85 },
                    { label: "Vivid", val: 1.0 },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setAsciiDepth(d.val)}
                      className={cn(
                        "flex-1 rounded px-1 py-1 text-center font-mono text-[8.5px] border",
                        asciiDepth === d.val
                          ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                          : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Color Hue Controls */}
            <div className="pt-1">
              <label className="text-[9px] font-mono text-zinc-400 block mb-1">
                Color Palette
              </label>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { label: "Sky", hue: 200, sat: "80%" },
                  { label: "Cobalt", hue: 215, sat: "76%" },
                  { label: "Amber", hue: 38, sat: "76%" },
                  { label: "Silver", hue: 0, sat: "0%" },
                ].map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => {
                      setAsciiHue(c.hue);
                      setAsciiSaturation(c.sat);
                    }}
                    className={cn(
                      "rounded px-1.5 py-1 text-center font-mono text-[8.5px] border",
                      asciiHue === c.hue && asciiSaturation === c.sat
                        ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* =============================================================== */}
          {/* 4. STATE TOGGLES */}
          {/* =============================================================== */}
          <div className="space-y-2 pt-2 border-t border-white/10 font-mono text-[10px]">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Dimmed State</span>
              <input
                type="checkbox"
                checked={isDimmed}
                onChange={(e) => setIsDimmed(e.target.checked)}
                className="accent-sky-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>HUD Active</span>
              <input
                type="checkbox"
                checked={isHudOpen}
                onChange={(e) => setIsHudOpen(e.target.checked)}
                className="accent-sky-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Stale / Invalidation</span>
              <input
                type="checkbox"
                checked={isStale}
                onChange={(e) => setIsStale(e.target.checked)}
                className="accent-sky-400"
              />
            </label>
          </div>

          {/* Canvas Background Settings */}
          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <label className="text-[10px] font-mono text-zinc-400 uppercase">
              Canvas Pattern
            </label>
            <div className="flex gap-1 font-mono text-[9px]">
              {(["dots", "grid", "plain"] as const).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setCanvasBg(bg)}
                  className={cn(
                    "flex-1 rounded px-2 py-1 text-center capitalize transition border",
                    canvasBg === bg
                      ? "bg-sky-400/20 text-sky-300 border-sky-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                  )}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Side: Interactive XYFlow Canvas */}
        <main className="relative flex-1 h-full w-full bg-[#08090d]">
          {/* Toast Notification Banner */}
          {toastMessage && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full border border-emerald-500/40 bg-zinc-950/90 px-4 py-1.5 font-mono text-xs text-emerald-300 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
              <Sparkles className="size-3.5 text-emerald-400" />
              <span>{toastMessage}</span>
            </div>
          )}

          {/* Floating HUD Overlay if opened */}
          {isHudOpen && (
            <div className="absolute top-8 left-8 z-50">
              <StoryFloatingHud
                node={mockProject.nodes[activeVariant.id]}
                project={mockProject}
                onUpdateProject={() => {}}
                onClose={() => setIsHudOpen(false)}
              />
            </div>
          )}

          <ReactFlow
            nodes={flowNodes}
            nodeTypes={nodeTypes}
            edges={[]}
            fitView
            minZoom={0.2}
            maxZoom={2.0}
            defaultViewport={{ x: 0, y: 0, zoom: 0.95 }}
            proOptions={{ hideAttribution: true }}
          >
            {canvasBg !== "plain" && (
              <Background
                variant={canvasBg === "dots" ? ("dots" as any) : ("lines" as any)}
                gap={24}
                size={1.5}
                color="#27272a"
              />
            )}
            <Controls
              showInteractive={false}
              className="!border-white/10 !bg-zinc-900/90 !text-zinc-200 fill-zinc-200 shadow-xl [&>button]:!border-white/10 hover:[&>button]:!bg-white/10"
            />
          </ReactFlow>
        </main>
      </div>
    </div>
  );
}
