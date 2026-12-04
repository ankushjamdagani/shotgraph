import { useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeft,
  BookOpen,
  Box,
  Camera,
  Clapperboard,
  Compass,
  FileText,
  Film,
  LayoutGrid,
  Lightbulb,
  PanelsTopLeft,
  Scissors,
  Sliders,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import { cn } from "../../ui/cn";
import {
  PrototypeIdeaCard,
  PrototypeStoryCard,
  PrototypeScriptCard,
  PrototypeSceneCard,
  PrototypeStoryboardCard,
  PrototypeShotCard,
  PrototypePrevisNode,
  PrototypeMotionTakeCard,
  PrototypeVideoTakeCard,
  PrototypeAssetCard,
  PrototypeMoodCard,
  PrototypeLookCard,
  PrototypeSoundCard,
  PrototypeVfxCard,
  PrototypeWorkingCutCard,
  PrototypeDynamicIslandPill,
  PrototypePipelineCard,
} from "./PrototypeNodeCards";
import { IdeaNodePlayground } from "./IdeaNodePlayground";
import { StoryNodePlayground } from "./StoryNodePlayground";
import { ScriptNodePlayground } from "./ScriptNodePlayground";
import { SceneNodePlayground } from "./SceneNodePlayground";
import { StoryboardNodePlayground } from "./StoryboardNodePlayground";
import { ShotNodePlayground } from "./ShotNodePlayground";
import { PrevisNodePlayground } from "./PrevisNodePlayground";
import { FootageNodePlayground } from "./FootageNodePlayground";
import { VfxNodePlayground } from "./VfxNodePlayground";
import { VideoNodePlayground } from "./VideoNodePlayground";
import { AssetPanelPrototypes } from "../../assets/AssetPanelPrototypes";
import { Suspense, lazy } from "react";

const ExperienceLab = lazy(() => import('./experience/ExperienceLab').then((module) => ({ default: module.ExperienceLab })));

const ProviderLab = lazy(() => import('./providers/ProviderLab').then((module) => ({ default: module.ProviderLab })));

const NodeDesignTools = import.meta.env.DEV
  ? lazy(() => import("../../../dev/NodeDesignTools.js"))
  : null;

// ============================================================================
// REACT FLOW WRAPPERS FOR WORKFLOW DAG VIEW
// ============================================================================
const flowNodeTypes = {
  ideaNode: () => <div className="nodrag"><PrototypeIdeaCard /></div>,
  storyNode: () => <div className="nodrag"><PrototypeStoryCard /></div>,
  scriptNode: () => <div className="nodrag"><PrototypeScriptCard /></div>,
  sceneNode: () => <div className="nodrag"><PrototypeSceneCard /></div>,
  storyboardNode: () => <div className="nodrag"><PrototypeStoryboardCard /></div>,
  previsNode: () => <div className="nodrag"><PrototypePrevisNode /></div>,
  takeNode: () => <div className="nodrag"><PrototypeVideoTakeCard /></div>,
  soundNode: () => <div className="nodrag"><PrototypeSoundCard /></div>,
  workingCutNode: () => <div className="nodrag"><PrototypeWorkingCutCard /></div>,
};

const initialDagNodes: Node[] = [
  { id: "1", type: "ideaNode", position: { x: 50, y: 150 }, data: {} },
  { id: "2", type: "storyNode", position: { x: 400, y: 120 }, data: {} },
  { id: "3", type: "scriptNode", position: { x: 780, y: 120 }, data: {} },
  { id: "4", type: "sceneNode", position: { x: 1160, y: 100 }, data: {} },
  { id: "5", type: "storyboardNode", position: { x: 1540, y: 80 }, data: {} },
  { id: "6", type: "previsNode", position: { x: 1940, y: 40 }, data: {} },
  { id: "7", type: "takeNode", position: { x: 2420, y: 60 }, data: {} },
  { id: "8", type: "soundNode", position: { x: 2420, y: 460 }, data: {} },
  { id: "9", type: "workingCutNode", position: { x: 2820, y: 180 }, data: {} },
];

const initialDagEdges: Edge[] = [
  { id: "e1-2", source: "1", target: "2", animated: true, style: { stroke: "#fbbf24", strokeWidth: 2 } },
  { id: "e2-3", source: "2", target: "3", animated: true, style: { stroke: "#38bdf8", strokeWidth: 2 } },
  { id: "e3-4", source: "3", target: "4", animated: true, style: { stroke: "#34d399", strokeWidth: 2 } },
  { id: "e4-5", source: "4", target: "5", animated: true, style: { stroke: "#a855f7", strokeWidth: 2 } },
  { id: "e5-6", source: "5", target: "6", animated: true, style: { stroke: "#60a5fa", strokeWidth: 2 } },
  { id: "e6-7", source: "6", target: "7", animated: true, style: { stroke: "#f59e0b", strokeWidth: 2 } },
  { id: "e4-8", source: "4", target: "8", animated: true, style: { stroke: "#34d399", strokeWidth: 2 } },
  { id: "e7-9", source: "7", target: "9", animated: true, style: { stroke: "#f43f5e", strokeWidth: 2.5 } },
  { id: "e8-9", source: "8", target: "9", animated: true, style: { stroke: "#34d399", strokeWidth: 2.5 } },
];

// ============================================================================
// MAIN PROTOTYPE PAGE COMPONENT
// ============================================================================
export interface NodePrototypesPageProps {
  onClose?: () => void;
}

export function NodePrototypesPage(props: NodePrototypesPageProps) {
  const lab = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("lab");
  if (lab === "providers") {
    return <Suspense fallback={<p className="p-6 text-sm text-text-muted">Loading provider lab…</p>}><ProviderLab /></Suspense>;
  }
  if (lab === "experience") {
    return <Suspense fallback={<p className="p-6 text-sm text-text-muted">Loading prototypes…</p>}><ExperienceLab /></Suspense>;
  }
  return (
    <ReactFlowProvider>
      <NodePrototypesPageContent {...props} />
    </ReactFlowProvider>
  );
}

function NodePrototypesPageContent({ onClose }: NodePrototypesPageProps) {
  const [activeTab, setActiveTab] = useState<
    "gallery" | "dag" | "comparison" | "playground" | "story-playground" | "script-playground" | "scene-playground" | "storyboard-playground" | "shot-playground" | "previs-playground" | "footage-playground" | "vfx-playground" | "video-playground" | "assets-lab"
  >("video-playground");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [themeMode, setThemeMode] = useState<"graphite" | "acrylic" | "amber" | "blue">("graphite");

  const categories = [
    { id: "all", label: "All Nodes (17)" },
    { id: "genesis", label: "Genesis & Ideation" },
    { id: "narrative", label: "Narrative & Script" },
    { id: "previs", label: "Previs & 3D Optics" },
    { id: "footage", label: "Footage & Generation" },
    { id: "post", label: "Audio & Post" },
    { id: "special", label: "Special States (Pins 2, 5, 8)" },
  ];

  const themeClasses = {
    graphite: "bg-[#090a0f] text-zinc-100",
    acrylic: "bg-[#10141d] text-zinc-100",
    amber: "bg-[#14100c] text-amber-50",
    blue: "bg-[#0a101f] text-blue-50",
  }[themeMode];

  return (
    <div className={cn("flex flex-col h-screen w-screen overflow-hidden font-sans select-none", themeClasses)}>
      {/* ================= TOP STUDIO LAB HEADER ================= */}
      <header className="flex h-14 items-center justify-between border-b border-white/[0.08] bg-black/60 px-5 backdrop-blur-xl z-50 shrink-0">
        <div className="flex items-center gap-4">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white transition active:scale-95"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Studio</span>
            </button>
          )}

          <a href="/prototypes?lab=experience" className="rounded-md border border-white/10 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10">
            Experience prototypes
          </a>
          <a href="/prototypes?lab=providers" className="rounded-md border border-white/10 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10">
            AI provider lab
          </a>

          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-amber-400 font-mono font-black text-xs text-black shadow-md">
              SG
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xs font-black tracking-wider uppercase text-zinc-100">
                  Shotgraph Node Redesign Lab
                </h1>
                <span className="rounded-full bg-amber-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-300 border border-amber-400/30">
                  12 Pinterest Pins Synthesis
                </span>
              </div>
              <p className="text-[10px] text-zinc-400">
                Hardware Dials · Stacked Takes · Cinematic Hero Viewports · Dynamic Island
              </p>
            </div>
          </div>
        </div>

        {/* View Mode Switcher */}
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={() => setActiveTab("assets-lab")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "assets-lab"
                ? "bg-white text-black shadow-xs font-bold"
                : "text-zinc-200 hover:text-white",
            )}
          >
            <PanelsTopLeft className="size-3.5" />
            <span>Assets UI Lab</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("video-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "video-playground"
                ? "bg-amber-400 text-black shadow-xs font-bold"
                : "text-amber-300 hover:text-white",
            )}
          >
            <Star className="size-3.5" />
            <span>10. Video Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vfx-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "vfx-playground"
                ? "bg-cyan-500 text-black shadow-xs font-bold"
                : "text-cyan-300 hover:text-white",
            )}
          >
            <Sparkles className="size-3.5" />
            <span>9. VFX Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("footage-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "footage-playground"
                ? "bg-rose-500 text-white shadow-xs font-bold"
                : "text-rose-300 hover:text-white",
            )}
          >
            <Film className="size-3.5" />
            <span>8. Footage Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("previs-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "previs-playground"
                ? "bg-amber-400 text-black shadow-xs font-bold"
                : "text-amber-300 hover:text-white",
            )}
          >
            <Box className="size-3.5" />
            <span>7. Previs Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("shot-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer",
              activeTab === "shot-playground"
                ? "bg-indigo-500 text-white shadow-xs font-bold"
                : "text-indigo-300 hover:text-white",
            )}
          >
            <Camera className="size-3.5" />
            <span>6. Shot Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("storyboard-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              activeTab === "storyboard-playground"
                ? "bg-blue-400 text-black shadow-xs font-bold"
                : "text-blue-300 hover:text-white"
            )}
          >
            <PanelsTopLeft className="size-3.5" />
            <span>5. Storyboard Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("scene-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              activeTab === "scene-playground"
                ? "bg-purple-400 text-black shadow-xs font-bold"
                : "text-purple-300 hover:text-white"
            )}
          >
            <Clapperboard className="size-3.5" />
            <span>4. Scene Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("script-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              activeTab === "script-playground"
                ? "bg-emerald-400 text-black shadow-xs font-bold"
                : "text-emerald-300 hover:text-white"
            )}
          >
            <FileText className="size-3.5" />
            <span>3. Script Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("story-playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              activeTab === "story-playground"
                ? "bg-sky-400 text-black shadow-xs font-bold"
                : "text-sky-300 hover:text-white"
            )}
          >
            <BookOpen className="size-3.5" />
            <span>2. Story Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("playground")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              activeTab === "playground"
                ? "bg-amber-400 text-black shadow-xs font-bold"
                : "text-amber-300 hover:text-white"
            )}
          >
            <Lightbulb className="size-3.5" />
            <span>1. Idea Playground</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("gallery")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition",
              activeTab === "gallery" ? "bg-white/15 text-white shadow-xs" : "text-zinc-400 hover:text-white"
            )}
          >
            <LayoutGrid className="size-3.5" />
            <span>Showcase Gallery</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("dag")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition",
              activeTab === "dag" ? "bg-white/15 text-white shadow-xs" : "text-zinc-400 hover:text-white"
            )}
          >
            <Compass className="size-3.5" />
            <span>Interactive Workflow Canvas</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("comparison")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition",
              activeTab === "comparison" ? "bg-white/15 text-white shadow-xs" : "text-zinc-400 hover:text-white"
            )}
          >
            <Sliders className="size-3.5" />
            <span>Side-by-Side Evolution</span>
          </button>
        </div>

        {/* Theme & Palette Switcher */}
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-zinc-400">Atmosphere:</span>
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 p-1">
            {[
              { id: "graphite", label: "Graphite", color: "bg-zinc-800" },
              { id: "acrylic", label: "Smoked Glass", color: "bg-slate-800" },
              { id: "amber", label: "Sunset", color: "bg-amber-900" },
              { id: "blue", label: "Hardware Blue", color: "bg-blue-900" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setThemeMode(t.id as any)}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-0.5 text-[9px] font-mono transition",
                  themeMode === t.id ? "bg-white/20 text-white font-bold" : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                <span className={cn("size-2 rounded-full", t.color)} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* ================= MAIN CONTENT VIEWPORT ================= */}
      <main className="flex-1 overflow-hidden relative">
        {/* TAB 0000: VIDEO / ASSEMBLY NODE PLAYGROUND (STAGE 10) */}
        {activeTab === "video-playground" && (
          <VideoNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB: ASSETS UI LAB */}
        {activeTab === "assets-lab" && <AssetPanelPrototypes />}

        {/* TAB 000: VFX NODE PLAYGROUND (STAGE 9) */}
        {activeTab === "vfx-playground" && (
          <VfxNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 00: FOOTAGE NODE PLAYGROUND (STAGE 8) */}
        {activeTab === "footage-playground" && (
          <FootageNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0: PREVIS NODE PLAYGROUND (STAGE 7) */}
        {activeTab === "previs-playground" && (
          <PrevisNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0A: SHOT NODE PLAYGROUND (STAGE 6) */}
        {activeTab === "shot-playground" && (
          <ShotNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0B: STORYBOARD NODE PLAYGROUND (STAGE 5) */}
        {activeTab === "storyboard-playground" && (
          <StoryboardNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0B: SCENE NODE PLAYGROUND (STAGE 4) */}
        {activeTab === "scene-playground" && (
          <SceneNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0B: SCRIPT NODE PLAYGROUND (STAGE 3) */}
        {activeTab === "script-playground" && (
          <ScriptNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0B: STORY NODE PLAYGROUND (STAGE 2) */}
        {activeTab === "story-playground" && (
          <StoryNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 0C: IDEA NODE PLAYGROUND (STAGE 1) */}
        {activeTab === "playground" && (
          <IdeaNodePlayground onBack={() => setActiveTab("gallery")} />
        )}

        {/* TAB 1: SHOWCASE GALLERY */}
        {activeTab === "gallery" && (
          <div className="h-full overflow-y-auto p-6 space-y-8">
            {/* Category Filter Pills */}
            <div className="flex items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setStageFilter(cat.id)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium transition border",
                      stageFilter === cat.id
                        ? "bg-amber-400 text-black border-amber-400 font-bold shadow-md"
                        : "bg-white/5 text-zinc-400 border-white/10 hover:bg-white/10 hover:text-zinc-100"
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[10px] text-zinc-400">
                17 Node Prototypes Active
              </span>
            </div>

            {/* STAGE SECTION 1: GENESIS & IDEATION */}
            {(stageFilter === "all" || stageFilter === "genesis") && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <Lightbulb className="size-4 text-amber-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Genesis, Ideation & Style DNA
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pins 1, 4, 11: Ambient Sunset Glow & Prompt Seeds)
                  </span>
                </div>
                <div className="flex flex-wrap gap-6 items-start">
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">1. Idea Node</span>
                    <PrototypeIdeaCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">2. Mood & Tone Node</span>
                    <PrototypeMoodCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">3. Visual Look Node</span>
                    <PrototypeLookCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">4. Asset Anchor Node</span>
                    <PrototypeAssetCard />
                  </div>
                </div>
              </section>
            )}

            {/* STAGE SECTION 2: NARRATIVE & SCRIPT */}
            {(stageFilter === "all" || stageFilter === "narrative") && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <BookOpen className="size-4 text-sky-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Narrative, Script & Pocket Scenes
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pins 2, 4, 10, 12: Inline Parameter Chips & Folder Pockets)
                  </span>
                </div>
                <div className="flex flex-wrap gap-6 items-start">
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">5. Story Premise Node</span>
                    <PrototypeStoryCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">6. Script Beat Node</span>
                    <PrototypeScriptCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">7. Scene Pocket Node</span>
                    <PrototypeSceneCard />
                  </div>
                </div>
              </section>
            )}

            {/* STAGE SECTION 3: PREVIS & 3D OPTICS */}
            {(stageFilter === "all" || stageFilter === "previs") && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <Camera className="size-4 text-indigo-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Previs, 3D Simulator & Camera Optics
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pins 3 & 9: Full-Bleed Viewport, Scrubber Tape & Focal Barrel)
                  </span>
                </div>
                <div className="flex flex-wrap gap-6 items-start">
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-amber-400 font-bold uppercase">
                      8. Previs 3D Simulator Node (Featured)
                    </span>
                    <PrototypePrevisNode />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">9. Shot Optics Node</span>
                    <PrototypeShotCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">10. Storyboard Stack Node</span>
                    <PrototypeStoryboardCard />
                  </div>
                </div>
              </section>
            )}

            {/* STAGE SECTION 4: FOOTAGE & GENERATION */}
            {(stageFilter === "all" || stageFilter === "footage") && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <Film className="size-4 text-rose-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Video Footage, Motion Vectors & Multi-Take Decks
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pins 6, 9, 12: Layered Card Deck & Full-Bleed Video Monitor)
                  </span>
                </div>
                <div className="flex flex-wrap gap-6 items-start">
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-rose-400 font-bold uppercase">
                      11. Video Take Node (Multi-Take Stack)
                    </span>
                    <PrototypeVideoTakeCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">12. Motion Take Trajectory</span>
                    <PrototypeMotionTakeCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">13. Pipeline Hook Node</span>
                    <PrototypePipelineCard />
                  </div>
                </div>
              </section>
            )}

            {/* STAGE SECTION 5: AUDIO & POST */}
            {(stageFilter === "all" || stageFilter === "post") && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <Scissors className="size-4 text-emerald-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Audio Stems, VFX & Master Working Cut
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pins 3, 5, 8: Hardware Audio EQ, Compute Status & DaVinci Assembly)
                  </span>
                </div>
                <div className="flex flex-wrap gap-6 items-start">
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">14. Sound Stem EQ Node</span>
                    <PrototypeSoundCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-zinc-400 uppercase">15. VFX Pass Node</span>
                    <PrototypeVfxCard />
                  </div>
                  <div>
                    <span className="block mb-1.5 font-mono text-[9px] text-amber-400 font-bold uppercase">
                      16. Master Working Cut Node
                    </span>
                    <PrototypeWorkingCutCard />
                  </div>
                </div>
              </section>
            )}

            {/* STAGE SECTION 6: SPECIAL STATES */}
            {(stageFilter === "all" || stageFilter === "special") && (
              <section className="space-y-3 pb-8">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2">
                  <Zap className="size-4 text-purple-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Dynamic Island & Workflow Automation
                  </h2>
                  <span className="text-[10px] font-mono text-zinc-500">
                    (Inspired by Pin 5 & Pin 8: Collapsed State Capsule & Telemetry Rails)
                  </span>
                </div>
                <div className="flex flex-wrap gap-8 items-center bg-black/40 border border-white/5 p-6 rounded-2xl">
                  <div>
                    <span className="block mb-2 font-mono text-[9px] text-zinc-400 uppercase">
                      17. Dynamic Island Collapsed Capsule
                    </span>
                    <PrototypeDynamicIslandPill />
                  </div>
                  <div className="max-w-md text-xs text-zinc-400 leading-relaxed font-sans">
                    <p className="font-semibold text-zinc-200 mb-1">
                      Adaptive Node States
                    </p>
                    When a node is minimized or background-rendering via ComfyUI / Three.js, it contracts from a full card into this tactile espresso capsule (Pin 5) with dot-matrix pulse telemetry, keeping the canvas uncluttered.
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: INTERACTIVE REACT FLOW DAG CANVAS */}
        {activeTab === "dag" && (
          <div className="h-full w-full">
            <ReactFlow
              nodes={initialDagNodes}
              edges={initialDagEdges}
              nodeTypes={flowNodeTypes}
              fitView
              fitViewOptions={{ padding: 0.15 }}
              minZoom={0.2}
              maxZoom={1.5}
              className="bg-zinc-950"
            >
              <Background color="#27272a" gap={24} size={1.5} />
              <Controls className="bg-zinc-900 border border-white/10 text-white rounded-lg shadow-xl" />
              <MiniMap
                className="bg-black/80 border border-white/10 rounded-lg"
                nodeColor="#f59e0b"
                maskColor="rgba(0, 0, 0, 0.7)"
              />
            </ReactFlow>
          </div>
        )}

        {/* TAB 3: SIDE-BY-SIDE EVOLUTION COMPARISON */}
        {activeTab === "comparison" && (
          <div className="h-full overflow-y-auto p-8 space-y-8 max-w-5xl mx-auto">
            <div className="text-center space-y-1">
              <h2 className="text-base font-bold text-zinc-100">Before & After: Node Architecture Evolution</h2>
              <p className="text-xs text-zinc-400">
                Comparing the previous flat graphite card with the new tactile card system.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-8 items-start">
              {/* BEFORE */}
              <div className="space-y-3 rounded-2xl border border-white/10 bg-black/40 p-5">
                <span className="inline-block rounded bg-zinc-800 px-2 py-0.5 font-mono text-[9px] font-bold text-zinc-400 uppercase">
                  Legacy Architecture
                </span>
                <ul className="space-y-1.5 text-xs text-zinc-400 list-disc list-inside">
                  <li>Uniform dark gray border with 12px radius.</li>
                  <li>Inner bordered media previews with awkward letterboxing.</li>
                  <li>Plain HTML range sliders and dropdown selects.</li>
                  <li>Variants hidden in plain text dropdown menu.</li>
                  <li>No standard telemetry or token counters.</li>
                </ul>
              </div>

              {/* AFTER */}
              <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-950/10 p-5">
                <span className="inline-block rounded bg-amber-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-300 uppercase border border-amber-400/30">
                  New Redesigned Architecture
                </span>
                <ul className="space-y-1.5 text-xs text-zinc-200 list-disc list-inside">
                  <li><strong>Full-Bleed Hero Viewports (Pin 9):</strong> Edge-to-edge media with floating glass buttons.</li>
                  <li><strong>Tape Deck Scrubber Ribbon (Pin 3):</strong> Tactile graduated frame ticks with active scrubber needle.</li>
                  <li><strong>Multi-Take Physical Decks (Pins 6 & 12):</strong> Layered shadow sheets fanning out behind.</li>
                  <li><strong>Inline Parameter Chips (Pin 4):</strong> Semantic tokens in natural language prompts.</li>
                  <li><strong>Dynamic Island State (Pin 5):</strong> Collapsed espresso capsule with dot-matrix LED meter.</li>
                </ul>
              </div>
            </div>

            {/* LIVE COMPARISON EXAMPLES */}
            <div className="grid grid-cols-2 gap-8 items-start pt-4 border-t border-white/10">
              <div>
                <span className="block mb-2 font-mono text-[10px] text-zinc-400">3D PREVIS (REDESIGNED)</span>
                <PrototypePrevisNode />
              </div>
              <div>
                <span className="block mb-2 font-mono text-[10px] text-zinc-400">VIDEO TAKE DECK (REDESIGNED)</span>
                <PrototypeVideoTakeCard />
              </div>
            </div>
          </div>
        )}
      </main>

      {NodeDesignTools && (
        <Suspense fallback={null}>
          <NodeDesignTools />
        </Suspense>
      )}
    </div>
  );
}
