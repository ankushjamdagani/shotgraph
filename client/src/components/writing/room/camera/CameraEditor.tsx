import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, MoreHorizontal, Square } from 'lucide-react';
import { PerspectiveCamera, Vector3 } from 'three';
import { cameraMoveWords } from '../../../../../../server/src/domain/previs/cameraWords';
import { createRehearsalTrajectory } from '../../../../../../server/src/domain/previs/trajectory';
import { pathStands } from '../../../../../../server/src/domain/previs/camera';
import { invalidActionMarks, sortActionMarks } from '../../../../../../server/src/domain/generationTiming';
import { camerasHere, notInSet, shotCameraOf, shotLocation } from '../../../../../../server/src/domain/shotCameras';
import { isPerformer, previsAt } from '../../../../../../server/src/domain/shotSet';
import { shotPlaceId } from '../../../../../../server/src/domain/assets';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import type { PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';
import { forgetTake, interruptedTake, VirtualCamera, type CameraRecorder, type PathTool } from '../../../canvas/hud/VirtualCamera';
import { simplifyCameraPath } from '../../../canvas/hud/simplifyCameraPath';
import { SetViewer } from '../../../canvas/hud/previs/SetViewer';
import { checkShotCamera } from '../../../../../../server/src/services/shotCamera/check';
import { cameraFitWords } from '../../../../../../server/src/services/shotCamera/fitWords';
import { useSetCameras } from '../../../../services/setCameras';
import { CHANGED_ELSEWHERE, useCameraDraft } from '../../../canvas/hud/previs/useCameraDraft';
import { AiActionButton } from '../../../ai/AiActionButton';
import { textModelEngine, useAiAction, type AiActionState } from '../../../ai/useAiAction';
import { setHasPlan } from '../../../../../../server/src/domain/builtPlace';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button, IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { Popover, PopoverAnchor } from '../../../ui/popover';
import { usePhone } from '../../../ui/usePhone';
import { roughForPhone } from '../../../../../../server/src/domain/builtPlace';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { CompareView } from '../layout/CompareView';
import { PlayBar } from '../layout/PlayBar';
import { VersionBar } from '../layout/VersionBar';
import { RoomLayout } from '../RoomLayout';
import { CameraMap, type CameraPose } from './CameraMap';
import { Chips, Dial } from './Dial';
import { planChangeWords } from '../../../canvas/hud/previs/CameraBar';
import { Note } from '../layout/Note';
import { SecondsInput } from '../layout/SecondsInput';
import { Warnings } from '../layout/Warnings';
import { OtherCamera } from './OtherCamera';
import { OtherStill } from './OtherStill';
import { PhoneAsks, PhoneRecorder, useRecordWith, type RecordWith } from './PhoneRecorder';
import { goAround, HAS_AMOUNT, HEIGHTS, LENSES, MOVES, seenFromForSide, sideOf, sideStops, sideSubjects, SIZES, toSide } from './dials';
import { FineControl } from './FineControl';
import { cameraProblemWords, moveOut, outOfPicture } from './inSet';
import { LightPanel, type LightDraft, lightName, lightNamed, LIGHTS, sunName, useCameraLight } from './LightPanel';
import { PeoplePanel } from './PeoplePanel';
import { addStep, MAX_STEPS, movePerson, stepNear, stepsOf, stepWords, withSteps } from './steps';
import { useSetPlan } from './useSetPlan';
import { setHas } from '../../../../../../server/src/services/shotCamera/ownership';
import { ExtendSetDialog } from '../../../places/ExtendSetDialog';

export const CAMERA_DIALS = [
  ['close', 'How close'], ['side', 'Which side'], ['high', 'How high'], ['move', 'Movement'], ['people', 'People'], ['light', 'Light'], ['compare', 'Compare'],
] as const;
export type CameraDial = (typeof CAMERA_DIALS)[number][0];

const HINTS: Partial<Record<CameraDial, string>> = {
  close: 'Slide to go closer. Drag the picture to look around, or drag the camera here.',
  side: 'Slide to go around. Drag the camera here to put it anywhere.',
  high: 'Slide to go up or down.',
  people: 'Drag people here. They move at the step that is picked under the picture.',
};

/** A phone has the map in place of the picture, not beside it. */
const PHONE_HINTS: typeof HINTS = {
  close: 'Slide to go closer, or drag the picture to look around.',
  side: 'Slide to go around. From above, you can drag the camera anywhere.',
  high: 'Slide to go up or down.',
  people: 'Press From above to drag people. They move at the step that is picked under the picture.',
};

const NO_TOOL: PathTool = { mode: 'draw', track: '' };
/** The record button, and the one that stops it. */
const ROUND = 'grid size-14 shrink-0 place-items-center rounded-full border-[3px] border-white bg-danger-solid bg-clip-content p-1 text-white transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 motion-reduce:transition-none phone:size-16 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

function poseAt(trajectory: ReturnType<typeof createRehearsalTrajectory>, sec: number): CameraPose {
  const eye = new PerspectiveCamera();
  const distance = trajectory.evaluate(sec, eye);
  return { position: eye.position.toArray(), target: eye.getWorldDirection(new Vector3()).multiplyScalar(distance).add(eye.position).toArray(), fov: eye.fov };
}

export interface CameraEditorProps {
  project: FilmProject; node: VersionNode; scene: VersionNode; plans: ShotPlan[]; planId: string;
  dial: CameraDial; onDial: (dial: CameraDial) => void;
  /** A light nobody saved yet, and the camera it would belong to. */
  light: LightDraft | null; onLight: (light: LightDraft | null) => void; cameraKey: string;
  /** Another camera is on its way for this shot. */
  making?: string;
  setChanged: boolean;
  /** What makes a 3D set, and whether the one of this place is being made. */
  sets: AiActionState; makingSet: boolean;
  onUpdateProject: (project: FilmProject) => void;
  /** Undoes the last saved change of the film. */
  onUndo?: () => void;
  onGoToFrame: () => void; onNoCamera?: () => void; onChangeShot: () => void;
}

export function CameraEditor({ project, node, scene, plans, planId, dial, onDial, light: lightDraft, cameraKey, onLight, making, setChanged, sets, makingSet, onUpdateProject, onUndo, onGoToFrame, onNoCamera, onChangeShot }: CameraEditorProps) {
  // What the picture is lit with. Somebody who only went back to everybody's light sees that one.
  const litWith = lightDraft && lightDraft.rig === null && lightDraft.scope === 'all' ? previsAt(node, lightDraft.locationId).lightRig : lightDraft ? lightDraft.rig : null;
  const camera = useCameraDraft({ project, node, scene, plans, planId, entry: { sec: 0, play: false }, sharedDraft: [litWith, () => {}], onUpdateProject });
  const {
    panel, inUse, record, recording, setRecording, plannedDuration, setPlannedDuration, playheadSec, setPlayheadSec, seekRequest, seekTo, path, setPath, history, setHistory,
    changePath, shotType, setShotType, setSeenFrom, moveType, setMoveType, lens, setLens, cameraOffset, setCameraOffset, targetOffset, aperture, shotsHere, placeLight, renderConfig, playing, setPlaying,
    stage, savingBlocking, blockingError, stageLayout, blockingDirty, framing, editFraming, posting, failure, post, savingPlan, saveError, dirty, savePlan, approving, warnings,
    specFailure, specBlocked, captureError, approve, viewAspect, aspectRatio, optics, approvedRehearsal, moveClipState, startMoveClip, status, isCurrent, planChanged, cameraAction,
    referenceSrc, stagedPlaceRef, viewportPlace, hasPlaceLights, setViewerOpen, shotDirty, effective, detailLevel, actionMarks, setActionMarks,
  } = camera;
  const panelLocationId = shotPlaceId(project, scene, panel);
  const light = useCameraLight({ project, node, planId, locationId: panel.locationId, camera: inUse, cameraKey, draft: lightDraft, setDraft: onLight, onUpdateProject });
  const recorder = useRef<CameraRecorder>(null);
  const phone = usePhone();
  const framingModel = useAiAction(project, 'camera.framing', onUpdateProject, { requireReference: true });
  const framingPlace = project.assets?.[panelLocationId ?? ''];
  const framingSketch = panel.frame?.mediaUrl ? resolveMediaPreviewSrc(project.id, panel.frame.mediaUrl) : undefined;
  const framingBlocked = !framingSketch ? 'No sketch for this shot.' : making ? 'A camera is being made for this shot.' : !panel.action.trim() ? 'Say what we see first.' : !framingPlace ? 'Choose where the shot is first.' : !framingPlace.builtPlaceId || !setHasPlan(project.builtPlaces?.[framingPlace.builtPlaceId]) ? `${framingPlace.name} has no 3D set yet.` : undefined;
  const applySketchFraming = async () => {
    const engine = textModelEngine(framingModel.model?.id);
    if (!panel.frame || !engine || !framingModel.ready) return;
    await cameraAction('', { fromPlan: true, framing: { sketchId: panel.frame.id, engine, ...(framingModel.model?.modelName ? { model: framingModel.model.modelName } : {}) } });
  };
  /** On a phone: the map takes the place of the picture, which goes into its corner. */
  const [fromAbove, setFromAbove] = useState(false);
  const recordWith = useRecordWith();
  const [asking, setAsking] = useState(false);
  const onPhone = phone && recording;
  const setPlan = useSetPlan(project.id, stagedPlaceRef);
  const lighter = phone && stagedPlaceRef ? roughForPhone(project.builtPlaces?.[stagedPlaceRef.placeId], stagedPlaceRef.versionId) : undefined;
  const lighterPlan = useSetPlan(project.id, useMemo(() => (lighter && stagedPlaceRef ? { placeId: stagedPlaceRef.placeId, versionId: lighter } : undefined), [lighter, stagedPlaceRef]));
  // Things may have been added to the detailed one since. A rough version without them would mislead.
  const rough = lighter && !(setPlan && lighterPlan && JSON.stringify(setPlan.objects) !== JSON.stringify(lighterPlan.objects)) ? lighter : undefined;
  const shownPlace = useMemo(() => (viewportPlace && rough ? { ...viewportPlace, versionId: rough } : viewportPlace), [viewportPlace, rough]);
  const takeId = JSON.stringify([project.id, node.id, cameraKey]);
  const [kept, setKept] = useState(() => interruptedTake(takeId));
  const [selected, setSelected] = useState(() => Math.max(0, stageLayout?.objects.findIndex(isPerformer) ?? 0));
  const [warned, setWarned] = useState(false);
  const [fine, setFine] = useState(false);
  const [extending, setExtending] = useState(false);
  const [full, setFull] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [names, setNames] = useState(false);
  const [thirds, setThirds] = useState(false);
  /** Seen from above, to draw a path on the floor or to move its points. */
  const [tool, setTool] = useState<PathTool>();
  useEffect(() => {
    if (!full) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); setFull(false); }
    };
    window.addEventListener('keydown', leave, true);
    return () => window.removeEventListener('keydown', leave, true);
  }, [full]);

  // What is changed during a save is saved after it, so only the buttons wait for one: a dial would lose the keyboard.
  const busy = recording || posting || approving;
  const pending = busy || savingPlan || savingBlocking;
  const here = camerasHere(node.previsShots?.[planId], shotLocation(project, node, planId));
  const index = here.findIndex(({ id }) => id === inUse?.id);
  const approvedHere = here.find(({ id, approvedRehearsal: kept }) => id === node.previsShots?.[planId]?.approved && kept);
  const progress = plannedDuration > 0 ? Math.min(1, playheadSec / plannedDuration) : 0;
  const trajectory = useMemo(() => createRehearsalTrajectory(moveType as PrevisViewport3DProps['moveType'], Math.max(0.1, plannedDuration || 0.1), lens, cameraOffset, targetOffset,
    shotType, stageLayout, viewAspect, optics, path), [moveType, plannedDuration, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, path]);
  const inSet = useMemo(() => {
    if (!setPlan || !stageLayout) return undefined;
    const held = { layout: stageLayout, set: setPlan, plan: effective, aspect: viewAspect, durationSec: Math.max(0.1, plannedDuration || 0.1) };
    const found = checkShotCamera({ ...held, trajectory });
    return { held, problems: found.filter(({ severity }) => severity === 'block'), warnings: found.filter(({ severity }) => severity === 'warn') };
  }, [setPlan, stageLayout, effective, viewAspect, plannedDuration, trajectory]);
  const setCameras = useSetCameras(project, setChanged && inUse?.id === approvedHere?.id ? stagedPlaceRef?.placeId : undefined);
  const setFit = setCameras.list?.cameras.find((entry) => entry.previsId === node.id && entry.planId === planId && entry.cameraId === inUse?.id)?.fit;
  /** The drawn shapes of a detailed set are in its way. The boxes of the plan, which are checked here, do not tell. */
  const drawnInWay = setFit?.fit === 'blocked' && setFit.problems.some(({ severity }) => severity === 'block');
  const blockedBySet = Boolean(inSet?.problems.length);
  const wayOut = useMemo(() => inSet && inSet.problems.length > 0 ? moveOut(inSet.held, trajectory, (clear) => createRehearsalTrajectory(moveType as PrevisViewport3DProps['moveType'], inSet.held.durationSec, lens,
    cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, clear), path?.easing) : undefined, [inSet, trajectory, moveType, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, path?.easing]);
  // Said here and not on the server: a person may be meant to walk into the picture or out of it.
  const outside = useMemo(() => stageLayout && outOfPicture(stageLayout, trajectory, viewAspect, Math.max(0.1, plannedDuration || 0.1)), [stageLayout, trajectory, viewAspect, plannedDuration]);
  const { pose, ends } = useMemo(() => {
    const at = (sec: number) => poseAt(trajectory, sec);
    const start = at(0), end = at(Math.max(0.1, plannedDuration || 0.1));
    const goes = [start.position, start.target].some((from, i) => Math.hypot(...from.map((value, axis) => value - [end.position, end.target][i][axis])) > 0.05) || Math.abs(start.fov - end.fov) > 0.5;
    return { pose: at(playheadSec), ends: goes ? { start, end } : undefined };
  }, [trajectory, playheadSec, plannedDuration]);
  const poseWith = (position: [number, number, number], target: [number, number, number]) => poseAt(createRehearsalTrajectory(
    moveType as PrevisViewport3DProps['moveType'], Math.max(0.1, plannedDuration || 0.1), lens, position, target, shotType, stageLayout, viewAspect, optics), playheadSec);
  const moveCamera = (dx: number, dz: number) => {
    if (path) return changePath({ ...path, keys: path.keys.map((key) => ({ ...key, position: [key.position[0] + dx, key.position[1], key.position[2] + dz] })) });
    const within = (value: number) => Math.max(-10, Math.min(10, Math.round(value * 100) / 100));
    setCameraOffset([within(cameraOffset[0] + dx), cameraOffset[1], within(cameraOffset[2] + dz)]);
  };
  const moveObject = (at: number, dx: number, dz: number) => {
    if (!stageLayout) return;
    const by = (position: PrevisObject['position']): PrevisObject['position'] => [position[0] + dx, position[1], position[2] + dz];
    stage.change({ ...stageLayout, objects: stageLayout.objects.map((object, i) => {
      if (i !== at) return object;
      if (object.motion) return movePerson(object, stepNear(object.motion, progress), dx, dz);
      return object.endPosition && progress > 0.5 ? { ...object, endPosition: by(object.endPosition) } : { ...object, position: by(object.position) };
    }) });
  };

  // What this camera is held against: the sketch it was planned with, the shot's other cameras, or the shot before.
  const others = here.filter(({ id }) => id !== inUse?.id);
  const before = plans[plans.findIndex(({ id }) => id === planId) - 1];
  const cameraBefore = before && shotCameraOf(project, node, before.id);
  const choices = [
    ...(referenceSrc ? [['sketch', 'Sketch'] as const] : []),
    ...others.map(({ id, number }) => [id, `Camera ${number}`] as const),
    ...(before && cameraBefore && !cameraBefore.making ? [['before', `Shot ${plans.indexOf(before) + 1}`] as const] : []),
  ];
  const [against, setAgainst] = useState('');
  const other = choices.find(([id]) => id === against)?.[0] ?? choices[0]?.[0];
  const [otherPlan, otherCamera] = other === 'before' ? [before, cameraBefore] : [panel, others.find(({ id }) => id === other)];
  const shown = dial === 'compare' && (!other || fine) ? 'close' : dial;

  const seenFromAbove = phone && fromAbove && !recording && !full && !fine && shown !== 'compare';
  const hint = seenFromAbove ? 'Drag the camera or a person. The small picture follows. Tap it to go back.' : (phone ? PHONE_HINTS : HINTS)[shown];

  const { around } = sideSubjects(stageLayout, framing);
  const things = (stageLayout?.objects ?? []).map(({ name }) => [name, name] as const);
  // The camera a set was tested with stands on a path of one spot. The dials work on it: turning one frames the shot anew.
  const ownMove = path && !pathStands(path) ? path : undefined;
  const dialOff = busy || Boolean(ownMove);
  const anew = <T,>(set: (value: T) => void) => (value: T) => { if (path) changePath(); set(value); };
  const chosen = Math.min(selected, Math.max(0, (stageLayout?.objects.length ?? 1) - 1));
  const person = stageLayout?.objects[chosen], steps = person?.kind === 'actor' ? stepsOf(person) : undefined;
  const step = steps ? stepNear(steps, progress) : 0;
  const goToStep = (at: number) => { setPlaying(false); seekTo(at * plannedDuration); };
  const nextStep = () => {
    if (!person || !steps) return;
    stage.change({ ...stageLayout!, objects: stageLayout!.objects.map((object) => object === person ? withSteps(person, addStep(steps)) : object) });
    goToStep(1);
  };
  const dialShown = !recording && !full && !fine && (
    shown === 'light' ? <Dial label="Light" value={lightName(light.rig)} stops={LIGHTS} disabled={busy} onChange={(name) => LIGHTS.some(([id]) => id === name) && light.set(lightNamed(name))} />
      : shown === 'people' ? person && steps && <Dial label={`What ${person.name} does`} value={String(step)} stops={stepWords(person, stageLayout!.objects).map((words, i) => [String(i), words] as const)} disabled={busy}
        add={steps.length < MAX_STEPS ? { label: 'Add a step', onAdd: nextStep } : undefined} onChange={(id) => goToStep(steps[Number(id)].at)} />
      : ownMove ? null
      : shown === 'close' ? <Dial label="How close" value={shotType} stops={SIZES} disabled={dialOff} onChange={anew((value) => setShotType(value as typeof shotType))} />
      : shown === 'side' && framing ? <Dial label="Which side" value={sideOf(framing)} stops={sideStops(stageLayout, framing)} disabled={dialOff} onChange={anew((value) => {
        editFraming(toSide(stageLayout, framing, value));
        setSeenFrom(seenFromForSide(value, panel.seenFrom));
      })} />
      : shown === 'high' && framing ? <Dial label="How high" value={framing.angle} stops={HEIGHTS} disabled={dialOff} onChange={anew((value) => editFraming({ angle: value as typeof framing.angle }))} />
      : null);
  const ownPath = ownMove && <p className="text-text-secondary">This camera follows a path of its own.{' '}
    <button type="button" disabled={pending} className="text-text-primary underline underline-offset-4" onClick={() => changePath()}>Use a simple move</button></p>;
  const map = (side = false, whole = false) => (!phone || side || whole) && <CameraMap layout={stageLayout} set={setPlan} pose={pose} progress={progress} aspect={viewAspect} side={side} whole={whole} selected={shown === 'people' || whole ? chosen : undefined}
    ends={shown === 'move' ? ends : undefined} sun={shown === 'light' && light.rig?.sun ? { name: sunName(light.rig), azimuthDeg: light.rig.sun.azimuthDeg, onTurn: (azimuthDeg) => light.set({ ...light.rig!, sun: { ...light.rig!.sun!, azimuthDeg } }) } : undefined}
    disabled={busy || playing} onSelect={setSelected} onMoveCamera={moveCamera} onMoveObject={moveObject} />;

  const startRecording = () => { setFromAbove(false); setPlaying(false); recorder.current?.record(); };
  const pressRecord = () => (phone && recordWith.mustAsk() ? setAsking(true) : startRecording());
  const recordChoice = phone && <div className="space-y-2">
    <div role="group" aria-label="Record with" className="grid grid-cols-2 gap-1.5">
      {([['turn', 'Turn the phone'], ['fingers', 'Fingers only']] as const satisfies readonly (readonly [RecordWith, string])[]).map(([id, name]) => <button key={id} type="button" aria-pressed={recordWith.by === id} disabled={busy || (id === 'turn' && Boolean(recordWith.refused))} onClick={() => recordWith.choose(id)}
        className="h-11 rounded-md bg-card text-sm font-medium text-text-secondary disabled:opacity-50 aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus">{name}</button>)}
    </div>
    {recordWith.refused && <p role="status" className="text-xs text-text-secondary">{recordWith.refused} You can record with your fingers.</p>}
  </div>;

  /** Over the foot of the picture, where the other dials are. While it records, the way out of it. */
  const recordShown = !full && !onPhone && (recording ? <div className="flex flex-col items-center gap-2 text-sm text-white">
    <button type="button" data-room-cancel aria-label="Stop and keep it" onClick={() => recorder.current?.stop()} className={ROUND}><Square aria-hidden className="size-5 fill-current" /></button>
    <span className="font-semibold">Stop and keep it</span>
    <button type="button" onClick={() => recorder.current?.discard()} className="rounded px-2 text-xs text-white/80 underline underline-offset-4 hover:text-white">Stop and throw away</button>
  </div> : shown === 'move' && !fine && <Popover open={asking} onOpenChange={setAsking}>
    <PopoverAnchor asChild><div className="flex flex-col items-center gap-2 text-sm text-white">
      <button type="button" aria-label={ownMove ? 'Record again' : 'Record a move'} disabled={pending || failed} onClick={pressRecord} className={ROUND} />
      <span className="px-3 text-center font-semibold phone:font-normal">{ownMove ? 'Record again' : 'Press, then move the camera while the shot plays'}</span>
    </div></PopoverAnchor>
    <PhoneAsks onTurn={() => void recordWith.ask().then((yes) => { setAsking(false); if (yes) startRecording(); })} onFingers={() => { recordWith.choose('fingers'); setAsking(false); startRecording(); }} />
  </Popover>);

  const lasts = (value: number) => { if (Number.isFinite(value)) { setPlannedDuration(Math.min(300, Math.max(0.1, Math.round(value * 100) / 100))); seekTo(0); } };
  const panels: Record<CameraDial, ReactNode> = {
    close: <>{map()}{!ownMove && <Chips label="Lens" value={lens} options={LENSES} disabled={dialOff} onChange={anew(setLens)} />}</>,
    side: <>{map()}{!ownMove && framing && things.length > 1 && <Chips label="Goes around" value={around} options={things} disabled={dialOff} onChange={anew((name) => editFraming(goAround(stageLayout, framing, name)))} />}</>,
    high: map(true),
    move: <>
      {map()}
      <div className="flex items-center justify-between gap-3"><label htmlFor="room-camera-seconds" className="font-semibold">Seconds</label>
        <SecondsInput id="room-camera-seconds" className="w-36" value={plannedDuration} disabled={busy || playing} onStep={(by) => lasts(plannedDuration + by)} onChange={lasts} /></div>
      {ownMove ? <>
        <div className="space-y-1 rounded-lg bg-card p-3"><h4 className="text-xs text-text-secondary">In words</h4><p>{cameraMoveWords(trajectory.keyframes)}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={pending || ownMove.keys.length < 3} onClick={() => changePath({ ...simplifyCameraPath(ownMove, 6), easing: 'smooth' })}>Make it smoother</Button>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => setFine(true)}>Change its points</Button>
        </div>
      </> : <Chips label="Or use a ready move" value={moveType} options={MOVES} disabled={dialOff} onChange={anew(setMoveType)} />}
      {!ownMove && framing && HAS_AMOUNT.has(moveType) && <Chips label="How far" value={framing.amount ?? 'some'} options={[['little', 'A little'], ['some', 'Some'], ['lot', 'A lot']]} disabled={dialOff}
        onChange={anew((value) => editFraming({ amount: value === 'some' ? undefined : value as 'little' | 'lot' }))} />}
    </>,
    people: <>{map()}<PeoplePanel stage={stage} selected={chosen} onSelect={setSelected} step={step} onStep={goToStep} duration={plannedDuration} inSet={Boolean(stagedPlaceRef)} shotsHere={shotsHere} disabled={busy} /></>,
    light: <>{map()}{!phone && light.rig?.sun && <p className="text-xs text-text-secondary">Drag the {sunName(light.rig).toLowerCase()} on the map to move the light.</p>}
      <LightPanel light={light} shotsHere={shotsHere} hasLamps={hasPlaceLights} disabled={busy} /></>,
    compare: map(),
  };

  const placeName = project.assets?.[panelLocationId ?? '']?.name ?? 'this place';
  // What was added to the set since is no longer missing.
  const missing = (record.missing ?? []).filter(({ name }) => !(setPlan && setHas(name, setPlan))), unplaced = record.unplaced ?? [];
  const putHere = (person: (typeof unplaced)[number]) => {
    const asset = Object.values(project.assets ?? {}).find(({ name }) => name === person.name);
    const [x, y, z] = person.suggest;
    stage.change({ ...(stageLayout ?? { objects: [] }), objects: [...(stageLayout?.objects ?? []), {
      id: crypto.randomUUID(), name: person.name, ...(asset ? { subjectId: asset.id } : {}), kind: 'actor', shape: 'box', color: '#94a3b8', position: [x, y + 0.9, z], size: [0.5, 1.8, 0.4],
    }] }, true);
  };
  const leaveOut = async (name: string) => {
    if (!inUse) return;
    try {
      const result = await rebasedWrite(project.id, (revision, rebases) => apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/cameras/${inUse.id}`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, leaveOut: name }), errorToast: false, rebases }));
      onUpdateProject(result.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not leave ${name} out.`);
    }
  };
  const withoutSet = Boolean(inUse && notInSet(project, node, planId, inUse));
  const makeSet = async () => {
    try {
      const engine = textModelEngine(sets.model?.id);
      if (!panelLocationId || !engine) throw new Error(sets.unavailableReason || 'Choose a model for making 3D sets first.');
      await apiJson(`/api/projects/${project.id}/built-places/plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, body: JSON.stringify({ assetIds: [panelLocationId], engine }),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The 3D set could not be made.');
    }
  };
  const problem = (message: string, again?: () => void) => <p role="alert" className="text-xs text-danger">{message}{again && <> <button type="button" className="underline" onClick={again}>Retry</button></>}</p>;
  const late = invalidActionMarks(actionMarks, plannedDuration);
  const notes = <Warnings open={warned} onOpenChange={setWarned}>
    {inUse && withoutSet && <Note alert title="Not in the 3D set" actions={<Button size="sm" disabled={pending || Boolean(making)}
      onClick={() => void cameraAction('', { fromPlan: true, like: inUse.id })}>Place it in the set</Button>}>
      {placeName} has a 3D set now that this camera is not in. A new camera with this framing is placed in it, for you to approve. This one stays.</Note>}
    {inUse && !inUse.stagedIn && !withoutSet && <Note title={!panelLocationId ? 'This shot has no place yet' : makingSet ? `The 3D set of ${placeName} is being made` : 'No set yet'}
      actions={!panelLocationId ? <Button size="sm" variant="secondary" onClick={onChangeShot}>Choose a place</Button>
        : !makingSet && <span data-stays><AiActionButton size="sm" action={sets} label="Make the 3D set" onClick={() => void makeSet()} /></span>}>
      You are on a plain floor. Once {panelLocationId ? placeName : 'its place'} has a 3D set, place this camera in it and approve it again.</Note>}
    {!blockedBySet && inSet?.warnings.map((problem) => <Note key={problem.code + problem.who} title={cameraProblemWords(problem).replace(/\.$/, '')} actions={problem.atSec !== undefined &&
      <Button size="sm" variant="secondary" onClick={() => seekTo(problem.atSec!)}>Go to {problem.atSec.toFixed(1)}s</Button>}>You can approve it like this.</Note>)}
    {outside && !inSet?.warnings.some(({ code }) => code === 'lead.out_of_frame') && !fine && !recording && <Note title={`${outside.who} is partly out of the picture`} actions={<>
      <Button size="sm" variant="secondary" onClick={() => seekTo(outside.atSec)}>Go to {outside.atSec.toFixed(1)}s</Button>
      {!ownMove && moveType === 'static' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => anew(setMoveType)('tracking')}>Follow {outside.who}</Button>}
    </>}>You can approve it like this.</Note>}
    {late.length > 0 && <Note alert title={`${late.map(({ label }) => label || 'A beat').join(', ')} ${late.length === 1 ? 'comes' : 'come'} after the end`} actions={
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => setActionMarks(sortActionMarks(actionMarks.map((mark) => late.includes(mark) ? { ...mark, atSec: plannedDuration } : mark)))}>Move to the end</Button>
    }>The shot is only {plannedDuration} seconds long.</Note>}
    {inUse && planChanged && <Note title="The plan changed" actions={<>
      <Button size="sm" variant="secondary" disabled={pending || Boolean(making)} title="Makes a new camera from the plan. This one stays." onClick={() => void cameraAction('', { fromPlan: true })}>Update the camera</Button>
      {!withoutSet && <Button size="sm" variant="secondary" disabled={pending || (blockedBySet && Boolean(approvedRehearsal))} onClick={() => void cameraAction(`/${inUse.id}/keep`)}>Keep camera {inUse.number}</Button>}
    </>}>{planChanged}</Note>}
    {inUse && !planChanged && !isCurrent && approvedHere && approvedHere.id !== inUse.id && planChangeWords(approvedHere, panel) && <Note calm title={`Camera ${inUse.number} follows the new plan`} actions={<>
      <Button size="sm" variant="secondary" onClick={() => { setFine(false); setAgainst(approvedHere.id); onDial('compare'); }}>Compare</Button>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => void cameraAction(`/${approvedHere.id}/use`)}>Go back to camera {approvedHere.number}</Button>
    </>}>Camera {approvedHere.number} is still here.</Note>}
    {!planChanged && setChanged && <Note title="The 3D set changed" actions={<>
      {setFit?.fit === 'fits' && inUse && <Button size="sm" variant="secondary" disabled={pending} onClick={() => void cameraAction(`/${inUse.id}/keep`)}>Keep camera {inUse.number}</Button>}
      {(setFit?.fit === 'unchecked' || setCameras.error) && !setCameras.checking && <Button data-stays size="sm" variant="secondary" onClick={setCameras.retry}>Check the camera</Button>}
      <Button size="sm" variant="secondary" disabled={pending || Boolean(making)} title="Makes a new camera in the set as it is now. This one stays." onClick={() => void cameraAction('', { fromPlan: true })}>Update the camera</Button>
      {stagedPlaceRef && <Button size="sm" variant="secondary" onClick={() => setViewerOpen(true)}>Open the 3D set</Button>}
    </>}>{setCameras.error ? <span role="alert">{setCameras.error}</span> : !setFit ? 'This camera was set up in an earlier version. Check that nothing is in its way.'
      // What is wrong with it, and that it has to be fixed, is said in a note of its own.
      : blockedBySet ? setCameras.list?.changes : setFit.fit === 'fits' ? 'Nothing in its picture changed.'
      : setFit.fit === 'unchecked' && setCameras.checking ? 'Holding it against the detailed set…' : <>{cameraFitWords(setFit)}{setFit.fit === 'unchecked' ? '' : drawnInWay ? ' Move the camera, then approve it.' : ' Approve it again if it is right as it is.'}</>}</Note>}
    {status === 'scene' && !withoutSet && !planChanged && !setChanged && !shotDirty && <Note title="The scene changed" actions={<Button size="sm" variant="secondary" disabled={pending || blockingDirty || blockedBySet} onClick={() => void post('keep')}>Keep camera</Button>}>Something changed since you approved this camera.</Note>}
    {missing.length > 0 && <Note title={`Needs ${missing.map(({ name }) => name).join(', ')}`} actions={<>
      {panelLocationId && stagedPlaceRef && !makingSet && <Button size="sm" variant="secondary" onClick={() => setExtending(true)}>Extend the set</Button>}
      <Button size="sm" variant="secondary" onClick={onChangeShot}>Change the shot</Button>
    </>}>{makingSet ? `The set of ${placeName} is being changed.` : `The set of ${placeName} does not have ${missing.length === 1 ? 'one' : 'these'}.`}</Note>}
    {unplaced.map((person) => <Note key={person.name} title={`${person.name} has no place yet`} actions={<>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => putHere(person)}>Put {person.name} here</Button>
      <Button size="sm" variant="secondary" disabled={pending || !inUse} onClick={() => void leaveOut(person.name)}>Leave {person.name} out</Button>
    </>}>There is a free spot near the others.</Note>)}
    {inSet && inSet.problems.length > 0 && <Note alert title={cameraProblemWords(inSet.problems[0]).replace(/\.$/, '')} actions={wayOut && <Button size="sm" variant="secondary" disabled={busy} onClick={() => changePath(wayOut)}>Move it out</Button>}>
      {inSet.problems.slice(1).map((problem) => <p key={problem.code + problem.who + problem.what}>{cameraProblemWords(problem)}</p>)}<p>Fix this before you approve.</p></Note>}
    {!blockedBySet && specBlocked && specFailure && <Note alert title="Fix this before you approve">{specFailure.reasons.map((reason) => <p key={reason}>{reason}</p>)}</Note>}
    {isCurrent && warnings.map((issue) => <Note key={issue.code} title={issue.message.replace(/\.$/, '')} />)}
    {!recording && kept && <Note title="A recording was interrupted" actions={<>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => { changePath(kept); forgetTake(takeId); setKept(undefined); }}>Use it</Button>
      <Button size="sm" variant="ghost" onClick={() => { forgetTake(takeId); setKept(undefined); }}>Throw it away</Button>
    </>}>It has the part up to where you left.</Note>}
  </Warnings>;
  /** Why the camera cannot be approved yet. What to do about it is among the warnings. */
  const mustFix = withoutSet ? 'This camera is not in the 3D set.' : late.length > 0 ? 'A moment comes after the end of the shot.'
    : blockedBySet ? cameraProblemWords(inSet!.problems[0]) : specBlocked ? specFailure?.reasons[0] : undefined;
  // It asks about a change nobody saved yet, so it stays in sight.
  const reach = !fine && stage.reach > 0 && <Note title={`This changes ${stage.reach} approved ${stage.reach === 1 ? 'camera' : 'cameras'}`} actions={<>
      <Button size="sm" onClick={() => void stage.save()}>Change every shot</Button><Button size="sm" variant="secondary" onClick={stage.toShot}>Only this shot</Button><Button size="sm" variant="ghost" onClick={stage.discard}>Discard</Button>
    </>} />;

  const act = async () => { if (await approve()) onGoToFrame(); };
  const done = isCurrent && !captureError && !light.dirty && !blockingDirty;
  const unapprove = async () => {
    try {
      const result = await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/unapprove`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false, rebases }));
      onUpdateProject(result.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not take the approval back.');
    }
  };
  const play = () => { if (!playing && playheadSec >= plannedDuration - 0.05) seekTo(0); setPlaying(!playing); };

  const picture = <VirtualCamera recorder={recorder} bare={{ tool: tool ?? NO_TOOL, onTool: setTool }} key={retry} clean={full} fps={project.fps || 24} takeId={takeId} selected={false} reveal={() => setFine(true)}
    onStage={() => {}} unavailable={failed} inspector={null} tracks={null} sec={playheadSec} onPath={changePath} recording={recording} onRecording={setRecording} onSeek={seekTo}
    view={{
      names: full || recording || playing || !names ? undefined : 'all', place: shownPlace, placeLight, onUnavailable: setFailed, showOverlay: thirds && !full,
      path, optics, renderConfig, detailLevel, cameraOffset, targetOffset, shotType, blocking: stageLayout, moveType: moveType as PrevisViewport3DProps['moveType'],
      durationSec: Math.max(0.1, plannedDuration || 0.1), aspectRatio, lensLabel: lens, apertureLabel: aperture, isPlaying: playing, viewMode: tool && fine && !recording ? 'god_view' : 'viewfinder', seek: seekRequest,
      onProgress: (_, sec) => setPlayheadSec(playing ? Math.round(sec * 100) / 100 : sec), onEnded: () => setPlaying(false),
    }} />;

  return <>
    <RoomLayout
      picture={<section aria-label="Previs viewport" data-room-overlay={recording || undefined} className={cn(full || onPhone ? 'fixed inset-0 z-50' : 'absolute inset-0', 'flex flex-col bg-canvas', onPhone ? 'touch-none select-none bg-black [&_[data-camera-surface]_*]:!outline-none' : recording && 'ring-2 ring-inset ring-danger',
        shown === 'compare' && phone && !recording && !full && 'relative')}>
        {shown === 'compare' && !recording && !full ? <CompareView leftName={`Camera ${inUse?.number ?? 1}`} left={<div className="absolute inset-0 flex flex-col">{picture}</div>} choices={choices} value={other ?? ''} onChange={setAgainst} onStop={() => onDial('close')}
          note={other === 'sketch' ? 'The sketch is only here to compare. It never moves the camera, and changing it never undoes an approval.' : phone ? 'The other camera is shown as it starts.' : undefined}
          right={otherCamera && otherPlan ? phone ? <OtherStill key={otherCamera.id} project={project} node={node} scene={scene} plan={otherPlan} camera={otherCamera} /> : <OtherCamera key={otherCamera.id} project={project} node={node} scene={scene} plans={plans} plan={otherPlan} camera={otherCamera} sec={playheadSec} /> : <img src={referenceSrc} alt="The sketch of this shot" className="absolute inset-0 size-full object-contain p-2" />} />
          : <>
            {seenFromAbove && map(false, true)}
            {/* The same 3D view, only smaller. */}
            <div className={cn(seenFromAbove ? 'absolute bottom-2 right-2 z-10 flex h-[38%] flex-col overflow-hidden rounded-md border border-control bg-black [&_[data-camera-surface]]:p-0' : 'contents')} style={seenFromAbove ? { aspectRatio: viewAspect } : undefined}>
              {picture}
              {seenFromAbove && <button type="button" aria-label="Back to the picture" className="absolute inset-0 z-10" onClick={() => setFromAbove(false)} />}
            </div>
          </>}
        {failed && <Button className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2" size="sm" variant="secondary" onClick={() => { setFailed(false); setRetry((count) => count + 1); }}>Try the 3D view again</Button>}
        {onPhone ? <PhoneRecorder recorder={recorder} by={recordWith.by} sec={playheadSec} duration={plannedDuration} /> : recording && <span role="status" className="absolute left-4 top-4 z-20 rounded-md bg-danger px-2 py-1 text-xs font-medium text-white">Recording · {Math.max(0, plannedDuration - playheadSec).toFixed(1)}s left</span>}
        {recordShown && !phone && <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 to-transparent pb-5 pt-14 [&_button]:pointer-events-auto">{recordShown}</div>}
        {dialShown && !phone && <div className="absolute inset-x-3 bottom-3 z-10 mx-auto max-w-3xl overflow-x-auto rounded-lg bg-black/75 px-2 pb-1 pt-2 backdrop-blur-sm">{dialShown}</div>}
        {full && <Button className="absolute bottom-4 right-4 z-20" size="sm" variant="secondary" onClick={() => setFull(false)}>Close full screen</Button>}
      </section>}
      bar={!recording && !full && <div role="group" aria-label="Camera controls" className="flex max-w-full overflow-x-auto rounded-lg border border-subtle bg-surface p-0.5 phone:!grid phone:grid-cols-4">
          {CAMERA_DIALS.map(([id, name]) => <button key={id} type="button" aria-pressed={!fine && shown === id} disabled={id === 'compare' && !other} title={id === 'compare' && !other ? 'There is nothing to compare with yet' : undefined}
            onClick={() => { setFine(false); setTool(undefined); setFromAbove(false); onDial(id); }}
            className="h-8 shrink-0 rounded-md px-3 text-xs font-medium text-text-primary hover:bg-hover disabled:opacity-40 aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">{name}</button>)}
          {phone && <button type="button" aria-pressed={seenFromAbove} onClick={() => { setFine(false); if (shown === 'compare') onDial('close'); setFromAbove(!seenFromAbove); }}
            className="h-8 rounded-md px-1 text-xs font-medium text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">From above</button>}
        </div>}
      versions={!recording && !full && shown !== 'compare' && <VersionBar what="Camera" number={inUse?.number ?? 1} index={Math.max(0, index)} count={Math.max(1, here.length)} disabled={pending}
          note={approvedHere && approvedHere.id !== inUse?.id ? `Camera ${approvedHere.number} is approved` : undefined} making={making} onStep={(by) => { const to = here[index + by]; if (to) void cameraAction(`/${to.id}/use`); }} />}
      warnings={!recording && !full && notes}
      playBar={<>
        <PlayBar playing={playing} sec={playheadSec} duration={plannedDuration || 0} disabled={failed || recording} onPlay={play} onSeek={seekTo} onFull={() => setFull(true)} points={fine || shown === 'move' ? ownMove?.keys.map(({ at }) => at) : shown === 'people' && steps && steps.length > 1 ? steps.map(({ at }) => at) : undefined}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="secondary" label="More for this camera" disabled={recording}><MoreHorizontal /></IconButton></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setFine(true)}>Fine control</DropdownMenuItem>
              {stagedPlaceRef && <DropdownMenuItem onSelect={() => setViewerOpen(true)}>Open the 3D set</DropdownMenuItem>}
              {inUse && <DropdownMenuItem disabled={pending} onSelect={() => void cameraAction('', { copyOf: inUse.id })}>Try another camera</DropdownMenuItem>}
              {isCurrent && <DropdownMenuItem disabled={pending || failed || light.dirty || withoutSet} onSelect={() => void approve()}>Take its pictures again</DropdownMenuItem>}
              {onUndo && <DropdownMenuItem disabled={pending} onSelect={onUndo}>Undo</DropdownMenuItem>}
              <DropdownMenuItem disabled={pending || Boolean(making)} onSelect={() => void cameraAction('', { fromPlan: true })}>Start again from the plan</DropdownMenuItem>
              {panel.frame && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={pending || Boolean(making) || Boolean(framingBlocked) || !framingModel.ready}
                    onSelect={() => void applySketchFraming()}
                    className="justify-between gap-2"
                  >
                    <span>Use this framing</span>
                    {framingModel.model?.cost && (
                      <span className="font-mono text-xs text-text-muted">{framingModel.model.cost}</span>
                    )}
                  </DropdownMenuItem>
                  {(framingBlocked || framingModel.unavailableReason) && (
                    <p className="px-2 py-1 text-xs text-text-secondary">
                      {framingBlocked ?? framingModel.unavailableReason}
                    </p>
                  )}
                  {framingModel.options.length > 0 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        Choose model for Use this framing
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="max-h-[60vh] w-64 overflow-y-auto">
                        {framingModel.options.map((option) => (
                          <DropdownMenuItem
                            key={option.id}
                            disabled={!option.available || framingModel.choosing}
                            onSelect={() => void framingModel.choose(option.id)}
                            className="justify-between gap-2"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Check
                                aria-hidden
                                className={cn('size-3.5 shrink-0', option.id === framingModel.model?.id ? 'opacity-100' : 'opacity-0')}
                              />
                              <span className="truncate">{option.label}</span>
                            </span>
                            <span className="shrink-0 font-mono text-xs text-text-muted">
                              {option.cost ?? (option.location === 'local' ? 'Local' : 'Hosted')}
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                </>
              )}
              {phone && !approvedRehearsal && onNoCamera && <DropdownMenuItem disabled={pending || dirty || blockingDirty} onSelect={onNoCamera}>No camera needed</DropdownMenuItem>}
              {approvedHere && <><DropdownMenuSeparator /><DropdownMenuItem disabled={pending} onSelect={() => void unapprove()}>Take back approval</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        </PlayBar>
        {phone && recordShown && <div className="on-cover mt-2 space-y-3 rounded-lg bg-black p-3">{recordShown}{recordChoice}</div>}
        {phone && dialShown && <div data-dial className="on-cover mt-2 overflow-x-auto rounded-lg bg-black px-2 pb-1 pt-2 [scrollbar-width:none]">{dialShown}</div>}
      </>}
      fields={<>
        {fine && !recording ? <FineControl project={project} camera={camera} pose={pose} poseWith={poseWith} selected={chosen} onSelect={setSelected} names={names} onNames={setNames} thirds={thirds} onThirds={setThirds} busy={busy} tool={tool} onTool={(next) => { setPlaying(false); setTool(next); }}
          onAddPoint={() => recorder.current?.addPoint()} onBack={history.length ? () => { setPath(history.at(-1)); setHistory(history.slice(0, -1)); } : undefined} onDone={() => { setFine(false); setTool(undefined); }} />
          : <>{!recording && shown !== 'light' && shown !== 'compare' && ownPath}{recording ? !onPhone && <p className="text-text-secondary">Drag the picture to look around. The arrow keys or the wheel move the camera, Q and E take it down and up.</p> : panels[shown]}{!recording && hint && <p className="text-xs text-text-secondary">{hint}</p>}
            {rough && !recording && <p className="text-xs text-text-secondary">You see the rough version of the set, which is easier on your phone. The approved pictures show the detailed one.</p>}</>}
      </>}
      status={!recording && <>
        {captureError && problem(captureError, () => void act())}
        {saveError && problem(saveError, () => void savePlan(saveError === CHANGED_ELSEWHERE))}
        {blockingError && problem(blockingError, () => void stage.save())}
        {failure && problem(failure.message, failure.retry)}
        {isCurrent && approvedRehearsal && (moveClipState?.kind === 'waiting' || moveClipState?.kind === 'working') && <p role="status" className="text-xs text-text-secondary">Saving the move clip… {Math.round((moveClipState.kind === 'working' ? moveClipState.progress : 0) * 100)}%</p>}
        {isCurrent && moveClipState?.kind === 'failed' && problem(moveClipState.message, startMoveClip)}
        {reach}
        {!done && mustFix && <p role="alert" className="text-xs text-danger">{mustFix} <button type="button" className="underline underline-offset-4" onClick={() => setWarned(true)}>Show how to fix it</button></p>}
      </>}
      action={!recording && <>
        {!phone && !approvedRehearsal && onNoCamera && <Button variant="ghost" disabled={pending || dirty || blockingDirty} onClick={onNoCamera}>No camera needed</Button>}
        {done ? <Button disabled={pending || dirty} onClick={onGoToFrame}>Go to the frame</Button>
          : <Button disabled={pending || failed || blockingDirty || light.dirty || specBlocked || blockedBySet || withoutSet || late.length > 0} onClick={() => void act()}>{approving ? 'Approving…' : 'Approve, go to the frame'}</Button>}
      </>}
    />
    {extending && panelLocationId && stagedPlaceRef && <ExtendSetDialog project={project} placeId={stagedPlaceRef.placeId} locationId={panelLocationId} needs={missing.map(({ name }) => name)} onClose={() => setExtending(false)} />}
    <SetViewer project={project} label={panel.label} camera={camera} onUpdateProject={onUpdateProject} />
  </>;
}
