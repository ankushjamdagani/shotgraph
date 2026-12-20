import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, ChevronRight, Crosshair, Plus, ArrowUpRight, Ellipsis } from 'lucide-react';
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
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { ShotFramesPanel, type KeyframesStatusResponse } from './ShotFramesPanel';

export type ShotHudTab = 'frames' | 'generate' | 'bundle' | 'takes';

export interface ShotFloatingHudProps {
  expanded?: boolean;
  onExpand?: () => void;
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  initialTab?: ShotHudTab;
  /** Changes on every request to show `initialTab`, so a repeat request still switches. */
  tabRequestId?: number;
  focusTakeId?: string;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onOpenAsset?: (assetId: string) => void;
  onOpenPrevis?: (id: string, planId?: string, tool?: 'spline' | 'lighting') => void;
  /** Jump to the node a bundle field came from. */
  onFocusNode?: (id: string) => void;
  /** Open a code take's composition in the Motion editor. */
  onOpenCodeTake?: (id: string) => void;
  /** Places a Shot that has no placement in the timeline, playing this take. */
  onPlaceTake?: (take: VersionNode) => Promise<void>;
}

export function ShotFloatingHud({
  expanded = false,
  onExpand,
  node,
  project,
  onUpdateProject,
  initialTab,
  tabRequestId,
  focusTakeId,
  onMediaDrop,
  onOpenPrevis,
  onFocusNode,
  onOpenCodeTake,
  onPlaceTake,
}: ShotFloatingHudProps) {
  const [screen, setScreen] = useState<HTMLDivElement | null>(null);
  const [rail, setRail] = useState<HTMLDivElement | null>(null);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<'start' | 'end'>();
  const [inputsOpen, setInputsOpen] = useState(false);
  const [frameStatus, setFrameStatus] = useState<KeyframesStatusResponse>();
  const [compare, setCompare] = useState(false);
  const [reference, setReference] = useState<string>();
  const [create, setCreate] = useState(initialTab === 'generate');
  const [focus, setFocus] = useState<{ section: string; seq: number }>();
  const [source, setSource] = useState<'ai' | 'code' | 'import'>('ai');
  const [editingBrief, setEditingBrief] = useState(false);
  const [takeId, setTakeId] = useState<string | undefined>(focusTakeId);
  useEffect(() => {
    if (focusTakeId) {
      setTakeId(focusTakeId);
      setFrame(undefined);
      setReference(undefined);
      setCreate(false);
      setFocus({ section: 'takes', seq: tabRequestId ?? 0 });
      setShowArchived(true);
    } else if (initialTab) {
      setInputsOpen(initialTab === 'frames');
      setCreate(initialTab === 'generate');
      setFrame(initialTab === 'frames' && !node.keyframes?.approval ? 'start' : undefined);
      setReference(undefined);
      setFocus({ section: sectionFor[initialTab], seq: tabRequestId ?? 0 });
    }
  }, [focusTakeId, initialTab, tabRequestId]);
  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter((clip) => clip.shotId === node.id) ?? [];
  // Split pieces of the Shot share its ★ take; the first piece shows the alignment.
  const placement = placements[0];
  const [showArchived, setShowArchived] = useState(false);
  const [takeBusy, setTakeBusy] = useState(false);
  const [aligning, setAligning] = useState(false);
  const [takePlayheadSec, setTakePlayheadSec] = useState(0);
  const [selectedMarkId, setSelectedMarkId] = useState('');
  const [pendingImportId, setPendingImportId] = useState<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const takes = Object.values(project.nodes).filter((entry) => entry.stage === 'footage' && entry.parentId === node.id);
  const visibleTakes = takes.filter((take) => showArchived || !take.videoTakeArchived);
  const currentTake =
    visibleTakes.find((take) => take.id === takeId) ??
    visibleTakes.find((take) => take.id === node.preferredVideoTakeId) ??
    visibleTakes
      .slice()
      .reverse()
      .find((take) => take.artifacts.mediaUrl) ??
    visibleTakes.at(-1);
  const currentTakeWithMarks = currentTake;
  const previousCount = useRef(takes.length);
  useEffect(() => {
    if (takes.length > previousCount.current) {
      setTakeId(takes.at(-1)?.id);
      setFrame(undefined);
      setCreate(false);
      setReference(undefined);
    }
    previousCount.current = takes.length;
  }, [takes.length]);
  const otherTakes = visibleTakes.filter((t) => t.id !== currentTake?.id && t.artifacts.mediaUrl);
  const [compareId, setCompareId] = useState('');
  const other = otherTakes.find((t) => t.id === compareId) ?? otherTakes[0];
  const secondVideo = useRef<HTMLVideoElement>(null);
  const showVideo = !!currentTake?.artifacts.mediaUrl && !frame && !reference;
  const choose = (which?: 'start' | 'end') => {
    setFrame(which);
    setReference(undefined);
    setCompare(false);
  };
  const pickTake = (id: string) => {
    choose();
    setCreate(false);
    setTakeId(id);
  };
  const step = (frames: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = Math.max(0, el.currentTime + frames / (project.fps || 24));
  };
  // Only marks snapshotted at submission carry a generated-time position.
  const takeActionMarks = (currentTakeWithMarks?.actionMarks ?? []).flatMap((mark) =>
    mark.atGeneratedSec === undefined ? [] : [{ ...mark, atGeneratedSec: mark.atGeneratedSec }],
  );
  const takeAlignment = currentTakeWithMarks?.actionAlignment;
  useEffect(() => {
    setTakePlayheadSec(0);
    setSelectedMarkId(takeAlignment?.markId ?? takeActionMarks[0]?.id ?? '');
  }, [currentTake?.id]);
  const duration = Number(currentTake?.artifacts.metadata?.durationSec);
  const mediaDurationSec =
    Number.isFinite(duration) && duration > 0 ? duration : placement && cut ? placement.frames / cut.fps : 0;
  const alignmentResult =
    placement && cut && takeAlignment
      ? alignedSourceStart(currentTakeWithMarks, placement.frames, cut.fps, mediaDurationSec)
      : undefined;
  const resolvedPlan = resolvePlan(project.nodes, node.id);
  const previs = resolvedPlan?.previs;
  const rehearsalState = shotRehearsalState(project, node);
  const needsRehearsal = rehearsalState.kind !== 'adopted';
  const updateTakes = async (operation: 'add' | 'code' | 'prefer' | 'archive' | 'pull', id?: string, previsId?: string) => {
    setTakeBusy(true);
    try {
      const root = `/api/projects/${project.id}/nodes`;
      const url =
        operation === 'add' || operation === 'code'
          ? root
          : operation === 'archive'
            ? `${root}/${id}/archive-video-take`
            : `${root}/${node.id}/${operation === 'pull' ? 'pull-rehearsal' : 'prefer-video-take'}`;
      const input =
        operation === 'add'
          ? { stage: 'footage', parentId: node.id, title: `Take ${takes.length + 1}` }
          : operation === 'code'
            ? {
                stage: 'footage',
                parentId: node.id,
                source: 'code',
                title: `Code take ${takes.filter((take) => take.type === 'source.motion').length + 1}`,
              }
            : operation === 'archive'
              ? { archived: !currentTake?.videoTakeArchived }
              : operation === 'pull'
                ? { rehearsalId: id, ...(previsId ? { previsId } : {}) }
                : { takeId: id };
      const response = await apiFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the take.');
      onUpdateProject(result.project);
      if (operation === 'add') {
        setTakeId(result.node.id);
        setPendingImportId(result.node.id);
      }
      if (operation === 'code') {
        setTakeId(result.node.id);
        onOpenCodeTake?.(result.node.id);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the take.');
    } finally {
      setTakeBusy(false);
    }
  };

  // Where the ★ take stands in the timeline: playing, or offered as an update to an edited placement.
  const inTimeline = !!currentTake && placements.some((clip) => clip.sourceId === currentTake.id);
  const offered = !!currentTake && placements.some((clip) => cut?.filmAlternatives?.[clip.id] === currentTake.id);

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
  const newer =
    rehearsalState.kind === 'update_available'
      ? project.nodes[rehearsalState.previsId]?.previsShots?.[rehearsalState.planId]?.approvedRehearsal
      : undefined;
  const openPrevis = () => {
    if (previs) onOpenPrevis?.(previs.id, plan?.id);
  };
  const selectedStart =
    node.keyframes?.takes.find((t) => t.id === node.keyframes?.selection?.startFrameId) ??
    node.keyframes?.takes.filter((t) => t.which !== 'end').at(-1);
  const ready = frameStatus?.approval.status === 'approved' && !!node.keyframes?.approval;
  const [reviewChange, setReviewChange] = useState(false);
  const canCompare = showVideo
    ? !!other
    : Boolean(
        frameStatus?.composition?.[frame ?? 'start'] &&
        (frame === 'end' ? node.keyframes?.selection?.endFrameId : selectedStart),
      );
  const refs = (plan?.subjectAssetIds ?? []).flatMap((id) => {
    const asset = project.assets?.[id];
    const url = resolveMediaPreviewSrc(project.id, asset?.variants.find((v) => v.media?.mediaUrl)?.media?.mediaUrl);
    return asset && url ? [{ id, name: asset.name, url }] : [];
  });
  const creating = !frame && (create || !showVideo);
  const frameFirst = creating && !ready && source === 'ai';
  const approvePreview =
    frameFirst &&
    !needsRehearsal &&
    !showVideo &&
    !!selectedStart &&
    !reference &&
    node.keyframes?.endFrame !== 'wanted' &&
    frameStatus?.approval.status === 'none';
  const inputFrames = [
    selectedStart,
    node.keyframes?.endFrame === 'wanted'
      ? node.keyframes.takes.find((t) => t.id === node.keyframes?.selection?.endFrameId)
      : undefined,
  ];
  const videoUrl = (take: VersionNode) => resolveMediaPreviewSrc(project.id, take.artifacts.mediaUrl);
  return (
    <section
      aria-label="Shot"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-xs text-text-primary"
    >
      <header className="shrink-0 space-y-1 border-b border-subtle px-4 pt-3 pb-2">
        <div className="flex items-center gap-3">
          <Camera aria-hidden className="size-4 shrink-0 text-text-secondary" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] leading-5 font-semibold" title={node.title}>
              {node.title}
            </h2>
          </div>
          {plan && (
            <span className="max-w-[40%] truncate font-mono text-xs tabular-nums text-text-secondary">
              {[plan.shotType, plan.lens, plan.duration !== undefined ? `${plan.duration}s` : undefined]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
        <div role="status" aria-label="Rehearsal" className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={`inline-flex items-center gap-1.5 ${status.tone}`}>
            <span aria-hidden className={`size-1.5 rounded-full ${status.dot}`} />
            {status.label}
          </span>
          {rehearsalState.kind === 'update_available' && (
            <button onClick={() => setReviewChange(!reviewChange)}>Review changes</button>
          )}
          {rehearsalState.kind === 'update_available' ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={takeBusy}
              onClick={() => void updateTakes('pull', rehearsalState.rehearsalId, rehearsalState.previsId)}
            >
              Update Shot from rehearsal
            </Button>
          ) : (
            previs &&
            onOpenPrevis && (
              <Button size="sm" variant="quiet" onClick={openPrevis}>
                Open Previs <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            )
          )}
        </div>
        {reviewChange && newer && (
          <div className="space-y-2 rounded bg-card p-2">
            <p>Updating replaces the 3D guide. Your existing frames and videos stay available.</p>
            <div className="grid grid-cols-2 gap-2">
              {[node.sourceRehearsal, newer].map((r, i) => (
                <div key={i}>
                  {r?.frames?.startUrl && (
                    <img
                      src={resolveMediaPreviewSrc(project.id, r.frames.startUrl)}
                      alt={i ? 'New guide' : 'Previous guide'}
                      className="aspect-video w-full object-contain"
                    />
                  )}
                  <p>
                    {i ? 'New' : 'Previous'} ·{' '}
                    {[r?.camera?.cameraMovement, r?.camera?.lensFocalLength, r?.durationSec && r.durationSec + 's']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </header>

      <div
        className={
          expanded ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(315px,30vw,440px)]' : 'flex min-h-0 flex-1 flex-col'
        }
      >
        <section
          aria-label="Takes"
          className={expanded ? 'flex min-h-0 min-w-0 flex-col bg-canvas' : 'shrink-0 border-b border-subtle bg-canvas'}
        >
          <div className="flex min-h-9 items-center gap-3 px-4 py-1">
            {frame || reference ? <button onClick={() => choose()}>← Shot</button> : null}
            <strong className="min-w-0 flex-1 truncate">
              {reference
                ? 'Reference'
                : frame
                  ? frame === 'start'
                    ? 'Start frame'
                    : 'End frame'
                  : showVideo
                    ? currentTake?.title
                    : selectedStart
                      ? 'Start frame'
                      : 'Rehearsal'}
            </strong>
            {showVideo && inTimeline && <span className="text-success">In cut</span>}
            {canCompare && !reference && (
              <button
                aria-pressed={compare}
                className="aria-pressed:text-amber-400"
                onClick={() => {
                  setCompare(!compare);
                  if (!expanded) onExpand?.();
                }}
              >
                Compare
              </button>
            )}
            {!reference && !frame && currentTake && (
              <details className="relative">
                <summary aria-label="Version actions" className="cursor-pointer list-none rounded p-1 hover:bg-card">
                  <Ellipsis aria-hidden className="size-4" />
                </summary>
                <div className="absolute right-0 z-20 grid w-52 gap-2 rounded-md border border-subtle bg-surface p-3 shadow-lg">
                  {showVideo && !currentTake.videoTakeArchived && node.preferredVideoTakeId !== currentTake.id && (
                    <Button
                      size="sm"
                      variant="quiet"
                      disabled={takeBusy}
                      onClick={() => void updateTakes('prefer', currentTake.id)}
                    >
                      Prefer take
                    </Button>
                  )}
                  {showVideo && (
                    <a className="p-2" download href={videoUrl(currentTake)}>
                      Download
                    </a>
                  )}
                  {currentTake.type === 'source.motion' && onOpenCodeTake && (
                    <Button size="sm" variant="secondary" onClick={() => onOpenCodeTake(currentTake.id)}>
                      Edit composition
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={takeBusy}
                    onClick={() => void updateTakes('archive', currentTake.id)}
                  >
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
                    <TraceLink
                      traceId={currentTake.artifacts.metadata?.lastTraceId}
                      projectId={project.id}
                      label="Open take trace"
                    />
                    <DebugBundleLink projectId={project.id} output={{ kind: 'take', id: currentTake.id }} />
                  </span>
                </div>
              </details>
            )}
          </div>
          <div
            ref={setScreen}
            onDoubleClick={() => {
              if (!expanded) onExpand?.();
            }}
            className={
              expanded ? 'relative flex min-h-0 flex-1 bg-black' : 'relative flex aspect-video max-h-[29vh] w-full bg-black'
            }
          >
            {reference ? (
              <img className="size-full object-contain" src={reference} alt="Selected reference" />
            ) : (
              showVideo &&
              currentTake && (
                <>
                  <video
                    ref={videoRef}
                    key={currentTake.id}
                    controls
                    playsInline
                    preload="metadata"
                    className="size-full min-w-0 flex-1 bg-black object-contain"
                    onPlay={() => {
                      if (secondVideo.current) void secondVideo.current.play().catch(() => {});
                    }}
                    onPause={() => secondVideo.current?.pause()}
                    onSeeked={(e) => {
                      if (secondVideo.current) secondVideo.current.currentTime = e.currentTarget.currentTime;
                    }}
                    aria-label={currentTake.title}
                    src={`/api/projects/${project.id}/media/${currentTake.artifacts.mediaUrl}`}
                    onLoadedMetadata={(event) => {
                      if (takePlayheadSec) event.currentTarget.currentTime = takePlayheadSec;
                    }}
                    onTimeUpdate={(event) => setTakePlayheadSec(event.currentTarget.currentTime)}
                  />

                  {compare && other && (
                    <video
                      className="size-full min-w-0 flex-1 border-l border-subtle object-contain"
                      ref={secondVideo}
                      key={other.id}
                      muted
                      playsInline
                      controls
                      src={videoUrl(other)}
                      aria-label={'Compare ' + other.title}
                    />
                  )}
                </>
              )
            )}
          </div>
          {expanded && showVideo && (
            <div className="flex items-center justify-center gap-3 py-2">
              <button onClick={() => step(-1)}>−1 frame</button>
              <span className="tabular-nums">{takePlayheadSec.toFixed(2)}s</span>
              <button onClick={() => step(1)}>+1 frame</button>
              {compare && other && (
                <select
                  className="max-w-36 bg-card"
                  aria-label="Compare version"
                  value={other.id}
                  onChange={(e) => setCompareId(e.target.value)}
                >
                  {otherTakes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <div className="px-3 py-2 empty:hidden" ref={setRail} />
          {!frame && !reference && takes.length > 0 && (
            <div className="flex min-w-0 items-center gap-2 px-4 py-2">
              <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto" aria-label="Video takes">
                {visibleTakes.map((take, i) => (
                  <li key={take.id} className="shrink-0">
                    <button
                      aria-label={
                        take.title +
                        (node.preferredVideoTakeId === take.id ? ' · Preferred' : '') +
                        (take.videoTakeArchived ? ' · Archived' : '')
                      }
                      title={take.title}
                      aria-pressed={currentTake?.id === take.id}
                      onPointerEnter={(e) => {
                        const video = e.currentTarget.querySelector('video');
                        if (video) void video.play().catch(() => {});
                      }}
                      onPointerLeave={(e) => e.currentTarget.querySelector('video')?.pause()}
                      onClick={() => pickTake(take.id)}
                      onDoubleClick={() => onExpand?.()}
                      className="relative grid h-10 w-[68px] place-items-center overflow-hidden rounded border border-subtle bg-card aria-pressed:border-text-primary"
                    >
                      {take.artifacts.mediaUrl && (
                        <video
                          className="pointer-events-none absolute size-full object-cover"
                          preload="metadata"
                          muted
                          playsInline
                          src={videoUrl(take)}
                        />
                      )}
                      <span className="absolute bottom-0 left-0 rounded-tr bg-black/80 px-1.5 py-0.5 text-white">
                        V{i + 1}
                        {take.videoTakeArchived ? ' · archived' : take.id === node.preferredVideoTakeId ? ' ★' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {takes.some((t) => t.videoTakeArchived) && (
                <button onClick={() => setShowArchived(!showArchived)}>
                  {showArchived ? 'Hide archived' : 'Show archived'}
                </button>
              )}
              {!showVideo && !create && (
                <button
                  className="rounded p-2 text-text-secondary hover:bg-card"
                  aria-label="New version"
                  onClick={() => setCreate(true)}
                >
                  <Plus className="size-4" />
                </button>
              )}
            </div>
          )}
          {currentTake?.type === 'source.motion' && !showVideo && onOpenCodeTake && (
            <Button variant="quiet" size="sm" onClick={() => onOpenCodeTake(currentTake.id)}>
              Edit composition
            </Button>
          )}
        </section>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col border-subtle border-l">
          <div data-inspector-scroll className="min-h-0 flex-1 divide-y divide-subtle overflow-y-auto">
            <div hidden={!!frame}>
              <ShotSection id="prompt" title="Direction" focus={focus}>
                <ShotGenerationReview
                  project={project}
                  node={node}
                  onUpdateProject={onUpdateProject}
                  onEditing={setEditingBrief}
                />
              </ShotSection>
            </div>
            <ShotSection id="frames" title={frame ? 'Frame options' : 'Visual inputs'} focus={focus}>
              {!frame && (
                <button
                  type="button"
                  aria-expanded={inputsOpen}
                  aria-controls="shot-inputs"
                  aria-label="Visual inputs"
                  className="flex w-full items-center gap-2 text-[13px] font-medium hover:text-text-secondary"
                  onClick={() => setInputsOpen(!inputsOpen)}
                >
                  <ChevronRight aria-hidden className={`size-4 text-text-secondary ${inputsOpen ? 'rotate-90' : ''}`} />
                  Visual inputs
                  <span className="ml-auto flex items-center gap-1.5 text-xs text-text-secondary">
                    {frameStatus &&
                      ['stale', 'invalid', 'reconfirm', 'incomplete'].includes(frameStatus.approval.status) && (
                        <span className="text-warning">Review frames</span>
                      )}
                    {!inputsOpen &&
                      inputFrames.map(
                        (take, i) =>
                          take?.mediaUrl && (
                            <img
                              className="h-6 w-10 rounded object-cover"
                              key={take.id}
                              alt={i ? 'End' : 'Start'}
                              src={resolveMediaPreviewSrc(project.id, take.mediaUrl)}
                            />
                          ),
                      )}
                    {!inputsOpen && refs.length > 0 && (
                      <span>
                        {refs.length} {refs.length === 1 ? 'subject' : 'subjects'}
                      </span>
                    )}
                  </span>
                </button>
              )}
              <div id="shot-inputs" hidden={!frame && !inputsOpen}>
                {frame && <h3 className="text-[13px] font-semibold">Frame options</h3>}
                <ShotFramesPanel
                  project={project}
                  node={node}
                  onUpdateProject={onUpdateProject}
                  active={frame}
                  choose={choose}
                  showResult={showVideo || !!reference}
                  screen={screen}
                  rail={rail}
                  approvePreview={approvePreview}
                  actions={actions}
                  compare={compare}
                  onStatus={setFrameStatus}
                  onReference={setReference}
                />

                {!frame && refs.length > 0 && (
                  <section className="space-y-2 pt-3">
                    <h3 className="text-[13px] font-semibold">Subjects</h3>
                    <div className="flex gap-2 overflow-x-auto">
                      {refs.map((r) => (
                        <button
                          className="shrink-0"
                          key={r.id}
                          onClick={() => {
                            setReference(r.url);
                            setCompare(false);
                          }}
                        >
                          <img className="h-12 w-16 rounded object-cover" alt="" src={r.url} />
                          {r.name}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </ShotSection>
            <div hidden={!!frame} className="space-y-3 p-4">
              {currentTake?.type === 'source.motion' && <CodeTakeInfo take={currentTake} />}
              {currentTake && <TakeChecks metadata={currentTake.artifacts.metadata} />}
              {currentTake && currentTake.type !== 'source.motion' && !currentTake.artifacts.mediaUrl && onMediaDrop && (
                <label className="block text-xs font-medium">
                  Video file for {currentTake.title}
                  <Input
                    ref={importInput}
                    type="file"
                    accept="video/*"
                    disabled={currentTake.videoTakeArchived}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) onMediaDrop(currentTake.id, file);
                    }}
                  />
                </label>
              )}

              {showVideo && currentTake && takeActionMarks.length > 0 && (
                <details>
                  <summary className="cursor-pointer">Timing and beat alignment</summary>
                  {takeActionMarks.length > 0 && mediaDurationSec > 0 && (
                    <div className="space-y-1.5 rounded border border-subtle p-2 text-xs">
                      <div className="relative h-4 w-full rounded bg-canvas" aria-label="Take action marks scrubber">
                        {takeActionMarks.map((mark) => {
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
                            onChange={(event) => setSelectedMarkId(event.target.value)}
                            className="rounded border border-subtle bg-surface px-2 py-1 text-xs"
                          >
                            {takeActionMarks.map((mark) => (
                              <option key={mark.id} value={mark.id}>
                                {mark.label} ({mark.atGeneratedSec.toFixed(2)}s)
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={aligning}
                          disabled={!selectedMarkId}
                          onClick={() => void alignAction()}
                        >
                          <Crosshair aria-hidden className="mr-1 size-3.5" />
                          Align action ({takePlayheadSec.toFixed(2)}s)
                        </Button>
                        {takeAlignment && (
                          <span className="text-text-muted">
                            Aligned {takeActionMarks.find((m) => m.id === takeAlignment.markId)?.label ?? 'mark'} at{' '}
                            {takeAlignment.takeSec.toFixed(2)}s
                            {alignmentResult && alignmentResult.residualSec !== 0
                              ? ` (clamped ${Math.abs(alignmentResult.residualSec).toFixed(2)}s)`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </details>
              )}
              <details open={initialTab === 'bundle' || undefined}>
                <summary className="cursor-pointer">Generation details</summary>
                <ShotBundlePanel project={project} node={node} onFocusNode={onFocusNode} />
              </details>
              <ComfyGenerationPanel
                node={node}
                project={project}
                onUpdateProject={onUpdateProject}
                expanded
                embedded
                actionTarget={creating && !reference && source === 'ai' && !frameFirst ? actions : null}
                blocked={needsRehearsal || editingBrief || !ready}
              />
              {creating && source === 'ai' && !frameFirst && (!ready || editingBrief || needsRehearsal) && (
                <p className="text-warning">
                  {needsRehearsal
                    ? 'Approve this rehearsal in Previs first.'
                    : editingBrief
                      ? 'Save direction before generating.'
                      : 'Approve your keyframes first.'}
                </p>
              )}
            </div>
          </div>
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-subtle px-3 py-3">
            {!frame && !reference && (
              <>
                {showVideo && !create && currentTake && (
                  <>
                    <button
                      className={
                        inTimeline
                          ? 'inline-flex items-center gap-1.5 rounded-md bg-text-primary px-3 py-2 font-medium text-surface'
                          : 'mr-auto inline-flex items-center gap-1.5 py-2 hover:underline'
                      }
                      onClick={() => {
                        setSource('ai');
                        setCreate(true);
                      }}
                    >
                      <Plus aria-hidden className="size-3.5" />
                      New variation
                    </button>
                    {!inTimeline &&
                      !currentTake.videoTakeArchived &&
                      (offered ? (
                        <span>Update offered in timeline</span>
                      ) : !placements.length && cut && onPlaceTake ? (
                        <Button
                          size="sm"
                          disabled={takeBusy}
                          onClick={() => {
                            setTakeBusy(true);
                            void onPlaceTake(currentTake).finally(() => setTakeBusy(false));
                          }}
                        >
                          Use in cut
                        </Button>
                      ) : (
                        node.preferredVideoTakeId !== currentTake.id && (
                          <Button size="sm" onClick={() => void updateTakes('prefer', currentTake.id)} disabled={takeBusy}>
                            Prefer take
                          </Button>
                        )
                      ))}
                  </>
                )}
                {creating && (
                  <>
                    {showVideo && <button onClick={() => setCreate(false)}>Cancel</button>}
                    {frameFirst && needsRehearsal && previs && (
                      <Button size="sm" onClick={openPrevis}>
                        Review Previs
                      </Button>
                    )}
                    {frameFirst && !approvePreview && (!needsRehearsal || !previs) && (
                      <Button
                        size="sm"
                        onClick={() =>
                          choose(
                            !selectedStart
                              ? 'start'
                              : node.keyframes?.endFrame === 'wanted' && !node.keyframes.selection?.endFrameId
                                ? 'end'
                                : 'start',
                          )
                        }
                      >
                        {selectedStart ? 'Review frames' : 'Create start frame'}
                      </Button>
                    )}
                    {source === 'code' && (
                      <Button size="sm" disabled={takeBusy} onClick={() => void updateTakes('code')}>
                        New code take
                      </Button>
                    )}
                    {source === 'import' &&
                    currentTake &&
                    currentTake.id === pendingImportId &&
                    !currentTake.artifacts.mediaUrl &&
                    currentTake.type !== 'source.motion' &&
                    !currentTake.videoTakeArchived ? (
                      <Button size="sm" disabled={!onMediaDrop} onClick={() => importInput.current?.click()}>
                        Choose video
                      </Button>
                    ) : (
                      source === 'import' && (
                        <Button size="sm" disabled={takeBusy || !onMediaDrop} onClick={() => void updateTakes('add')}>
                          Import take
                        </Button>
                      )
                    )}
                  </>
                )}
              </>
            )}
            <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden" ref={setActions} />
            {creating && !reference && (
              <select
                aria-label="Creation method"
                className="max-w-24 rounded border border-subtle bg-card p-2"
                value={source}
                onChange={(e) => setSource(e.target.value as typeof source)}
              >
                <option value="ai">AI video</option>
                <option value="import">Import</option>
                <option value="code">Code</option>
              </select>
            )}
            {reference && (
              <Button size="sm" onClick={() => setReference(undefined)}>
                Back to result
              </Button>
            )}
          </footer>
        </div>
      </div>
    </section>
  );
}

const sectionFor: Record<ShotHudTab, string> = { frames: 'frames', generate: 'generate', bundle: 'prompt', takes: 'takes' };

function rehearsalStatus(kind: ReturnType<typeof shotRehearsalState>['kind']) {
  if (kind === 'adopted') return { label: 'Rehearsal approved', tone: 'text-text-secondary', dot: 'bg-success' };
  if (kind === 'update_available') return { label: 'New rehearsal approved', tone: 'text-text-primary', dot: 'bg-focus' };
  if (kind === 'unrehearsed')
    return { label: "Not rehearsed: composition is the model's guess", tone: 'text-text-secondary', dot: 'bg-text-muted' };
  return { label: 'Rehearsal stale: the scene changed since approval', tone: 'text-warning', dot: 'bg-warning' };
}

/** One step of the Shot's flow. Scrolls itself into view when a caller asks for it. */
function ShotSection({
  id,
  title,
  focus,
  children,
}: {
  id: string;
  title: string;
  focus?: { section: string; seq: number };
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus?.section === id) ref.current?.scrollIntoView({ block: 'start' });
  }, [focus, id]);
  return (
    <section ref={ref} aria-label={title} data-shot-section={id} className="space-y-2 px-4 py-3">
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
      <span>{info.runtimeLabel}</span>
      <span>{info.settingsLabel}</span>
      <span>{info.dimensionsLabel}</span>
      <span>{info.sourceLabel}</span>
      <span>
        {rendered.hasSource
          ? `${take.isStale ? 'Previous render' : 'Rendered file'}: ${rendered.formatLabel} · ${rendered.fpsLabel} · ${rendered.durationLabel}`
          : 'Not rendered'}
      </span>
    </p>
  );
}

function TakeChecks({ metadata }: { metadata?: Record<string, unknown> }) {
  const check = metadata?.firstFrameCheck as { similarity?: number; matches?: boolean } | undefined;
  const hash = typeof metadata?.bundleHash === 'string' ? metadata.bundleHash : undefined;
  if (!check && !hash) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
      {hash && (
        <span>
          Bundle <code className="font-mono">{hash.slice(0, 12)}</code>
        </span>
      )}
      {check && typeof check.similarity === 'number' && (
        <span role="status" className={check.matches === false ? 'text-danger' : undefined}>
          First frame {check.matches === false ? 'differs from' : 'matches'} the keyframe (
          {Math.round(check.similarity * 100)}%)
        </span>
      )}
    </p>
  );
}
