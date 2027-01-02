import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowRight } from 'lucide-react';
import { approvedKeyframes } from '../../../../../../server/src/domain/shotBundleReadiness';
import { motionTakeInfo } from '../../../../../../server/src/domain/motionTakeInfo';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { isActiveVariant } from '../../../../../../server/src/domain/activeChoices';
import type { TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { toast } from '../../../../services/toastService';
import { deleteVariant, describeDeletion, previewDeletion } from '../../../../services/variants';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { shortModel } from '../../../ai/modelCost';
import type { ShotFloatingHudProps } from '../../../canvas/hud/ShotFloatingHud';
import type { useShotFrames } from '../../../canvas/hud/shot/useShotFrames';
import type { useShotTakes } from '../../../canvas/hud/shot/useShotTakes';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '../../../ui/alert-dialog';
import { Button } from '../../../ui/button';
import { useTakeCost } from '../../scene/MakeTakes';
import type { coveredLines } from '../../shotRoomModel';
import { ModelAction } from '../layout/ModelAction';
import { News } from '../layout/News';
import type { NextInLine } from '../FrameAndTake';
import { RoomLayout } from '../RoomLayout';
import type { ShotFlag } from '../shotFlag';
import { NewTakePanel } from './NewTakePanel';
import { TakeLists } from './TakeLists';
import { TakePanel } from './TakePanel';
import { useTakePlayer, type CompareChoice, type TakePlayerHandle } from './TakePlayer';
import { toggleKeepWords } from './takeDrafts';
import { waitingForSelection, type ShotVideoNoteInput } from './takeJobs';
import { resolveTakeKey } from './takeKeys';
import { buildTakeNews } from './takeNews';
import { canMake, inSentence, mainButton, type TakeSituation } from './takeState';
import { takeTiles } from './takeWords';
import { useTakeRequest } from './useTakeRequest';
import type { useTakeJobs } from './useTakeJobs';
import { useChangeTakeDraft, useNewTakeDraft, useTakeNotes, wordsSentAgain, type LastingWords } from './useTakeWords';

const openLook = () => window.dispatchEvent(new CustomEvent('studio:open-settings'));

/** The Take step: the shot as it moves. */
export function TakeStep({
  project,
  sceneNode,
  node,
  plan,
  frames,
  takes,
  makes,
  lasting,
  shown,
  flag,
  frameApproved,
  nameOf,
  lines,
  next,
  onSelect,
  onPlan,
  onKeep,
  onOpenCamera,
  onOpenFrame,
  onOpenCodeTake,
  onPlaceTake,
  onMediaDrop,
  onUpdateProject,
}: {
  project: FilmProject;
  sceneNode: VersionNode;
  node: VersionNode;
  plan: ShotPlan;
  frames: ReturnType<typeof useShotFrames>;
  takes: ReturnType<typeof useShotTakes>;
  makes: ReturnType<typeof useTakeJobs>;
  lasting: LastingWords;
  /** The take on screen, or undefined for New take. */
  shown?: VersionNode;
  flag?: ShotFlag;
  frameApproved: boolean;
  nameOf: (take: VersionNode) => string;
  lines: ReturnType<typeof coveredLines>;
  next: NextInLine;
  onSelect: (takeId?: string) => void;
  onPlan: () => void;
  onKeep: () => Promise<boolean>;
  onOpenCamera: () => void;
  onOpenFrame: () => void;
  onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake'];
  onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [playheadSec, setPlayheadSec] = useState(0);
  const [many, setMany] = useState(1);
  const [going, setGoing] = useState(false);
  const [deleting, setDeleting] = useState<{ take: VersionNode; text: string; blocked?: boolean }>();
  const [deletingBusy, setDeletingBusy] = useState(false);
  const noteFields = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const playerRef = useRef<TakePlayerHandle | null>(null);

  const newDraft = useNewTakeDraft(node.id, project.nodes);
  const changeDraft = useChangeTakeDraft(shown?.id ?? '', project.nodes);
  const takeNotes = useTakeNotes(project, shown, onUpdateProject);

  const media = useCallback((path?: string) => resolveMediaPreviewSrc(project.id, path), [project.id]);
  const src = media(shown?.artifacts.mediaUrl);
  const code = shown?.type === 'source.motion';
  const inFilm = Boolean(shown) && takes.pickedTakeId === shown?.id;
  const name = shown ? nameOf(shown) : '';
  const said = inSentence(name);

  const waitingHere = waitingForSelection(makes.waiting, shown?.id);
  const pressedHere = makes.press && makes.press.after === shown?.id ? makes.press : undefined;
  const makingHere = waitingHere.length > 0 || Boolean(pressedHere);
  const makingCount = Math.max(waitingHere.length, pressedHere?.count ?? 0);
  const situation: TakeSituation = {
    frameApproved,
    making: makingHere,
    failed: makes.failures.length > 0,
    flag,
    owed: makes.owed,
    take: shown && { code, playable: Boolean(src), archived: Boolean(shown.videoTakeArchived), inFilm },
  };
  const main = mainButton(situation);
  const ready = canMake(situation);
  const asksModel = !shown;

  const keep = newDraft.keep ?? Boolean(lasting.words && !newDraft.note);
  const newTakeWords = keep ? lasting.words : newDraft.note;
  const setNewTakeWords = (text: string) => {
    if (keep) {
      newDraft.setKeep(true);
      lasting.setWords(text);
    } else {
      newDraft.setNote(text);
    }
  };
  const handleToggleKeep = (checked: boolean) => {
    const moved = toggleKeepWords(checked, newDraft.note, lasting.words);
    newDraft.setKeep(moved.keep);
    newDraft.setNote(moved.noteText);
    lasting.setWords(moved.lastingText);
  };

  const filledNotes: ShotVideoNoteInput[] = shown
    ? takeNotes.notes.filter((n) => n.text.trim()).map((n) => ({ atSec: n.atSec, text: n.text.trim() }))
    : [];
  const changeText = changeDraft.text.trim();
  const hasChangeWords = filledNotes.length > 0 || Boolean(changeText);

  const reviewInput = shown
    ? {
        modelId: makes.workflowId,
        reference: makes.reference || undefined,
        note: changeText || undefined,
        notes: filledNotes.length ? filledNotes : undefined,
        after: shown.id,
      }
    : {
        modelId: makes.workflowId,
        reference: makes.reference || undefined,
        seed: makes.seed,
        note: (!keep ? newDraft.note.trim() : '') || undefined,
        leaveOut: newDraft.leaveOut.trim() || undefined,
      };
  const { request, failed: requestFailed } = useTakeRequest(project, node.id, reviewInput, ready && (asksModel || hasChangeWords));
  const { time } = useTakeCost({ project, sceneId: node.parentId ?? undefined, videos: makes.takeAction, active: ready && asksModel, count: shown ? 1 : many });
  const approved = approvedKeyframes(node);
  const snapshot = node.sourceRehearsal;
  const cameraPicture = snapshot?.frames?.startUrl;
  const tiles = request && takeTiles(request, {
    frame: approved?.start.mediaUrl,
    end: approved?.end?.mediaUrl,
    hasCamera: Boolean(snapshot),
    camera: cameraPicture,
    hasMove: Boolean(snapshot?.clips),
    people: lasting.people.map((asset) => ({ name: asset.name, picture: asset.reference })),
  });

  const madeWith = shown?.artifacts.metadata?.request as TakeRequest | undefined;
  const sentPicture = (role: 'frame' | 'end') => madeWith?.pictures.find((picture) => picture.role === role)?.path
    ?? node.keyframes?.takes?.find(({ id }) => id === shown?.generatedAgainst?.[role === 'end' ? 'endFrameId' : 'startFrameId'])?.mediaUrl;
  const madeTiles = madeWith && takeTiles(madeWith, {
    frame: sentPicture('frame'),
    end: sentPicture('end'),
    hasCamera: Boolean(snapshot),
    camera: cameraPicture,
    hasMove: Boolean(snapshot?.clips),
    people: lasting.people.map((asset) => ({ name: asset.name, picture: asset.reference })),
  });

  const make = async (count: number) => {
    if (shown) {
      const words = changeDraft.text;
      const jobIds = await makes.makeTakes({ count: 1, note: words.trim() || undefined, notes: filledNotes.length ? filledNotes : undefined, after: shown.id });
      if (jobIds) changeDraft.sentChange(words, jobIds);
    } else {
      const words = keep ? '' : newDraft.note;
      const leaveOut = newDraft.leaveOut;
      const jobIds = await makes.makeTakes({ count, note: words.trim() || undefined, leaveOut: leaveOut.trim() || undefined, seed: makes.seed, reference: makes.reference || undefined });
      if (jobIds) newDraft.noteSent(words, leaveOut, jobIds);
    }
  };
  const makeAgain = async (after: string | undefined, again: () => Promise<string[] | undefined>) => {
    const jobIds = await again();
    if (jobIds) wordsSentAgain(node.id, after, jobIds);
  };

  const addNoteAtPlayhead = useCallback(() => {
    if (!shown || shown.videoTakeArchived || takeNotes.notes.length >= 8) return;
    let id = '';
    playerRef.current?.pause();
    const sec = playerRef.current?.getTime() ?? playheadSec;
    flushSync(() => {
      id = takeNotes.addNote(sec);
    });
    if (id) noteFields.current[id]?.focus();
  }, [playheadSec, shown, takeNotes]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const action = resolveTakeKey({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        defaultPrevented: event.defaultPrevented,
        isEditing: Boolean(target?.matches('input, textarea, select, [contenteditable]')),
        hasOverlayOrDialog: Boolean(document.querySelector('[role="dialog"], [data-room-overlay]:not([data-wipe])')),
        isButtonOrSummaryFocused: Boolean(target?.matches('button, summary, [role="button"]')),
        takeCount: takes.visibleTakes.length,
        canAddNote: Boolean(shown && !shown.videoTakeArchived && takeNotes.notes.length < 8),
      });
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (action.type === 'toggle-play') playerRef.current?.togglePlay();
      else if (action.type === 'step') playerRef.current?.step(action.frames);
      else if (action.type === 'add-note') addNoteAtPlayhead();
      else if (action.type === 'select-take') {
        const picked = takes.visibleTakes[action.index];
        if (picked) onSelect(picked.id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [addNoteAtPlayhead, onSelect, shown, takeNotes.notes.length, takes.visibleTakes]);

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const inCut = Boolean(cut?.sequence.some((clip) => clip.shotId === node.id));

  const use = async () => {
    if (!shown) return;
    setGoing(true);
    try {
      if (flag?.kind !== 'rehearsal_outdated') {
        if (!(await onKeep())) return;
        if (flag?.redoKind === 'frame' && shown.generatedAgainst && node.keyframes?.approval && !(await takes.updateTakes('keep', shown.id))) return;
      }
      if (!inFilm && !(await takes.updateTakes('prefer', shown.id))) return;
      if (onPlaceTake && src && !shown.videoTakeArchived && !inCut) await onPlaceTake(shown);
      next.go();
    } finally {
      setGoing(false);
    }
  };

  const clipOfCamera = snapshot?.clips?.standInsUrl;
  const choices: CompareChoice[] = [
    ...takes.visibleTakes.flatMap((take) => {
      const other = media(take.artifacts.mediaUrl);
      const tName = nameOf(take);
      return take.id === shown?.id || !other
        ? []
        : [{ id: take.id, name: `${tName}${take.id === takes.pickedTakeId ? ', in the film' : ''}`, shortName: inSentence(tName), src: other, video: true }];
    }),
    ...(approved ? [{ id: 'frame', name: 'Frame', shortName: 'frame', src: media(approved.start.mediaUrl)!, video: false }] : []),
    ...(clipOfCamera || cameraPicture ? [{ id: 'camera', name: 'Camera', shortName: 'camera', src: media(clipOfCamera ?? cameraPicture)!, video: Boolean(clipOfCamera) }] : []),
  ];

  const info = code ? motionTakeInfo(shown?.artifacts.metadata) : undefined;
  const stopping = waitingHere.some((j) => j.cancellationRequested);
  const canStart = ready && !makes.busy;
  const noModel = !makes.takeAction.loading && makes.takeAction.options.length === 0;
  const shotDurationSec = snapshot?.durationSec ?? node.plannedDurationSec;
  const modelLabel = shortModel(makes.takeAction.model?.label);
  const makingTitle = stopping
    ? 'Stopping'
    : waitingHere.length > 0 && waitingHere.every((job) => job.status === 'complete')
      ? 'Saving the take'
      : makingCount > 1
        ? `Making ${makingCount} takes with ${modelLabel}`
        : `Making a take with ${modelLabel}`;

  const player = useTakePlayer({
    project,
    sceneNode,
    plan,
    node,
    shown,
    name,
    src,
    code,
    approvedStartUrl: approved ? media(approved.start.mediaUrl) : undefined,
    cameraPicture,
    clipOfCamera: media(clipOfCamera),
    choices,
    lines,
    fps: project.fps || 24,
    shotDurationSec,
    frameApproved,
    hasWorkingFrame: Boolean(frames.startWorkingTake),
    makingHere,
    makingTitle,
    makingSince: waitingHere[0]?.startedAt ?? pressedHere?.since ?? Date.now(),
    stopping,
    canCancelMaking: waitingHere.some((job) => job.status === 'waiting'),
    onCancelMaking: () => void makes.cancelAll(),
    onOpenFrame,
    onFocusNote: (noteId) => noteFields.current[noteId]?.focus(),
    onUpdateProject,
    media,
    playerRef,
    onTimeSync: setPlayheadSec,
    notes: takeNotes.notes,
  });

  const news = buildTakeNews({
    makes,
    makingHere,
    frameApproved,
    ready,
    canStart,
    flag,
    shown,
    name,
    said,
    hasMedia: Boolean(src),
    code,
    hasCodeInfo: Boolean(info),
    hasWorkingFrame: Boolean(frames.startWorkingTake),
    takeBusy: takes.takeBusy,
    keepingFrame: frames.keeping,
    onOpenCamera,
    onOpenFrame,
    onKeep,
    onMakeAgain: makeAgain,
    onMakeSingle: () => void make(1),
  });

  const askDelete = async (take: VersionNode) => {
    try {
      const preview = await previewDeletion(project.id, take.id);
      setDeleting({
        take,
        ...describeDeletion(project, take.id, preview, {
          active: isActiveVariant(project, take.id) === true,
          nameOf: (id) => (project.nodes[id] ? nameOf(project.nodes[id]) : ''),
        }),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not check take deletion.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting || deleting.blocked) return;
    setDeletingBusy(true);
    try {
      onUpdateProject(await deleteVariant(project.id, deleting.take.id));
      setDeleting(undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The take could not be deleted.');
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <>
      <RoomLayout
        picture={player.picture}
        playBar={player.playBar}
        lists={
          <TakeLists
            shot={node}
            takes={takes.visibleTakes}
            selected={shown?.id}
            inFilmId={takes.pickedTakeId}
            waiting={makes.waiting}
            archivedCount={takes.archivedCount}
            showArchived={takes.showArchived}
            nameOf={nameOf}
            srcOf={(take) => media(take.artifacts.mediaUrl)}
            choose={onSelect}
            onShowArchived={() => takes.setShowArchived(!takes.showArchived)}
          />
        }
        fields={
          shown ? (
            <TakePanel
              project={project}
              shown={shown}
              name={name}
              inFilm={inFilm}
              src={src}
              code={code}
              info={info}
              main={main}
              allTakes={takes.takes}
              nameOf={nameOf}
              takeBusy={takes.takeBusy}
              canStart={canStart}
              hasChangeWords={hasChangeWords}
              playheadSec={playheadSec}
              takeNotes={takeNotes}
              changeDraft={changeDraft}
              makes={makes}
              madeWith={madeWith}
              madeTiles={madeTiles}
              noteFields={noteFields}
              onDownloadSrc={media}
              onSeekTo={(sec) => {
                playerRef.current?.seekTo(sec);
              }}
              onAddNote={addNoteAtPlayhead}
              onMakeAnother={() => void make(1)}
              onArchive={(archived) => void takes.updateTakes('archive', shown.id, archived)}
              onAskDelete={(take) => void askDelete(take)}
              onOpenCodeTake={onOpenCodeTake}
              onSelectNew={() => onSelect(undefined)}
              onPlan={onPlan}
              onOpenCamera={onOpenCamera}
              onOpenLook={openLook}
            />
          ) : (
            <NewTakePanel
              hasTakes={takes.takes.length > 0}
              noModel={noModel}
              newTakeWords={newTakeWords}
              keep={keep}
              leaveOut={newDraft.leaveOut}
              makingHere={makingHere}
              takeBusy={takes.takeBusy}
              shotDurationSec={shotDurationSec}
              many={many}
              tiles={tiles}
              request={request}
              requestFailed={requestFailed}
              lasting={lasting}
              makes={makes}
              onChangeWords={setNewTakeWords}
              onToggleKeep={handleToggleKeep}
              onChangeLeaveOut={newDraft.setLeaveOut}
              onChangeMany={setMany}
              onMediaDrop={onMediaDrop}
              onSelectTake={onSelect}
              onOpenFrame={onOpenFrame}
              onOpenLook={openLook}
              onOpenCamera={onOpenCamera}
              onPlan={onPlan}
              onCreateCodeTake={async () => (await takes.updateTakes('code'))?.node?.id}
              onImportTake={async () => (await takes.updateTakes('add'))?.node?.id}
              media={media}
            />
          )
        }
        status={<News items={news} />}
        action={
          <>
            {main === 'make' && !noModel && (
              <ModelAction
                primary
                action={makes.takeAction}
                count={many}
                seconds={time.startsWith('About ') ? Number(time.replace(/\D+/g, '')) || undefined : undefined}
                label={many > 1 ? `Make ${many} takes` : 'Make the take'}
                disabled={!canStart}
                onClick={() => void make(many)}
              />
            )}
            {main === 'open-code' && <Button onClick={() => onOpenCodeTake(shown!.id)}>Open the code animation</Button>}
            {main === 'use' && (
              <Button disabled={going || takes.takeBusy || frames.keeping} onClick={() => void use()}>
                {inFilm ? `Go ${next.to}` : `Use ${said}, go ${next.to}`}
                <ArrowRight aria-hidden />
              </Button>
            )}
            {main === 'go' && (
              <Button variant={makingHere ? 'secondary' : 'primary'} disabled={going} onClick={next.go}>
                Go {next.to}
                <ArrowRight aria-hidden />
              </Button>
            )}
          </>
        }
      />

      <AlertDialog open={Boolean(deleting)} onOpenChange={(to) => { if (!to) setDeleting(undefined); }}>
        <AlertDialogContent>
          <div className="p-7">
            <AlertDialogTitle>Delete “{deleting && nameOf(deleting.take)}”?</AlertDialogTitle>
            <AlertDialogDescription>{deleting?.text}</AlertDialogDescription>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingBusy}>{deleting?.blocked ? 'Close' : 'Cancel'}</AlertDialogCancel>
            {deleting && !deleting.blocked && (
              <AlertDialogAction disabled={deletingBusy} onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}>
                Delete
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
