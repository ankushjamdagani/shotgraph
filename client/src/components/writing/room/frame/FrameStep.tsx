import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Columns2, Download, X } from 'lucide-react';
import { shotPlaceId } from '../../../../../../server/src/domain/assets';
import { changes, emptyNotes, type Notes } from '../../../canvas/hud/shot/frameDrafts';
import { useCastLinks } from '../../../cast/castLinks';
import { toast } from '../../../../services/toastService';
import { News, type NewsItem } from '../layout/News';
import { shortModel } from '../../../ai/modelCost';
import { ModelAction } from '../layout/ModelAction';
import { CompareLine } from '../layout/CompareLine';
import { FrameLists } from './FrameLists';
import { FramePins, markedCopy } from './FramePins';
import { WordsSent } from '../layout/WordsSent';
import { frameWords, selectedFrame, type Selection } from './frameSelection';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { approvedCameraOf } from '../../../../../../server/src/domain/shotCameras';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { parseImageModelId } from '../../../ai/useAiAction';
import type { useShotFrames } from '../../../canvas/hud/shot/useShotFrames';
import { Button, buttonVariants, IconButton } from '../../../ui/button';
import { debugBundleHref, OutputRating, traceHref } from '../../../ui/generation-feedback';
import { MakingPicture } from '../layout/MakingPicture';
import { PlanDiagram } from '../plan/PlanPicture';
import { RoomLayout } from '../RoomLayout';
import type { ShotFlag } from '../shotFlag';
import { ApprovedCamera } from './ApprovedCamera';
import { frameNotes, sentRows } from './frameNotes';
import { MadeFrom } from './MadeFrom';
import { PickPictures, pickable } from './PickPictures';
import { useFrameInputs } from './useFrameInputs';

const field = 'mt-2 block w-full resize-none rounded-md border border-control bg-surface p-3 font-normal [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

const openLook = () => window.dispatchEvent(new CustomEvent('studio:open-settings'));

export function FrameStep({ project, scene, node, plan, frames, selections, flag, approved, onMake, onKeep, onPlan, onOpenCamera, onTake }: {
  project: FilmProject; scene: VersionNode; node: VersionNode; plan: ShotPlan;
  frames: ReturnType<typeof useShotFrames>; selections: Map<string, Selection>;
  flag?: ShotFlag; approved: boolean;
  onMake: (which: 'start' | 'end', count: number) => Promise<void>;
  onKeep: () => void; onPlan: () => void; onOpenCamera: () => void; onTake: () => void;
}) {
  const links = useCastLinks();
  const [selection, setSelection] = useState<Selection>(() => selections.get(node.id) ?? { which: 'start' });
  const which = frames.endWanted ? selection.which : 'start';
  const [many, setMany] = useState(1);
  const [pick, setPick] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [starting, setStarting] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  /** A picture that could not be imported, for another try. */
  const [unsaved, setUnsaved] = useState<{ which: 'start' | 'end'; file: File }>();
  const file = unsaved?.which === which ? unsaved.file : undefined;

  const { endWanted, status } = frames;
  const isEnd = which === 'end';
  const versions = isEnd ? frames.endTakes : frames.startTakes;
  const working = isEnd ? frames.endWorkingTake : frames.startWorkingTake;
  const frame = selectedFrame(selection, versions, working);
  const at = versions.findIndex(({ id }) => id === frame?.id);
  const what = isEnd ? 'End' : 'Frame';
  const name = `${what} ${at + 1}`;
  const media = (url?: string) => resolveMediaPreviewSrc(project.id, url);
  const src = media(frame?.mediaUrl);
  const snapshot = node.sourceRehearsal;
  const view = status?.next ?? status?.composition;
  const cameraSrc = media(view?.[which] ?? (isEnd ? undefined : snapshot?.frames?.startUrl));
  const noEndView = isEnd && Boolean(status) && !(status?.next ?? status?.composition)?.end;

  const words = frames.settings(which);
  const change = (patch: Parameters<typeof frames.updateRefinement>[1]) => frames.updateRefinement(which, patch);
  const picked = words.references ?? [];
  const action = isEnd ? frames.endKeyframeAction : frames.startKeyframeAction;
  const provider = parseImageModelId(action.model?.id)?.providerId;
  const { inputs, failed } = useFrameInputs(project, node.id, which, provider, words, true);
  const { inputs: unpicked } = useFrameInputs(project, node.id, which, provider, { ...words, references: [] }, pick && picked.length > 0);

  const camera = approvedCameraOf(project, project.nodes[node.parentId ?? ''], plan.id);
  const place = (camera?.approvedRehearsal ?? snapshot)?.context?.builtPlace;
  const set = !camera ? undefined : !place ? 'none' as const
    : project.builtPlaces?.[place.placeId]?.versions.find(({ id }) => id === place.versionId)?.kind === 'plan' ? 'rough' as const : 'detailed' as const;
  const notes = frameNotes({ set, inputs });

  const making = frames.jobs.length > 0;
  const busy = making || starting || drawing || Boolean(frames.importing.start || frames.importing.end);
  const waiting = frames.jobs.filter(job => job.which === which && job.changeOf === frame?.id);
  const choose = (end: Selection['which'], id?: string) => {
    setComparing(false);
    setAgainst('');
    setPick(false);
    const current = end === 'start' ? frames.startWorkingTake : frames.endWorkingTake;
    const list = end === 'start' ? frames.startTakes : frames.endTakes;
    const next = { which: end, newAt: id ? undefined : list.length, pinned: making ? id : undefined };
    selections.set(node.id, next);
    setSelection(next);
    if (id && current?.id !== id) void frames.handleSelectTake(end, id);
  };
  // A frame that arrives becomes the working one. Whoever chose another meanwhile approves what they see.
  useEffect(() => {
    if (frame && frame.id === selection.pinned && working && working.id !== frame.id && !frames.selecting) void frames.handleSelectTake(which, frame.id);
  }, [working?.id, frame?.id, selection.pinned, frames.selecting]);
  const toggle = () => {
    const to = endWanted ? 'start' : 'end';
    choose(to, (endWanted ? frames.startWorkingTake : frames.endWorkingTake)?.id);
    void frames.handleToggleEndIntent();
  };
  const draft = changes.useValue(frame?.id ?? '') ?? emptyNotes;
  const write = (patch: Partial<Notes>) => { if (frame) changes.write(frame.id, { ...draft, ...patch }); };
  const update = (index: number, patch: Partial<Notes['notes'][number]>) =>
    write({ notes: draft.notes.map((pin, i) => i === index ? { ...pin, ...patch } : pin) });
  const focus = (index: number) => fields.current[index]?.focus();
  const pins = draft.notes.filter(pin => pin.text.trim());
  const add = (x: number, y: number) => {
    if (pins.length >= 8) return;
    flushSync(() => write({ notes: [...pins, { x, y, text: '' }] }));
    focus(pins.length);
  };
  const changeIt = async () => {
    if (!frame || !src) return;
    setDrawing(true);
    setComparing(false);
    try {
      const marked = pins.length ? await markedCopy(src, pins) : undefined;
      choose(which, frame.id);
      void frames.handleGenerate(which, 1, { frameId: frame.id, draft, marked });
    } catch {
      toast.error('Could not mark the picture. Your words are safe.');
    } finally { setDrawing(false); }
  };
  const make = async (count: number) => {
    setUnsaved(undefined);
    choose(which);
    setStarting(true);
    try { await onMake(which, count); } finally { setStarting(false); }
  };
  const importFile = async (image: File) => {
    setUnsaved(undefined);
    setComparing(false);
    if (!(await frames.handleImport(which, image))) setUnsaved({ which, file: image });
  };
  const other = isEnd ? frames.startWorkingTake : endWanted ? frames.endWorkingTake : undefined;
  const choices = [
    ...(cameraSrc ? [{ id: 'camera', name: camera?.number ? `Camera ${camera.number}` : 'Camera', src: cameraSrc }] : []),
    ...versions.flatMap(({ id, mediaUrl }, i) => i === at ? [] : [{ id, name: `${what} ${i + 1}`, src: media(mediaUrl) }]),
    ...(plan.frame ? [{ id: 'sketch', name: 'Sketch', src: media(plan.frame.mediaUrl) }] : []),
    ...(inputs?.before ? [{ id: 'before', name: 'The shot before', src: media(inputs.before) }] : []),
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
  // A change that failed belongs to its frame. New frames that failed are told wherever somebody looks by now.
  const failures = frames.failures.filter(job => job.which === which && (!job.changeOf || job.changeOf === frame?.id));
  const failure = failures[0];
  const error = failure?.message ?? frames.localErrors[which] ?? frames.keyframes?.errors?.[which];
  const retry = () => {
    if (file) return void importFile(file);
    if (failure?.changeOf) return void changeIt();
    void make(failures.length || 1);
  };
  const problem: NewsItem | undefined = !busy && error ? {
    id: 'failed', alert: true,
    title: file ? 'The frame was not imported' : failure && failure.total > 1
      ? `${failures.length} of ${failure.total} frames ${failures.length === 1 ? 'was' : 'were'} not made: ${error}`
      : `The frame was not ${failure?.changeOf ? 'changed' : 'made'}: ${error}`,
    actions: <Button size="sm" variant="secondary" onClick={retry}>Try again</Button>,
    children: <>{file && error} Your words are safe.</>,
  } : undefined;
  const news: NewsItem[] = [];
  if (problem && frame) news.push(problem);
  if (conflict) news.push({ id: 'look', title: 'The film look contradicts itself',
    actions: <Button size="sm" variant="secondary" onClick={openLook}>Open the look</Button>,
    children: conflict.conflicts.map(({ negative, shared }) => <p key={negative}>It asks for {shared.join(', ') || negative}, and also leaves out {negative}.</p>) });
  if (noEndView && !frame) news.push({ id: 'end', title: 'The camera has no end view yet',
    actions: <Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>,
    children: 'The end frame is drawn over it. You can also import one.' });
  if (flag?.kind === 'rehearsal_outdated') news.push({ id: 'camera', title: flag.message,
    actions: <Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>,
    children: 'Look at the camera again, then approve it.' });
  if (older && frame) news.push({ id: 'old', title: `${name} still shows the old ${older.kind === 'frame_camera' ? 'camera' : 'plan'}`,
    actions: <>
      <Button size="sm" disabled={busy || !action.ready || noEndView} onClick={() => void make(1)}>Make it again</Button>
      <Button size="sm" variant="secondary" disabled={busy || frames.keeping} onClick={onKeep}>{endWanted && !oneOlder ? 'Keep both frames' : `Keep ${name.toLowerCase()}`}</Button>
    </>, children: older.kind === 'frame_camera' ? 'Another camera was approved after it.' : 'The plan, the people or the film look changed after it.' });
  if (otherOlder && oneOlder) news.push({ id: 'other', title: `${oneOlder === 'end' ? 'How it ends' : 'How it starts'} still shows the old ${otherOlder.kind === 'frame_camera' ? 'camera' : 'plan'}`,
    actions: <Button size="sm" variant="secondary" onClick={() => choose(oneOlder, oneOlder === 'end' ? end?.id : start?.id)}>Look at it</Button>,
    children: 'This frame is up to date.' });
  const model = parseImageModelId((frame ? frames.changeAction : action).model?.id);
  const madeBy = frame && action.options.find(option => option.id === (frame.workflowId
    ? `workflow:${frame.workflowId}` : `provider:${frame.providerId}/${frame.modelId}`));
  const times = Object.values(project.nodes).flatMap(n => n.keyframes?.takes ?? [])
    .flatMap(t => t.providerId === model?.providerId && (model?.workflowId || t.modelId === model?.modelId) && t.workflowId === model?.workflowId && t.madeInSec !== undefined ? [t.madeInSec] : [])
    .sort((a, b) => a - b);
  const seconds = times.length ? (times[Math.floor(times.length / 2)] + times[Math.floor((times.length-1)/2)]) / 2 : undefined;
  const parent = versions.find(t => t.id === frame?.changedFrom?.frameId);
  const description = frame && frameWords(frame, versions);
  const placeId = shotPlaceId(project, scene, plan);
  const first = !versions.length;
  const inactive = busy || frames.selecting || frames.approving;
  const job = waiting[0];
  const startNumber = frames.startTakes.findIndex(t => t.id === start?.id) + 1;
  return <RoomLayout
    picture={<>
      {job ? <>{(src ?? cameraSrc) && <img src={src ?? cameraSrc} alt="" className="size-full object-contain" />}<MakingPicture title={`${frame ? 'Changing ' + name.toLowerCase() : waiting.length > 1 ? 'Making ' + waiting.length + ' frames' : isEnd ? 'Making the end frame' : 'Making a frame'} with ${shortModel(job.model ?? action.model?.label)}`}
        since={job.startedAt} note="You can leave. It waits here when it is done." onCancel={() => waiting.forEach(j => void frames.cancel(j))} /></>
        : !frame && problem ? <div className="grid h-full place-items-center overflow-auto p-4"><News items={[problem]} /></div>
        : comparing && src && beside ? <CompareLine leftName={beside.name} rightName={name}
          left={<img src={beside.src} alt={beside.name} className="size-full object-contain" />}
          right={<img src={src} alt={name} className="size-full object-contain" />} />
        : src ? <FramePins key={src} src={src} name={name} pins={draft.notes} add={add} update={update} focus={focus} />
        : !cameraSrc && !snapshot ? <PlanDiagram project={project} scene={scene} plan={plan} ratio={plan.aspectRatio ?? project.aspectRatio} />
        : isEnd && start && !cameraSrc ? <img src={media(start.mediaUrl)} alt="How it starts" className="size-full object-contain opacity-40" />
        : <ApprovedCamera project={project} node={node} still={cameraSrc} label="What the camera sees" />}
      {pick && <PickPictures project={project} picked={picked} without={unpicked?.pictures} now={inputs?.pictures} onChange={references => change({ references })} onDone={() => setPick(false)} />}
    </>}
    playBar={<div className="flex min-h-9 items-center gap-2 text-sm phone:flex-wrap">
      <p className="mr-auto min-w-0 flex-1 truncate text-text-secondary phone:basis-full" title={description}>
        <strong className="mr-2 text-text-primary">{frame ? name : 'New frame'}</strong>{description}
      </p>
      {frame && (comparing && beside ? <>
        Compare with <select aria-label="Compare with" className="min-w-0 rounded bg-card p-2 phone:h-11" value={beside.id} onChange={e => setAgainst(e.target.value)}>
          {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </select>
        <Button data-room-cancel size="sm" variant="quiet" onClick={() => setComparing(false)}>Done</Button>
      </> : <>
        {frame.traceId && <OutputRating projectId={project.id} output={{ kind: 'frame', id: frame.id, traceId: frame.traceId }} />}
        {beside && <Button size="sm" variant="quiet" disabled={Boolean(job)} onClick={() => setComparing(true)}><Columns2 />Compare</Button>}
        <a download href={src} className={buttonVariants({ size: 'sm', variant: 'quiet' })}><Download />Download</a>
      </>)}
    </div>}
    lists={<FrameLists frames={frames} selected={frame?.id} which={which} choose={choose} toggle={toggle} media={media} oldCamera={outdated?.kind === 'frame_camera'} />}
    fields={frame ? <div key={frame.id} className="space-y-4">
      <h2 className="text-heading font-semibold">Change {name.toLowerCase()}</h2>
      <p className="text-text-secondary">Click the picture where something is wrong. What you do not mention stays.</p>
      {draft.notes.length > 0 && <ol className="space-y-2">{draft.notes.map((pin, i) => <li key={i} className="flex items-start gap-2">
        <span className="mt-2 grid size-6 shrink-0 place-items-center rounded-full bg-text-primary text-xs text-app">{i+1}</span>
        <textarea rows={1} ref={el => { fields.current[i] = el; }} aria-label={`Note ${i+1}`} className="min-w-0 flex-1 resize-none rounded-md border border-control bg-surface p-2 [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus phone:min-h-11"
          maxLength={300} value={pin.text} placeholder="What should change here?" onChange={e => update(i, { text: e.target.value })} />
        <IconButton label={`Remove note ${i+1}`} variant="quiet" className="phone:w-11" onClick={() => write({ notes: draft.notes.filter((_, at) => i !== at) })}><X /></IconButton>
      </li>)}</ol>}
      <Button size="sm" variant="quiet" className="-ml-2" disabled={pins.length >= 8 || comparing || Boolean(job)} onClick={() => add(.5, .5)}>Add a note</Button>
      <label className="block">For the whole picture
        <textarea rows={2} className={field} maxLength={1000} placeholder="She looks more tired" value={draft.direction ?? ''} onChange={e => write({ direction: e.target.value })} />
      </label>
      <ModelAction action={frames.changeAction} label="Change it" seconds={seconds} disabled={inactive || (!pins.length && !draft.direction?.trim())} onClick={() => void changeIt()} />
      <section className="space-y-3 border-t border-subtle pt-4">
        <h3 className="font-semibold">How it was made</h3>
        {frame.source === 'imported' ? <p>Imported</p> : <>
          {parent ? <figure className="w-24 text-xs"><img className="h-14 w-full rounded object-cover" src={media(parent.mediaUrl)} alt="" />
            <figcaption>{what} {versions.indexOf(parent)+1}</figcaption></figure>
            : frame.madeFrom && <MadeFrom projectId={project.id} pictures={frame.madeFrom} bare />}
          <p className="text-xs text-text-secondary">{madeBy ? shortModel(madeBy.label) : frame.modelId ?? frame.workflowId ?? frame.providerId}{frame.madeInSec !== undefined && `, ${Math.round(frame.madeInSec)} s`}</p>
          <WordsSent rows={[{ name: 'Words', text: frame.prompt ?? '' }, { name: 'Leave out', text: frame.negativePrompt ?? '' }]} copy={`${frame.prompt}\n\nLeave out: ${frame.negativePrompt ?? ''}`} />
          {frame.traceId && <div className="flex flex-wrap gap-3 text-xs text-text-secondary phone:[&_a]:py-4">
            <a download href={debugBundleHref(project.id, { kind: 'frame', id: frame.id })}>Report for support</a>
            <a href={traceHref(frame.traceId, project.id)} target="_blank" rel="noreferrer">Technical details</a>
          </div>}
        </>}
      </section>
    </div> : <div key={which} className="space-y-4">
      <h2 className="text-heading font-semibold">{first ? isEnd ? 'How it ends' : 'The first frame' : 'New frame'}</h2>
      {!first && <p className="text-text-secondary">The same camera, people and place. The frames you have stay.</p>}
      <label className="block">{isEnd ? 'How is the end different?' : first ? 'What should it look like?' : 'What should be different?'}
        <textarea rows={2} maxLength={1000} placeholder={first && !isEnd ? 'Light, colour, mood' : 'Optional'} value={words.direction ?? ''} onChange={e => change({ direction: e.target.value })} className={field} />
      </label>
      <label className="block">Leave out
        <textarea rows={1} maxLength={500} placeholder="Optional" value={words.negative ?? ''} onChange={e => change({ negative: e.target.value })} className={field} />
      </label>
      <MadeFrom projectId={project.id} pictures={inputs?.pictures} failed={failed} notes={notes} picked={picked.length}
        onDetail={placeId && links?.editPlace ? () => links.editPlace?.(placeId) : undefined}
        onPick={picked.length || pickable(project).length ? () => setPick(true) : undefined} />
      {inputs?.before && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={Boolean(words.shotBefore)} onChange={e => change({ shotBefore: e.target.checked })} />The shot before</label>}
      <div role="radiogroup" aria-label="How many" className="flex items-center gap-1"><span className="mr-auto">How many</span>
        {[1,2,4].map(n => <label key={n} className="relative grid h-9 w-11 cursor-pointer place-items-center rounded-md bg-card has-[:checked]:bg-text-primary has-[:checked]:text-app has-[:focus-visible]:ring-2 phone:h-11">
          <input type="radio" name="frame-count" className="absolute inset-0 size-full cursor-pointer opacity-0" checked={many === n} onChange={() => setMany(n)} />{n}
        </label>)}
      </div>
      {inputs && <WordsSent rows={sentRows(inputs)} copy={`${inputs.prompt}\n\nLeave out: ${inputs.negative}`}
        open={from => from === 'Plan' ? onPlan() : from === 'Camera' ? onOpenCamera() : openLook()} />}
      <Button variant="quiet" size="sm" className="-ml-2" disabled={busy} onClick={() => upload.current?.click()}>Import a picture</Button>
      <input hidden ref={upload} type="file" aria-label="Import a frame" accept="image/png,image/jpeg,image/webp" onChange={e => {
        const image = e.target.files?.[0];
        if (image) void importFile(image);
        e.target.value = '';
      }} />
    </div>}
    status={<News items={news} />}
    action={!frame ? !making && !noEndView && <ModelAction primary action={action} count={many} seconds={seconds}
      label={many > 1 ? `Make ${many} frames` : isEnd ? 'Make the end frame' : 'Make the frame'} disabled={inactive || frames.togglingEndIntent} onClick={() => void make(many)} />
      : approved ? <Button onClick={onTake}>Go to the take</Button>
      : !start ? <Button disabled={inactive} onClick={() => choose('start')}>Go to how it starts</Button>
      : endWanted && !end ? <Button disabled={inactive} onClick={() => choose('end')}>Go to how it ends</Button>
      : conflict ? <Button disabled={inactive} onClick={() => { frames.setStyleConflict(null); void frames.handleApproval(true, conflict); }}>Approve anyway</Button>
      : <Button disabled={inactive} onClick={() => void frames.handleApproval(true)}>{endWanted ? 'Approve both, go to the take' : `Approve frame ${startNumber}, go to the take`}</Button>}
  />;
}
