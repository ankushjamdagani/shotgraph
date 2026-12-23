import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, Play } from 'lucide-react';
import { targetRuntimeSec } from '../../../../server/src/domain/creativeBrief';
import type { FilmProject } from '../../types';
import type { TimelineRequest } from '../canvas/workingCuts';
import { TimelineEditorWorkspace } from '../timeline/TimelineEditorWorkspace';
import { cn } from '../ui/cn';
import type { PipelineFlowModel } from './pipelineFlowModel';

interface CombinedTimelineSectionProps {
  project: FilmProject;
  flowModel: PipelineFlowModel;
  forceActivate?: boolean;
  /** Asks the player to start. */
  request?: TimelineRequest;
  onUpdateProject: (updated: FilmProject) => void;
  onInspectSource: (nodeId: string, beatId?: string) => void;
  onOpenExport: () => void;
}

export const CombinedTimelineSection: React.FC<CombinedTimelineSectionProps> = ({
  project,
  flowModel,
  forceActivate = false,
  request,
  onUpdateProject,
  onInspectSource,
  onOpenExport,
}) => {
  const editorId = project.activeWorkingCutId;
  const activeTimelineNode = editorId ? project.nodes[editorId] : undefined;
  const hasPersistedTimeline = Boolean(editorId && project.timelines?.[editorId]?.filmSources);
  const [selectedTimelineSourceId, setSelectedTimelineSourceId] = useState<string | null>(
    editorId ?? null,
  );
  const [safeAreas, setSafeAreas] = useState(false);
  const [activated, setActivated] = useState(() => hasPersistedTimeline || forceActivate);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hasPersistedTimeline || forceActivate) {
      setActivated(true);
    }
  }, [hasPersistedTimeline, forceActivate]);

  useEffect(() => {
    if (activated || flowModel.scenes.length === 0) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActivated(true);
          observer.disconnect();
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activated, flowModel.scenes.length]);

  const { readiness } = flowModel;

  return (
    <div ref={hostRef} data-art-exclusion className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-heading font-semibold text-text-primary">
          The cut
          <span className="ml-3 text-xs font-normal tabular-nums text-text-muted">
            {Math.round(flowModel.totalCutDurationSec)} s of {targetRuntimeSec(project)} s ·{' '}
            {flowModel.readyShots === flowModel.totalShots
              ? 'every shot has a take'
              : `${flowModel.readyShots} of ${flowModel.totalShots} shots have takes`}
          </span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs font-medium',
              readiness.blockerCount > 0
                ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                : readiness.warningCount > 0
                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
            )}
          >
            {readiness.blockerCount > 0
              ? `${readiness.blockerCount} blocker${readiness.blockerCount === 1 ? '' : 's'}`
              : readiness.warningCount > 0
                ? `${readiness.warningCount} warning${readiness.warningCount === 1 ? '' : 's'}`
                : 'Delivery ready'}
          </span>


          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-text-primary px-3.5 py-1.5 text-xs font-semibold text-surface transition hover:opacity-90"
          >
            <Download className="size-3.5" />
            <span>Export…</span>
          </button>
        </div>
      </div>

      {/* Embedded Timeline & Preview Studio */}
      <div className="overflow-hidden rounded-2xl border border-subtle bg-surface">
        {activated ? (
          <div className="flex h-[min(80vh,760px)] min-h-[560px] flex-col overflow-hidden">
            <TimelineEditorWorkspace
              key={editorId ?? 'empty'}
              standalone
              request={request}
              project={project}
              node={activeTimelineNode}
              onUpdateProject={onUpdateProject}
              onSelectNode={(id) => setSelectedTimelineSourceId(id)}
              selectedNodeId={selectedTimelineSourceId}
              onInspectSource={onInspectSource}
              safeAreas={safeAreas}
              onToggleSafeAreas={() => setSafeAreas((v) => !v)}
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <Film className="size-6 text-text-muted" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-text-primary">
                Timeline ready to assemble your cut
              </p>
              <p className="max-w-md text-xs text-text-muted">
                As you write scenes, plan shots, and generate takes above, every shot combines automatically here in cut order.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivated(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-card px-3.5 py-1.5 text-xs font-medium text-text-primary transition hover:bg-hover"
            >
              <Play className="size-3.5" />
              <span>Open Timeline Studio</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
