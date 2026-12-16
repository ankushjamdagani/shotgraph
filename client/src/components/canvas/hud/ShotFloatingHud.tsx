import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, Crosshair } from 'lucide-react';
import { alignedSourceStart } from '../../../../../server/src/domain/generationTiming';
import { resolvePlan } from '../../../../../server/src/domain/shotPlan';
import { shotRehearsalState } from '../../../../../server/src/services/shotRehearsalState';
import { motionTakeInfo } from '../../../../../server/src/domain/motionTakeInfo';
import { takeMediaInfo } from '../../../../../server/src/domain/mediaInfo';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { Button } from '../../ui/button';
import { DebugBundleLink, OutputRating, TraceLink } from '../../ui/generation-feedback';
import { Input } from '../../ui/input';
import { ComfyGenerationPanel } from './ComfyGenerationPanel';
import { ShotGenerationReview } from './ShotGenerationReview';
import { ShotBundlePanel } from './ShotBundlePanel';
import { ShotFramesPanel } from './ShotFramesPanel';

export type ShotHudTab = 'frames' | 'generate' | 'bundle' | 'takes';

export interface ShotFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  initialTab?: ShotHudTab;
  /** Changes on every request to show `initialTab`, so a repeat request still switches. */
  tabRequestId?: number;
  focusTakeId?: string;
  onApplyTake?: (node: VersionNode, placementId?: string, shorten?: boolean) => Promise<void>;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onOpenAsset?: (assetId: string) => void;
  onOpenPrevis?: (id: string, planId?: string) => void;
  /** Jump to the node a bundle field came from. */
  onFocusNode?: (id: string) => void;
  /** Open a code take's composition in the Motion editor. */
  onOpenCodeTake?: (id: string) => void;
}

export function ShotFloatingHud({
  node,
  project,
  onUpdateProject,
  onApplyTake,
  initialTab,
  tabRequestId,
  focusTakeId,
  onMediaDrop,
  onOpenPrevis,
  onFocusNode,
  onOpenCodeTake,
}: ShotFloatingHudProps) {
  const [focus, setFocus] = useState<{ section: string; seq: number }>();
  const [source, setSource] = useState<'ai' | 'code' | 'import'>('ai');
  const [editingBrief, setEditingBrief] = useState(false);
  const [takeId, setTakeId] = useState<string | undefined>(focusTakeId);
  useEffect(() => {
    if (focusTakeId) {
      setTakeId(focusTakeId);
      setFocus({ section: 'takes', seq: tabRequestId ?? 0 });
      setShowArchived(true);
    } else if (initialTab) {
      setFocus({ section: sectionFor[initialTab], seq: tabRequestId ?? 0 });
    }
  }, [focusTakeId, initialTab, tabRequestId]);
  const [shortenTakeId, setShortenTakeId] = useState<string>();
  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter(clip => clip.shotId === node.id) ?? [];
  // A shot placed more than once must name the clip a take replaces; never the first one silently.
  const [placementId, setPlacementId] = useState('');
  const placement = placements.length === 1 ? placements[0] : placements.find(clip => clip.id === placementId);
  const [showArchived, setShowArchived] = useState(false);
  const [takeBusy, setTakeBusy] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [aligning, setAligning] = useState(false);
  const [takePlayheadSec, setTakePlayheadSec] = useState(0);
  const [selectedMarkId, setSelectedMarkId] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const takes = Object.values(project.nodes).filter(entry => entry.stage === 'footage' && entry.parentId === node.id);
  const visibleTakes = takes.filter(take => showArchived || !take.videoTakeArchived);
  const currentTake = visibleTakes.find(take => take.id === takeId)
    ?? visibleTakes.find(take => take.id === node.preferredVideoTakeId)
    ?? visibleTakes.at(-1);
  const currentTakeWithMarks = currentTake;
  // Only marks snapshotted at submission carry a generated-time position.
  const takeActionMarks = (currentTakeWithMarks?.actionMarks ?? []).flatMap(mark =>
    mark.atGeneratedSec === undefined ? [] : [{ ...mark, atGeneratedSec: mark.atGeneratedSec }]);
  const takeAlignment = currentTakeWithMarks?.actionAlignment;
  useEffect(() => {
    setTakePlayheadSec(0);
    setSelectedMarkId(takeAlignment?.markId ?? takeActionMarks[0]?.id ?? '');
  }, [currentTake?.id]);
  const duration = Number(currentTake?.artifacts.metadata?.durationSec);
  const mediaDurationSec = Number.isFinite(duration) && duration > 0 ? duration : (placement && cut ? placement.frames / cut.fps : 0);
  const alignmentResult = placement && cut && takeAlignment
    ? alignedSourceStart(currentTakeWithMarks, placement.frames, cut.fps, mediaDurationSec)
    : undefined;
  const effectiveSourceStartSec = alignmentResult?.aligned ? alignmentResult.sourceStartSec : (placement?.sourceStartSec ?? 0);
  const usableFrames = placement && cut && Number.isFinite(duration)
    ? Math.floor((duration - effectiveSourceStartSec) * cut.fps + 0.001) : placement?.frames ?? 0;
  const resolvedPlan = resolvePlan(project.nodes, node.id);
  const previs = resolvedPlan?.previs;
  const rehearsalState = shotRehearsalState(project, node);
  const needsRehearsal = rehearsalState.kind !== 'adopted';
  const needsShortening = Boolean(placement && usableFrames < placement.frames);
  const updateTakes = async (operation: 'add' | 'code' | 'prefer' | 'archive' | 'pull', id?: string, previsId?: string) => {
    setTakeBusy(true);
    try {
      const root = `/api/projects/${project.id}/nodes`;
      const url = operation === 'add' || operation === 'code' ? root : operation === 'archive' ? `${root}/${id}/archive-video-take`
        : `${root}/${node.id}/${operation === 'pull' ? 'pull-rehearsal' : 'prefer-video-take'}`;
      const input = operation === 'add' ? { stage: 'footage', parentId: node.id, title: `Take ${takes.length + 1}` }
        : operation === 'code' ? { stage: 'footage', parentId: node.id, source: 'code', title: `Code take ${takes.filter(take => take.type === 'source.motion').length + 1}` }
        : operation === 'archive' ? { archived: !currentTake?.videoTakeArchived }
        : operation === 'pull' ? { rehearsalId: id, ...(previsId ? { previsId } : {}) } : { takeId: id };
      const response = await apiFetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the take.');
      onUpdateProject(result.project);
      if (operation === 'add') setTakeId(result.node.id);
      if (operation === 'code') { setTakeId(result.node.id); onOpenCodeTake?.(result.node.id); }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the take.');
    } finally {
      setTakeBusy(false);
    }
  };

  const confirmingShorten = Boolean(currentTake && shortenTakeId === currentTake.id);
  const applyTake = async () => {
    if (!currentTake || !onApplyTake) return;
    if (needsShortening && !confirmingShorten) {
      setShortenTakeId(currentTake.id);
      return;
    }
    setShortenTakeId(undefined);
    setPlacing(true);
    try {
      await onApplyTake(currentTake, placement?.id, needsShortening);
    } catch {
      toast.error('Could not place this take.');
    } finally {
      setPlacing(false);
    }
  };
  const isPlaced = Boolean(
    placement &&
    currentTake &&
    placement.sourceId === currentTake.id &&
    (!alignmentResult?.aligned || Math.abs(placement.sourceStartSec - alignmentResult.sourceStartSec) < 1e-4),
  );
  const needsRealign = Boolean(
    placement &&
    currentTake &&
    placement.sourceId === currentTake.id &&
    alignmentResult?.aligned &&
    Math.abs(placement.sourceStartSec - alignmentResult.sourceStartSec) >= 1e-4,
  );

  const alignAction = async () => {
    if (!currentTake || !selectedMarkId) return;
    setAligning(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${currentTake.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionAlignment: { markId: selectedMarkId, takeSec: Number(takePlayheadSec.toFixed(3)) },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save action alignment.');
      onUpdateProject(result.project);
      toast.success('Action alignment saved.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save action alignment.');
    } finally {
      setAligning(false);
    }
  };

  const plan = resolvedPlan?.plan;
  const status = rehearsalStatus(rehearsalState.kind);
  return (
    <section aria-label="Shot" className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary">
      <header className="shrink-0 space-y-2 border-b border-subtle px-4 py-3">
        <div className="flex items-center gap-3">
          <Camera aria-hidden className="size-4 shrink-0 text-accent-primary" />
          <div className="min-w-0 flex-1">
            <span className="text-xs text-text-muted">Shot</span>
            <h2 className="truncate text-sm font-semibold" title={node.title}>{node.title}</h2>
          </div>
          {plan && <span className="shrink-0 text-xs tabular-nums text-text-secondary">
            {[plan.shotType, plan.duration !== undefined ? `${plan.duration}s` : undefined].filter(Boolean).join(' · ')}
          </span>}
        </div>
        <div role="status" aria-label="Rehearsal" className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={`inline-flex items-center gap-1.5 ${status.tone}`}>
            <span aria-hidden className={`size-1.5 rounded-full ${status.dot}`} />{status.label}
          </span>
          {rehearsalState.kind === 'update_available'
            ? <Button size="sm" variant="secondary" disabled={takeBusy}
                onClick={() => void updateTakes('pull', rehearsalState.rehearsalId, rehearsalState.previsId)}>Update Shot from rehearsal</Button>
            : previs && onOpenPrevis && rehearsalState.kind !== 'adopted' &&
              <Button size="sm" variant="quiet" onClick={() => onOpenPrevis(previs.id, plan?.id)}>Open Previs</Button>}
        </div>
      </header>
      <div data-inspector-scroll className="min-h-0 flex-1 divide-y divide-subtle overflow-y-auto">
        <ShotSection id="frames" title="Keyframes" focus={focus}>
          <ShotFramesPanel
            project={project}
            node={node}
            onUpdateProject={onUpdateProject}
            onUpdateRehearsal={
              rehearsalState.kind === 'update_available'
                ? () => updateTakes('pull', rehearsalState.rehearsalId, rehearsalState.previsId)
                : undefined
            }
            updatingRehearsal={takeBusy}
          />
        </ShotSection>
        <ShotSection id="prompt" title="Prompt" focus={focus}>
          <ShotGenerationReview project={project} node={node} onUpdateProject={onUpdateProject} onEditing={setEditingBrief} />
          <details className="group text-xs" open={focus?.section === 'prompt' || undefined}>
            <summary className="cursor-pointer select-none py-1 font-medium text-text-secondary hover:text-text-primary">What the model receives</summary>
            <div className="pt-2"><ShotBundlePanel project={project} node={node} onFocusNode={onFocusNode} /></div>
          </details>
        </ShotSection>
        <ShotSection id="generate" title="Generate" focus={focus}>
          <div role="radiogroup" aria-label="Take source" className="inline-flex rounded-md border border-subtle p-0.5 text-xs">
            {([['ai', 'AI video'], ['code', 'Code'], ['import', 'Import']] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={source === id} onClick={() => setSource(id)}
                className={`rounded px-2.5 py-1 ${source === id ? 'bg-card font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>{label}</button>
            ))}
          </div>
          {source === 'ai' ? <>
            {needsRehearsal && <p className="text-xs text-text-secondary">Approve this shot&apos;s rehearsal in the Previs before generating.</p>}
            <ComfyGenerationPanel node={node} project={project} onUpdateProject={onUpdateProject}
              embedded expanded blocked={needsRehearsal || editingBrief} />
          </> : source === 'code' ? (
            <div className="space-y-2 text-xs">
              <p className="text-text-secondary">Build the take as a composition (Remotion or Three.js) and render it frame by frame.</p>
              <Button size="sm" variant="secondary" disabled={takeBusy} onClick={() => void updateTakes('code')}>New code take</Button>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <p className="text-text-secondary">Bring in a take shot or rendered elsewhere.</p>
              <Button size="sm" variant="secondary" disabled={takeBusy || !onMediaDrop} onClick={() => void updateTakes('add')}>Import take</Button>
            </div>
          )}
        </ShotSection>
        <ShotSection id="takes" title="Takes" focus={focus}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-muted">{visibleTakes.length ? `${visibleTakes.length} ${visibleTakes.length === 1 ? 'take' : 'takes'}` : ''}</span>
            {takes.some(take => take.videoTakeArchived) && <Button size="sm" variant="quiet" onClick={() => setShowArchived(value => !value)}>{showArchived ? 'Hide archived' : 'Show archived'}</Button>}
          </div>
          {visibleTakes.length > 0 ? (
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Video takes">
              {visibleTakes.map(take => (
                <li className="shrink-0" key={take.id}>
                  <Button size="sm" variant="secondary" aria-pressed={currentTake?.id === take.id}
                    onClick={() => { setTakeId(take.id); setShortenTakeId(undefined); }}>
                    {take.title}{take.type === 'source.motion' ? ' · Code' : ''}{take.videoTakeArchived ? ' · Archived' : node.preferredVideoTakeId === take.id ? ' · Preferred' : ''}
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-text-muted">Generated and imported takes appear here.</p>}
          {currentTake?.artifacts.mediaUrl && (
            <div className="space-y-1.5">
              <video
                ref={videoRef}
                key={currentTake.id}
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full rounded-md bg-black"
                aria-label={currentTake.title}
                src={`/api/projects/${project.id}/media/${currentTake.artifacts.mediaUrl}`}
                onTimeUpdate={event => setTakePlayheadSec(event.currentTarget.currentTime)}
              />
              {takeActionMarks.length > 0 && mediaDurationSec > 0 && (
                <div className="space-y-1.5 rounded border border-subtle p-2 text-xs">
                  <div className="relative h-4 w-full rounded bg-canvas" aria-label="Take action marks scrubber">
                    {takeActionMarks.map(mark => {
                      const pct = Math.max(0, Math.min(100, (mark.atGeneratedSec / mediaDurationSec) * 100));
                      return (
                        <button
                          key={mark.id}
                          type="button"
                          title={`${mark.label} (${mark.atGeneratedSec.toFixed(2)}s)`}
                          aria-label={`Jump to ${mark.label} at ${mark.atGeneratedSec.toFixed(2)}s`}
                          style={{ left: `${pct}%` }}
                          className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-sm bg-accent-primary hover:bg-focus"
                          onClick={() => {
                            if (videoRef.current) videoRef.current.currentTime = mark.atGeneratedSec;
                            setTakePlayheadSec(mark.atGeneratedSec);
                            setSelectedMarkId(mark.id);
                          }}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {takeActionMarks.length > 1 && (
                      <select
                        aria-label="Action mark to align"
                        value={selectedMarkId}
                        onChange={event => setSelectedMarkId(event.target.value)}
                        className="rounded border border-subtle bg-surface px-2 py-1 text-xs"
                      >
                        {takeActionMarks.map(mark => (
                          <option key={mark.id} value={mark.id}>{mark.label} ({mark.atGeneratedSec.toFixed(2)}s)</option>
                        ))}
                      </select>
                    )}
                    <Button size="sm" variant="secondary" loading={aligning} disabled={!selectedMarkId} onClick={() => void alignAction()}>
                      <Crosshair aria-hidden className="mr-1 size-3.5" />
                      Align action ({takePlayheadSec.toFixed(2)}s)
                    </Button>
                    {takeAlignment && (
                      <span className="text-text-muted">
                        Aligned {takeActionMarks.find(m => m.id === takeAlignment.markId)?.label ?? 'mark'} at {takeAlignment.takeSec.toFixed(2)}s
                        {alignmentResult && alignmentResult.residualSec !== 0
                          ? ` (clamped ${Math.abs(alignmentResult.residualSec).toFixed(2)}s)`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {currentTake?.type === 'source.motion' && <CodeTakeInfo take={currentTake} />}
          {currentTake && <TakeChecks metadata={currentTake.artifacts.metadata} />}
          {currentTake && currentTake.type !== 'source.motion' && !currentTake.artifacts.mediaUrl && onMediaDrop && (
            <label className="block text-xs font-medium">
              Video file for {currentTake.title}
              <Input type="file" accept="video/*" disabled={currentTake.videoTakeArchived} onChange={event => {
                const file = event.target.files?.[0];
                if (file) onMediaDrop(currentTake.id, file);
              }} />
            </label>
          )}
          {currentTake && <div className="flex flex-wrap items-center gap-2">
            {currentTake.artifacts.mediaUrl && <>
              {onApplyTake && placements.length > 1 && <select aria-label="Timeline placement" value={placementId}
                onChange={event => { setPlacementId(event.target.value); setShortenTakeId(undefined); }} className="rounded border border-subtle bg-surface px-2 py-1 text-xs">
                <option value="">Choose placement</option>
                {placements.map(clip => <option key={clip.id} value={clip.id}>Clip {cut!.sequence.indexOf(clip) + 1}</option>)}
              </select>}
              {onApplyTake && <Button size="sm" loading={placing} disabled={!cut || isPlaced || currentTake.videoTakeArchived ||
                (placements.length > 0 && (!placement || usableFrames < 1))} onClick={() => void applyTake()}>
                {isPlaced ? 'In timeline' : confirmingShorten ? 'Shorten clip and use take' : needsRealign ? 'Re-align in timeline' : placements.length ? 'Use in timeline' : 'Add to timeline'}
              </Button>}
              {confirmingShorten && <Button size="sm" variant="quiet" onClick={() => setShortenTakeId(undefined)}>Cancel</Button>}
              {!currentTake.videoTakeArchived && node.preferredVideoTakeId !== currentTake.id &&
                <Button size="sm" variant="quiet" disabled={takeBusy} onClick={() => void updateTakes('prefer', currentTake.id)}>Prefer take</Button>}
            </>}
            {currentTake.type === 'source.motion' && onOpenCodeTake &&
              <Button size="sm" variant="secondary" onClick={() => onOpenCodeTake(currentTake.id)}>Edit composition</Button>}
            <Button size="sm" variant="quiet" disabled={takeBusy} onClick={() => void updateTakes('archive', currentTake.id)}>
              {currentTake.videoTakeArchived ? 'Restore take' : 'Archive take'}
            </Button>
            <span className="ml-auto flex items-center gap-1.5">
              {typeof currentTake.artifacts.metadata?.lastTraceId === 'string' && (
                <OutputRating
                  projectId={project.id}
                  output={{ kind: 'take', id: currentTake.id, traceId: currentTake.artifacts.metadata.lastTraceId }}
                  compact
                />
              )}
              <TraceLink traceId={currentTake.artifacts.metadata?.lastTraceId} projectId={project.id} label="Open take trace" />
              <DebugBundleLink
                projectId={project.id}
                output={{ kind: 'take', id: currentTake.id }}
              />
            </span>
          </div>}
        </ShotSection>
      </div>
    </section>
  );
}

const sectionFor: Record<ShotHudTab, string> = { frames: 'frames', generate: 'generate', bundle: 'prompt', takes: 'takes' };

function rehearsalStatus(kind: ReturnType<typeof shotRehearsalState>['kind']) {
  if (kind === 'adopted') return { label: 'Rehearsal approved', tone: 'text-text-secondary', dot: 'bg-success' };
  if (kind === 'update_available') return { label: 'New rehearsal approved', tone: 'text-text-primary', dot: 'bg-focus' };
  if (kind === 'unrehearsed') return { label: 'Not rehearsed: composition is the model\'s guess', tone: 'text-text-secondary', dot: 'bg-text-muted' };
  return { label: 'Rehearsal stale: the scene changed since approval', tone: 'text-warning', dot: 'bg-warning' };
}

/** One step of the Shot's flow. Scrolls itself into view when a caller asks for it. */
function ShotSection({ id, title, focus, children }: {
  id: string; title: string; focus?: { section: string; seq: number }; children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus?.section === id) ref.current?.scrollIntoView({ block: 'start' });
  }, [focus, id]);
  return (
    <section ref={ref} aria-label={title} data-shot-section={id} className="space-y-3 px-4 py-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h3>
      {children}
    </section>
  );
}

/** What a code take is set up as and whether it has been rendered. */
function CodeTakeInfo({ take }: { take: VersionNode }) {
  const info = motionTakeInfo(take.artifacts.metadata);
  const rendered = takeMediaInfo(take.artifacts);
  return (
    <p data-testid="code-take-info" className="flex flex-wrap gap-x-2 text-xs text-text-muted">
      <span>{info.runtimeLabel}</span><span>{info.settingsLabel}</span><span>{info.dimensionsLabel}</span><span>{info.sourceLabel}</span>
      <span>{rendered.hasSource ? `${take.isStale ? 'Previous render' : 'Rendered file'}: ${rendered.formatLabel} · ${rendered.fpsLabel} · ${rendered.durationLabel}` : 'Not rendered'}</span>
    </p>
  );
}

function TakeChecks({ metadata }: { metadata?: Record<string, unknown> }) {
  const check = metadata?.firstFrameCheck as { similarity?: number; matches?: boolean } | undefined;
  const hash = typeof metadata?.bundleHash === 'string' ? metadata.bundleHash : undefined;
  if (!check && !hash) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
      {hash && <span>Bundle <code className="font-mono">{hash.slice(0, 12)}</code></span>}
      {check && typeof check.similarity === 'number' && (
        <span role="status" className={check.matches === false ? 'text-danger' : undefined}>
          First frame {check.matches === false ? 'differs from' : 'matches'} the keyframe ({Math.round(check.similarity * 100)}%)
        </span>
      )}
    </p>
  );
}
