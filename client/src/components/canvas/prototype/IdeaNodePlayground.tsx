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
  Lightbulb,
  Plus,
  Sliders,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeCard } from "../graph/GraphNodeCard";
import { GraphNodePorts } from "../graph/GraphNodePorts";
import { GraphNodeActions } from "../graph/GraphNodeActions";
import { GraphNodeModel } from "../graph/GraphNodeControls";
import { graphChildren } from "../graph/graphCreation";
import { PromptTextPreview } from "../graph/StagePreviews";
import { IdeaFloatingHud } from "../hud/IdeaFloatingHud";
import type { ModelEngine, VersionNode, FilmProject } from "../../../types";

export interface IdeaNodePlaygroundProps {
  onBack?: () => void;
}

export function IdeaNodePlayground({ onBack }: IdeaNodePlaygroundProps) {
  // Wrap in ReactFlowProvider so all React Flow hooks (useStoreApi, useUpdateNodeInternals, etc.) are available
  return (
    <ReactFlowProvider>
      <IdeaNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

function IdeaNodePlaygroundContent({ onBack }: IdeaNodePlaygroundProps) {
  // =========================================================================
  // NODE STATE (ALL CURRENT REAL FUNCTIONALITIES)
  // =========================================================================
  const [title, setTitle] = useState("A Mysterious Signal From Sector 7");
  const [prompt, setPrompt] = useState(
    "A lone scavenger intercepts a high-frequency broadcast buried inside deep orbital noise, leading to an abandoned relay station."
  );
  const [thesisText] = useState(
    "The premise explores isolation, analog technologies in a high-tech dystopia, and the paranoia of discovering you are not alone."
  );
  const [modelEngine, setModelEngine] = useState<ModelEngine>("antigravity-cli");
  const [modelName] = useState("gemini-2.0-flash");

  // ASCII Art Background States (Exact Homepage / New Project Wizard Engine)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("36");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(38); // 38 = Amber Gold (matching Idea stage)
  const [asciiSaturation, setAsciiSaturation] = useState<string>("76%");

  // Interaction & UI States
  const [isSelected, setIsSelected] = useState(true);
  const [isDimmed, setIsDimmed] = useState(false);
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [staleReason] = useState("Upstream premise modified");
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);

  // Playground Design Mode: 'split' (All 3) vs 'full' vs 'footer' vs 'legacy'
  const [designVariant, setDesignVariant] = useState<"split" | "full" | "footer" | "legacy">("split");
  const [canvasBg, setCanvasBg] = useState<"grid" | "dots" | "plain">("dots");

  // Mock project object for HUD compatibility
  const mockProject: FilmProject = {
    id: "proj-playground",
    name: "Playground Project",
    projectRoot: "/tmp/playground",
    aspectRatio: "16:9",
    targetDurationSec: 60,
    fps: 24,
    revision: 1,
    scenes: [],
    styleMarkdown: "",
    styleTokens: {},
    nodes: {
      "node-idea-1": {
        id: "node-idea-1",
        stage: "ideation",
        type: "source.concept",
        title,
        prompt,
        modelEngine,
        modelName,
        colorTag: undefined,
        artifacts: { textContent: thesisText },
        parentId: null,
        versionLabel: "v1.0",
        metadata: { createdAt: new Date().toISOString(), status: "ready" },
        position: { x: 0, y: 0 },
      },
    },
    timelines: {},
  };

  const currentVersionNode: VersionNode = {
    id: "node-idea-1",
    stage: "ideation",
    type: "source.concept",
    title,
    prompt,
    modelEngine,
    modelName,
    colorTag: undefined,
    artifacts: { textContent: thesisText },
    parentId: null,
    versionLabel: "v1.0",
    metadata: { createdAt: new Date().toISOString(), status: "ready" },
    position: { x: 0, y: 0 },
  };

  const handleCommitRename = () => {
    if (titleDraft.trim()) setTitle(titleDraft.trim());
    setIsEditingTitle(false);
  };

  // =========================================================================
  // REDESIGNED IDEA CARD (Pins 1 & 11 Inspired - Cleaned & Refined)
  // =========================================================================
  const renderRedesignedCard = (scopeOverride?: "full" | "footer") => {
    const activeScope = scopeOverride ?? asciiScope;
    const isFullScope = activeScope === "full";

    return (
      <article
        onClick={() => setIsSelected(true)}
        className={cn(
          "group relative w-80 rounded-xl border transition-all duration-200 select-none overflow-visible shadow-xl",
          isSelected
            ? "border-amber-400/80 shadow-[0_0_24px_rgba(251,191,36,0.18)] ring-2 ring-amber-400/40"
            : "border-white/[0.08] hover:border-white/20",
          isDimmed && "opacity-60",
          "bg-gradient-to-b from-amber-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl"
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
          <div className="relative z-10 flex items-center justify-between border-b border-amber-500/20 bg-amber-500/15 px-3 py-1 font-mono text-[9.5px] text-amber-300 rounded-t-xl">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="size-3 text-amber-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-amber-200 hover:bg-amber-500/40"
            >
              Sync
            </button>
          </div>
        )}

        {/* Header Strip: Stage Badge on Left, Open HUD & Delete on Right */}
        <header
          className={cn(
            "relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2",
            isFullScope && "bg-black/40 backdrop-blur-xs rounded-t-xl"
          )}
        >
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-amber-300 shadow-xs">
              <Lightbulb className="size-3" />
              <span>Idea</span>
            </span>
          </div>

          {/* Header Right: Open HUD & Delete */}
          <div
            className="flex items-center gap-1 nodrag nopan"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-amber-400/50 bg-amber-400/25 text-amber-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white"
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm("Delete this Idea node?")) {
                  alert("Idea node deleted");
                }
              }}
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/20 hover:text-red-300 transition active:scale-95"
              title="Delete node"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        </header>

        {/* Card Body */}
        <div className="relative z-10 p-3.5 space-y-2.5">
          {/* Title Area with inline Rename button */}
          <div>
            {isEditingTitle ? (
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCommitRename();
                    if (e.key === "Escape") setIsEditingTitle(false);
                  }}
                  autoFocus
                  className="h-7 w-full rounded-md border border-amber-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400/50"
                />
                <button
                  type="button"
                  onClick={handleCommitRename}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-amber-400 text-black hover:bg-amber-300 transition active:scale-95 shadow-xs"
                  title="Save title"
                >
                  <Check className="size-3.5 stroke-[2.5]" />
                </button>
              </div>
            ) : (
              <div className="group/title flex items-center justify-between gap-1.5">
                <h3
                  onDoubleClick={() => {
                    setTitleDraft(title);
                    setIsEditingTitle(true);
                  }}
                  className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-amber-200 transition truncate flex-1"
                  title="Double-click to rename"
                >
                  {title}
                </h3>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTitleDraft(title);
                    setIsEditingTitle(true);
                  }}
                  className="flex size-5 items-center justify-center rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/10 transition shrink-0 opacity-0 group-hover/title:opacity-100 focus:opacity-100"
                  title="Rename node"
                >
                  <Edit2 className="size-2.5" />
                </button>
              </div>
            )}
          </div>

          {/* Clean Premise Box */}
          <div
            className={cn(
              "rounded-lg border border-white/[0.08] p-3 transition-colors",
              isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
            )}
          >
            <p className="text-[11.5px] leading-relaxed text-zinc-300 font-sans">
              {prompt}
            </p>
          </div>
        </div>

        {/* Footer Container */}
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
          {/* If Footer-only scope, AsciiArt sits directly inside the footer container */}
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
                engine={modelEngine}
                model={modelName}
                onChange={async (newEng) => setModelEngine(newEng)}
                className="[&_select]:bg-black/85 [&_select]:text-amber-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
              />
            </div>
          </div>
        </div>

        {/* Child Growth Port Handle */}
        <div className="absolute -right-3 top-1/2 -translate-y-1/2 flex items-center justify-center z-30">
          <div
            className="flex size-6 items-center justify-center rounded-full border border-amber-400/80 bg-zinc-950 text-amber-300 shadow-md hover:scale-110 hover:border-amber-300 hover:bg-amber-400 hover:text-black transition cursor-pointer"
            title="Add Next Stage (Develop story)"
            onClick={(e) => {
              e.stopPropagation();
              alert("Spawn next stage: Develop story");
            }}
          >
            <Plus className="size-3.5 stroke-[2.5]" />
          </div>
        </div>
      </article>
    );
  };

  // =========================================================================
  // CURRENT LEGACY IDEA CARD (Existing Codebase)
  // =========================================================================
  const renderCurrentCard = () => {
    return (
      <div className="relative">
        <GraphNodeCard
          kind="idea"
          stage="ideation"
          title={title}
          colorTag={undefined}
          selected={isSelected}
          isDimmed={isDimmed}
          isHudOpen={isHudOpen}
          isStale={isStale}
          staleReason={staleReason}
          onResyncStale={() => setIsStale(false)}
          onEdit={() => setIsHudOpen(!isHudOpen)}
          onSelect={() => setIsSelected(true)}
          isEditingTitle={isEditingTitle}
          titleDraft={titleDraft}
          onChangeTitleDraft={setTitleDraft}
          onCommitRename={handleCommitRename}
          onCancelRename={() => setIsEditingTitle(false)}
          body={
            <PromptTextPreview
              text={prompt}
              label="Core Premise"
              placeholder="Enter core idea or premise..."
            />
          }
          footer={
            <GraphNodeModel
              engine={modelEngine}
              model={modelName}
              onChange={async (newEng) => setModelEngine(newEng)}
            />
          }
          actions={
            <GraphNodeActions
              secondary={[
                {
                  label: "Rename",
                  icon: Edit2,
                  run: () => {
                    setTitleDraft(title);
                    setIsEditingTitle(true);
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
          variants={false}
          ports={[{ id: "out", name: "Develop", direction: "output", connectable: true }]}
          childrenTypes={graphChildren.ideation}
          onAdd={(stage) => alert(`Spawn next stage: ${stage}`)}
        />
      </div>
    );
  };

  // =========================================================================
  // REACT FLOW NODES & TYPES
  // =========================================================================
  const nodeTypes = useMemo(
    () => ({
      legacyNode: () => (
        <div className="flex flex-col items-center space-y-2">
          <span className="rounded-full bg-zinc-800 px-3 py-1 font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider border border-white/5 shadow-md">
            Current Legacy Card
          </span>
          {renderCurrentCard()}
        </div>
      ),
      redesignFooterNode: () => (
        <div className="flex flex-col items-center space-y-2">
          <span className="rounded-full bg-amber-400/20 px-3 py-1 font-mono text-[10px] font-bold text-amber-300 uppercase tracking-wider border border-amber-400/30 shadow-xs flex items-center gap-1.5">
            <span>Variant A: Footer Only ASCII</span>
            <span className="text-[8.5px] bg-amber-400/25 px-1 rounded text-amber-200">Footer Panel</span>
          </span>
          {renderRedesignedCard("footer")}
        </div>
      ),
      redesignFullNode: () => (
        <div className="flex flex-col items-center space-y-2">
          <span className="rounded-full bg-amber-400/25 px-3 py-1 font-mono text-[10px] font-bold text-amber-300 uppercase tracking-wider border border-amber-400/40 shadow-xs flex items-center gap-1.5">
            <span>Variant B: Full Node ASCII</span>
            <span className="text-[8.5px] bg-amber-400/30 px-1 rounded text-amber-200">Body + Footer</span>
          </span>
          {renderRedesignedCard("full")}
        </div>
      ),
    }),
    [
      title,
      prompt,
      modelEngine,
      modelName,
      isSelected,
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
      isEditingTitle,
      titleDraft,
    ]
  );

  const flowNodes: Node[] = useMemo(() => {
    if (designVariant === "split") {
      return [
        { id: "legacy-node", type: "legacyNode", position: { x: 30, y: 80 }, data: {} },
        { id: "redesign-footer-node", type: "redesignFooterNode", position: { x: 390, y: 80 }, data: {} },
        { id: "redesign-full-node", type: "redesignFullNode", position: { x: 750, y: 80 }, data: {} },
      ];
    }
    if (designVariant === "full") {
      return [
        { id: "redesign-full-node", type: "redesignFullNode", position: { x: 200, y: 80 }, data: {} },
      ];
    }
    if (designVariant === "footer") {
      return [
        { id: "redesign-footer-node", type: "redesignFooterNode", position: { x: 200, y: 80 }, data: {} },
      ];
    }
    return [
      { id: "legacy-node", type: "legacyNode", position: { x: 200, y: 80 }, data: {} },
    ];
  }, [designVariant, nodeTypes]);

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
          <span className="flex size-6 items-center justify-center rounded-md bg-amber-400 font-mono font-bold text-xs text-black">
            1
          </span>
          <div>
            <h1 className="text-xs font-bold text-zinc-100 uppercase tracking-wide">
              Idea Node Playground (Stage 1 / Genesis)
            </h1>
            <p className="text-[10px] text-zinc-400">
              Iterating on the Idea Node with live controls & existing functionality
            </p>
          </div>
        </div>

        {/* View Layout Switcher */}
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={() => setDesignVariant("split")}
            className={cn(
              "rounded-lg px-2.5 py-1 text-xs font-medium transition",
              designVariant === "split" ? "bg-white/15 text-white font-bold" : "text-zinc-400 hover:text-white"
            )}
          >
            Split (All 3 Variants)
          </button>
          <button
            type="button"
            onClick={() => setDesignVariant("full")}
            className={cn(
              "rounded-lg px-2.5 py-1 text-xs font-medium transition",
              designVariant === "full" ? "bg-amber-400/20 text-amber-300 font-bold border border-amber-400/30" : "text-zinc-400 hover:text-white"
            )}
          >
            Full Node ASCII
          </button>
          <button
            type="button"
            onClick={() => setDesignVariant("footer")}
            className={cn(
              "rounded-lg px-2.5 py-1 text-xs font-medium transition",
              designVariant === "footer" ? "bg-amber-400/20 text-amber-300 font-bold border border-amber-400/30" : "text-zinc-400 hover:text-white"
            )}
          >
            Footer ASCII Only
          </button>
          <button
            type="button"
            onClick={() => setDesignVariant("legacy")}
            className={cn(
              "rounded-lg px-2.5 py-1 text-xs font-medium transition",
              designVariant === "legacy" ? "bg-white/15 text-white font-bold" : "text-zinc-400 hover:text-white"
            )}
          >
            Legacy Card
          </button>
        </div>
      </header>

      {/* Main Split Layout: Left Controls Inspector + Right Live Canvas */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Side: Parameters & State Controller */}
        <aside className="w-80 border-r border-white/[0.08] bg-zinc-950/90 p-4 overflow-y-auto space-y-4 shrink-0 text-xs">
          <div>
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5 mb-2">
              <Sliders className="size-3.5 text-amber-400" />
              <span>Node State Controller</span>
            </h2>
            <p className="text-[10px] text-zinc-500 leading-relaxed">
              Tweak properties to test how the Idea node responds under all edge cases.
            </p>
          </div>

          {/* Title Draft Input */}
          <div className="space-y-1">
            <label className="text-[10px] font-mono text-zinc-400 uppercase">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
            />
          </div>

          {/* Premise Prompt Input */}
          <div className="space-y-1">
            <label className="text-[10px] font-mono text-zinc-400 uppercase">Core Premise (Prompt)</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className="w-full resize-none rounded-lg border border-white/10 bg-black/60 p-2 text-xs text-zinc-200 focus:border-amber-400 focus:outline-none leading-relaxed"
            />
          </div>

          {/* Model Engine Selector */}
          <div className="space-y-1">
            <label className="text-[10px] font-mono text-zinc-400 uppercase">Model Engine</label>
            <select
              value={modelEngine}
              onChange={(e) => setModelEngine(e.target.value as ModelEngine)}
              className="w-full rounded-lg border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
            >
              <option value="antigravity-cli">Antigravity CLI (Gemini 2.0 Flash)</option>
              <option value="claude-cli">Claude CLI (Sonnet 3.5)</option>
              <option value="codex-cli">Codex CLI</option>
              <option value="ollama">Ollama (Llama 3 Local)</option>
            </select>
          </div>

          {/* ASCII Background Variant Picker (Exact Homepage / Wizard System) */}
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
                      ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  🌌 Full Node (Body+Foot)
                </button>
                <button
                  type="button"
                  onClick={() => setAsciiScope("footer")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "footer"
                      ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  📦 Footer Only
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="text-[10px] font-mono text-zinc-400 uppercase">
                Homepage ASCII Scene
              </label>
              <span className="text-[9px] font-mono text-amber-300 font-bold uppercase">
                Kind {asciiKind}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
              {[
                { id: "36", label: "🌾 Living Meadow", tag: "Kind 36 (Default)" },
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
                      ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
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
                        ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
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
                        ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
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
                          ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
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
              <label className="text-[9px] font-mono text-zinc-400 block mb-1">Color Palette</label>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { label: "Amber", hue: 38, sat: "76%" },
                  { label: "Bronze", hue: 24, sat: "80%" },
                  { label: "Cobalt", hue: 215, sat: "76%" },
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
                        ? "bg-amber-400/20 text-amber-300 border-amber-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* State Toggles */}
          <div className="space-y-2 pt-2 border-t border-white/10 font-mono text-[10px]">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Selected State</span>
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => setIsSelected(e.target.checked)}
                className="accent-amber-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>HUD Open</span>
              <input
                type="checkbox"
                checked={isHudOpen}
                onChange={(e) => setIsHudOpen(e.target.checked)}
                className="accent-amber-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Dimmed State</span>
              <input
                type="checkbox"
                checked={isDimmed}
                onChange={(e) => setIsDimmed(e.target.checked)}
                className="accent-amber-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Stale / Invalidation</span>
              <input
                type="checkbox"
                checked={isStale}
                onChange={(e) => setIsStale(e.target.checked)}
                className="accent-amber-400"
              />
            </label>
          </div>

          {/* Canvas Background toggle */}
          <div className="pt-2 border-t border-white/10 space-y-1">
            <span className="text-[10px] font-mono text-zinc-400 uppercase">Canvas Background</span>
            <div className="flex gap-1">
              {(["dots", "grid", "plain"] as const).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setCanvasBg(bg)}
                  className={cn(
                    "rounded px-2 py-0.5 font-mono text-[9px] uppercase transition border",
                    canvasBg === bg ? "bg-white/15 text-white border-white/20" : "text-zinc-500 border-transparent hover:text-zinc-300"
                  )}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center / Right: Interactive ReactFlow Canvas */}
        <section className="flex-1 relative h-full w-full bg-zinc-950 overflow-hidden">
          {/* HUD Overlay if opened */}
          {isHudOpen && (
            <div className="absolute top-8 left-8 z-50">
              <IdeaFloatingHud
                node={currentVersionNode}
                project={mockProject}
                onUpdateProject={() => {}}
                onClose={() => setIsHudOpen(false)}
              />
            </div>
          )}

          <ReactFlow
            nodes={flowNodes}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.3}
            maxZoom={1.5}
            className="h-full w-full"
          >
            {canvasBg === "dots" && <Background color="#27272a" gap={20} size={1} />}
            {canvasBg === "grid" && <Background color="#27272a" gap={24} size={1.5} />}
            <Controls className="bg-zinc-900 border border-white/10 text-white rounded-lg shadow-xl" />
          </ReactFlow>
        </section>
      </div>
    </div>
  );
}
