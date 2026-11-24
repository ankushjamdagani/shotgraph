import { timelineSummary } from '../../../../../server/src/domain/timelineSummary';
import { TimelineNodeSummary } from '../graph/TimelineNodeSummary';
import React, { useState } from 'react';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types.js';
import { toast } from '../../../services/toastService.js';
import {
  Star,
  Film,
  Scissors,
  Download,
  X,
  Loader2,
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
  onOpenTimeline?: () => void;
}

export const VideoFloatingHud: React.FC<VideoFloatingHudProps> = ({
  node,
  project,
  onUpdateProject = () => {},
  onClose,
  onOpenDaVinciExport,
  onOpenTimeline,
}) => {
  const [tab, setTab] = useState<'timeline' | 'pacing' | 'delivery'>('timeline');

  // Montage AI Cook state
  const [recipe, setRecipe] = useState<MontageRecipe>();
  const [targetBpm, setTargetBpm] = useState(120);
  const [isCooking, setIsCooking] = useState(false);


  const timelineDoc = project.timelines[node.id];
  const sequenceClips = timelineDoc?.sequence || [];
  const fps = timelineDoc?.fps ?? project.fps;

  const totalFrames = sequenceClips.reduce((acc, c) => acc + (c.frames || 0), 0);
  const summary = timelineSummary(project, node.id);
  const totalDurationSec = summary?.durationSec ?? 0;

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
            {node.versionLabel || 'Variant'}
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
      {tab === 'timeline' && <div className="space-y-3">
        <TimelineNodeSummary summary={summary} />
        {onOpenTimeline && <button onClick={onOpenTimeline} className="text-sm underline">Play in Video timeline</button>}
      </div>}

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
        <span className="text-amber-400 font-bold">{summary?.missingCount ? `${summary.missingCount} placements need media` : summary?.rows.length ? 'Sources attached; verify delivery' : 'No placements'}</span>
      </div>
    </div>
  );
};
