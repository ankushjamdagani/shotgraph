import { useEffect, useRef, useState } from 'react';
import type { ShotBundle } from '../../../../../server/src/domain/shotBundle';
import { alignedSourceStart } from '../../../../../server/src/domain/generationTiming';
import type { ShotPlan, StoryboardFrameStyle } from '../../../../../server/src/domain/storyboard';
import { takeFlag } from '../../../../../server/src/domain/takeFreshness';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { bundleUrl } from '../../../utils/shotBundleView';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { AiActionButton } from '../../ai/AiActionButton';
import { FRAME_STYLE_OPTIONS } from '../../canvas/hud/FrameProviderPicker';
import { ShotBundlePanel } from '../../canvas/hud/ShotBundlePanel';
import { ShotGenerationReview } from '../../canvas/hud/ShotGenerationReview';
import { CodeTakeInfo, TakeChecks, type ShotFloatingHudProps } from '../../canvas/hud/ShotFloatingHud';
import { useShotFrames } from '../../canvas/hud/shot/useShotFrames';
import { useShotTakes } from '../../canvas/hud/shot/useShotTakes';
import { useTakeGeneration } from '../../canvas/hud/shot/useTakeGeneration';
import { Button } from '../../ui/button';
import { DebugBundleLink, OutputRating, TraceLink } from '../../ui/generation-feedback';
import { Input, Textarea } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { RoomLayout } from './RoomLayout';
import { ShootPicture, type ShootSelection } from './shoot/ShootPicture';
import { ShootTray } from './shoot/ShootTray';
import { shootStep, type ShootSource } from './shoot/shootStep';

export interface RoomShootProps {
  project: FilmProject;
  node: VersionNode;
  plan: ShotPlan;
  onUpdateProject: (project: FilmProject) => void;
  onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onOpenPrevis: () => void;
  onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake'];
}

function initialSource(node: VersionNode, take?: VersionNode): ShootSource {
  if (!take) return 'ai';
  if (take.type === 'source.motion') return 'code';
  if (takeFlag(node, take) === 'imported') return 'import';
  return 'ai';
}

export function RoomShoot({
  project,
  node,
  onUpdateProject,
  onMediaDrop,
  onOpenPrevis,
  onOpenCodeTake,
  onPlaceTake,
}: RoomShootProps) {
  const frames = useShotFrames({ project, node, onUpdateProject });
  const takes = useShotTakes({ project, node, onUpdateProject, onOpenCodeTake });
  const takeGen = useTakeGeneration({ project, node, onUpdateProject, autoAttach: true });

  const [source, setSource] = useState<ShootSource>(() => initialSource(node, takes.currentTake));
  const [selection, setSelection] = useState<ShootSelection>(() =>
    takes.currentTake
      ? { kind: 'take', takeId: takes.currentTake.id }
      : frames.startWorkingTake
        ? { kind: 'frame', which: 'start' }
        : { kind: 'camera' },
  );
  const [compare, setCompare] = useState(false);
  const [bundleOpen, setBundleOpen] = useState(false);
  const [bundleData, setBundleData] = useState<{ bundle: ShotBundle | null; ready: boolean; blockers: string[] }>();
  const [aligning, setAligning] = useState(false);
  const [selectedMarkId, setSelectedMarkId] = useState('');
  const [takePlayheadSec, setTakePlayheadSec] = useState(0);

  const frameFileInput = useRef<HTMLInputElement>(null);
  const frameFileWhich = useRef<'start' | 'end' | null>(null);
  const pickFrameFile = (which: 'start' | 'end') => {
    frameFileWhich.current = which;
    frameFileInput.current?.click();
  };
  const takeFileInput = useRef<HTMLInputElement>(null);
  const lastRetryRef = useRef<(() => void) | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const previousTakeCount = useRef(takes.takes.length);
  useEffect(() => {
    if (takes.takes.length > previousTakeCount.current) {
      const newest = takes.takes.at(-1);
      if (newest) setSelection({ kind: 'take', takeId: newest.id });
    }
    previousTakeCount.current = takes.takes.length;
  }, [takes.takes.length, takes.takes]);

  // Choosing another take for the film shows it.
  const shownPick = useRef(takes.pickedTakeId);
  useEffect(() => {
    if (takes.pickedTakeId && takes.pickedTakeId !== shownPick.current) setSelection({ kind: 'take', takeId: takes.pickedTakeId });
    shownPick.current = takes.pickedTakeId;
  }, [takes.pickedTakeId]);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(bundleUrl(project.id, node.id, takeGen.workflowId ? { workflowId: takeGen.workflowId } : {}), {
      signal: controller.signal,
      errorToast: false,
    })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const body = await res.json();
        if (!controller.signal.aborted) setBundleData(body);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision, node.id, takeGen.workflowId]);

  // A new frame shows itself, like a new take does.
  const frameCounts = useRef({ start: frames.startTakes.length, end: frames.endTakes.length });
  useEffect(() => {
    const next = { start: frames.startTakes.length, end: frames.endTakes.length };
    const which = next.end > frameCounts.current.end ? 'end' : next.start > frameCounts.current.start ? 'start' : undefined;
    frameCounts.current = next;
    if (which) setSelection({ kind: 'frame', which });
  }, [frames.startTakes.length, frames.endTakes.length]);

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter((clip) => clip.shotId === node.id) ?? [];
  const placement = placements[0];

  const selectedTake =
    selection.kind === 'take'
      ? takes.visibleTakes.find((t) => t.id === selection.takeId) ?? takes.currentTake
      : takes.currentTake;
  const chosenTakeId = takes.pickedTakeId ?? takes.currentTake?.id;

  const approvalStatus = frames.status?.approval.status ?? 'none';
  // Approved means the frame on screen is the one approved. Whether it still fits the plan is the flag's job.
  const approval = approvalStatus === 'invalid' ? undefined : node.keyframes?.approval;
  const startApproved = Boolean(approval && approval.startFrameId === frames.startWorkingTake?.id);
  const endApproved = Boolean(approval?.endFrameId && approval.endFrameId === frames.endWorkingTake?.id && frames.endWanted);
  const bothApproved = startApproved && (!frames.endWanted || endApproved);
  // An approved end frame that went out of date reads as incomplete on the server.
  const frameFlagged =
    bothApproved && (['stale', 'reconfirm', 'incomplete'].includes(approvalStatus) || frames.status?.rehearsal.kind === 'update_available');

  const activeTakeForFlag = selection.kind === 'take' ? selectedTake : takes.currentTake;
  const activeTakeFlag = activeTakeForFlag ? takeFlag(node, activeTakeForFlag) : undefined;

  const step = shootStep({
    source,
    hasStartFrame: Boolean(frames.startWorkingTake),
    startApproved,
    endWanted: frames.endWanted,
    hasEndFrame: Boolean(frames.endWorkingTake),
    endApproved,
    hasTakes: takes.takes.length > 0,
    selectedTakeIsCode: selection.kind === 'take' && selectedTake?.type === 'source.motion',
    workingFrame: Boolean(frames.generating.start || frames.generating.end || frames.importing.start || frames.importing.end),
    workingTake: takeGen.busy,
    takeElapsedSec: takeGen.elapsed,
    canCancelTake: takeGen.job?.status === 'waiting' && !takeGen.job.cancellationRequested,
    rehearsalKind: frames.status?.rehearsal.kind ?? 'adopted',
    approvalStatus: bothApproved && approvalStatus === 'incomplete' ? 'stale' : bothApproved ? approvalStatus : 'none',
    approvalReasons: frames.status?.approval.reasons,
    takeFlag: activeTakeFlag,
  });
  const generatesNext = step.action.kind === 'generate_take' || step.action.kind === 'generate_another_take';
  const unsentNotes = [...new Set([...(generatesNext ? takeGen.unsentInputs : []), ...takeGen.unsupportedSettings])];

  const activeWhich: 'start' | 'end' =
    step.action.kind === 'generate_frame' || step.action.kind === 'approve_frame'
      ? step.action.which
      : selection.kind === 'frame'
        ? selection.which
        : 'start';
  const activeFrameAction = activeWhich === 'end' ? frames.endKeyframeAction : frames.startKeyframeAction;
  const activeWorkingTake = activeWhich === 'end' ? frames.endWorkingTake : frames.startWorkingTake;
  const activeRefinement = frames.settings(activeWhich, activeWorkingTake);

  const failedFrame = (['end', 'start'] as const).find((which) => frames.localErrors[which] || frames.keyframes?.errors?.[which]);
  const frameError = failedFrame && (frames.localErrors[failedFrame] || frames.keyframes?.errors?.[failedFrame]);
  const takeError = takeGen.error || (takeGen.job?.status === 'failed' ? takeGen.job.error || 'The take could not be generated.' : '');
  const activeError = source === 'ai' && step.action.kind !== 'working_frame' && step.action.kind !== 'working_take' ? frameError || takeError : '';
  const endNeedsCamera = activeWhich === 'end' && !frames.status?.composition?.end;

  /** Draws against the newest approved camera, never the one this shot happened to hold. */
  const generateFrame = async (which: 'start' | 'end') => {
    lastRetryRef.current = () => void generateFrame(which);
    const rehearsal = frames.status?.rehearsal;
    if (rehearsal?.kind === 'update_available' && rehearsal.rehearsalId) {
      if (!(await takes.updateTakes('pull', rehearsal.rehearsalId))) return;
    }
    await frames.handleGenerate(which);
  };
  const generateTake = (fresh: boolean) => {
    lastRetryRef.current = () => generateTake(fresh);
    void takeGen.startDirect(fresh);
  };
  const retry = () => {
    // A finished job whose take could not be saved only needs saving again.
    if (!frameError && takeGen.job?.status === 'complete') void takeGen.attach();
    else if (lastRetryRef.current) lastRetryRef.current();
    else if (failedFrame) void generateFrame(failedFrame);
    else generateTake(takes.takes.length > 0);
  };

  const handleRedo = async () => {
    if (!step.flag || step.flag.kind === 'rehearsal_outdated') return;
    if (step.flag.redoKind === 'take') {
      generateTake(true);
      return;
    }
    await generateFrame(activeWhich);
  };

  const handleKeepFlag = async () => {
    if (!step.flag || !('canKeep' in step.flag)) return;
    if (step.flag.kind === 'frame_camera' || step.flag.kind === 'frame_plan') {
      await frames.handleKeep();
    } else if (activeTakeForFlag) {
      await takes.updateTakes('keep', activeTakeForFlag.id);
    }
  };

  const inTimeline = !!selectedTake && placements.some((clip) => clip.sourceId === selectedTake.id);
  const takeDuration = Number(selectedTake?.artifacts.metadata?.durationSec);
  const mediaDurationSec =
    Number.isFinite(takeDuration) && takeDuration > 0 ? takeDuration : placement && cut ? placement.frames / cut.fps : 0;
  const takeActionMarks = (selectedTake?.actionMarks ?? []).flatMap((mark) =>
    mark.atGeneratedSec === undefined ? [] : [{ ...mark, atGeneratedSec: mark.atGeneratedSec }],
  );
  const takeAlignment = selectedTake?.actionAlignment;
  const alignmentResult =
    placement && cut && takeAlignment && selectedTake
      ? alignedSourceStart(selectedTake, placement.frames, cut.fps, mediaDurationSec)
      : undefined;

  useEffect(() => {
    setTakePlayheadSec(0);
    setSelectedMarkId(takeAlignment?.markId ?? takeActionMarks[0]?.id ?? '');
  }, [selectedTake?.id]);

  const alignAction = async () => {
    if (!selectedTake || !selectedMarkId) return;
    setAligning(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${selectedTake.id}`, {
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

  const cameraThumb = resolveMediaPreviewSrc(project.id, node.sourceRehearsal?.frames?.startUrl);
  const bundleRefs = bundleData?.bundle?.images.references ?? [];
  const assetChoices = Object.values(project.assets ?? {}).flatMap((asset) =>
    asset.variants
      .filter((v) => v.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(v.media.mediaUrl))
      .map((v) => ({ assetId: asset.id, variantId: v.id, name: `${asset.name} · ${v.label}`, url: v.media!.mediaUrl })),
  );

  const takeTraceId = selectedTake?.artifacts.metadata?.lastTraceId;
  const chosenFrame = selection.kind === 'frame' ? (selection.which === 'end' ? frames.endWorkingTake : frames.startWorkingTake) : undefined;

  return (
    <RoomLayout
      picture={
        <ShootPicture
          project={project}
          node={node}
          selection={selection}
          startFrame={frames.startWorkingTake}
          endFrame={frames.endWorkingTake}
          startApproved={startApproved}
          endApproved={endApproved}
          composition={frames.status?.composition}
          selectedTake={selectedTake}
          compare={compare}
          onToggleCompare={() => setCompare((c) => !c)}
          otherTakes={takes.visibleTakes.filter((take) => take.id !== selectedTake?.id && take.artifacts.mediaUrl)}
          videoRef={videoRef}
          onTime={setTakePlayheadSec}
        />
      }
      tray={
        <ShootTray
          projectId={project.id}
          node={node}
          source={source}
          selection={selection}
          onSelect={(next) => {
            setCompare(false);
            setSelection(next);
          }}
          startFrame={frames.startWorkingTake}
          endFrame={frames.endWorkingTake}
          startTakes={frames.startTakes}
          endTakes={frames.endTakes}
          endWanted={frames.endWanted}
          startApproved={startApproved}
          endApproved={endApproved}
          startFlagged={frameFlagged && Boolean(frames.startWorkingTake)}
          endFlagged={frameFlagged && frames.endWanted && Boolean(frames.endWorkingTake)}
          onAddEndFrame={() => {
            void frames.handleToggleEndIntent();
            setSelection({ kind: 'frame', which: 'end' });
          }}
          onSelectFrameVersion={(which, frameId) => void frames.handleSelectTake(which, frameId)}
          visibleTakes={takes.visibleTakes}
          archivedCount={takes.archivedCount}
          showArchived={takes.showArchived}
          onToggleArchived={() => takes.setShowArchived((v) => !v)}
          chosenTakeId={chosenTakeId}
        />
      }
      fields={
        <>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Make it with</legend>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-control bg-surface p-1">
              {(
                [
                  { id: 'ai', label: 'AI video' },
                  { id: 'code', label: 'Code animation' },
                  { id: 'import', label: 'Import a file' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={source === opt.id}
                  onClick={() => setSource(opt.id)}
                  className="whitespace-nowrap rounded px-1 py-1 text-xs font-medium text-text-secondary aria-pressed:bg-card aria-pressed:text-text-primary"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          {source !== 'import' && (
            <ShotGenerationReview project={project} node={node} onUpdateProject={onUpdateProject} />
          )}

          <section aria-label="Guided by" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Guided by</h3>
              <Button size="sm" variant="quiet" onClick={() => setBundleOpen((v) => !v)}>
                {bundleOpen ? 'Hide what the model receives' : 'What the model receives'}
              </Button>
            </div>
            <ul className="space-y-1.5 text-xs">
              {node.sourceRehearsal && (
                <li className="flex items-center gap-2">
                  {cameraThumb && (
                    <img src={cameraThumb} alt="" className="h-8 w-12 shrink-0 rounded bg-black object-contain" />
                  )}
                  <span className="truncate">Approved camera</span>
                </li>
              )}
              {bundleRefs.map((ref, idx) => (
                <li
                  key={
                    ref.source === 'asset'
                      ? `${ref.assetId}:${ref.variantId}`
                      : `${ref.treatmentNodeId}:${ref.imageId}:${idx}`
                  }
                  className="flex items-center gap-2"
                >
                  <div className="h-8 w-12 shrink-0 overflow-hidden rounded bg-black">
                    <img src={resolveMediaPreviewSrc(project.id, ref.url)} alt="" className="size-full object-contain" />
                  </div>
                  <span className="truncate">{ref.name}</span>
                </li>
              ))}
              {!node.sourceRehearsal && bundleRefs.length === 0 && (
                <li className="text-text-muted">Approve a frame to see all model inputs.</li>
              )}
            </ul>
            {bundleOpen && (
              <div className="rounded border border-subtle bg-card p-3">
                <ShotBundlePanel project={project} node={node} />
              </div>
            )}
          </section>

          {source === 'ai' && selection.kind === 'frame' && (chosenFrame || selection.which === 'end') && (
            <section aria-label="Frame details" className="flex flex-wrap gap-2 border-t border-subtle pt-4 text-xs">
              {chosenFrame && step.action.kind !== 'approve_frame' && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={frames.generating[selection.which] || (selection.which === 'end' && !frames.status?.composition?.end)}
                  onClick={() => void generateFrame(selection.which)}
                >
                  Generate another frame
                </Button>
              )}
              {chosenFrame && (
                <Button size="sm" variant="ghost" onClick={() => pickFrameFile(selection.which)}>
                  Replace with a file
                </Button>
              )}
              {approval && (
                <Button size="sm" variant="ghost" disabled={frames.approving} onClick={() => void frames.handleApproval(false)}>
                  Unapprove
                </Button>
              )}
              {selection.which === 'end' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={frames.togglingEndIntent}
                  onClick={() => {
                    void frames.handleToggleEndIntent();
                    setSelection({ kind: 'frame', which: 'start' });
                  }}
                >
                  Remove end frame
                </Button>
              )}
            </section>
          )}

          {selection.kind === 'take' && selectedTake && (
            <section aria-label="Take details" className="space-y-2 border-t border-subtle pt-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{selectedTake.title}</span>
                {Number.isFinite(takeDuration) && takeDuration > 0 && (
                  <span className="font-mono tabular-nums text-text-muted">{takeDuration.toFixed(1)}s</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {chosenTakeId !== selectedTake.id && !selectedTake.videoTakeArchived && selectedTake.artifacts.mediaUrl && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={takes.takeBusy}
                    onClick={() => void takes.updateTakes('prefer', selectedTake.id)}
                  >
                    Use in the film
                  </Button>
                )}
                {onPlaceTake && !inTimeline && !selectedTake.videoTakeArchived && selectedTake.artifacts.mediaUrl && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={takes.takeBusy}
                    onClick={() => {
                      takes.setTakeBusy(true);
                      void onPlaceTake(selectedTake).finally(() => takes.setTakeBusy(false));
                    }}
                  >
                    Place on timeline
                  </Button>
                )}
                {selectedTake.artifacts.mediaUrl && (
                  <a
                    download
                    className="rounded-md px-2 py-1.5 font-medium text-text-secondary hover:bg-hover hover:text-text-primary"
                    href={resolveMediaPreviewSrc(project.id, selectedTake.artifacts.mediaUrl)}
                  >
                    Download
                  </a>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={takes.takeBusy}
                  onClick={() =>
                    void takes.updateTakes('archive', selectedTake.id, !selectedTake.videoTakeArchived)
                  }
                >
                  {selectedTake.videoTakeArchived ? 'Restore' : 'Archive'}
                </Button>
              </div>
              {selectedTake.type === 'source.motion' && <CodeTakeInfo take={selectedTake} />}
              <TakeChecks metadata={selectedTake.artifacts.metadata} />
              <div className="flex items-center gap-2">
                {typeof takeTraceId === 'string' && (
                  <OutputRating projectId={project.id} output={{ kind: 'take', id: selectedTake.id, traceId: takeTraceId }} compact />
                )}
                <TraceLink projectId={project.id} traceId={takeTraceId} label="Open take trace" />
                <DebugBundleLink projectId={project.id} output={{ kind: 'take', id: selectedTake.id }} />
              </div>
            </section>
          )}

          <details className="space-y-3 border-t border-subtle pt-4 text-xs">
            <summary className="cursor-pointer font-semibold text-text-secondary">Advanced</summary>
            {takeGen.workflow?.seed && (
              <label className="block">
                Seed
                <Input
                  type="number"
                  min="0"
                  step="1"
                  className="mt-1"
                  value={takeGen.seed}
                  disabled={takeGen.busy}
                  onChange={(e) => takeGen.setSeed(Number(e.target.value))}
                />
              </label>
            )}
            {takeGen.workflow?.reference && (
              <div>
                <span className="block">Workflow reference</span>
                <Select value={takeGen.reference} disabled={takeGen.busy} onValueChange={takeGen.setReference}>
                  <SelectTrigger aria-label="Workflow reference" className="mt-1 w-full">
                    <SelectValue placeholder="Choose a project image" />
                  </SelectTrigger>
                  <SelectContent>
                    {takeGen.keyframeReference && <SelectItem value={takeGen.keyframeReference}>Keyframe</SelectItem>}
                    {takeGen.references
                      .filter((item) => item.url !== takeGen.keyframeReference)
                      .map((item) => (
                        <SelectItem key={item.id} value={item.url}>
                          {item.label}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <label className="block">
              Negative prompt
              <Textarea
                rows={2}
                className="mt-1"
                value={activeRefinement.negative ?? ''}
                onChange={(e) =>
                  frames.updateRefinement(activeWhich, activeWorkingTake, { negative: e.target.value })
                }
              />
            </label>
            {!frames.status?.composition?.[activeWhich] && (
              <div>
                <span className="block">Frame style</span>
                <Select
                  value={frames.styleFor(activeWhich, activeWorkingTake)}
                  onValueChange={(val) => frames.setFrameStyle(activeWhich, val as StoryboardFrameStyle)}
                >
                  <SelectTrigger aria-label="Frame style" className="mt-1 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FRAME_STYLE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {assetChoices.length > 0 && (
              <div className="space-y-1">
                <span className="block">Priority references</span>
                <div className="flex flex-wrap gap-2">
                  {assetChoices.map((choice) => {
                    const currentRefs = activeRefinement.references ?? [];
                    const checked = currentRefs.some((r) => r.assetId === choice.assetId && r.variantId === choice.variantId);
                    return (
                      <label key={`${choice.assetId}:${choice.variantId}`} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && currentRefs.length >= 2}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...currentRefs, { assetId: choice.assetId, variantId: choice.variantId }]
                              : currentRefs.filter((r) => !(r.assetId === choice.assetId && r.variantId === choice.variantId));
                            frames.updateRefinement(activeWhich, activeWorkingTake, { references: next });
                          }}
                        />
                        <span>{choice.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <label className="block">
              Frame direction
              <Textarea
                rows={2}
                className="mt-1"
                value={activeRefinement.direction ?? ''}
                onChange={(e) => frames.updateRefinement(activeWhich, activeWorkingTake, { direction: e.target.value })}
              />
            </label>
            {takeActionMarks.length > 0 && selectedTake && (
              <div className="space-y-2 border-t border-subtle pt-2">
                <span className="block font-medium">Action marks and alignment</span>
                <div className="flex items-center gap-2">
                  <Select
                    value={selectedMarkId}
                    onValueChange={(id) => {
                      setSelectedMarkId(id);
                      const mark = takeActionMarks.find((item) => item.id === id);
                      if (mark && videoRef.current) videoRef.current.currentTime = mark.atGeneratedSec;
                    }}
                  >
                    <SelectTrigger aria-label="Action mark" className="flex-1">
                      <SelectValue placeholder="Choose mark" />
                    </SelectTrigger>
                    <SelectContent>
                      {takeActionMarks.map((mark) => (
                        <SelectItem key={mark.id} value={mark.id}>
                          {mark.label} ({mark.atGeneratedSec.toFixed(2)}s)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="secondary" disabled={aligning || !selectedMarkId} onClick={() => void alignAction()}>
                    {aligning ? 'Saving…' : `Align at ${takePlayheadSec.toFixed(2)}s`}
                  </Button>
                </div>
                {alignmentResult && (
                  <p className="text-text-muted">Aligned start: {alignmentResult.sourceStartSec.toFixed(2)}s</p>
                )}
              </div>
            )}
          </details>
        </>
      }
      action={
        <>
          <input
            hidden
            ref={frameFileInput}
            aria-label="Import a frame"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                const which = frameFileWhich.current ?? activeWhich;
                frameFileWhich.current = null;
                lastRetryRef.current = () => void frames.handleImport(which, file);
                void frames.handleImport(which, file);
              }
              e.target.value = '';
            }}
          />
          <input
            hidden
            ref={takeFileInput}
            type="file"
            accept="video/*,image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void takes.updateTakes('add').then((res) => {
                  if (res?.node?.id) onMediaDrop?.(res.node.id, file);
                });
              }
              e.target.value = '';
            }}
          />

          {step.flag && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded border border-warning/40 bg-card p-2 text-xs">
              <span>{step.flag.message}</span>
              <div className="flex gap-1.5">
                {step.flag.kind === 'rehearsal_outdated' ? (
                  <Button size="sm" variant="secondary" onClick={onOpenPrevis}>
                    {step.flag.actionLabel}
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={frames.keeping || takes.takeBusy}
                      onClick={() => void handleKeepFlag()}
                    >
                      Keep
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={frames.generating[activeWhich] || takeGen.busy}
                      onClick={() => void handleRedo()}
                    >
                      Redo
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {frames.styleConflict && (
            <div role="alert" className="space-y-2 rounded border border-warning/40 bg-card p-2 text-xs">
              <p>
                The project style contradicts itself:{' '}
                {frames.styleConflict.conflicts.map((c) => c.negative).join(', ')}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    frames.setStyleConflict(null);
                    window.dispatchEvent(new CustomEvent('studio:open-settings'));
                  }}
                >
                  Open style settings
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const pending = frames.styleConflict!;
                    frames.setStyleConflict(null);
                    void frames.handleApproval(true, {
                      startFrameId: pending.startFrameId,
                      endFrameId: pending.endFrameId,
                    });
                  }}
                >
                  Approve anyway
                </Button>
              </div>
            </div>
          )}

          {activeError && (
            <p role="alert" className="text-danger">
              {activeError}{' '}
              <button type="button" className="underline" onClick={retry}>
                Retry
              </button>
            </p>
          )}

          {step.action.kind === 'generate_frame' && (
            <div className="space-y-1.5">
              <AiActionButton
                action={activeFrameAction}
                label={step.action.label}
                variant="primary"
                className="w-full"
                disabled={endNeedsCamera}
                onClick={() => void generateFrame(activeWhich)}
              />
              {endNeedsCamera && <p className="text-xs text-text-muted">Approve the camera in Previs to generate the end frame, or import one.</p>}
              <Button
                size="sm"
                variant="ghost"
                className="w-full"
                onClick={() => pickFrameFile(activeWhich)}
              >
                {step.action.secondaryLabel}
              </Button>
            </div>
          )}

          {step.action.kind === 'approve_frame' && (
            <div className="space-y-1.5">
              <Button
                className="w-full"
                disabled={frames.approving}
                onClick={() => void frames.handleApproval(true)}
              >
                {step.action.label}
              </Button>
              <AiActionButton
                action={activeFrameAction}
                label={step.action.secondaryLabel}
                size="sm"
                variant="secondary"
                className="w-full"
                disabled={endNeedsCamera}
                onClick={() => void generateFrame(activeWhich)}
              />
            </div>
          )}

          {!step.disabledByFlag && generatesNext && (
            <AiActionButton
              action={takeGen.takeAction}
              label={step.action.label}
              variant="primary"
              className="w-full"
              onClick={() => generateTake(step.action.kind === 'generate_another_take')}
            />
          )}

          {step.action.kind === 'working_frame' && (
            <Button className="w-full" disabled>
              {frames.importing.start || frames.importing.end ? 'Importing frame…' : step.action.label}
            </Button>
          )}

          {step.action.kind === 'working_take' && (
            <div className="space-y-1.5">
              <Button className="w-full" disabled>
                {step.action.label}
              </Button>
              {step.action.canCancel && (
                <Button size="sm" variant="ghost" className="w-full" onClick={() => void takeGen.cancelJob()}>
                  Cancel
                </Button>
              )}
            </div>
          )}

          {step.action.kind === 'create_code' && (
            <Button className="w-full" disabled={takes.takeBusy} onClick={() => void takes.updateTakes('code')}>
              {step.action.label}
            </Button>
          )}

          {step.action.kind === 'open_code' && selectedTake && (
            <Button className="w-full" onClick={() => onOpenCodeTake(selectedTake.id)}>
              {step.action.label}
            </Button>
          )}

          {step.action.kind === 'choose_file' && (
            <Button className="w-full" onClick={() => takeFileInput.current?.click()}>
              {step.action.label}
            </Button>
          )}

          {unsentNotes.length > 0 && (
            <ul className="space-y-0.5 text-xs text-text-muted">{unsentNotes.map((note) => <li key={note}>{note}</li>)}</ul>
          )}
        </>
      }
    />
  );
}
