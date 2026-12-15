import { useEffect, useRef, useState } from 'react';
import { Camera, Crosshair, X } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { alignedSourceStart } from '../../../../../server/src/domain/generationTiming';
import { resolvePlan } from '../../../../../server/src/domain/shotPlan';
import { shotRehearsalState } from '../../../../../server/src/services/shotRehearsalState';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { Button, IconButton } from '../../ui/button';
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
  onClose: () => void;
  initialTab?: ShotHudTab;
  focusTakeId?: string;
  onApplyTake?: (node: VersionNode, placementId?: string, shorten?: boolean) => Promise<void>;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onOpenAsset?: (assetId: string) => void;
  onOpenPrevis?: (id: string) => void;
  /** Jump to the node a bundle field came from. */
  onFocusNode?: (id: string) => void;
}

export function ShotFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onApplyTake,
  initialTab,
  focusTakeId,
  onMediaDrop,
  onOpenPrevis,
  onFocusNode,
}: ShotFloatingHudProps) {
  const [tab, setTab] = useState<ShotHudTab>(focusTakeId ? 'takes' : initialTab ?? 'frames');
  const [showControls, setShowControls] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);
  const [takeId, setTakeId] = useState<string | undefined>(focusTakeId);
  useEffect(() => {
    if (focusTakeId) {
      setTakeId(focusTakeId);
      setTab('takes');
      setShowArchived(true);
    } else if (initialTab) {
      setTab(initialTab);
    }
  }, [focusTakeId, initialTab]);
  const [placementId, setPlacementId] = useState('');
  const [shortenTakeId, setShortenTakeId] = useState<string>();
  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter(clip => clip.shotId === node.id) ?? [];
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
  const previs = resolvedPlan?.previs ?? (resolvedPlan?.plan.linkedPrevisId ? project.nodes[resolvedPlan.plan.linkedPrevisId] : undefined);
  const rehearsalState = shotRehearsalState(project, node);
  const needsRehearsal = rehearsalState.kind !== 'adopted';
  const needsShortening = Boolean(placement && usableFrames < placement.frames);
  const updateTakes = async (operation: 'add' | 'prefer' | 'archive' | 'pull', id?: string, previsId?: string) => {
    setTakeBusy(true);
    try {
      const root = `/api/projects/${project.id}/nodes`;
      const url = operation === 'add' ? root : operation === 'archive' ? `${root}/${id}/archive-video-take`
        : `${root}/${node.id}/${operation === 'pull' ? 'pull-rehearsal' : 'prefer-video-take'}`;
      const input = operation === 'add' ? { stage: 'footage', parentId: node.id, title: `Take ${takes.length + 1}` }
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

  return (
    <section className="flex max-h-[82vh] w-[420px] min-h-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-text-primary">
      <header className="flex shrink-0 items-center gap-3 border-b border-subtle px-4 py-3">
        <Camera aria-hidden className="size-4 shrink-0 text-accent-primary" />
        <div className="min-w-0 flex-1">
          <span className="text-xs text-text-muted">Shot</span>
          <h2 className="truncate text-sm font-semibold" title={node.title}>{node.title}</h2>
        </div>
        <IconButton size="icon-sm" label="Close HUD" onClick={onClose}><X /></IconButton>
      </header>
      <Tabs.Root value={tab} onValueChange={value => setTab(value === 'frames' || value === 'takes' || value === 'bundle' ? value : 'generate')}
        className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Tabs.List aria-label="Shot workspace" className="flex shrink-0 gap-2 border-b border-subtle px-4">
          <Tabs.Trigger value="frames" className="border-b-2 border-transparent px-1 py-2 text-xs text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">Frames</Tabs.Trigger>
          <Tabs.Trigger value="generate" className="border-b-2 border-transparent px-1 py-2 text-xs text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">Generate</Tabs.Trigger>
          <Tabs.Trigger value="bundle" className="border-b-2 border-transparent px-1 py-2 text-xs text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">Bundle</Tabs.Trigger>
          <Tabs.Trigger value="takes" className="border-b-2 border-transparent px-1 py-2 text-xs text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">Takes ({takes.filter(take => !take.videoTakeArchived).length})</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="frames" className="min-h-0 overflow-y-auto p-4">
          {tab === 'frames' && (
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
          )}
        </Tabs.Content>
        <Tabs.Content value="generate" forceMount className="min-h-0 space-y-3 overflow-y-auto p-4 data-[state=inactive]:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {rehearsalState.kind === 'unrehearsed'
                ? "Unrehearsed: composition is the model's guess."
                : rehearsalState.kind === 'adopted'
                  ? 'Approved rehearsal linked'
                  : rehearsalState.kind === 'update_available'
                    ? 'New rehearsal approved'
                    : 'The scene changed since the rehearsal was approved. Approve it again in the Previs.'}
            </span>
            {rehearsalState.kind === 'update_available'
              ? (
                <Button size="sm" variant="secondary" disabled={takeBusy}
                  onClick={() => void updateTakes('pull', rehearsalState.rehearsalId, rehearsalState.previsId)}>
                  Update Shot from rehearsal
                </Button>
              )
              : previs && onOpenPrevis && (
                <Button size="sm" variant="quiet" onClick={() => onOpenPrevis(previs.id)}>Open Previs</Button>
              )}
          </div>
          <ShotGenerationReview project={project} node={node} onUpdateProject={onUpdateProject} onEditing={setEditingBrief} />
          {!showControls && <Button size="sm" disabled={needsRehearsal || editingBrief} onClick={() => setShowControls(true)}>Generate Shot</Button>}
          <ComfyGenerationPanel node={node} project={project} onUpdateProject={onUpdateProject}
            embedded expanded={showControls} blocked={needsRehearsal || editingBrief} />
        </Tabs.Content>
        <Tabs.Content value="bundle" className="min-h-0 overflow-y-auto p-4">
          {tab === 'bundle' && <ShotBundlePanel project={project} node={node} onFocusNode={onFocusNode} />}
        </Tabs.Content>
        <Tabs.Content value="takes" className="min-h-0 space-y-3 overflow-y-auto p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="secondary" disabled={takeBusy || !onMediaDrop} onClick={() => void updateTakes('add')}>Import take</Button>
            {takes.some(take => take.videoTakeArchived) && <Button size="sm" variant="quiet" onClick={() => setShowArchived(value => !value)}>{showArchived ? 'Hide archived' : 'Show archived'}</Button>}
          </div>
          {visibleTakes.length > 0 ? (
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Video takes">
              {visibleTakes.map(take => (
                <li className="shrink-0" key={take.id}>
                  <Button size="sm" variant="secondary" aria-pressed={currentTake?.id === take.id}
                    onClick={() => { setTakeId(take.id); setShortenTakeId(undefined); }}>
                    {take.title}{take.videoTakeArchived ? ' · Archived' : node.preferredVideoTakeId === take.id ? ' · Preferred' : ''}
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
          {currentTake && <TakeChecks metadata={currentTake.artifacts.metadata} />}
          {currentTake && !currentTake.artifacts.mediaUrl && onMediaDrop && (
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
        </Tabs.Content>
      </Tabs.Root>
    </section>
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
