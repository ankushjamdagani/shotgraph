import { approvedCameraOf } from '../../../../../server/src/domain/shotCameras';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { usePhone } from '../../ui/usePhone';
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
import { RoomPlayer } from './RoomPlayer';
import { ShootPicture, type ShootSelection } from './shoot/ShootPicture';
import { FrameList, TakeList } from './shoot/ShootLists';
import { shootStep } from './shoot/shootStep';
import { TakePill } from '../../variants/BranchPill';
import { variantsOf } from '../../../services/variants';
import { useTakeCost } from '../scene/MakeTakes';

/** Where the film needs work after this shot, in words, or the way back once nothing does. */
export interface NextInLine {
  /** Goes on from "go" or "Go": "to shot 4". */
  to: string;
  why?: string;
  go: () => void;
}

export interface RoomShootProps {
  project: FilmProject;
  node: VersionNode;
  plan: ShotPlan;
  onUpdateProject: (project: FilmProject) => void;
  onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onOpenCamera: () => void;
  view: 'frame' | 'take';
  onView: (view: 'frame' | 'take') => void;
  next: NextInLine;
  onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake'];
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer py-1 text-sm text-text-secondary hover:text-text-primary">{title}</summary>
      <div className="space-y-3 pb-1 pt-2">{children}</div>
    </details>
  );
}

export function RoomShoot({
  project,
  node,
  plan,
  view,
  onView,
  next,
  onUpdateProject,
  onMediaDrop,
  onOpenCamera,
  onOpenCodeTake,
  onPlaceTake,
}: RoomShootProps) {
  const frames = useShotFrames({ project, node, onUpdateProject, onApproved: () => onView('take') });
  const takes = useShotTakes({ project, node, onUpdateProject, onOpenCodeTake });
  const takeGen = useTakeGeneration({ project, node, onUpdateProject, autoAttach: true });

  const [which, setWhich] = useState<'start' | 'end'>('start');
  const [takeId, setTakeId] = useState(takes.currentTake?.id);
  const [note, setNote] = useState('');
  const [going, setGoing] = useState(false);
  const [compare, setCompare] = useState(false);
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
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);

  const previousTakeCount = useRef(takes.takes.length);
  useEffect(() => {
    if (takes.takes.length > previousTakeCount.current) {
      const newest = takes.takes.at(-1);
      if (newest) {
        setTakeId(newest.id);
        setNote('');
        onView('take');
      }
    }
    previousTakeCount.current = takes.takes.length;
  }, [takes.takes.length, takes.takes]);

  // Choosing another take for the film shows it.
  const shownPick = useRef(takes.pickedTakeId);
  useEffect(() => {
    if (takes.pickedTakeId && takes.pickedTakeId !== shownPick.current) setTakeId(takes.pickedTakeId);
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
    if (which) {
      setWhich(which);
      onView('frame');
    }
  }, [frames.startTakes.length, frames.endTakes.length]);

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter((clip) => clip.shotId === node.id) ?? [];
  const placement = placements[0];

  const takeOnScreen = takes.visibleTakes.find((take) => take.id === takeId) ?? takes.currentTake;
  const selection: ShootSelection =
    view === 'take' && takeOnScreen
      ? { kind: 'take', takeId: takeOnScreen.id }
      : frames.startWorkingTake || (which === 'end' && frames.endWanted)
        ? { kind: 'frame', which: frames.endWanted ? which : 'start' }
        : { kind: 'camera' };
  const selectedTake = takeOnScreen;
  // The names its switcher and Edit give them.
  const takeNames = new Map(takes.takes[0] ? variantsOf(project, takes.takes[0]).map((take) => [take.id, take.name]) : []);
  const nameOf = (take: VersionNode) => takeNames.get(take.id) ?? take.title;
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

  const activeTakeForFlag = selectedTake;
  const activeTakeFlag = activeTakeForFlag ? takeFlag(node, activeTakeForFlag) : undefined;

  const step = shootStep({
    hasStartFrame: Boolean(frames.startWorkingTake),
    startApproved,
    endWanted: frames.endWanted,
    hasEndFrame: Boolean(frames.endWorkingTake),
    endApproved,
    hasTakes: takes.takes.length > 0,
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
  const activeError = step.action.kind !== 'working_frame' && step.action.kind !== 'working_take' ? frameError || takeError : '';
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
    void takeGen.startDirect(fresh || Boolean(note.trim()), note.trim() || undefined);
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

  /** Leaves what is older as it is. False when that could not be saved. */
  const keepFlagged = async () => {
    if (!step.flag || !('canKeep' in step.flag)) return true;
    if (step.flag.redoKind === 'frame') return frames.handleKeep();
    return !activeTakeForFlag || Boolean(await takes.updateTakes('keep', activeTakeForFlag.id));
  };
  /** The take on screen is good: it is kept, the film plays it, and the next shot opens. */
  const accept = async () => {
    setGoing(true);
    try {
      if (!(await keepFlagged())) return;
      // Keeping the frame says nothing about the take that was made from it.
      if (step.flag && 'redoKind' in step.flag && step.flag.redoKind === 'frame' && selectedTake && activeTakeFlag !== 'imported') {
        if (!(await takes.updateTakes('keep', selectedTake.id))) return;
      }
      if (selectedTake && takes.pickedTakeId !== selectedTake.id && !(await takes.updateTakes('prefer', selectedTake.id))) return;
      next.go();
    } finally {
      setGoing(false);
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

  const approvedCamera = approvedCameraOf(project, project.nodes[node.parentId ?? ''], plan.id);
  const approvedCameraId = approvedCamera?.id;
  const takeTraceId = selectedTake?.artifacts.metadata?.lastTraceId;
  const takeSettled = !step.flag && takes.pickedTakeId === selectedTake?.id;
  const showsTake = Boolean(selectedTake?.artifacts.mediaUrl);
  const { cost, time } = useTakeCost({ project, sceneId: node.parentId ?? undefined, videos: takeGen.takeAction, active: view === 'take' && generatesNext, count: 1 });
  const warningDetail =
    !step.flag ? undefined
      : step.flag.kind === 'rehearsal_outdated' ? 'Look at the camera again, then approve it.'
        : step.flag.redoKind === 'take' ? 'Keep it if it still fits.'
          : showsTake && selectedTake && activeTakeFlag !== 'imported' ? `${nameOf(selectedTake)} was made from it, so it shows the old ${step.flag.kind === 'frame_camera' ? 'camera' : 'plan'}.`
            : 'Keep it if it still fits.';

  const phone = usePhone();
  /** On a phone the way out of the warning stands with the shot's other buttons, in reach of a thumb. */
  const redoBelow = phone && view === 'take' && showsTake && step.flag && 'redoKind' in step.flag;
  const warning = step.flag && (
    <div role="status" className="rounded-lg border border-warning/50 p-4">
      <p className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />{step.flag.message}</p>
      <p className="mt-1.5 text-text-muted">{warningDetail}</p>
      {!redoBelow && <div className="mt-3 flex flex-wrap gap-2">
        {step.flag.kind === 'rehearsal_outdated' ? (
          <Button variant="secondary" onClick={onOpenCamera}>{step.flag.actionLabel}</Button>
        ) : (
          <>
            <Button variant="secondary" disabled={frames.generating[activeWhich] || takeGen.busy} onClick={() => void handleRedo()}>
              {step.flag.redoKind === 'frame' ? 'Make the frame again' : 'Make the take again'}
            </Button>
            <Button variant="ghost" disabled={frames.keeping || takes.takeBusy} onClick={() => void keepFlagged()}>Keep it</Button>
          </>
        )}
      </div>}
    </div>
  );
  const chosenFrame = selection.kind === 'frame' ? (selection.which === 'end' ? frames.endWorkingTake : frames.startWorkingTake) : undefined;

  const makeTake = (variant: 'primary' | 'secondary') => (
    <AiActionButton
      action={takeGen.takeAction}
      label={step.action.label}
      variant={variant}
      className={variant === 'primary' ? 'w-full' : undefined}
      disabled={step.disabledByFlag}
      onClick={() => generateTake(step.action.kind === 'generate_another_take')}
    />
  );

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
          nameOf={nameOf}
          compare={compare}
          onToggleCompare={() => setCompare((c) => !c)}
          otherTakes={takes.visibleTakes.filter((take) => take.id !== selectedTake?.id && take.artifacts.mediaUrl)}
          onVideo={setVideo}
          onTime={setTakePlayheadSec}
        />
      }
      tray={
        video && selectedTake && <RoomPlayer video={video} fps={project.fps || 24} name={nameOf(selectedTake)} />
      }
      fields={
        <>
          {warning}
          {view === 'frame' && approvedCamera && !approvedCamera.stagedIn && !warning && (
            <p role="note" className="rounded-lg border border-subtle p-3 text-text-secondary">Made without a 3D set, so the surroundings may not match other shots.</p>
          )}
          {view === 'frame' ? (
            <FrameList
              projectId={project.id}
              approvedCameraId={approvedCameraId}
              frames={[
                { which: 'start', frame: frames.startWorkingTake, versions: frames.startTakes, approved: startApproved, flagged: frameFlagged && Boolean(frames.startWorkingTake) },
                ...(frames.endWanted
                  ? [{ which: 'end' as const, frame: frames.endWorkingTake, versions: frames.endTakes, approved: endApproved, flagged: frameFlagged && Boolean(frames.endWorkingTake) }]
                  : []),
              ]}
              shown={selection.kind === 'frame' ? selection.which : undefined}
              onShow={(next) => {
                setCompare(false);
                setWhich(next);
              }}
              onAddEnd={frames.endWanted ? undefined : () => {
                void frames.handleToggleEndIntent();
                setWhich('end');
              }}
              onPickVersion={(which, frameId) => void frames.handleSelectTake(which, frameId)}
            />
          ) : takes.visibleTakes.length > 0 || takes.archivedCount > 0 ? (
            <TakeList
              projectId={project.id}
              approvedCameraId={approvedCameraId}
              node={node}
              takes={takes.visibleTakes}
              nameOf={nameOf}
              shownId={selectedTake?.id}
              chosenId={chosenTakeId}
              heading={<TakePill project={project} shot={node} of={plan.label || 'this shot'} onUpdateProject={onUpdateProject} className="max-w-40" />}
              onShow={setTakeId}
              archivedCount={takes.archivedCount}
              showArchived={takes.showArchived}
              onToggleArchived={() => takes.setShowArchived((v) => !v)}
            />
          ) : null}

          {view === 'frame' && selection.kind === 'frame' && (chosenFrame || selection.which === 'end') && (
            <section aria-label="Frame details" className="flex flex-wrap gap-2 text-xs">
              {chosenFrame && step.action.kind !== 'approve_frame' && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={frames.generating[selection.which] || (selection.which === 'end' && !frames.status?.composition?.end)}
                  onClick={() => void generateFrame(selection.which)}
                >
                  Make another frame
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
                    setWhich('start');
                  }}
                >
                  Remove end frame
                </Button>
              )}
            </section>
          )}

          {selection.kind === 'take' && selectedTake && (
            <section aria-label="Take details" className="space-y-2 text-xs">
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
                {selectedTake.type === 'source.motion' && (
                  <Button size="sm" variant="secondary" onClick={() => onOpenCodeTake(selectedTake.id)}>Open code animation</Button>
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
            </section>
          )}

          {view === 'take' && generatesNext && (
            <section aria-label="Make a take" className="space-y-2">
              <label className="block font-semibold" htmlFor="room-take-note">{takes.takes.length ? 'What should be different?' : 'Anything to add for this take?'}</label>
              <Textarea id="room-take-note" rows={3} maxLength={1000} value={note} disabled={takeGen.busy} onChange={(event) => setNote(event.target.value)} />
              {takes.takes.length > 0 && makeTake('secondary')}
              {takeGen.takeAction.model && <p className="text-xs text-text-muted">{cost}. {time}.</p>}
              {step.disabledByFlag && <p className="text-xs text-text-muted">Look at the warning above first.</p>}
              {unsentNotes.length > 0 && (
                <ul className="space-y-0.5 text-xs text-text-muted">{unsentNotes.map((note) => <li key={note}>{note}</li>)}</ul>
              )}
            </section>
          )}

          {view === 'frame' && (
            <label className="block font-semibold">
              Frame direction
              <Textarea
                rows={2}
                className="mt-2 font-normal"
                value={activeRefinement.direction ?? ''}
                onChange={(e) => frames.updateRefinement(activeWhich, activeWorkingTake, { direction: e.target.value })}
              />
            </label>
          )}

          <div className="space-y-2 border-t border-subtle pt-4">
          {view === 'take' && (
            <Fold title="Code animation or a file instead">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={takes.takeBusy} onClick={() => void takes.updateTakes('code')}>Create code animation</Button>
                <Button size="sm" variant="secondary" disabled={takes.takeBusy} onClick={() => takeFileInput.current?.click()}>Choose a file</Button>
              </div>
            </Fold>
          )}
          <Fold title="What the model receives">
            <ShotGenerationReview project={project} node={node} onUpdateProject={onUpdateProject} />
            <section aria-label="Guided by" className="space-y-2">
              <h3 className="font-semibold">Guided by</h3>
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
              <ShotBundlePanel project={project} node={node} />
            </section>
          </Fold>
          <Fold title="Advanced">
            {view === 'take' && selectedTake && <>
              <TakeChecks metadata={selectedTake.artifacts.metadata} />
              <div className="flex items-center gap-2">
                {typeof takeTraceId === 'string' && (
                  <OutputRating projectId={project.id} output={{ kind: 'take', id: selectedTake.id, traceId: takeTraceId }} compact />
                )}
                <TraceLink projectId={project.id} traceId={takeTraceId} label="Open take trace" />
                <DebugBundleLink projectId={project.id} output={{ kind: 'take', id: selectedTake.id }} />
              </div>
            </>}
            {view === 'take' && takeGen.workflow?.seed && (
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
            {view === 'take' && takeGen.workflow?.reference && (
              <div>
                <span className="block">Workflow reference</span>
                <Select value={takeGen.reference} disabled={takeGen.busy} onValueChange={takeGen.setReference}>
                  <SelectTrigger aria-label="Workflow reference" className="mt-1 w-full">
                    <SelectValue placeholder="Choose a project image" />
                  </SelectTrigger>
                  <SelectContent>
                    {takeGen.keyframeReference && <SelectItem value={takeGen.keyframeReference}>Frame</SelectItem>}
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
            {view === 'frame' && <><label className="block">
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
            </>}
            {view === 'take' && takeActionMarks.length > 0 && selectedTake && (
              <div className="space-y-2 border-t border-subtle pt-2">
                <span className="block font-medium">Action marks and alignment</span>
                <div className="flex items-center gap-2">
                  <Select
                    value={selectedMarkId}
                    onValueChange={(id) => {
                      setSelectedMarkId(id);
                      const mark = takeActionMarks.find((item) => item.id === id);
                      if (mark && video) video.currentTime = mark.atGeneratedSec;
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
          </Fold>
          </div>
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

          {view === 'frame' && step.action.kind === 'generate_frame' && (
            <div className="space-y-1.5">
              <AiActionButton
                action={activeFrameAction}
                label={step.action.label}
                variant="primary"
                className="w-full"
                disabled={endNeedsCamera}
                onClick={() => void generateFrame(activeWhich)}
              />
              {endNeedsCamera && <p className="text-xs text-text-muted">Approve the camera first to make the end frame, or import one.</p>}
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

          {view === 'frame' && step.action.kind === 'approve_frame' && (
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

          {view === 'frame' && generatesNext && (
            <Button className="w-full" onClick={() => onView('take')}>Go to the take<ArrowRight aria-hidden="true" /></Button>
          )}

          {view === 'take' && !takes.takes.length && (generatesNext ? !step.disabledByFlag && makeTake('primary')
            : (step.action.kind === 'generate_frame' || step.action.kind === 'approve_frame') && (
              <Button className="w-full" onClick={() => onView('frame')}>{step.action.kind === 'approve_frame' ? 'Approve the frame first' : 'Make the frame first'}</Button>
            ))}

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

          {view === 'take' && showsTake && selectedTake && !selectedTake.videoTakeArchived && step.action.kind !== 'working_frame' && step.action.kind !== 'working_take' && (
            <>
              <Button className="w-full" disabled={going || takes.takeBusy || frames.keeping} onClick={() => (takeSettled || step.flag?.kind === 'rehearsal_outdated' ? next.go() : void accept())}>
                {takeSettled || step.flag?.kind === 'rehearsal_outdated' ? `Go ${next.to}` : `It fits, go ${next.to}`}<ArrowRight aria-hidden="true" />
              </Button>
              {redoBelow && step.flag && 'redoKind' in step.flag && (
                <Button variant="secondary" className="w-full" disabled={frames.generating[activeWhich] || takeGen.busy} onClick={() => void handleRedo()}>
                  {step.flag.redoKind === 'frame' ? 'Make the frame again' : 'Make the take again'}
                </Button>
              )}
              {next.why && <p className="max-sm:hidden text-center text-xs text-text-muted">{next.why}</p>}
            </>
          )}
        </>
      }
    />
  );
}
