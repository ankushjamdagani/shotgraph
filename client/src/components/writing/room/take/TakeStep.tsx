import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Film, MoreHorizontal } from 'lucide-react';
import { approvedCameraOf } from '../../../../../../server/src/domain/shotCameras';
import { alignedSourceStart } from '../../../../../../server/src/domain/generationTiming';
import { approvedKeyframes } from '../../../../../../server/src/domain/shotBundleReadiness';
import { motionTakeInfo } from '../../../../../../server/src/domain/motionTakeInfo';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { newSince, type TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { apiJson } from '../../../../services/api';
import { saveOpenEdits } from '../../../../services/switchVariant';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { isActiveProjectJob, type ProjectJob } from '../../../activity/projectJobs';
import type { ShotFloatingHudProps } from '../../../canvas/hud/ShotFloatingHud';
import type { useShotFrames } from '../../../canvas/hud/shot/useShotFrames';
import type { useShotTakes } from '../../../canvas/hud/shot/useShotTakes';
import type { useTakeGeneration } from '../../../canvas/hud/shot/useTakeGeneration';
import { Button, IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { debugBundleHref, OutputRating, traceHref } from '../../../ui/generation-feedback';
import { usePhone } from '../../../ui/usePhone';
import { useTakeCost } from '../../scene/MakeTakes';
import type { coveredLines } from '../../shotRoomModel';
import { ApprovedCamera } from '../frame/ApprovedCamera';
import { ModelChoice } from '../frame/ModelChoice';
import { FromTheScript } from '../layout/FromTheScript';
import { MakingPicture } from '../layout/MakingPicture';
import { Note } from '../layout/Note';
import { Warnings } from '../layout/Warnings';
import { WhatIsSent, type SentPicture } from '../layout/WhatIsSent';
import type { NextInLine } from '../FrameAndTake';
import { RoomLayout } from '../RoomLayout';
import { RoomPlayer } from '../RoomPlayer';
import type { ShotFlag } from '../shotFlag';
import { AskForTake, SeedChoice } from './AskForTake';
import { CompareTakes, type CompareChoice } from './CompareTakes';
import { MadeFrom } from './MadeFrom';
import { TakeList } from './TakeList';
import { canMake, inSentence, mainButton, takeState, type TakeSituation } from './takeState';
import { PICTURE_NAME, requestRows, ROW_NAME, takeTiles } from './takeWords';
import { useTakeRequest } from './useTakeRequest';
import { useTakeNote, type LastingWords } from './useTakeWords';

/** The Take step: the shot as it moves. */
export function TakeStep({ project, node, plan, frames, takes, makes, lasting, shown, flag, frameApproved, nameOf, jobs, lines, next, nextWaiting, onShow, onKeep, onOpenCamera, onOpenFrame, onOpenCodeTake, onPlaceTake, onMediaDrop, onUpdateProject }: {
  project: FilmProject; node: VersionNode; plan: ShotPlan;
  frames: ReturnType<typeof useShotFrames>; takes: ReturnType<typeof useShotTakes>;
  /** Making a take, which goes on while Frame is open. */
  makes: ReturnType<typeof useTakeGeneration>;
  lasting: LastingWords;
  /** The take on screen. */
  shown?: VersionNode;
  flag?: ShotFlag; frameApproved: boolean;
  nameOf: (take: VersionNode) => string;
  jobs?: readonly ProjectJob[]; lines: ReturnType<typeof coveredLines>; next: NextInLine; nextWaiting?: ReactNode;
  onShow: (takeId: string) => void;
  /** Leaves what is older as it is. False when that could not be saved. */
  onKeep: () => Promise<boolean>;
  onOpenCamera: () => void; onOpenFrame: () => void; onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake']; onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [over, setOver] = useState<'next' | 'made'>();
  const [comparing, setComparing] = useState(false);
  const [withModel, setWithModel] = useState(false);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [heard, setHeard] = useState<HTMLVideoElement | null>(null);
  const [going, setGoing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now);
  const [tried, setTried] = useState(false);
  const pressed = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  const phone = usePhone();
  const { note, setNote, noteSent } = useTakeNote(node.id, project.nodes);

  const media = (path?: string) => resolveMediaPreviewSrc(project.id, path);
  const src = media(shown?.artifacts.mediaUrl);
  const code = shown?.type === 'source.motion';
  const inFilm = Boolean(shown) && takes.pickedTakeId === shown?.id;
  const name = shown ? nameOf(shown) : '';
  const said = inSentence(name);
  useEffect(() => { setComparing(false); setOver(undefined); setWithModel(false); }, [shown?.id]);

  // A take started on the board, or before somebody left, is on the list of jobs.
  const newestJob = jobs?.filter((job) => job.registry === 'comfy' && job.nodeId === node.id).sort((a, b) => b.startedAt - a.startedAt)[0];
  const running = newestJob && isActiveProjectJob(newestJob) ? newestJob : undefined;
  // The connection broke while it was sent: it may be in the queue, so making another could cost twice.
  const lost = (makes.job?.status === 'submitting' ? makes.job.error : undefined) ?? (running?.status === 'submitting' ? running.error : undefined);
  const making = starting || makes.busy || Boolean(running && !lost);
  const jobError = makes.job?.status === 'failed' ? makes.job.error || 'The model gave no reason.' : '';
  const error = making ? '' : jobError || makes.error;
  // Without a try it is the list of models that could not be loaded.
  const failed = Boolean(error) && (tried || Boolean(makes.job));
  // It is made and paid for, and only has to be saved.
  const unsaved = !making && makes.job?.status === 'complete';
  const situation: TakeSituation = {
    frameApproved, making, failed, flag, owed: Boolean(lost) || unsaved,
    take: shown && { code, playable: Boolean(src), archived: Boolean(shown.videoTakeArchived), inFilm },
  };
  const state = takeState(situation), main = mainButton(situation);
  const ready = canMake(situation);
  const asksModel = !code || withModel;

  const { request, failed: requestFailed } = useTakeRequest(project, node.id, { modelId: makes.workflowId, reference: makes.reference || undefined, seed: makes.seed, note: note.trim() || undefined }, ready && asksModel);
  const { cost, time } = useTakeCost({ project, sceneId: node.parentId ?? undefined, videos: makes.takeAction, active: ready && asksModel, count: 1 });
  const approved = approvedKeyframes(node);
  const snapshot = node.sourceRehearsal;
  const cameraPicture = snapshot?.frames?.startUrl;
  const tiles = request && takeTiles(request, {
    frame: approved?.start.mediaUrl, end: approved?.end?.mediaUrl, hasCamera: Boolean(snapshot), camera: cameraPicture, hasMove: Boolean(snapshot?.clips),
    people: lasting.people.map((asset) => ({ name: asset.name, picture: asset.reference })),
  });
  const sent = (from?: TakeRequest): SentPicture[] | undefined => from?.pictures.map(({ role, path }) => ({ key: role, src: media(path), name: PICTURE_NAME[role], sent: true }));
  const madeWith = shown?.artifacts.metadata?.request as TakeRequest | undefined;

  const make = async (despiteLost = false) => {
    // The button is off from the first press until the job is known, so nobody pays twice.
    if (pressed.current || makes.busy || unsaved || (lost && !despiteLost)) return;
    pressed.current = true;
    setStarting(true);
    setStartedAt(Date.now());
    setTried(true);
    setComparing(false);
    setOver(undefined);
    // Typing goes on while the words are saved: what is sent is what was there at the press.
    const words = note;
    try {
      if (!(await saveOpenEdits(project.id))) return void toast.error('Your words could not be saved, so no take was made.');
      const jobId = await makes.startDirect(despiteLost || takes.takes.length > 0 || Boolean(words.trim()), words.trim() || undefined);
      if (jobId) noteSent(words, jobId);
    } finally { pressed.current = false; setStarting(false); }
  };
  // A finished take that could not be saved only needs saving again.
  const retry = () => unsaved ? makes.attach() : make();
  const stopping = Boolean(makes.job?.cancellationRequested || running?.cancellationRequested);
  const cancel = makes.job?.status === 'waiting' ? () => void makes.cancelJob()
    : running?.canCancel ? () => void apiJson(`/api/projects/${project.id}/jobs/${running.id}/cancel`, { method: 'POST' }).catch(() => undefined) : undefined;

  /** The take on screen is good: what is older is kept, the film plays it, and the next shot opens. */
  const use = async () => {
    if (!shown) return;
    setGoing(true);
    try {
      if (flag?.kind !== 'rehearsal_outdated') {
        if (!(await onKeep())) return;
        // Keeping the frame says nothing about the take that was made from it.
        if (flag?.redoKind === 'frame' && shown.generatedAgainst && node.keyframes?.approval && !(await takes.updateTakes('keep', shown.id))) return;
      }
      if (!inFilm && !(await takes.updateTakes('prefer', shown.id))) return;
      next.go();
    } finally { setGoing(false); }
  };

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const inCut = Boolean(cut?.sequence.some((clip) => clip.shotId === node.id && clip.sourceId === shown?.id));
  const marks = (shown?.actionMarks ?? []).flatMap(({ id, label, atGeneratedSec }) => {
    const sec = shown?.actionAlignment?.markId === id ? shown.actionAlignment.takeSec : atGeneratedSec;
    return sec === undefined ? [] : [{ id, label, sec }];
  });
  const markHere = async (mark: { id: string; label: string }) => {
    if (!shown || !video) return;
    const takeSec = Number(video.currentTime.toFixed(3));
    try {
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${shown.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, errorToast: false, body: JSON.stringify({ actionAlignment: { markId: mark.id, takeSec } }),
      });
      onUpdateProject(result.project);
      const saved = result.project.nodes[shown.id], fps = cut?.fps ?? 24;
      const clip = cut?.sequence.find((entry) => entry.shotId === node.id);
      const fit = clip && saved ? alignedSourceStart(saved, clip.frames, fps, Number(shown.artifacts.metadata?.durationSec) || video.duration) : undefined;
      // A take that is hardly longer than its place in the cut cannot be moved far enough.
      const off = fit?.aligned && Math.abs(fit.residualSec) >= 1 / fps ? ` The take is too short to move that far: in the cut it comes ${Math.abs(fit.residualSec).toFixed(1)}s ${fit.residualSec > 0 ? 'late' : 'early'}.` : '';
      toast.success(`“${mark.label}” is at ${takeSec.toFixed(1)}s in this take.${off}`);
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'The moment could not be saved.'); }
  };

  const clipOfCamera = snapshot?.clips?.standInsUrl;
  const choices: CompareChoice[] = [
    ...takes.visibleTakes.flatMap((take) => {
      const other = media(take.artifacts.mediaUrl);
      return take.id === shown?.id || !other ? [] : [{ id: take.id, name: `${nameOf(take)}${take.id === takes.pickedTakeId ? ', in the film' : ''}`, src: other, video: true }];
    }),
    ...(approved ? [{ id: 'frame', name: 'Frame', src: media(approved.start.mediaUrl)!, video: false }] : []),
    ...(clipOfCamera || cameraPicture ? [{ id: 'camera', name: 'Camera', src: media(clipOfCamera ?? cameraPicture)!, video: Boolean(clipOfCamera) }] : []),
  ];
  const firstFrame = shown?.artifacts.metadata?.firstFrameCheck as { matches?: boolean } | undefined;
  const traceId = shown?.artifacts.metadata?.lastTraceId;

  // Nothing is paid before the list of what is sent is there. A list that failed is asked for again on the press.
  const canStart = ready && makes.takeAction.ready && Boolean(request || requestFailed);
  // The page closes with the list it shows.
  const page = over === 'next' && !request ? undefined : over;

  // What the next take is told that the one on screen was not.
  const since = shown && madeWith && request ? { name: said, changes: newSince(madeWith, request) } : undefined;
  const oldFrame = flag?.kind === 'frame_camera' || flag?.kind === 'frame_plan' ? flag : undefined;
  const oldTake = shown && (flag?.kind === 'take_frame' || flag?.kind === 'take_camera') ? flag : undefined;
  const again = <Button size={phone ? undefined : 'sm'} variant={phone ? 'secondary' : 'primary'} className={phone ? 'w-full' : undefined} disabled={!canStart} onClick={() => void make()}>Make it again</Button>;
  const makeButton = (label: string, primary: boolean) => (
    <Button className="w-full" variant={primary ? 'primary' : 'secondary'} disabled={!canStart} onClick={() => void make()}>{label}</Button>
  );
  const info = code ? motionTakeInfo(shown?.artifacts.metadata) : undefined;

  const more = shown && <>
    {typeof traceId === 'string' && <OutputRating projectId={project.id} output={{ kind: 'take', id: shown.id, traceId }} />}
    <DropdownMenu>
      <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="secondary" label="More for this take"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onPlaceTake && src && !shown.videoTakeArchived && !inCut && <DropdownMenuItem disabled={takes.takeBusy} onSelect={() => {
          takes.setTakeBusy(true);
          void onPlaceTake(shown).finally(() => takes.setTakeBusy(false));
        }}>Put it in the cut</DropdownMenuItem>}
        {(madeWith || (!code && shown.generatedAgainst && shown.prompt)) && <DropdownMenuItem onSelect={() => setOver('made')}>What this take was sent</DropdownMenuItem>}
        {src && <DropdownMenuItem asChild><a download href={src}>Download</a></DropdownMenuItem>}
        <DropdownMenuItem disabled={takes.takeBusy} onSelect={() => void takes.updateTakes('archive', shown.id, !shown.videoTakeArchived)}>{shown.videoTakeArchived ? 'Restore' : 'Archive'}</DropdownMenuItem>
        {typeof traceId === 'string' && <DropdownMenuItem asChild><a href={traceHref(traceId, project.id)} target="_blank" rel="noreferrer">How it was made</a></DropdownMenuItem>}
        <DropdownMenuItem asChild><a download href={debugBundleHref(project.id, { kind: 'take', id: shown.id })}>Report for support</a></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </>;

  return (
    <RoomLayout
      picture={<>
        {comparing && src && choices.length > 0 ? <CompareTakes name={name} src={src} choices={choices} video={video} onVideo={setVideo} onHeard={setHeard} onStop={() => setComparing(false)} />
          : src ? <video key={shown!.id} ref={setVideo} src={src} playsInline aria-label={name} className="absolute inset-0 size-full bg-black object-contain" />
            : shown ? <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 text-xs text-text-secondary"><Film aria-hidden className="size-6" />{code ? 'This code animation is not drawn yet.' : 'This take has no video.'}</div>
              : approved ? <img src={media(approved.start.mediaUrl)} alt="The approved frame" className="absolute inset-0 size-full bg-black object-contain" />
                : <ApprovedCamera project={project} node={node} still={media(cameraPicture)} />}
        {state === 'no-frame' && <div className="absolute inset-0 z-10 grid place-items-center bg-canvas/60">
          <div className="space-y-3 rounded-xl bg-surface px-8 py-6 text-center">
            <p className="text-heading font-semibold">{frames.startWorkingTake ? 'Approve the frame first' : 'Make the frame first'}</p>
            <p className="text-xs text-text-secondary">A take starts from an approved frame.</p>
            <Button onClick={onOpenFrame}>Go to the frame</Button>
          </div>
        </div>}
        {making && <MakingPicture title={stopping ? 'Stopping' : makes.saving ? 'Saving the take' : `Making take ${takes.takes.length + 1}`} since={makes.job?.startedAt ?? running?.startedAt ?? startedAt} note={time.startsWith('About') ? `${time} in all` : undefined} onCancel={stopping ? undefined : cancel} />}
        {page === 'next' && request && <WhatIsSent title="What the model gets" pictures={sent(request)} rows={requestRows(request, since)} copy={request.rows.map(({ key, text }) => `${ROW_NAME[key].name}: ${text}`).join('\n\n')} onClose={() => setOver(undefined)} />}
        {page === 'made' && shown && <WhatIsSent title={`What ${said} was sent`} pictures={sent(madeWith)} rows={madeWith ? [...requestRows(madeWith), ...(madeWith.seed === undefined ? [] : [{ name: 'Seed', text: String(madeWith.seed) }]), { name: 'Model', text: madeWith.model }] : [{ name: 'Words', text: shown.prompt }]} copy={shown.prompt} onClose={() => setOver(undefined)} />}
      </>}
      badge={!page && !comparing && (firstFrame?.matches || inFilm) && src && <span role="status" className="flex h-9 items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 text-xs font-medium">
          {inFilm ? 'In the film' : <><Check aria-hidden className="size-3.5" />Starts on the frame</>}
        </span>}
      warnings={!page && <Warnings>
        {flag?.kind === 'rehearsal_outdated' && <Note title={flag.message} actions={<Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>}>Look at the camera again, then approve it.</Note>}
        {oldFrame && <Note title={`The frame still shows the old ${oldFrame.kind === 'frame_camera' ? 'camera' : 'plan'}`} actions={<>
          <Button size="sm" onClick={onOpenFrame}>Go to the frame</Button>
          <Button size="sm" variant="secondary" disabled={frames.keeping || takes.takeBusy} onClick={() => void onKeep()}>Keep the frame</Button>
        </>}>{src && shown?.generatedAgainst ? `${name} was made from it. Make the frame again, or keep it.` : 'Make it again, or keep it. Then a take can be made.'}</Note>}
        {oldTake && <Note title={`${name} still shows the old ${oldTake.kind === 'take_camera' ? 'camera' : 'frame'}`} actions={<>
          {!phone && again}
          <Button size="sm" variant="secondary" disabled={takes.takeBusy || making} onClick={() => void onKeep()}>Keep {said}</Button>
        </>}>{oldTake.kind === 'take_camera' ? 'Another camera was approved after it.' : 'Another frame was approved after it.'}</Note>}
        {!frameApproved && !oldFrame && shown && <Note title="A take is made from an approved frame" actions={<Button size="sm" variant="secondary" onClick={onOpenFrame}>Go to the frame</Button>}>{frames.startWorkingTake ? 'Approve one to make another take.' : 'Make one to make another take.'}</Note>}
        {code && info && src && shown?.isStale && <Note title="The code changed after this was drawn">Open it to draw it again.</Note>}
        {src && firstFrame?.matches === false && <Note title={`${name} does not start on the frame`}>Its first picture is not the approved frame. Make another one, or use it as it is.</Note>}
      </Warnings>}
      bar={page ? undefined : <div role="group" aria-label="Take" className="flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-surface p-1">
          {src && choices.length > 0 && <Button size="sm" variant="ghost" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>Compare</Button>}
          {src && marks.length === 1 && <Button size="sm" variant="ghost" className="max-w-56" onClick={() => void markHere(marks[0])}><span className="truncate">“{marks[0].label}” is here</span></Button>}
          {src && marks.length > 1 && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="ghost">It happens here</Button></DropdownMenuTrigger>
            <DropdownMenuContent>{marks.map((mark) => <DropdownMenuItem key={mark.id} onSelect={() => void markHere(mark)}>{mark.label}</DropdownMenuItem>)}</DropdownMenuContent>
          </DropdownMenu>}
          <Button size="sm" variant="ghost" disabled={takes.takeBusy || making} onClick={() => file.current?.click()}>Import</Button>
          <Button size="sm" variant="ghost" disabled={takes.takeBusy || making} onClick={() => void takes.updateTakes('code')}>Code animation</Button>
          <input hidden ref={file} type="file" aria-label="Import a take" accept="video/*,image/*" onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen) void takes.updateTakes('add').then((result) => { if (result?.node?.id) onMediaDrop?.(result.node.id, chosen); });
            event.target.value = '';
          }} />
        </div>}
      versions={!page && (takes.visibleTakes.length > 0 || takes.archivedCount > 0) && <TakeList project={project} shot={node} takes={takes.visibleTakes} shown={shown} inFilmId={takes.pickedTakeId}
          approvedCameraId={approvedCameraOf(project, project.nodes[node.parentId ?? ''], plan.id)?.id} nameOf={nameOf} srcOf={(take) => media(take.artifacts.mediaUrl)} busy={takes.takeBusy}
          archivedCount={takes.archivedCount} showArchived={takes.showArchived} onShowArchived={() => takes.setShowArchived(!takes.showArchived)}
          onShow={onShow} onUse={(id) => void takes.updateTakes('prefer', id)} onArchive={(id, archived) => void takes.updateTakes('archive', id, archived)} onUpdateProject={onUpdateProject} />}
      playBar={video && src ? <RoomPlayer video={video} heard={comparing ? heard : video} fps={project.fps || 24} name={name} marks={marks}>{more}</RoomPlayer> : <FromTheScript lines={lines}>{more}</FromTheScript>}
      fields={<>
        {code && info && <section aria-label="Code animation" className="space-y-3">
          <h3 className="font-semibold">Code animation</h3>
          <p className="text-text-secondary">Drawn by code, not by a model. {info.dimensionsLabel}{info.durationSec ? `, ${info.durationSec} seconds` : ''}.</p>
          {main !== 'open-code' && <Button variant="secondary" className="w-full" onClick={() => onOpenCodeTake(shown!.id)}>Open the code animation</Button>}
          {!withModel && <Button variant="secondary" className="w-full" onClick={() => frameApproved ? setWithModel(true) : onOpenFrame()}>Make a take with a model instead</Button>}
        </section>}
        {asksModel && <>
          <AskForTake lasting={lasting} note={note} onNote={setNote} again={takes.takes.length > 0} early={!frameApproved} />
          {ready && <>
            <MadeFrom tiles={tiles} cannot={request?.cannot ?? []} failed={requestFailed} srcOf={media} onSeeAll={() => setOver('next')}
              picture={makes.workflow?.reference ? { value: makes.reference, frame: makes.keyframeReference, others: makes.references.filter(({ url }) => url !== makes.keyframeReference), disabled: making, onChange: makes.setReference } : undefined} />
            <ModelChoice action={makes.takeAction} time={time} cost={cost} beside={makes.workflow?.seed && <SeedChoice seed={makes.seed} onChange={makes.setSeed} />} />
            {main !== 'make' && !(phone && oldTake) && !failed && makeButton(takes.takes.length ? 'Make another take' : 'Make a take', false)}
          </>}
        </>}
      </>}
      action={<>
        {lost && !making && <Note alert title="It is not clear whether the take was started" actions={<Button size="sm" variant="secondary" disabled={!frameApproved} onClick={() => void make(true)}>It is not there, make it</Button>}>Look at the queue of your video server first. If the take is there, another one costs twice.</Note>}
        {error && <Note alert title={failed ? unsaved ? 'The take was not saved' : 'The take was not made' : 'Takes can’t be made now'}
          actions={failed && <Button size="sm" variant="secondary" disabled={!unsaved && !ready} onClick={() => void retry()}>Try again</Button>}>{error}{failed && !unsaved && ' Your words are safe.'}</Note>}
        {making && <p className="text-xs text-text-secondary">You can leave. The take waits here when it is done.</p>}
        {main === 'make' && makeButton('Make the take', true)}
        {main === 'open-code' && <Button className="w-full" onClick={() => onOpenCodeTake(shown!.id)}>Open the code animation</Button>}
        {main === 'use' && <Button className="w-full" disabled={going || takes.takeBusy || frames.keeping} onClick={() => void use()}>{inFilm ? 'Keep' : 'Use'} {said}, go {next.to}<ArrowRight aria-hidden /></Button>}
        {main === 'go' && <Button className="w-full" variant={making ? 'secondary' : 'primary'} disabled={going} onClick={next.go}>Go {next.to}<ArrowRight aria-hidden /></Button>}
        {phone && oldTake && again}
        {nextWaiting}
      </>}
    />
  );
}
