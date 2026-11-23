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
  Check,
  Edit2,
  FileText,
  GitBranch,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { GraphNodeCard } from "../graph/GraphNodeCard";
import { GraphNodePorts } from "../graph/GraphNodePorts";
import { GraphNodeActions } from "../graph/GraphNodeActions";
import { GraphNodeModel } from "../graph/GraphNodeControls";
import { graphChildren } from "../graph/graphCreation";
import { ScriptBeatPreview } from "../graph/StagePreviews";
import { ScriptFloatingHud } from "../hud/ScriptFloatingHud";
import type { ModelEngine, FilmProject, VersionNode } from "../../../types";

export interface ScriptNodePlaygroundProps {
  onBack?: () => void;
}

export function ScriptNodePlayground({ onBack }: ScriptNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <ScriptNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface ScriptVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  sceneSlug: string;
  character: string;
  dialogue: string;
  actionBeat: string;
  audioStemReady: boolean;
  tone: string;
  pauseSec: number;
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function ScriptNodePlaygroundContent({ onBack }: ScriptNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 3: SCRIPT / SCREENPLAY)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("script-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("script-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<ScriptVariantData[]>([
    {
      id: "script-var-1",
      label: "v1.0",
      status: "Active",
      title: "Scene 01 · Derelict Subway Descent",
      sceneSlug: "EXT. DERELICT SUBWAY - NIGHT",
      character: "KAEL (WHISPER)",
      dialogue:
        "The signal... it's pulsing under the grid. If the power drops before we clear the gates, nobody leaves.",
      actionBeat:
        "Water drips through rusted rebar into deep conduit puddles. Kael crouches beside the decommissioned turnstile, wiping rain from his ocular display.",
      audioStemReady: true,
      tone: "Urgent / Breathless",
      pauseSec: 0.6,
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Primary take · Tense dialogue beat with whispered acoustic stem",
    },
    {
      id: "script-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Scene 01 · Roof Skybridge Breached",
      sceneSlug: "EXT. SKYBRIDGE 04 - NIGHT",
      character: "KAEL (SHOUTING)",
      dialogue:
        "They've locked the mag-rail! Jump on my mark or take the blast!",
      actionBeat:
        "High winds whip sideways across the wet ferroconcrete. Gunship searchlights slice through torrential neon rain as sparks shower from severed transformers.",
      audioStemReady: false,
      tone: "High Tension / Adrenaline",
      pauseSec: 0.2,
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "Alternate take · High-energy action shout with environmental cues",
    },
    {
      id: "script-var-3",
      label: "v2.0",
      status: "Draft",
      title: "Scene 01 · Club Elysium Infiltration",
      sceneSlug: "INT. CLUB ELYSIUM - VIP LOUNGE",
      character: "KAEL (CALM / SMOOTH)",
      dialogue:
        "Pardon the intrusion. I believe your executive security node was expecting me.",
      actionBeat:
        "Holographic smoke coils around velvet banquettes. Kael adjusts his tailored collar, eyes locked on the syndicate terminal behind tinted glass.",
      audioStemReady: true,
      tone: "Suave / Deceptive",
      pauseSec: 1.0,
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Espionage take · Low-key psychological manipulation dialogue",
    },
  ]);

  // Inline Rename Editing State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  // ASCII Background States (Emerald / Mint Stage 3 Theme default: hue 155)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("36");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(155); // 155 = Emerald / Mint (Script Stage)
  const asciiSaturation = "75%";

  // Common Node Interaction States
  const [isDimmed, setIsDimmed] = useState(false);
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [staleReason] = useState("Upstream Story treatment beat modified");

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
        stage: "script",
        title: activeVariant.title,
        prompt: activeVariant.dialogue,
        plannedDurationSec: 4.5,
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
        versionLabel: "v1.0",
        position: { x: 0, y: 0 },
        metadata: { createdAt: new Date().toISOString() },
        artifacts: {
          textContent: activeVariant.actionBeat,
          audioUrl: activeVariant.audioStemReady ? "mock-stem.wav" : undefined,
          metadata: {
            voicePreset: "narrator_daniel",
            speakerCast: activeVariant.character,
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
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active script take`);
  };

  // Action: Branch / Duplicate Variant
  const handleBranchVariant = (sourceId?: string) => {
    const src = variantsList.find((v) => v.id === sourceId) || activeVariant;
    const nextVerIndex = variantsList.length + 1;
    const newId = `script-var-${Date.now()}`;
    const newVariant: ScriptVariantData = {
      ...src,
      id: newId,
      label: `v1.${nextVerIndex}`,
      status: "Candidate",
      title: `${src.title} (Take ${nextVerIndex})`,
      logSummary: `Branched from ${src.label}`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    setSelectedCardId(newId);
    showToast(`Branched new candidate ${newVariant.label}`);
  };

  // Action: Rename Title Commit
  const handleCommitRename = (variantId: string) => {
    if (titleDraft.trim()) {
      setVariantsList((prev) =>
        prev.map((v) =>
          v.id === variantId ? { ...v, title: titleDraft.trim() } : v
        )
      );
      showToast("Updated script scene title");
    }
    setEditingTitleId(null);
  };

  // =========================================================================
  // RENDER APPROVED SCRIPT NODE CARD (STAGE 3: EMERALD / MINT THEME)
  // =========================================================================
  const renderRedesignedCard = (
    variant: ScriptVariantData,
    customWidth?: number,
    forceActiveState?: boolean,
    forceSelectedState?: boolean
  ) => {
    const isActive = forceActiveState !== undefined ? forceActiveState : variant.id === activeVariantId;
    const isSelected = forceSelectedState !== undefined ? forceSelectedState : selectedCardId === variant.id;
    const isFullScope = asciiScope === "full";
    const isEditingTitle = editingTitleId === variant.id;

    const getCardBorder = () => {
      if (isSelected) {
        return "border-emerald-400/80 ring-2 ring-emerald-400/40 shadow-[0_0_24px_rgba(52,211,153,0.22)]";
      }
      if (isActive) {
        return "border-emerald-400/60 ring-1 ring-emerald-400/30 shadow-[0_0_16px_rgba(52,211,153,0.16)]";
      }
      return "border-white/[0.08] hover:border-white/20";
    };

    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        style={{ width: customWidth ?? 320 }}
        className={cn(
          "group relative select-none overflow-visible rounded-xl border text-zinc-100 transition-all duration-200 cursor-pointer shadow-xl",
          "bg-gradient-to-b from-emerald-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl",
          getCardBorder(),
          isDimmed && "opacity-50"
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
          <div className="relative z-10 flex items-center justify-between border-b border-emerald-500/25 bg-emerald-500/15 px-3 py-1 font-mono text-[9.5px] text-emerald-200 rounded-t-xl">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="size-3 text-emerald-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-emerald-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-emerald-100 hover:bg-emerald-500/40"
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300 shadow-xs shrink-0">
              <FileText className="size-3" />
              <span>Script</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label (Same Color as Node) */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="emerald"
                stage="script"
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
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-300 transition active:scale-95"
              title="Branch new script take"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-emerald-400/50 bg-emerald-400/25 text-emerald-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white"
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete script variant ${variant.label}?`)) {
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
                  className="h-7 w-full rounded-md border border-emerald-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400/50"
                />
                <button
                  type="button"
                  onClick={() => handleCommitRename(variant.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-400 text-black hover:bg-emerald-300 transition active:scale-95 shadow-xs"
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
                    className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-emerald-200 transition truncate"
                    title="Double-click to rename"
                  >
                    {variant.title}
                  </h3>
                  <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 border border-white/5">
                    {variant.tone}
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

          {/* Screenplay & Dialogue Beat Box */}
          <div
            className={cn(
              "rounded-lg border border-white/[0.08] p-3 space-y-2 transition-colors",
              isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
            )}
          >
            {/* Slugline & Stem Ready Pill */}
            <div className="flex items-center justify-between font-mono text-[9px]">
              <span className="font-bold text-emerald-400/90 tracking-wider truncate">
                {variant.sceneSlug}
              </span>
              {variant.audioStemReady && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8px] font-semibold text-emerald-300 border border-emerald-500/25 shrink-0">
                  <Volume2 className="size-2.5 text-emerald-400" />
                  <span>STEM READY</span>
                </span>
              )}
            </div>

            {/* Action Beat Narrative */}
            <p className="text-[10.5px] leading-relaxed text-zinc-300/90 font-sans">
              {variant.actionBeat}
            </p>

            {/* Character Dialogue Block */}
            <div className="border-l-2 border-emerald-400/70 pl-2.5 py-0.5 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                  {variant.character}
                </span>
                <span className="font-mono text-[8.5px] text-zinc-400">
                  ({variant.pauseSec}s pause)
                </span>
              </div>
              <p className="text-[11.5px] italic leading-relaxed text-zinc-100 font-sans">
                "{variant.dialogue}"
              </p>
            </div>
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
                className="[&_select]:bg-black/85 [&_select]:text-emerald-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
              />
            </div>
            <span className="text-[9px] font-mono text-zinc-400 shrink-0">
              {variant.label}
            </span>
          </div>
        </div>

        {/* Output Port: Spawn Next Stage (Stage 4: Scene) */}
        <div
          className="nodrag nopan absolute -right-3 top-1/2 -translate-y-1/2 z-30"
          onClick={(e) => {
            e.stopPropagation();
            showToast("Connecting to Stage 4: Scene Node");
          }}
        >
          <div
            className="flex size-6 items-center justify-center rounded-full border border-emerald-400/60 bg-zinc-950 text-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.3)] hover:scale-110 hover:bg-emerald-400 hover:text-black transition cursor-pointer"
            title="Add Scene (Stage 4)"
          >
            <Plus className="size-3.5 stroke-[2.5]" />
          </div>
        </div>
      </article>
    );
  };

  // =========================================================================
  // RENDER CURRENT / LEGACY SCRIPT NODE CARD (FOR DIRECT COMPARISON)
  // =========================================================================
  const renderCurrentCard = () => {
    return (
      <div className="relative">
        <GraphNodeCard
          kind="script"
          stage="script"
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
            <ScriptBeatPreview
              text={activeVariant.dialogue}
              hasAudio={activeVariant.audioStemReady}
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
          ports={[{ id: "out", name: "Scene", direction: "output", connectable: true }]}
          childrenTypes={graphChildren.script}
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
      activeScriptVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-emerald-400/15 px-3 py-1 font-mono text-[10px] font-bold text-emerald-300 uppercase tracking-wider border border-emerald-400/30 shadow-xs">
              Active State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, false)}
          </div>
        );
      },

      // State 2: Candidate Variant (v1.1)
      candidateScriptVariant: () => {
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
      selectedScriptVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-emerald-400/20 px-3 py-1 font-mono text-[10px] font-bold text-emerald-300 uppercase tracking-wider border border-emerald-400/30 shadow-xs">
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
        id: "active-script-variant",
        type: "activeScriptVariant",
        position: { x: 30, y: 70 },
        data: {},
      },
      {
        id: "candidate-script-variant",
        type: "candidateScriptVariant",
        position: { x: 410, y: 70 },
        data: {},
      },
      {
        id: "selected-script-variant",
        type: "selectedScriptVariant",
        position: { x: 790, y: 70 },
        data: {},
      },
      {
        id: "legacy-script-variant",
        type: "legacyNode",
        position: { x: 1170, y: 70 },
        data: {},
      },
    ],
    []
  );

  return (
    <div className="relative flex h-full w-full bg-[#080b0f] text-zinc-100 overflow-hidden font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border border-emerald-400/40 bg-zinc-950/95 px-4 py-2.5 text-xs font-semibold text-emerald-300 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          <Sparkles className="size-3.5 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ===================================================================
          LEFT CONTROLLER PANEL (1 TAB: STATE VARIANTS & SCRIPT ENGINE)
          =================================================================== */}
      <aside className="relative z-20 flex w-88 flex-col border-r border-white/[0.08] bg-black/60 backdrop-blur-2xl shrink-0">
        {/* Top Header of Left Pane */}
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-400 font-mono font-black text-xs text-black shadow-md">
              03
            </span>
            <div>
              <h2 className="text-xs font-black tracking-wider uppercase text-zinc-100 flex items-center gap-1.5">
                <span>Script Node Lab</span>
                <span className="rounded bg-emerald-400/20 px-1.5 py-0.2 font-mono text-[9px] text-emerald-300 border border-emerald-400/30">
                  Stage 03
                </span>
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Screenplay · Dialogue · Stem Audio · Emerald
              </p>
            </div>
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
              title="Return to gallery"
            >
              <ArrowLeft className="size-3" />
              <span>Back</span>
            </button>
          )}
        </div>

        {/* Single Dedicated Controller Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar text-xs">
          {/* Active Pipeline Status Banner */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase font-bold text-emerald-400 tracking-wider">
                Active Script Take
              </span>
              <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-300 border border-emerald-400/30">
                {activeVariant.label}
              </span>
            </div>
            <p className="text-[11px] font-medium text-zinc-200 line-clamp-1">
              {activeVariant.title}
            </p>
            <p className="text-[10px] text-zinc-400 italic line-clamp-1">
              "{activeVariant.dialogue}"
            </p>
          </div>

          {/* Screenplay Content Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Screenplay Beat Editor
              </label>
              <span className="text-[9.5px] font-mono text-zinc-500">
                Editing: {activeVariant.label}
              </span>
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Scene Heading (Slugline)
              </label>
              <input
                type="text"
                value={activeVariant.sceneSlug}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, sceneSlug: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-emerald-300 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Character Cue
              </label>
              <input
                type="text"
                value={activeVariant.character}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, character: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Spoken Dialogue Line
              </label>
              <textarea
                rows={3}
                value={activeVariant.dialogue}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, dialogue: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs italic text-zinc-100 focus:border-emerald-400 focus:outline-none leading-relaxed"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Action Beat Description
              </label>
              <textarea
                rows={2}
                value={activeVariant.actionBeat}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, actionBeat: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 text-[11px] text-zinc-300 focus:border-emerald-400 focus:outline-none leading-relaxed"
              />
            </div>

            {/* Audio Stem Toggle */}
            <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.02] p-2.5">
              <div className="flex items-center gap-2">
                <Volume2 className="size-4 text-emerald-400" />
                <div>
                  <div className="font-semibold text-zinc-200 text-xs">Audio Stem Ready</div>
                  <div className="text-[9px] text-zinc-400">Synthesize dialogue voice track</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id
                        ? { ...v, audioStemReady: !v.audioStemReady }
                        : v
                    )
                  );
                }}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out",
                  activeVariant.audioStemReady ? "bg-emerald-400" : "bg-zinc-700"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block size-4 transform rounded-full bg-black shadow-lg ring-0 transition duration-200 ease-in-out",
                    activeVariant.audioStemReady ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
          </div>

          {/* Model Engine Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono block">
              Model Engine
            </label>
            <div className="rounded-lg border border-white/[0.08] bg-black/40 p-2.5">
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
            </div>
          </div>

          {/* ASCII Appearance Controls (Leva Sync) */}
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 font-mono flex items-center gap-1.5">
                <span>ASCII Atmosphere</span>
                <span className="text-[9px] font-normal text-zinc-400">(Emerald #34d399)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAsciiHue(155);
                  setAsciiDepth(0.85);
                  setAsciiKind("36");
                  setAsciiMotion("running");
                  showToast("Reset ASCII atmosphere to default Emerald");
                }}
                className="text-[9px] font-mono text-zinc-400 hover:text-emerald-300 transition"
              >
                Reset
              </button>
            </div>

            {/* Scope Toggle */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Background Scope
              </label>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
                <button
                  type="button"
                  onClick={() => setAsciiScope("full")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "full"
                      ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/40 font-bold"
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
                      ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  📦 Footer Only
                </button>
              </div>
            </div>

            {/* Scene Preset Buttons */}
            <div>
              <div className="flex items-center justify-between pb-1">
                <label className="text-[10px] font-mono text-zinc-400 uppercase">
                  ASCII Scene Preset
                </label>
                <span className="text-[9px] font-mono text-emerald-300 font-bold uppercase">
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
                        ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <span>{v.label}</span>
                    <span className="text-[8px] opacity-60 font-normal">{v.tag}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Motion & Depth */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] font-mono text-zinc-400 block mb-1">Motion</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAsciiMotion("running")}
                    className={cn(
                      "flex-1 rounded px-1.5 py-1 text-center font-mono text-[9px] border",
                      asciiMotion === "running"
                        ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/40 font-bold"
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
                        ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    Static
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                  <span>Depth</span>
                  <span className="text-emerald-300">{asciiDepth.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.2"
                  max="1.5"
                  step="0.05"
                  value={asciiDepth}
                  onChange={(e) => setAsciiDepth(parseFloat(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Hue Slider */}
            <div>
              <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                <span>Palette Hue (Stage 3 Emerald)</span>
                <span className="text-emerald-300">{asciiHue}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="360"
                step="5"
                value={asciiHue}
                onChange={(e) => setAsciiHue(parseInt(e.target.value, 10))}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Quick Simulation Toggles */}
          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono block">
              Node States Simulation
            </label>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
              <button
                type="button"
                onClick={() => setIsStale(!isStale)}
                className={cn(
                  "rounded px-2 py-1.5 border text-center transition",
                  isStale
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold"
                    : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                )}
              >
                ⚠️ Stale Upstream
              </button>
              <button
                type="button"
                onClick={() => setIsDimmed(!isDimmed)}
                className={cn(
                  "rounded px-2 py-1.5 border text-center transition",
                  isDimmed
                    ? "bg-white/20 text-white border-white/30 font-bold"
                    : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                )}
              >
                🌫️ Dimmed
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ===================================================================
          MAIN CANVAS VIEWPORT (STATE VARIANTS CANVAS)
          =================================================================== */}
      <main className="relative flex-1 h-full w-full overflow-hidden">
        {/* Top Floating Control Pill */}
        <div className="absolute top-4 left-6 z-30 flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/75 px-3.5 py-1.5 backdrop-blur-xl shadow-lg">
            <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-mono text-xs font-semibold text-zinc-200">
              Stage 3 Script Canvas
            </span>
            <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300 border border-emerald-400/30">
              1 View · 4 State Variants
            </span>
          </div>

          {/* Canvas Background Style */}
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/60 p-1 backdrop-blur-md">
            {(["dots", "grid", "plain"] as const).map((bg) => (
              <button
                key={bg}
                type="button"
                onClick={() => setCanvasBg(bg)}
                className={cn(
                  "rounded-lg px-2 py-0.5 font-mono text-[9px] capitalize transition",
                  canvasBg === bg ? "bg-white/15 text-white font-bold" : "text-zinc-400 hover:text-white"
                )}
              >
                {bg}
              </button>
            ))}
          </div>
        </div>

        {/* Floating HUD Overlay if opened */}
        {isHudOpen && (
          <div className="absolute top-8 left-8 z-50">
            <ScriptFloatingHud
              node={mockProject.nodes[activeVariant.id]}
              project={mockProject}
              onUpdateProject={() => {}}
              onClose={() => setIsHudOpen(false)}
            />
          </div>
        )}

        {/* ReactFlow Interactive Canvas */}
        <ReactFlow
          nodes={flowNodes}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.35 }}
          minZoom={0.3}
          maxZoom={1.8}
          proOptions={{ hideAttribution: true }}
          className="bg-[#080b0f]"
        >
          {canvasBg === "dots" && (
            <Background gap={24} size={1.2} color="rgba(255, 255, 255, 0.08)" />
          )}
          {canvasBg === "grid" && (
            <Background gap={28} size={1} color="rgba(255, 255, 255, 0.05)" />
          )}
          <Controls className="!border-white/10 !bg-zinc-950/80 !fill-white/70" />
        </ReactFlow>
      </main>
    </div>
  );
}
