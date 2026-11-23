import React, { useState, useEffect } from 'react';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types.js';
import { toast } from '../../../services/toastService.js';
import {
  Star,
  Film,
  Play,
  Pause,
  Scissors,
  Download,
  Wand2,
  X,
  Loader2,
  Music,
} from 'lucide-react';
import { cn } from '../../ui/cn';
import { TimelineExportActions } from './TimelineExportActions';
interface MontageRecipe {
  recipeName: string;
  bpm: number;
  cuts: Array<{ shotIndex: number; durationSec: number; transitionType: string; pacingRule: string }>;
}

export interface VideoFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject?: (updated: FilmProject) => void;
  onClose: () => void;
  onOpenDaVinciExport?: () => void;
}

export const VideoFloatingHud: React.FC<VideoFloatingHudProps> = ({
  node,
  project,
  onUpdateProject = () => {},
  onClose,
  onOpenDaVinciExport,
}) => {
  const [tab, setTab] = useState<'timeline' | 'pacing' | 'delivery'>('timeline');

  // Timeline & Playback simulation
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  // Montage AI Cook state
  const [recipe, setRecipe] = useState<MontageRecipe>();
  const [targetBpm, setTargetBpm] = useState(120);
  const [isCooking, setIsCooking] = useState(false);


  const timelineDoc = project.timelines[node.id] || Object.values(project.timelines)[0];
  const sequenceClips = timelineDoc?.sequence || [];
  const fps = project.fps || 24;

  const totalFrames = sequenceClips.reduce((acc, c) => acc + (c.frames || 0), 0);
  const totalDurationSec = totalFrames > 0 ? totalFrames / fps : 84.5;

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = prev + 0.1;
        return next >= totalDurationSec ? 0 : next;
      });
    }, 100);
    return () => clearInterval(interval);
  }, [isPlaying, totalDurationSec]);

  const formatTimecode = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const frames = Math.floor((seconds % 1) * fps);
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}:${frames.toString().padStart(2, '0')}`;
  };

  const handleGenerateCookRecipe = async () => {
    setIsCooking(true);
    try {
      const res = await apiFetch('/api/skills/cook/montage-recipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: project.name,
          durationSec: totalFrames > 0 ? totalFrames / fps : project.targetDurationSec,
          bpm: targetBpm,
        }),
      });
      const data = await res.json();
      if (data.success && data.recipe) {
        setRecipe(data.recipe);
        toast.success(`Cook generated ${data.recipe.cuts?.length || 0} rhythm-matched cuts!`);
      } else {
        toast.error('Failed to cook montage recipe');
      }
    } catch (err: any) {
      console.error('Cook error:', err);
      toast.error('Cook loop service unreachable');
    } finally {
      setIsCooking(false);
    }
  };

  return (
    <div className="w-[440px] rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-amber-500/30 shadow-[0_16px_48px_rgba(0,0,0,0.8),0_0_24px_rgba(245,158,11,0.15)] text-text-primary space-y-3 p-4 z-40 select-none animate-in fade-in zoom-in-95 duration-150">
      {/* HEADER */}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-300">
            <Star className="size-3 fill-current text-amber-400" />
            <span>MASTER VIDEO CUT</span>
          </span>
          <span className="text-[10px] font-mono text-zinc-400">
            {node.versionLabel || 'v2.0 ACTIVE'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] font-bold text-amber-300 bg-amber-950/80 border border-amber-500/30 px-2 py-0.5 rounded-full">
            {formatTimecode(totalDurationSec)}
          </span>
          <button
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* TABS */}
      <div className="flex rounded-xl bg-black/60 p-1 border border-white/5 font-mono text-[10px]">
        <button
          onClick={() => setTab('timeline')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'timeline'
              ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Film className="size-3" />
          <span>Timeline Conformance</span>
        </button>

        <button
          onClick={() => setTab('pacing')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'pacing'
              ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Scissors className="size-3" />
          <span>Montage Rhythm</span>
        </button>

        <button
          onClick={() => setTab('delivery')}
          className={cn(
            'flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition font-semibold',
            tab === 'delivery'
              ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold'
              : 'text-zinc-400 hover:text-white',
          )}
        >
          <Download className="size-3" />
          <span>Master Delivery</span>
        </button>
      </div>

      {/* TAB 1: TIMELINE CONFORMANCE */}
      {tab === 'timeline' && (
        <div className="space-y-3 font-mono text-[11px]">
          {/* Master Timeline Scrubber Preview */}
          <div className="rounded-xl border border-amber-500/25 bg-black/80 p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[9.5px]">
              <span className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
                <span>Multi-Scene Sequence ({project.scenes.length || 3} Scenes)</span>
              </span>
              <span className="text-amber-400 font-bold font-mono">
                {formatTimecode(currentTimeSec)} / {formatTimecode(totalDurationSec)} · {fps} FPS
              </span>
            </div>

            {/* Visual Multi-Segment Timeline Ribbon */}
            <div className="grid grid-cols-3 gap-1.5 h-10 w-full">
              <div className="rounded-lg bg-sky-950/80 border border-sky-500/40 p-1.5 flex flex-col justify-between text-[8px] font-mono text-sky-200">
                <span className="font-bold truncate">SC 01: EXTERIOR</span>
                <span className="text-sky-400">18.5s · 444f</span>
              </div>
              <div className="rounded-lg bg-purple-950/80 border border-purple-500/40 p-1.5 flex flex-col justify-between text-[8px] font-mono text-purple-200">
                <span className="font-bold truncate">SC 02: BIOMETRIC</span>
                <span className="text-purple-400">32.0s · 768f</span>
              </div>
              <div className="rounded-lg bg-amber-950/80 border border-amber-500/40 p-1.5 flex flex-col justify-between text-[8px] font-mono text-amber-200">
                <span className="font-bold truncate">SC 03: BULKHEAD</span>
                <span className="text-amber-400">34.0s · 816f</span>
              </div>
            </div>

            {/* Scrubber playback controls */}
            <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[9px]">
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 border border-amber-400/30 px-2.5 py-1 text-amber-300 font-bold hover:bg-amber-500/25 transition"
              >
                {isPlaying ? <Pause className="size-3" /> : <Play className="size-3 fill-current" />}
                <span>{isPlaying ? 'Pause Sequence' : 'Play Sequence'}</span>
              </button>

              <span className="text-zinc-500">
                {sequenceClips.length || 8} Active Takes Attached
              </span>
            </div>
          </div>

          {/* Multi-Track Channel Strips */}
          <div className="space-y-1.5">
            <span className="text-[10px] uppercase text-zinc-400 block font-semibold">
              Active Multi-Track Stack
            </span>

            {/* Track V2: Overlay */}
            <div className="p-2 rounded-xl bg-black/60 border border-cyan-500/30 flex items-center justify-between text-[9.5px]">
              <div className="flex items-center gap-2">
                <Wand2 className="size-3.5 text-cyan-400" />
                <span className="font-bold text-white">Track V2: Alpha Overlays</span>
              </div>
              <span className="text-[8.5px] px-2 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/30 text-cyan-300 font-bold">
                PRORES 4444 (ALPHA)
              </span>
            </div>

            {/* Track V1: Footage */}
            <div className="p-2 rounded-xl bg-black/60 border border-rose-500/30 flex items-center justify-between text-[9.5px]">
              <div className="flex items-center gap-2">
                <Film className="size-3.5 text-rose-400" />
                <span className="font-bold text-white">Track V1: Video Footage Cuts</span>
              </div>
              <span className="text-[8.5px] px-2 py-0.5 rounded bg-rose-950/80 border border-rose-500/30 text-rose-300 font-bold">
                {fps} FPS HERO CUTS
              </span>
            </div>

            {/* Track A1: Audio */}
            <div className="p-2 rounded-xl bg-black/60 border border-emerald-500/30 flex items-center justify-between text-[9.5px]">
              <div className="flex items-center gap-2">
                <Music className="size-3.5 text-emerald-400" />
                <span className="font-bold text-white">Track A1: Spoken Stem & Ambience</span>
              </div>
              <span className="text-[8.5px] px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/30 text-emerald-300 font-bold">
                48 KHZ 24-BIT
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PACING & MONTAGE AI */}
      {tab === 'pacing' && (
        <div className="space-y-3 font-mono text-[11px]">
          <div className="rounded-xl border border-white/[0.08] bg-black/60 p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-amber-300 uppercase">Rhythm Montage Recipe</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/30 font-bold">
                BEAT SYNC
              </span>
            </div>
            <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
              Generate suggested cut timings from the timeline duration and selected tempo. This recipe does not change the timeline.
            </p>
          </div>

          {/* Target BPM */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-zinc-400">Musical Cadence BPM</span>
              <span className="text-amber-300 font-bold">{targetBpm} BPM</span>
            </div>
            <input
              type="range"
              min="60"
              max="180"
              step="1"
              value={targetBpm}
              onChange={(e) => setTargetBpm(parseInt(e.target.value))}
              className="w-full accent-amber-400 h-1.5 bg-black rounded-lg cursor-pointer"
            />
          </div>

          <button
            onClick={handleGenerateCookRecipe}
            disabled={isCooking}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 text-black font-bold text-xs flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50 shadow-lg shadow-amber-500/20"
          >
            {isCooking ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Cooking Montage Rhythm...</span>
              </>
            ) : (
              <>
                <Scissors className="size-4" />
                <span>Generate Rhythm Recipe</span>
              </>
            )}
          </button>
          {recipe && <section aria-label="Montage recipe" className="space-y-2 text-sm">
            <h4>{recipe.recipeName}</h4>
            <ol className="max-h-48 overflow-y-auto">{recipe.cuts.map((cut, index) => <li key={index}>Cut {cut.shotIndex}: {cut.durationSec}s · {cut.transitionType} · {cut.pacingRule}</li>)}</ol>
          </section>}
        </div>
      )}

      {tab === 'delivery'  && <div className="space-y-3">
        <p className="text-sm text-text-muted">Render an H.264 MP4 at this timeline’s dimensions and frame rate, or export editable sources.</p>
        <TimelineExportActions project={project} timelineId={node.id} onUpdateProject={onUpdateProject} />
        {onOpenDaVinciExport && <button onClick={onOpenDaVinciExport} className="text-sm underline">Export active Video to DaVinci Resolve</button>}
      </div>}

      {/* FOOTER */}
      <div className="border-t border-white/[0.08] pt-2 flex items-center justify-between text-[10px] font-mono text-zinc-500">
        <span>Stage 10 of 10 · Master Sequence Assembly</span>
        <span className="text-amber-400 font-bold">100% Pipeline Coverage</span>
      </div>
    </div>
  );
};
