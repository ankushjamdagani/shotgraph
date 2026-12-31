import { useState, type ReactNode } from 'react';
import { ArrowRight, MoreHorizontal } from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { approvedCameraOf } from '../../../../../../server/src/domain/shotCameras';
import { apiJson } from '../../../../services/api';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { isActiveProjectJob, type ProjectJob } from '../../../activity/projectJobs';
import { parseImageModelId } from '../../../ai/useAiAction';
import type { useShotFrames } from '../../../canvas/hud/shot/useShotFrames';
import { Button, IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { debugBundleHref, OutputRating, traceHref } from '../../../ui/generation-feedback';
import type { coveredLines } from '../../shotRoomModel';
import { CompareView } from '../layout/CompareView';
import { FromTheScript } from '../layout/FromTheScript';
import { MakingPicture } from '../layout/MakingPicture';
import { Note } from '../layout/Note';
import { Warnings } from '../layout/Warnings';
import { VersionBar } from '../layout/VersionBar';
import { WhatIsSent } from '../layout/WhatIsSent';
import { PlanDiagram } from '../plan/PlanPicture';
import { RoomLayout } from '../RoomLayout';
import type { ShotFlag } from '../shotFlag';
import { ApprovedCamera } from './ApprovedCamera';
import { frameNotes, sentPictures, sentRows } from './frameNotes';
import { MadeFrom } from './MadeFrom';
import { ModelChoice } from './ModelChoice';
import { PickPictures, pickable } from './PickPictures';
import { StartAndEnd } from './StartAndEnd';
import { useFrameInputs } from './useFrameInputs';

const field = 'mt-2 block w-full resize-none rounded-md border border-control bg-surface p-3 font-normal [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

/** The Frame step: the picture a take starts from, and the one it may end on. */
export function FrameStep({ project, scene, node, plan, frames, which, flag, approved, jobs, lines, next, onWhich, onMake, onKeep, onOpenCamera, onTake }: {
  project: FilmProject; scene?: VersionNode; node: VersionNode; plan: ShotPlan;
  /** Shared with Take, which asks about an older frame too. */
  frames: ReturnType<typeof useShotFrames>;
  which: 'start' | 'end';
  /** What is older than what it was made from. */
  flag?: ShotFlag;
  /** Every frame the shot wants is approved. */
  approved: boolean;
  jobs?: readonly ProjectJob[]; lines: ReturnType<typeof coveredLines>; next?: ReactNode;
  onWhich: (which: 'start' | 'end') => void;
  onMake: (which: 'start' | 'end') => Promise<void>; onKeep: () => void;
  onOpenCamera: () => void; onTake: () => void;
}) {
  const [over, setOver] = useState<'pick' | 'next' | 'made'>();
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  const [startedAt, setStartedAt] = useState<number>();
  /** A picture that could not be imported, for another try. */
  const [unsaved, setUnsaved] = useState<{ which: 'start' | 'end'; file: File }>();
  const file = unsaved?.which === which ? unsaved.file : undefined;

  const { endWanted, status } = frames;
  const isEnd = which === 'end';
  const versions = isEnd ? frames.endTakes : frames.startTakes;
  const frame = isEnd ? frames.endWorkingTake : frames.startWorkingTake;
  const at = versions.findIndex(({ id }) => id === frame?.id);
  const what = isEnd ? 'End' : 'Frame';
  const name = `${what} ${at + 1}`;
  const media = (url?: string) => resolveMediaPreviewSrc(project.id, url);
  const src = media(frame?.mediaUrl);
  const snapshot = node.sourceRehearsal;
  const view = status?.next ?? status?.composition;
  const cameraSrc = media(view?.[which] ?? (isEnd ? undefined : snapshot?.frames?.startUrl));
  const noEndView = isEnd && Boolean(status) && !(status?.next ?? status?.composition)?.end;

  const words = frames.settings(which, frame);
  const change = (patch: Parameters<typeof frames.updateRefinement>[2]) => frames.updateRefinement(which, frame, patch);
  const picked = words.references ?? [];
  const action = isEnd ? frames.endKeyframeAction : frames.startKeyframeAction;
  const provider = parseImageModelId(action.model?.id)?.providerId;
  const { inputs, failed } = useFrameInputs(project, node.id, which, provider, words, !noEndView);
  const { inputs: unpicked } = useFrameInputs(project, node.id, which, provider, { ...words, references: [] }, over === 'pick' && picked.length > 0);

  const camera = approvedCameraOf(project, project.nodes[node.parentId ?? ''], plan.id);
  const place = snapshot?.context?.builtPlace;
  const set = !camera ? undefined : !place ? 'none' as const
    : project.builtPlaces?.[place.placeId]?.versions.find(({ id }) => id === place.versionId)?.kind === 'plan' ? 'rough' as const : 'detailed' as const;
  const notes = frameNotes({ set, inputs });

  // A frame that was started before somebody left is still on the list of jobs.
  const running = jobs?.find((job) => job.registry === 'plan' && job.kind === 'keyframe' && job.nodeId === node.id && isActiveProjectJob(job));
  const making = Boolean(frames.generating.start || frames.generating.end || running);
  const importing = Boolean(frames.importing.start || frames.importing.end);
  const busy = making || importing;
  /** The end that is being made, which may not be the one on screen. */
  const makingEnd = running?.which ? running.which === 'end' : Boolean(frames.generating.end);
  const make = async () => {
    setUnsaved(undefined);
    setComparing(false);
    setStartedAt(Date.now());
    try { await onMake(which); } finally { setStartedAt(undefined); }
  };
  const importFile = async (image: File) => {
    setUnsaved(undefined);
    setComparing(false);
    if (!(await frames.handleImport(which, image))) setUnsaved({ which, file: image });
  };
  const error = busy ? undefined : frames.localErrors[which] || frames.keyframes?.errors?.[which];

  const other = isEnd ? frames.startWorkingTake : endWanted ? frames.endWorkingTake : undefined;
  const choices = [
    ...(cameraSrc ? [{ id: 'camera', name: snapshot?.cameraNumber ? `Camera ${snapshot.cameraNumber}` : 'Camera', src: cameraSrc }] : []),
    ...versions.flatMap(({ id, mediaUrl }, i) => i === at ? [] : [{ id, name: `${what} ${i + 1}`, src: media(mediaUrl) }]),
    ...(plan.frame ? [{ id: 'sketch', name: 'Sketch', src: media(plan.frame.mediaUrl) }] : []),
    ...(other ? [{ id: other.id, name: isEnd ? 'How it starts' : 'How it ends', src: media(other.mediaUrl) }] : []),
  ];
  const beside = choices.find(({ id }) => id === against) ?? choices[0];

  const start = frames.startWorkingTake, end = frames.endWorkingTake;
  const conflict = frames.styleConflict?.startFrameId === start?.id && frames.styleConflict?.endFrameId === (endWanted ? end?.id : undefined) ? frames.styleConflict : undefined;
  const outdated = flag && flag.kind !== 'rehearsal_outdated' && flag.redoKind === 'frame' ? flag : undefined;
  // The flag speaks for both frames. When only one of them is older, only that one says so.
  const { start: startState, end: endState } = status?.approval ?? {};
  const oneOlder = startState === 'stale' !== (endState === 'stale') && endWanted ? startState === 'stale' ? 'start' as const : 'end' as const : undefined;
  const older = !oneOlder || oneOlder === which ? outdated : undefined;
  const otherOlder = older ? undefined : outdated;
  const leaveOutEnd = () => { void frames.handleToggleEndIntent(); onWhich('start'); };
  const close = () => setOver(undefined);

  const makeButton = (label: string, main: boolean) => (
    <Button className="w-full" variant={main ? 'primary' : 'secondary'} disabled={busy || !action.ready || noEndView} onClick={() => void make()}>{label}</Button>
  );

  return (
    <RoomLayout
      picture={<>
        {comparing && src && beside ? (
          <CompareView leftName={name} left={<img src={src} alt={name} className="absolute inset-0 size-full object-contain p-2" />}
            choices={choices.map((choice) => [choice.id, choice.name] as const)} value={beside.id} onChange={setAgainst} onStop={() => setComparing(false)}
            right={<img src={beside.src} alt={beside.name} className="absolute inset-0 size-full object-contain p-2" />} />
        ) : src ? <img src={src} alt={name} className="absolute inset-0 size-full object-contain" />
          : !snapshot && scene ? <PlanDiagram project={project} scene={scene} plan={plan} ratio={plan.aspectRatio ?? project.aspectRatio} />
            : isEnd && start && !cameraSrc ? <img src={media(start.mediaUrl)} alt="How it starts" className="absolute inset-0 size-full object-contain opacity-40" />
              : <ApprovedCamera project={project} node={node} still={cameraSrc} />}
        {busy && <MakingPicture title={importing ? 'Importing the frame' : makingEnd ? `Making end ${frames.endTakes.length + 1}` : `Making frame ${frames.startTakes.length + 1}`} since={startedAt ?? running?.startedAt ?? Date.now()}
          onCancel={running ? () => void apiJson(`/api/projects/${project.id}/jobs/${running.id}/cancel`, { method: 'POST' }).catch(() => undefined) : undefined} />}
        {over === 'pick' && <PickPictures project={project} picked={picked} without={unpicked?.pictures} now={inputs?.pictures} onChange={(references) => change({ references })} onDone={close} />}
        {over === 'next' && inputs && <WhatIsSent title="What the model gets" pictures={sentPictures(inputs.pictures, media)} rows={sentRows(inputs)} copy={`${inputs.prompt}\n\nLeave out: ${inputs.negative}`} onClose={close} />}
        {over === 'made' && frame && <WhatIsSent title={`What ${name.toLowerCase()} was sent`} pictures={frame.madeFrom && sentPictures(frame.madeFrom, media)} onClose={close} copy={[frame.prompt, frame.negativePrompt && `Leave out: ${frame.negativePrompt}`].filter(Boolean).join('\n\n')}
          rows={[{ name: 'Words', text: frame.prompt ?? '' }, { name: 'Leave out', text: frame.negativePrompt ?? frame.refinement?.negative ?? '' }].filter(({ text }) => text)} />}
      </>}
      bar={over ? undefined : <StartAndEnd which={which} endWanted={endWanted} busy={busy || frames.togglingEndIntent} onWhich={(to) => { setComparing(false); onWhich(to); }}
          onAddEnd={() => { void frames.handleToggleEndIntent(); onWhich('end'); }} onRemoveEnd={leaveOutEnd} onImport={(image) => void importFile(image)}
          onCompare={src && beside ? () => setComparing(!comparing) : undefined} />}
      versions={!over && frame && <VersionBar what={what} number={at + 1} index={at} count={versions.length} disabled={busy || frames.selecting}
          onStep={(by) => { const to = versions[at + by]; if (to) void frames.handleSelectTake(which, to.id); }}
          list={{ onPick: (id) => void frames.handleSelectTake(which, id), items: versions.map(({ id, mediaUrl, refinement, source }, i) => ({
            id, name: `${what} ${i + 1}`, src: media(mediaUrl), words: source === 'imported' ? 'Imported' : refinement?.direction || 'No extra words' })) }} />}
      warnings={!over && <Warnings>
        {flag?.kind === 'rehearsal_outdated' && <Note title={flag.message} actions={<Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>}>Look at the camera again, then approve it.</Note>}
        {older && frame && <Note title={`${name} still shows the old ${older.kind === 'frame_camera' ? 'camera' : 'plan'}`} actions={<>
          <Button size="sm" disabled={busy || !action.ready || noEndView} onClick={() => void make()}>Make it again</Button>
          <Button size="sm" variant="secondary" disabled={busy || frames.keeping} onClick={onKeep}>{endWanted && !oneOlder ? 'Keep both frames' : `Keep ${name.toLowerCase()}`}</Button>
        </>}>{older.kind === 'frame_camera' ? 'Another camera was approved after it.' : 'The plan, the people or the film look changed after it.'}</Note>}
        {otherOlder && <Note title={`${oneOlder === 'end' ? 'How it ends' : 'How it starts'} still shows the old ${otherOlder.kind === 'frame_camera' ? 'camera' : 'plan'}`}
          actions={<Button size="sm" variant="secondary" onClick={() => onWhich(oneOlder!)}>Look at it</Button>}>This frame is up to date.</Note>}
        {conflict && <Note title="The film look contradicts itself" actions={<Button size="sm" variant="secondary" onClick={() => window.dispatchEvent(new CustomEvent('studio:open-settings'))}>Open the look</Button>}>
          {conflict.conflicts.map(({ negative, shared }) => <p key={negative}>It asks for {shared.join(', ') || negative}, and also leaves out {negative}.</p>)}
        </Note>}
        {noEndView && <Note title="The camera has no end view yet" actions={<Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>}>The end frame is drawn over it. You can also import one.</Note>}
      </Warnings>}
      playBar={<FromTheScript lines={lines}>
        {frame?.traceId && <OutputRating projectId={project.id} output={{ kind: 'frame', id: frame.id, traceId: frame.traceId }} />}
        {frame && <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="secondary" label="More for this frame"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {approved && <DropdownMenuItem disabled={frames.approving} onSelect={() => void frames.handleApproval(false)}>Take back approval</DropdownMenuItem>}
            {(frame.madeFrom || frame.prompt) && <DropdownMenuItem onSelect={() => setOver('made')}>What this frame was sent</DropdownMenuItem>}
            <DropdownMenuItem asChild><a download href={src}>Download</a></DropdownMenuItem>
            {frame.traceId && <>
              <DropdownMenuItem asChild><a href={traceHref(frame.traceId, project.id)} target="_blank" rel="noreferrer">How it was made</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a download href={debugBundleHref(project.id, { kind: 'frame', id: frame.id })}>Report for support</a></DropdownMenuItem>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </FromTheScript>}
      fields={<>
        <label className="block font-semibold">{isEnd ? 'How is the end different?' : frame ? 'What should be different?' : 'What should it look like?'}
          <textarea rows={2} maxLength={1000} placeholder={isEnd || frame ? 'Optional' : 'Light, colour, mood'} value={words.direction ?? ''} onChange={(event) => change({ direction: event.target.value })} className={field} />
        </label>
        {!noEndView && <MadeFrom projectId={project.id} pictures={inputs?.pictures} failed={Boolean(failed)} notes={notes} picked={picked.length} onSeeAll={() => setOver('next')}
          onPick={picked.length || (inputs && inputs.pictures.limit > (inputs.pictures.sent[0]?.role === 'camera' ? 1 : 0) && pickable(project).length) ? () => setOver('pick') : undefined} />}
        <label className="block font-semibold">Leave out
          <textarea rows={1} maxLength={500} placeholder="Optional" value={words.negative ?? ''} onChange={(event) => change({ negative: event.target.value })} className={field} />
        </label>
        {!noEndView && <ModelChoice action={action} />}
        {frame && !noEndView && makeButton(`Make another ${isEnd ? 'end frame' : 'frame'}`, false)}
      </>}
      action={<>
        {error && <Note alert title={file ? 'The frame was not imported' : 'The frame was not made'} actions={<Button size="sm" variant="secondary" onClick={() => void (file ? importFile(file) : make())}>Try again</Button>}>{error} Your words are safe.</Note>}
        {making && <p className="text-xs text-text-secondary">You can leave. The frame waits here when it is done.</p>}
        {endWanted && !approved && !making && <p className="text-xs text-text-secondary">Both frames are approved together.</p>}
        {making ? null : !frame ? noEndView ? <Button className="w-full" variant="secondary" disabled={frames.togglingEndIntent} onClick={leaveOutEnd}>Leave out the end frame</Button>
          : makeButton(isEnd ? 'Make the end frame' : 'Make the frame', true)
          : approved ? <Button className="w-full" onClick={onTake}>Go to the take<ArrowRight aria-hidden /></Button>
            : !start ? <Button className="w-full" onClick={() => onWhich('start')}>Go to how it starts</Button>
              : endWanted && !end ? <Button className="w-full" onClick={() => onWhich('end')}>Go to how it ends</Button>
                : conflict ? <Button className="w-full" disabled={busy || frames.selecting || frames.approving} onClick={() => { frames.setStyleConflict(null); void frames.handleApproval(true, { startFrameId: conflict.startFrameId, endFrameId: conflict.endFrameId }); }}>Approve anyway</Button>
                  : <Button className="w-full" disabled={busy || frames.selecting || frames.approving} onClick={() => void frames.handleApproval(true)}>{endWanted ? 'Approve both, go to the take' : 'Approve, go to the take'}</Button>}
        {next}
      </>}
    />
  );
}
