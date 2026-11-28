import React, { useState } from 'react';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types.js';
import { toast } from '../../../services/toastService.js';
import { useHudDraft } from '../graph/HudDraftContext';
import {
  Sparkles,
  X,
  Play,
  Pause,
  Layers,
  Sliders,
  Type,
  ArrowRight,
  Loader2,
  Check,
} from 'lucide-react';
import { cn } from '../../ui/cn';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

export interface VfxFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject?: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

export const VfxFloatingHud: React.FC<VfxFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
  onOpenAsset,
}) => {
  const [tab, setTab] = useState<'inspector' | 'config' | 'render' | 'assets'>('inspector');

  // VFX Metadata
  const initialOverlayType = node.vfxMetadata?.overlayType || 'kinetic_text';
  const initialBlendMode = node.vfxMetadata?.blendMode || 'screen';
  const initialInPoint = node.vfxMetadata?.inPointSec ?? 0.5;
  const initialDuration = node.vfxMetadata?.durationSec ?? 3.0;
  const initialMotionPreset = (node.vfxMetadata as any)?.motionPreset || 'glitch';
  const initialTextPayload =
    (node.vfxMetadata as any)?.textPayload ||
    node.artifacts?.textContent ||
    'SECTOR 04 // PROTOCOL BREACH DETECTED';
  const initialColorTint = (node.vfxMetadata as any)?.colorTint || '#22d3ee';

  const [overlayType, setOverlayType] = useState<string>(initialOverlayType);
  const [blendMode, setBlendMode] = useState<'normal' | 'screen' | 'multiply' | 'additive'>(
    initialBlendMode,
  );
  const [inPointSec, setInPointSec] = useState<number>(initialInPoint);
  const [durationSec, setDurationSec] = useState<number>(initialDuration);
  const [motionPreset, setMotionPreset] = useState<string>(initialMotionPreset);
  const [textPayload, setTextPayload] = useState<string>(initialTextPayload);
  const [colorTint, setColorTint] = useState<string>(initialColorTint);
  const [compositionFolder, setCompositionFolder] = useState<string>('opening-title');

  // Preview state
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(true);
  const [isRendering, setIsRendering] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const isDirty =
    overlayType !== initialOverlayType ||
    blendMode !== initialBlendMode ||
    inPointSec !== initialInPoint ||
    durationSec !== initialDuration ||
    motionPreset !== initialMotionPreset ||
    textPayload !== initialTextPayload ||
    colorTint !== initialColorTint;

  const saveVfxPlan = async () => {
    if (!project?.id || !node?.id) return false;
    setSavingPlan(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: textPayload,
          vfxMetadata: {
            overlayType,
            blendMode,
            inPointSec,
            durationSec,
            motionPreset,
            textPayload,
            colorTint,
            trackLayer: 2,
          },
          artifacts: {
            ...node.artifacts,
            textContent: textPayload,
            metadata: {
              ...(node.artifacts?.metadata ?? {}),
              vfx: {
                overlayType,
                blendMode,
                inPointSec,
                durationSec,
                motionPreset,
                colorTint,
              },
            },
          },
        }),
      });

      if (!response.ok) {
        toast.error('Failed to save VFX configuration');
        return false;
      }

      const data = await response.json();
      if (data.project && onUpdateProject) {
        onUpdateProject(data.project);
      }
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } catch (err: any) {
      console.error('Error saving VFX plan:', err);
      toast.error('Error saving VFX node');
      return false;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(isDirty, saveVfxPlan, {
    signature: JSON.stringify({
      overlayType,
      blendMode,
      inPointSec,
      durationSec,
      motionPreset,
      textPayload,
      colorTint,
    }),
  });

  const handleRenderOverlay = async () => {
    if (!project?.id || !node?.id || !compositionFolder.trim()) return;
    setIsRendering(true);
    try {
      const response = await apiFetch(
        `/api/projects/${project.id}/nodes/${node.id}/render-overlay`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ composition: compositionFolder.trim() }),
        },
      );
      const result = await response.json();
      if (response.ok && result.project && onUpdateProject) {
        onUpdateProject(result.project);
        toast.success('Overlay rendered successfully! Attached to Track V2.');
      } else {
        toast.error(result.error || 'Failed to render composition overlay');
      }
    } catch (err: any) {
      console.error('Render overlay error:', err);
      toast.error('Overlay rendering service unreachable');
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <div className="w-[420px] rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-cyan-500/30 shadow-[0_16px_48px_rgba(0,0,0,0.8),0_0_24px_rgba(6,182,212,0.15)] text-text-primary space-y-3 p-4 z-40 select-none animate-in fade-in zoom-in-95 duration-150">
      {/* HEADER */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-white/[0.08] bg-zinc-950/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/15 px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-cyan-300">
            <Sparkles className="size-3 text-cyan-400" />
            <span>VFX · TRACK V2</span>
          </span>
          <span className="text-[10px] font-mono text-zinc-400">
            {node.versionLabel || 'v1.0'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isSaved && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
              <Check className="size-3" />
              <span>Saved</span>
            </span>
          )}
          {savingPlan && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-cyan-400">
              <Loader2 className="size-3 animate-spin" />
              <span>Saving...</span>
            </span>
          )}
          <button
            onClick={onClose}
            aria-label="Close HUD"
            title="Close HUD"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* TABS */}
      <div className="flex rounded-xl bg-black/60 p-1 border border-white/5 font-mono text-[10px]">
        <button
          onClick={() => setTab('inspector')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'inspector'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Sliders className="size-3" />
          <span>Monitor & Blend</span>
        </button>

        <button
          onClick={() => setTab('config')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'config'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Type className="size-3" />
          <span>Typography & Motion</span>
        </button>

        <button
          onClick={() => setTab('render')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'render'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Layers className="size-3" />
          <span>Render Pass</span>
        </button>

        <button
          onClick={() => setTab('assets')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'assets'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Layers className="size-3" />
          <span>Assets</span>
        </button>
      </div>

      {/* TAB 1: INSPECTOR & BLEND MODE */}
      {tab === 'inspector' && (
        <div className="space-y-3 font-mono text-[11px]">
          {/* Alpha Transparency Checkered Viewport */}
          <div className="relative h-44 w-full rounded-xl border border-cyan-500/30 overflow-hidden bg-[linear-gradient(45deg,#18181b_25%,transparent_25%),linear-gradient(-45deg,#18181b_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#18181b_75%),linear-gradient(-45deg,transparent_75%,#18181b_75%)] bg-[size:14px_14px] bg-[#09090b] flex flex-col justify-between p-3 select-none">
            {/* Top Telemetry Strip */}
            <div className="flex items-center justify-between z-10 text-[9px]">
              <span className="flex items-center gap-1.5 rounded-full bg-black/80 backdrop-blur-md px-2.5 py-0.5 border border-cyan-400/40 text-cyan-300 font-bold">
                <span className="size-1.5 rounded-full bg-cyan-400 animate-pulse" />
                <span>TRACK V2: PRORES 4444</span>
              </span>
              <span className="rounded-full bg-black/80 backdrop-blur-md px-2 py-0.5 border border-white/10 text-zinc-300">
                ALPHA MATTE · 24 FPS
              </span>
            </div>

            {/* Centered Dynamic Overlay Simulation */}
            <div className="my-auto flex flex-col items-center justify-center text-center px-4 z-10">
              {overlayType === 'kinetic_text' && (
                <div className="space-y-1">
                  <div className="inline-block rounded px-2 py-0.5 text-[8px] tracking-widest font-bold bg-cyan-950/80 text-cyan-300 border border-cyan-400/40 uppercase">
                    SYS.LOC // TARGET LOCK
                  </div>
                  <h4
                    className="text-base font-extrabold tracking-tight uppercase transition-all duration-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.7)]"
                    style={{ color: colorTint }}
                  >
                    {textPayload || 'SECTOR 04 // PROTOCOL BREACH DETECTED'}
                  </h4>
                  <div className="h-0.5 w-24 mx-auto bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />
                </div>
              )}

              {overlayType === 'callout_badge' && (
                <div className="relative border border-cyan-400/60 rounded-lg p-2.5 bg-black/75 backdrop-blur-md space-y-1 text-left min-w-[200px] shadow-[0_0_16px_rgba(6,182,212,0.3)]">
                  <div className="flex items-center justify-between text-[8px] text-cyan-400">
                    <span className="font-bold">TARGET TELEMETRY</span>
                    <span>[98.4% MATCH]</span>
                  </div>
                  <div className="text-[11px] font-bold text-white tracking-wide">
                    {textPayload || 'BIO-METRIC ID: KAELEN VEX'}
                  </div>
                  <div className="flex items-center justify-between text-[8px] text-zinc-400 border-t border-white/10 pt-1">
                    <span>X: 1920 · Y: 1080</span>
                    <span className="text-cyan-300 font-bold">LOCK ACQUIRED</span>
                  </div>
                  {/* Reticle corner marks */}
                  <div className="absolute -top-1 -left-1 size-2 border-t-2 border-l-2 border-cyan-400" />
                  <div className="absolute -top-1 -right-1 size-2 border-t-2 border-r-2 border-cyan-400" />
                  <div className="absolute -bottom-1 -left-1 size-2 border-b-2 border-l-2 border-cyan-400" />
                  <div className="absolute -bottom-1 -right-1 size-2 border-b-2 border-r-2 border-cyan-400" />
                </div>
              )}

              {overlayType === 'atmospheric_vfx' && (
                <div className="relative h-20 w-full flex items-center justify-center">
                  <div className="absolute inset-x-0 h-4 bg-gradient-to-r from-transparent via-cyan-400/80 to-transparent blur-md" />
                  <div className="absolute inset-x-8 h-0.5 bg-cyan-200 shadow-[0_0_14px_rgba(34,211,238,1)]" />
                  <div className="relative text-[10px] font-bold text-cyan-200 uppercase tracking-widest bg-black/60 px-3 py-1 rounded-full border border-cyan-400/40">
                    ANAMORPHIC HORIZONTAL STREAK
                  </div>
                </div>
              )}

              {overlayType === 'ui_mockup' && (
                <div className="grid grid-cols-3 gap-1.5 w-full max-w-[260px] bg-black/75 p-2 rounded-lg border border-cyan-400/40">
                  <div className="h-8 rounded bg-cyan-950/60 border border-cyan-500/30 flex items-center justify-center text-[7px] text-cyan-300">
                    SIGNAL 100%
                  </div>
                  <div className="h-8 rounded bg-cyan-950/60 border border-cyan-500/30 flex items-center justify-center text-[7px] text-cyan-300">
                    VOLTS 24.2
                  </div>
                  <div className="h-8 rounded bg-cyan-950/60 border border-cyan-500/30 flex items-center justify-center text-[7px] text-cyan-300">
                    LAT 37.77
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Playback & Blend Overlay */}
            <div className="flex items-center justify-between z-10 text-[8.5px]">
              <button
                onClick={() => setIsPreviewPlaying(!isPreviewPlaying)}
                className="flex items-center gap-1 rounded bg-black/80 px-2 py-0.5 text-zinc-300 border border-white/10 hover:text-white transition"
              >
                {isPreviewPlaying ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
                <span>{isPreviewPlaying ? 'Active Loop' : 'Paused'}</span>
              </button>

              <span className="rounded bg-cyan-950/80 px-2 py-0.5 text-cyan-300 font-bold border border-cyan-400/40 uppercase">
                BLEND: {blendMode}
              </span>
            </div>
          </div>

          {/* Blend Mode Selector */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400 flex items-center justify-between">
              <span>Blend Mode (Preview & MP4 Export)</span>
              <span className="text-cyan-400 font-bold">{blendMode.toUpperCase()}</span>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['screen', 'additive', 'normal', 'multiply'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setBlendMode(mode)}
                  className={cn(
                    'py-1.5 rounded-lg border text-center font-mono text-[9.5px] uppercase font-bold transition',
                    blendMode === mode
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-sm'
                      : 'bg-black/40 border-white/5 text-zinc-400 hover:text-white hover:border-white/20',
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
            <p className="text-[9px] text-zinc-400">
              Applied directly in timeline compositing & Chromium MP4 capture; documented in DaVinci handoff notes.
            </p>
          </div>

          {/* In-Point & Duration Sliders */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-400">In-Point Offset</span>
                <span className="text-cyan-300 font-bold">{inPointSec.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                step="0.1"
                value={inPointSec}
                onChange={(e) => setInPointSec(parseFloat(e.target.value))}
                className="w-full accent-cyan-400 h-1.5 bg-black rounded-lg cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-400">Active Duration</span>
                <span className="text-cyan-300 font-bold">{durationSec.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="10"
                step="0.1"
                value={durationSec}
                onChange={(e) => setDurationSec(parseFloat(e.target.value))}
                className="w-full accent-cyan-400 h-1.5 bg-black rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: OVERLAY CONFIG */}
      {tab === 'config' && (
        <div className="space-y-3 font-mono text-[11px]">
          {/* Overlay Type */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400">Overlay Category</label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'kinetic_text', label: 'Kinetic Typography' },
                { id: 'callout_badge', label: 'HUD Callout Reticle' },
                { id: 'atmospheric_vfx', label: 'Volumetric Flares' },
                { id: 'ui_mockup', label: 'Holographic UI' },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => setOverlayType(item.id)}
                  className={cn(
                    'py-2 px-2.5 rounded-xl border text-left font-mono text-[9.5px] transition flex items-center justify-between',
                    overlayType === item.id
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'bg-black/40 border-white/5 text-zinc-400 hover:text-white',
                  )}
                >
                  <span className="font-semibold">{item.label}</span>
                  {overlayType === item.id && <Check className="size-3 text-cyan-400" />}
                </button>
              ))}
            </div>
          </div>

          {/* Motion Preset */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400">Motion Animation Preset</label>
            <div className="grid grid-cols-5 gap-1">
              {[
                { id: 'glitch', label: 'Glitch' },
                { id: 'typewriter', label: 'Type' },
                { id: 'pop_scale', label: 'Scale Pop' },
                { id: 'slide_up', label: 'Slide Up' },
                { id: 'fade', label: 'Dissolve' },
              ].map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => setMotionPreset(preset.id)}
                  className={cn(
                    'py-1 rounded-lg border text-center font-mono text-[9px] uppercase transition',
                    motionPreset === preset.id
                      ? 'bg-cyan-400 text-black font-bold border-cyan-300'
                      : 'bg-black/40 border-white/5 text-zinc-400 hover:text-white',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Text Payload */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400 flex items-center justify-between">
              <span>Text Payload & Overlay Caption</span>
              <span className="text-zinc-500 text-[9px]">Live rendered</span>
            </label>
            <textarea
              rows={2}
              value={textPayload}
              onChange={(e) => setTextPayload(e.target.value)}
              placeholder="Enter overlay title or telemetry callout..."
              className="w-full rounded-xl border border-white/10 bg-black/60 p-2.5 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/50 resize-none font-sans"
            />
          </div>

          {/* Color Tint Presets */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400">Color Palette Tint</label>
            <div className="flex items-center gap-2">
              {[
                { color: '#22d3ee', name: 'Cyan' },
                { color: '#4ade80', name: 'Emerald' },
                { color: '#fbbf24', name: 'Amber' },
                { color: '#c084fc', name: 'Purple' },
                { color: '#f43f5e', name: 'Rose' },
                { color: '#f8fafc', name: 'White' },
              ].map((c) => (
                <button
                  key={c.color}
                  onClick={() => setColorTint(c.color)}
                  className={cn(
                    'size-6 rounded-full border transition flex items-center justify-center',
                    colorTint === c.color
                      ? 'border-white scale-110 shadow-lg'
                      : 'border-transparent opacity-70 hover:opacity-100',
                  )}
                  style={{ backgroundColor: c.color }}
                  title={c.name}
                >
                  {colorTint === c.color && <Check className="size-3 text-black stroke-[3]" />}
                </button>
              ))}
              <input
                type="text"
                value={colorTint}
                onChange={(e) => setColorTint(e.target.value)}
                className="w-20 rounded-md border border-white/10 bg-black/60 px-2 py-0.5 text-[10px] font-mono text-zinc-300 ml-auto uppercase"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RENDER PASS */}
      {tab === 'render' && (
        <div className="space-y-3 font-mono text-[11px]">
          <div className="rounded-xl border border-white/[0.08] bg-black/60 p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-cyan-300 uppercase">HyperFrames Render Pass</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/30">
                PRORES 4444 ALPHA
              </span>
            </div>
            <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
              Composites transparent motion graphics, subtitles, or kinetic overlays directly onto Track V2 of the NLE timeline.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400">Composition Folder</label>
            <input
              type="text"
              value={compositionFolder}
              onChange={(e) => setCompositionFolder(e.target.value)}
              placeholder="e.g. opening-title or telemetry-hud"
              className="w-full rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] uppercase text-zinc-400">Export Format</label>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="p-2 rounded-lg border border-cyan-500/40 bg-cyan-950/40 text-[9.5px] text-cyan-200">
                <span className="font-bold block">Apple ProRes 4444</span>
                <span className="text-zinc-400 text-[8.5px]">Lossless with Alpha Channel</span>
              </div>
              <div className="p-2 rounded-lg border border-white/5 bg-black/40 text-[9.5px] text-zinc-400">
                <span className="font-semibold block">WebM VP9 Alpha</span>
                <span className="text-zinc-500 text-[8.5px]">Optimized Web Delivery</span>
              </div>
            </div>
          </div>

          <button
            onClick={handleRenderOverlay}
            disabled={isRendering || !compositionFolder.trim()}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-400 text-black font-bold text-xs flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50 shadow-lg shadow-cyan-500/20"
          >
            {isRendering ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Rendering Alpha Composition...</span>
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                <span>Render with HyperFrames (Track V2)</span>
              </>
            )}
          </button>
        </div>
      )}

      {tab === 'assets' && onUpdateProject && (
        <NodeAssetsTab
          node={node}
          project={project}
          onUpdateProject={onUpdateProject}
          onOpenAsset={onOpenAsset}
        />
      )}

      {/* FOOTER: ADVANCE TO MASTER TIMELINE / WORKING CUT */}
      <div className="border-t border-white/[0.08] pt-2 flex items-center justify-between">
        <span className="text-[10px] font-mono text-zinc-500">Stage 9 of 10</span>
        {onAutoAddNextStage && (
          <button
            onClick={() => onAutoAddNextStage(node.id, 'assembly')}
            className="flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-2.5 py-1 text-[10px] font-mono font-bold text-zinc-300 hover:text-white hover:bg-cyan-500/20 hover:border-cyan-400/40 transition"
          >
            <span>Add Master Cut (Stage 10)</span>
            <ArrowRight className="size-3 text-cyan-400" />
          </button>
        )}
      </div>
    </div>
  );
};
