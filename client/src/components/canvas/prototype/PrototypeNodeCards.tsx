import { useState } from "react";
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Compass,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  Mic,
  MoreHorizontal,
  Palette,
  PanelsTopLeft,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  User,
  Volume2,
  Zap,
} from "lucide-react";
import { cn } from "../../ui/cn";

// ============================================================================
// 1. REUSABLE REDESIGNED CARD SHELL & TACTILE SUB-COMPONENTS
// ============================================================================

/** Telemetry footer tag displaying duration, frames, aspect ratio & model engine */
export function NodeTelemetryStrip({
  duration = "3.2s",
  frames = "96f",
  ratio = "16:9",
  engine = "Antigravity CLI",
  statusColor = "text-emerald-400",
}: {
  duration?: string;
  frames?: string;
  ratio?: string;
  engine?: string;
  statusColor?: string;
}) {
  return (
    <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/30 px-3 py-1.5 font-mono text-[9px] tracking-wide text-zinc-400">
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1">
          <span className={cn("size-1.5 rounded-full bg-current", statusColor)} />
          <span>{duration}</span>
        </span>
        <span className="text-zinc-600">·</span>
        <span>{frames}</span>
        <span className="text-zinc-600">·</span>
        <span className="text-zinc-300 font-medium">{ratio}</span>
      </div>
      <div className="flex items-center gap-1 text-[8.5px] text-zinc-300">
        <Sparkles className="size-2.5 text-zinc-400" />
        <span className="truncate max-w-[90px]">{engine}</span>
      </div>
    </div>
  );
}

/** Stage badge matching Pin 8 categorized workflow pill */
export function StageCategoryPill({
  label,
  category = "Previs",
  color = "bg-amber-400/20 text-amber-300 border-amber-400/30",
  icon: Icon,
}: {
  label: string;
  category?: string;
  color?: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex items-center justify-between w-full">
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[8.5px] font-semibold uppercase tracking-wider",
            color
          )}
        >
          <Icon className="size-2.5" />
          <span>{category}</span>
        </span>
        <span className="truncate text-xs font-semibold text-zinc-100">{label}</span>
      </div>
      <div className="flex items-center gap-1 text-zinc-400">
        <button
          type="button"
          className="rounded p-1 hover:bg-white/10 hover:text-white transition"
          title="More actions"
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Interactive Radio / Film Scrubber Ribbon (Inspired by Pin 3) */
export function TapeDeckScrubber({
  currentSec,
  totalSec = 4.0,
  onChange,
}: {
  currentSec: number;
  totalSec?: number;
  onChange: (sec: number) => void;
}) {
  const percent = Math.min(100, Math.max(0, (currentSec / totalSec) * 100));
  return (
    <div className="relative select-none rounded-lg border border-white/[0.08] bg-black/60 p-2 font-mono">
      <div className="flex items-center justify-between text-[8px] text-zinc-400 mb-1">
        <span className="text-zinc-300">TIMECODE TAPE</span>
        <span className="text-amber-400 font-bold">
          00:0{currentSec.toFixed(1)}s / 00:0{totalSec.toFixed(1)}s
        </span>
      </div>
      {/* Tape graduation markings */}
      <div
        className="relative h-6 w-full cursor-ew-resize overflow-hidden rounded bg-zinc-950/80 border border-white/5"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = (e.clientX - rect.left) / rect.width;
          onChange(Number((pos * totalSec).toFixed(1)));
        }}
      >
        <div className="absolute inset-0 flex items-center justify-between px-2 text-[7px] text-zinc-600 pointer-events-none">
          <span>0s</span>
          <span>|</span>
          <span>1s</span>
          <span>|</span>
          <span>2s</span>
          <span>|</span>
          <span>3s</span>
          <span>|</span>
          <span>4s</span>
        </div>
        {/* Scrubber needle */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)] transition-all"
          style={{ left: `${percent}%` }}
        >
          <div className="size-2 -ml-[3px] rounded-full bg-amber-400" />
        </div>
      </div>
    </div>
  );
}

/** Floating acrylic glass action dock (Inspired by Pin 2) */
export function FloatingGlassDock({
  onPlay,
  isPlaying,
  onReset,
  onViewToggle,
  viewMode,
}: {
  onPlay?: () => void;
  isPlaying?: boolean;
  onReset?: () => void;
  onViewToggle?: () => void;
  viewMode?: string;
}) {
  return (
    <div className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 rounded-full border border-white/15 bg-zinc-900/90 px-2 py-1 shadow-2xl backdrop-blur-md">
      {onPlay && (
        <button
          type="button"
          onClick={onPlay}
          className="flex size-6 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 active:scale-95 transition"
          title={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? <Pause className="size-3 fill-current" /> : <Play className="size-3 fill-current" />}
        </button>
      )}
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="flex size-6 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white active:scale-95 transition"
          title="Reset"
        >
          <RotateCcw className="size-3" />
        </button>
      )}
      {onViewToggle && (
        <button
          type="button"
          onClick={onViewToggle}
          className="flex h-6 items-center gap-1 rounded-full px-2 text-[9px] font-mono font-medium text-zinc-300 hover:bg-white/10 active:scale-95 transition"
          title="Toggle View Mode"
        >
          <Camera className="size-2.5 text-amber-400" />
          <span>{viewMode ?? "Cam"}</span>
        </button>
      )}
    </div>
  );
}

/** Take Stack Visual Deck (Inspired by Pins 6 & 12) */
export function MultiTakeStackBadge({
  takes = ["Take A (Active)", "Take B", "Take C"],
  activeTake = 0,
  onSelectTake,
}: {
  takes?: string[];
  activeTake?: number;
  onSelectTake?: (index: number) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      {takes.map((take, idx) => (
        <button
          key={take}
          type="button"
          onClick={() => onSelectTake?.(idx)}
          className={cn(
            "rounded-md px-1.5 py-0.5 font-mono text-[8px] font-semibold transition border",
            idx === activeTake
              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-xs"
              : "bg-white/[0.04] text-zinc-400 border-white/[0.06] hover:bg-white/[0.08] hover:text-zinc-200"
          )}
        >
          T{idx + 1}
        </button>
      ))}
    </div>
  );
}

// ============================================================================
// 2. THE 17 REDESIGNED NODE PROTOTYPE CARDS
// ============================================================================

/** 1. IDEA NODE (Inspired by Pin 1 & Pin 11) */
export function PrototypeIdeaCard() {
  const [prompt, setPrompt] = useState("Rain-soaked neo-Tokyo alley at twilight");
  return (
    <article className="group relative w-72 rounded-2xl border border-amber-500/20 bg-gradient-to-b from-amber-500/10 via-zinc-950 to-zinc-950 p-4 shadow-xl backdrop-blur-sm transition-all hover:border-amber-500/40">
      <header className="mb-3">
        <StageCategoryPill
          category="Genesis"
          label="Idea / Premise"
          color="bg-amber-400/15 text-amber-300 border-amber-400/30"
          icon={Lightbulb}
        />
      </header>

      {/* Idea seed prompt input */}
      <div className="space-y-2 rounded-xl border border-white/[0.06] bg-black/40 p-3">
        <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
          <span className="flex items-center gap-1 text-amber-400">
            <Sparkles className="size-2.5" />
            <span>Seed Concept</span>
          </span>
          <span>esc to clear</span>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          className="w-full resize-none bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none leading-relaxed"
        />
        {/* Suggestion pills (Pin 11) */}
        <div className="flex flex-wrap gap-1 pt-1">
          {["Cyberpunk Noir", "Golden Hour", "Anamorphic"].map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setPrompt((p) => `${p}, ${chip}`)}
              className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[8.5px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
            >
              + {chip}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="0.0s" frames="1 premise" ratio="Freeform" engine="Gemini 2.0 Flash" />
      </div>
    </article>
  );
}

/** 2. STORY NODE (Inspired by Pin 4 & Pin 7) */
export function PrototypeStoryCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-sky-500/20 bg-zinc-950 p-4 shadow-xl hover:border-sky-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Narrative"
          label="The Courier's Arrival"
          color="bg-sky-400/15 text-sky-300 border-sky-400/30"
          icon={BookOpen}
        />
      </header>

      {/* Story summary with inline parameter chips (Pin 4) */}
      <div className="space-y-2 rounded-xl border border-white/[0.06] bg-zinc-900/60 p-3 text-xs leading-relaxed text-zinc-300">
        <p>
          Protagonist{" "}
          <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-1.5 py-0.5 font-medium text-sky-200 border border-sky-500/30">
            <User className="size-2.5" /> Kael
          </span>{" "}
          infiltrates the neon sector to deliver an encrypted drive before{" "}
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-1.5 py-0.5 font-medium text-rose-200 border border-rose-500/30">
            <Zap className="size-2.5" /> Grid Lockdown
          </span>
          .
        </p>
      </div>

      <div className="mt-3 flex items-center justify-between text-[10px] text-zinc-400">
        <span className="font-mono text-zinc-500">Act I · Scene 01-04</span>
        <span className="rounded bg-white/5 px-2 py-0.5 text-zinc-300 font-mono text-[9px]">3 Scenes linked</span>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="120s" frames="3 Beats" ratio="2.39:1" engine="Claude 3.5 Sonnet" />
      </div>
    </article>
  );
}

/** 3. SCRIPT BEAT NODE (Pins 2 & 4) */
export function PrototypeScriptCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-emerald-500/20 bg-zinc-950 p-4 shadow-xl hover:border-emerald-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Script"
          label="Dialogue Beat #02"
          color="bg-emerald-400/15 text-emerald-300 border-emerald-400/30"
          icon={FileText}
        />
      </header>

      <div className="rounded-xl border border-white/[0.06] bg-zinc-900/60 p-3 space-y-2">
        <div className="flex items-center justify-between font-mono text-[9px] text-zinc-400">
          <span className="text-emerald-400 font-bold uppercase">KAEL (O.S.)</span>
          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300 border border-emerald-500/20">
            STEM READY
          </span>
        </div>
        <p className="border-l-2 border-emerald-500/60 pl-2.5 text-xs italic text-zinc-200 leading-relaxed">
          "If the power grid drops before we clear the gates, nobody leaves this rooftop alive."
        </p>
        <div className="flex items-center gap-1.5 pt-1">
          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[8.5px] font-mono text-zinc-300">
            Tone: Urgent / Breathless
          </span>
          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[8.5px] font-mono text-zinc-300">
            Pause: 0.6s
          </span>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="4.2s" frames="Dialogue" ratio="Audio Sync" engine="ElevenLabs v3" />
      </div>
    </article>
  );
}

/** 4. SCENE NODE WITH POCKET FOLDER (Inspired by Pin 10 & Pin 12) */
export function PrototypeSceneCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-purple-500/30 bg-zinc-950 p-4 shadow-xl hover:border-purple-500/50 transition-all">
      {/* Folder Pocket Tab (Pin 10 & 12) */}
      <div className="absolute -top-3 left-4 flex items-center gap-1.5 rounded-t-lg border-t border-x border-purple-500/40 bg-purple-900/40 px-3 py-1 font-mono text-[9px] font-bold uppercase text-purple-300 shadow-md">
        <Clapperboard className="size-2.5" />
        <span>SCENE 04 · EXT. ROOFTOP</span>
      </div>

      <header className="mt-2 mb-3">
        <StageCategoryPill
          category="Scene"
          label="The Rainy Rooftop Extraction"
          color="bg-purple-400/15 text-purple-300 border-purple-400/30"
          icon={Clapperboard}
        />
      </header>

      {/* Peeking Shot Cards inside the Pocket (Pin 12) */}
      <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-black/50 p-2.5">
        <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
          <span>CONTAINED SHOTS (3)</span>
          <span className="text-purple-400 font-bold">14.5s TOTAL</span>
        </div>

        {[
          { id: "SH_01", title: "Wide Crane establishing", dur: "4.0s", status: "Covered" },
          { id: "SH_02", title: "Tight OTS on Kael's comms", dur: "3.5s", status: "Previs" },
          { id: "SH_03", title: "Tracking dolly down pipe", dur: "7.0s", status: "Ready" },
        ].map((shot) => (
          <div
            key={shot.id}
            className="flex items-center justify-between rounded-lg border border-white/5 bg-zinc-900/80 px-2 py-1.5 text-xs hover:border-purple-500/30 transition"
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-[9px] font-bold text-purple-300">{shot.id}</span>
              <span className="text-zinc-200 text-[11px] truncate">{shot.title}</span>
            </div>
            <span className="font-mono text-[9px] text-zinc-400">{shot.dur}</span>
          </div>
        ))}
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="14.5s" frames="3 Shots" ratio="16:9" engine="Director Engine" />
      </div>
    </article>
  );
}

/** 5. STORYBOARD STACK NODE (Pins 6 & 9) */
export function PrototypeStoryboardCard() {
  const [activeFrame, setActiveFrame] = useState(0);
  const frames = [
    { label: "Frame 01: Rain falling over city", camera: "Wide 24mm" },
    { label: "Frame 02: Kael slides under fence", camera: "Low Angle 35mm" },
    { label: "Frame 03: Reveal of drop ship in fog", camera: "Push-In 50mm" },
  ];
  return (
    <article className="group relative w-80 rounded-2xl border border-blue-500/25 bg-zinc-950 p-4 shadow-xl hover:border-blue-500/40 transition-all">
      {/* Visual stacked card effect behind (Pin 6) */}
      <div className="absolute -top-1.5 inset-x-3 h-3 rounded-t-xl bg-blue-950/60 border-t border-blue-500/20 -z-10" />
      <div className="absolute -top-3 inset-x-6 h-3 rounded-t-xl bg-blue-900/40 border-t border-blue-500/10 -z-20" />

      <header className="mb-2.5">
        <div className="flex items-center justify-between">
          <StageCategoryPill
            category="Storyboard"
            label="Keyframe Sequence"
            color="bg-blue-400/15 text-blue-300 border-blue-400/30"
            icon={PanelsTopLeft}
          />
        </div>
      </header>

      {/* Edge-to-edge sketch preview */}
      <div className="relative h-36 overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
        <div className="absolute inset-0 bg-gradient-to-tr from-blue-950/60 via-zinc-900 to-zinc-950 flex flex-col items-center justify-center p-3 text-center">
          <div className="size-8 rounded-full border border-blue-400/30 bg-blue-500/10 flex items-center justify-center mb-2">
            <PanelsTopLeft className="size-4 text-blue-300" />
          </div>
          <p className="text-xs font-semibold text-zinc-100">{frames[activeFrame].label}</p>
          <span className="mt-1 font-mono text-[9px] text-blue-400">{frames[activeFrame].camera}</span>
        </div>

        {/* Frame switcher pills */}
        <div className="absolute bottom-2 left-2 right-2 flex justify-between items-center bg-black/60 backdrop-blur-md px-2 py-1 rounded-md border border-white/10">
          <span className="font-mono text-[8px] text-zinc-400">FRAME {activeFrame + 1} / 3</span>
          <div className="flex gap-1">
            {frames.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setActiveFrame(i)}
                className={cn(
                  "size-2 rounded-full transition",
                  i === activeFrame ? "bg-blue-400 scale-125" : "bg-white/30 hover:bg-white/60"
                )}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="4.0s" frames="Keyframe A" ratio="2.39:1" engine="SDXL Flux" />
      </div>
    </article>
  );
}

/** 6. SHOT OPTICS & CAMERA MOTION NODE (Pins 3 & 8) */
export function PrototypeShotCard() {
  const [lens, setLens] = useState("35mm");
  return (
    <article className="group relative w-80 rounded-2xl border border-indigo-500/25 bg-zinc-950 p-4 shadow-xl hover:border-indigo-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Shot"
          label="Shot 02: Tracking Arc"
          color="bg-indigo-400/15 text-indigo-300 border-indigo-400/30"
          icon={Camera}
        />
      </header>

      {/* Tactile Hardware Lens Selector (Pin 3) */}
      <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/50 p-3 font-mono">
        <div className="flex items-center justify-between text-[9px] text-zinc-400">
          <span className="text-indigo-400 font-bold">FOCAL BARREL</span>
          <span>APERTURE T1.8</span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {["24mm", "35mm", "50mm", "85mm"].map((focal) => (
            <button
              key={focal}
              type="button"
              onClick={() => setLens(focal)}
              className={cn(
                "rounded-md py-1 text-center text-[10px] font-bold transition border",
                lens === focal
                  ? "bg-indigo-500/30 text-indigo-200 border-indigo-400/50 shadow-sm"
                  : "bg-white/[0.03] text-zinc-400 border-white/5 hover:bg-white/10"
              )}
            >
              {focal}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-300 pt-1 border-t border-white/5">
          <span className="text-zinc-500">Trajectory</span>
          <span className="font-semibold text-zinc-200">Crane 2.5m · Push-In 4m/s</span>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="3.8s" frames="92f" ratio="Anamorphic" engine="Virtual Rig" />
      </div>
    </article>
  );
}

/** 7. PREVIS 3D SIMULATOR NODE (The Pinnacle of Pins 3 & 9) */
export function PrototypePrevisNode() {
  const [currentSec, setCurrentSec] = useState(1.8);
  const [isPlaying, setIsPlaying] = useState(false);
  const [viewMode, setViewMode] = useState<"Viewfinder" | "God View">("Viewfinder");
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <article className="group relative w-96 rounded-2xl border border-amber-500/30 bg-zinc-950 shadow-2xl hover:border-amber-500/50 transition-all">
      {/* Full-bleed edge-to-edge 3D Viewport Hero (Pin 9) */}
      <div className="relative h-48 w-full overflow-hidden rounded-t-2xl border-b border-white/[0.08] bg-zinc-900">
        {/* Synthetic 3D viewport canvas backdrop */}
        <div className="absolute inset-0 bg-radial from-amber-950/30 via-zinc-900 to-black flex items-center justify-center">
          <div className="relative size-32 border border-dashed border-amber-400/30 rounded-lg flex items-center justify-center">
            <Compass className="size-8 text-amber-400/60 animate-spin" style={{ animationDuration: "20s" }} />
            {/* Viewfinder crosshairs */}
            <div className="absolute top-2 left-2 size-2 border-t-2 border-l-2 border-amber-400/60" />
            <div className="absolute top-2 right-2 size-2 border-t-2 border-r-2 border-amber-400/60" />
            <div className="absolute bottom-2 left-2 size-2 border-b-2 border-l-2 border-amber-400/60" />
            <div className="absolute bottom-2 right-2 size-2 border-b-2 border-r-2 border-amber-400/60" />
          </div>
        </div>

        {/* Viewfinder Overlay Telemetry */}
        <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between z-20">
          <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[8.5px] font-bold text-amber-400 backdrop-blur-md border border-white/10">
            <span className="size-1.5 rounded-full bg-amber-400 animate-pulse" />
            PREVIS 3D SIMULATOR
          </span>
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "Viewfinder" ? "God View" : "Viewfinder"))}
            className="rounded-full bg-black/60 px-2 py-0.5 font-mono text-[8.5px] text-zinc-300 hover:text-white backdrop-blur-md border border-white/10"
          >
            {viewMode} ▾
          </button>
        </div>

        {/* Floating Acrylic Glass Dock (Pin 2) */}
        <FloatingGlassDock
          isPlaying={isPlaying}
          onPlay={() => setIsPlaying(!isPlaying)}
          onReset={() => setCurrentSec(0)}
          viewMode={viewMode}
          onViewToggle={() => setViewMode((m) => (m === "Viewfinder" ? "God View" : "Viewfinder"))}
        />
      </div>

      {/* Node Body with Tactile Tape Scrubber (Pin 3) */}
      <div className="p-4 pt-5 space-y-3">
        <TapeDeckScrubber currentSec={currentSec} totalSec={4.0} onChange={setCurrentSec} />

        {/* Collapsible Technical Specs Drawer (Pin 9) */}
        <div className="rounded-xl border border-white/[0.06] bg-black/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex w-full items-center justify-between px-3 py-2 text-[10px] font-mono text-zinc-400 hover:text-zinc-200"
          >
            <span>CAMERA DELTAS & BLENDER COORDS</span>
            {isExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </button>
          {isExpanded && (
            <div className="border-t border-white/5 p-3 font-mono text-[9px] text-zinc-400 space-y-1.5 bg-zinc-950/60">
              <div className="flex justify-between">
                <span>Trajectory Type:</span>
                <span className="text-zinc-200">Smooth Spline Arc (Push-In)</span>
              </div>
              <div className="flex justify-between">
                <span>Coordinates:</span>
                <span className="text-amber-400">X: 0.00m · Y: 1.50m · Z: 4.20m</span>
              </div>
              <div className="flex justify-between">
                <span>Blender Script Export:</span>
                <span className="text-emerald-400 font-semibold cursor-pointer hover:underline">Copy Python</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <NodeTelemetryStrip duration="4.0s" frames="120 frames" ratio="16:9" engine="Three.js r187" />
    </article>
  );
}

/** 8. MOTION TAKE / MOTION NODE (Pins 2 & 8) */
export function PrototypeMotionTakeCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-emerald-500/25 bg-zinc-950 p-4 shadow-xl hover:border-emerald-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Motion"
          label="Camera Crane Trajectory"
          color="bg-emerald-400/15 text-emerald-300 border-emerald-400/30"
          icon={Layers}
        />
      </header>

      {/* Bezier Velocity Curve Preview */}
      <div className="rounded-xl border border-white/[0.08] bg-black/50 p-3 space-y-2">
        <div className="flex justify-between text-[9px] font-mono text-zinc-400">
          <span>VELOCITY EASE-IN-OUT</span>
          <span className="text-emerald-400">ΔZ: +5.2m</span>
        </div>
        <div className="h-12 w-full flex items-end justify-between px-2 pt-2 border-b border-white/10">
          <div className="w-1 h-2 bg-emerald-500/40 rounded-t" />
          <div className="w-1 h-5 bg-emerald-500/60 rounded-t" />
          <div className="w-1 h-9 bg-emerald-400 rounded-t shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
          <div className="w-1 h-7 bg-emerald-500/60 rounded-t" />
          <div className="w-1 h-3 bg-emerald-500/40 rounded-t" />
        </div>
        <div className="flex justify-between text-[9px] font-mono text-zinc-400 pt-1">
          <span>Speed: 1.2x</span>
          <span className="text-zinc-200">Kling Motion Vector</span>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="3.5s" frames="Bezier Spline" ratio="Vector" engine="Motion Adapter" />
      </div>
    </article>
  );
}

/** 9. VIDEO TAKE (FOOTAGE) WITH MULTI-TAKE STACK (Pins 6, 9 & 12) */
export function PrototypeVideoTakeCard() {
  const [activeTake, setActiveTake] = useState(0);
  return (
    <article className="group relative w-80 rounded-2xl border border-rose-500/30 bg-zinc-950 shadow-2xl hover:border-rose-500/50 transition-all">
      {/* Physical take cards stacked behind (Pin 6 & 12) */}
      <div className="absolute -top-1.5 inset-x-2 h-3 rounded-t-xl bg-rose-950/60 border-t border-rose-500/30 -z-10" />
      <div className="absolute -top-3 inset-x-4 h-3 rounded-t-xl bg-rose-900/40 border-t border-rose-500/20 -z-20" />

      {/* Cinematic Full-Bleed Video Monitor Hero (Pin 9) */}
      <div className="relative h-40 w-full overflow-hidden rounded-t-2xl border-b border-white/[0.08] bg-zinc-900">
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent z-10" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="size-10 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-white shadow-lg cursor-pointer hover:scale-105 transition">
            <Play className="size-4 fill-current ml-0.5" />
          </div>
        </div>

        {/* Resolution & FPS Pills */}
        <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between z-20">
          <span className="rounded bg-black/60 px-1.5 py-0.5 font-mono text-[8px] font-bold text-rose-300 border border-white/10 backdrop-blur-md">
            4K PRORES 422
          </span>
          <span className="rounded bg-black/60 px-1.5 py-0.5 font-mono text-[8px] font-bold text-zinc-300 border border-white/10 backdrop-blur-md">
            24 FPS
          </span>
        </div>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-100">Take 0{activeTake + 1} · Final Pass</span>
          {/* Multi-take switcher tabs (Pin 12) */}
          <MultiTakeStackBadge
            takes={["Take 1 (Active)", "Take 2", "Take 3"]}
            activeTake={activeTake}
            onSelectTake={setActiveTake}
          />
        </div>

        <p className="text-[11px] text-zinc-400 leading-relaxed">
          Full render with volumetric rain simulation, neon specular reflections, and lens flares.
        </p>
      </div>

      <NodeTelemetryStrip duration="4.0s" frames="96f" ratio="2.39:1" engine="Kling 1.5 HD" statusColor="text-rose-400" />
    </article>
  );
}

/** 10. ASSET / STYLE ANCHOR NODE (Pins 2 & 10) */
export function PrototypeAssetCard() {
  return (
    <article className="group relative w-72 rounded-2xl border border-purple-500/25 bg-zinc-950 p-4 shadow-xl hover:border-purple-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Asset"
          label="Cyberpunk Alley Texture"
          color="bg-purple-400/15 text-purple-300 border-purple-400/30"
          icon={ImageIcon}
        />
      </header>

      {/* Asset 3D display (Pin 2) */}
      <div className="relative h-28 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900 flex flex-col items-center justify-center p-3">
        <div className="size-8 rounded-lg bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 mb-1.5">
          <HardDrive className="size-4" />
        </div>
        <span className="text-xs font-semibold text-zinc-200">Master Style Anchor</span>
        <span className="font-mono text-[8.5px] text-zinc-400">8 Items · 226.4 MB</span>
      </div>

      {/* Color Palette Swatches */}
      <div className="mt-3 flex items-center justify-between rounded-lg border border-white/5 bg-black/40 px-2 py-1.5">
        <span className="font-mono text-[8.5px] text-zinc-400">PALETTE</span>
        <div className="flex gap-1.5">
          {["#1a1d2e", "#fbbf24", "#38bdf8", "#ec4899"].map((hex) => (
            <div
              key={hex}
              className="size-3.5 rounded-full border border-white/20 shadow-xs"
              style={{ backgroundColor: hex }}
              title={hex}
            />
          ))}
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="Static" frames="Anchor" ratio="Lossless" engine="Asset Hub" />
      </div>
    </article>
  );
}

/** 11. MOOD & TASTE NODE (Inspired by Pin 1 & Pin 4) */
export function PrototypeMoodCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-amber-500/25 bg-zinc-950 p-4 shadow-xl hover:border-amber-500/40 transition-all">
      {/* Aurora Mesh Gradient Banner (Pin 4) */}
      <div className="h-10 w-full rounded-xl bg-gradient-to-r from-amber-500/30 via-pink-500/20 to-sky-500/30 border border-white/10 p-2 flex items-center justify-between mb-3">
        <span className="font-mono text-[9px] font-bold text-amber-200 uppercase">DNA: Moody Noir</span>
        <Sparkles className="size-3 text-amber-300 animate-pulse" />
      </div>

      <header className="mb-2">
        <StageCategoryPill
          category="Taste"
          label="Visual Aesthetic Spectrum"
          color="bg-amber-400/15 text-amber-300 border-amber-400/30"
          icon={Palette}
        />
      </header>

      {/* Sensory Parameter Chips (Pin 4) */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/[0.08] bg-black/40 p-3">
        {[
          { label: "Rainy Pavement", color: "bg-blue-500/20 text-blue-300 border-blue-400/30" },
          { label: "High Contrast", color: "bg-amber-500/20 text-amber-300 border-amber-400/30" },
          { label: "Anamorphic Streak", color: "bg-purple-500/20 text-purple-300 border-purple-400/30" },
          { label: "Slow Cadence", color: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30" },
        ].map((chip) => (
          <span
            key={chip.label}
            className={cn("rounded-md border px-2 py-0.5 font-mono text-[9px] font-medium", chip.color)}
          >
            {chip.label}
          </span>
        ))}
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="Global" frames="Taste Profile" ratio="Cascading" engine="Taste Engine" />
      </div>
    </article>
  );
}

/** 12. VISUAL LOOK NODE (Pin 4) */
export function PrototypeLookCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-cyan-500/25 bg-zinc-950 p-4 shadow-xl hover:border-cyan-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Look"
          label="Blade Runner 2049 LUT"
          color="bg-cyan-400/15 text-cyan-300 border-cyan-400/30"
          icon={Palette}
        />
      </header>

      {/* LUT Split Comparison */}
      <div className="rounded-xl border border-white/[0.08] bg-black/50 p-3 space-y-2 font-mono text-[9px]">
        <div className="flex justify-between text-zinc-400">
          <span>COLOR GRADING</span>
          <span className="text-cyan-400">TEAL & ORANGE 33</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <div className="rounded bg-zinc-900 border border-white/5 p-2 text-center text-zinc-400">
            <span>Log Rec.709</span>
          </div>
          <div className="rounded bg-cyan-950/40 border border-cyan-500/30 p-2 text-center text-cyan-300 font-semibold">
            <span>Applied 3D LUT</span>
          </div>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="Grade" frames="3D Cube" ratio="ACEScc" engine="DaVinci Resolve" />
      </div>
    </article>
  );
}

/** 13. SOUND / VOICE NODE (Pins 3 & 5) */
export function PrototypeSoundCard() {
  const [playing, setPlaying] = useState(false);
  return (
    <article className="group relative w-80 rounded-2xl border border-emerald-500/25 bg-zinc-950 p-4 shadow-xl hover:border-emerald-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="Sound"
          label="Rain Ambience & Drone"
          color="bg-emerald-400/15 text-emerald-300 border-emerald-400/30"
          icon={Volume2}
        />
      </header>

      {/* Tactile Audio Waveform & EQ Meter (Pin 5) */}
      <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-black/50 p-3 font-mono">
        <div className="flex items-center justify-between text-[9px] text-zinc-400">
          <span className="text-emerald-400 flex items-center gap-1">
            <Mic className="size-2.5" />
            <span>STEREO STEM -14 LUFS</span>
          </span>
          <button
            type="button"
            onClick={() => setPlaying(!playing)}
            className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300 border border-emerald-500/30"
          >
            {playing ? "PAUSE" : "AUDITION"}
          </button>
        </div>

        {/* Dot matrix LED volume meter */}
        <div className="flex items-center justify-between gap-1 pt-1">
          {Array.from({ length: 24 }).map((_, i) => (
            <div
              key={i}
              className={cn(
                "h-4 w-1 rounded-full transition-all",
                i < 16
                  ? "bg-emerald-400"
                  : i < 20
                  ? "bg-amber-400"
                  : "bg-rose-500 opacity-60"
              )}
            />
          ))}
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="12.0s" frames="48kHz" ratio="Stereo" engine="Stem Separator" />
      </div>
    </article>
  );
}

/** 14. EFFECT / VFX NODE (Pins 7 & 8) */
export function PrototypeVfxCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-pink-500/25 bg-zinc-950 p-4 shadow-xl hover:border-pink-500/40 transition-all">
      <header className="mb-2.5">
        <StageCategoryPill
          category="VFX"
          label="Volumetric Neon Flares"
          color="bg-pink-400/15 text-pink-300 border-pink-400/30"
          icon={Sparkles}
        />
      </header>

      <div className="rounded-xl border border-white/[0.08] bg-black/50 p-3 space-y-2 font-mono text-[9px]">
        <div className="flex justify-between text-zinc-400">
          <span>PASS ENGINE</span>
          <span className="text-pink-400">ANAMORPHIC BLOOM</span>
        </div>
        <div className="space-y-1 pt-1 text-zinc-300">
          <div className="flex justify-between">
            <span>Threshold:</span>
            <span>0.82</span>
          </div>
          <div className="flex justify-between">
            <span>Streak Angle:</span>
            <span>0.0° Horizontal</span>
          </div>
          <div className="flex justify-between">
            <span>Color Tint:</span>
            <span className="text-cyan-300">#4DEEEA</span>
          </div>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="4.0s" frames="96f Composite" ratio="OpenEXR" engine="ComfyUI Pass" />
      </div>
    </article>
  );
}

/** 15. WORKING CUT / VIDEO ASSEMBLY NODE (Pins 8 & 9) */
export function PrototypeWorkingCutCard() {
  return (
    <article className="group relative w-84 rounded-2xl border-2 border-amber-400/60 bg-zinc-950 p-4 shadow-2xl hover:border-amber-400 transition-all">
      <header className="mb-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-300">
            <Star className="size-2.5 fill-current" />
            <span>MASTER WORKING CUT</span>
          </span>
          <span className="font-mono text-[9px] text-zinc-400">v2.4 ACTIVE</span>
        </div>
      </header>

      {/* Assembly Timeline Strip */}
      <div className="rounded-xl border border-white/[0.08] bg-black/50 p-3 space-y-2">
        <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
          <span className="text-zinc-300 font-semibold">Timeline Assembly (3 Scenes)</span>
          <span className="text-amber-400 font-bold">00:01:24:12</span>
        </div>
        <div className="grid grid-cols-3 gap-1 h-7">
          <div className="rounded bg-sky-950/80 border border-sky-500/40 flex items-center justify-center text-[8px] font-mono text-sky-200">
            SC 01 (18s)
          </div>
          <div className="rounded bg-purple-950/80 border border-purple-500/40 flex items-center justify-center text-[8px] font-mono text-purple-200">
            SC 02 (32s)
          </div>
          <div className="rounded bg-amber-950/80 border border-amber-500/40 flex items-center justify-center text-[8px] font-mono text-amber-200">
            SC 03 (34s)
          </div>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="84.5s" frames="2028f" ratio="2.39:1" engine="DaVinci Resolve" statusColor="text-amber-400" />
      </div>
    </article>
  );
}

/** 16. DYNAMIC ISLAND / COLLAPSED CAPSULE STATE (Pin 5) */
export function PrototypeDynamicIslandPill() {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className={cn(
          "flex items-center gap-3 rounded-full border border-white/20 bg-zinc-950 px-4 py-2 shadow-2xl transition-all duration-300 hover:border-amber-400/60",
          expanded ? "w-80 justify-between bg-zinc-900" : "w-64 justify-center"
        )}
      >
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
          <span className="text-zinc-200 font-medium">
            {expanded ? "Rendering 3D Animatic" : "Simulating Trajectory..."}
          </span>
        </div>

        {/* Dot-matrix LED wave indicator (Pin 5) */}
        <div className="flex items-center gap-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="size-1 rounded-full bg-amber-400/80 animate-ping"
              style={{ animationDuration: `${0.8 + i * 0.2}s` }}
            />
          ))}
        </div>

        {expanded && (
          <span className="font-mono text-[9px] text-zinc-400">42%</span>
        )}
      </button>
      <span className="mt-1.5 font-mono text-[8.5px] text-zinc-500">
        Click to toggle Dynamic Island state
      </span>
    </div>
  );
}

/** 17. WORKFLOW AUTOMATION PIPELINE NODE (Pin 8) */
export function PrototypePipelineCard() {
  return (
    <article className="group relative w-80 rounded-2xl border border-white/[0.1] bg-zinc-950 p-4 shadow-xl hover:border-white/25 transition-all">
      <header className="mb-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 rounded-full border border-blue-400/30 bg-blue-500/15 px-2 py-0.5 font-mono text-[8.5px] font-bold uppercase text-blue-300">
            <Zap className="size-2.5" />
            <span>ACTION · GENERATION</span>
          </span>
          <span className="text-zinc-500 hover:text-white cursor-pointer">
            <MoreHorizontal className="size-3.5" />
          </span>
        </div>
      </header>

      <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/40 p-3 font-mono text-xs">
        <div className="flex items-center gap-2">
          <div className="size-6 rounded-md bg-white/10 flex items-center justify-center font-bold text-white text-[10px]">
            AI
          </div>
          <span className="font-semibold text-zinc-100">Kling High-Diffusion Video</span>
        </div>
        <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
          Transforms storyboard keyframe into continuous 4K motion footage.
        </p>
        <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[9px] text-zinc-400">
          <span>Model: Kling 1.5</span>
          <span className="text-emerald-400 font-semibold">382 Tokens</span>
        </div>
      </div>

      <div className="mt-3">
        <NodeTelemetryStrip duration="1.2s" frames="API Hook" ratio="JSON" engine="Webhook Trigger" />
      </div>
    </article>
  );
}
