import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MathUtils } from 'three';
import { useSketchFraming } from './useSketchFraming';
import { roughForPhone } from '../../../../../../server/src/domain/builtPlace';
import { invalidActionMarks } from '../../../../../../server/src/domain/generationTiming';
import { framedOn, pathStands, verticalFov, type CameraPath } from '../../../../../../server/src/domain/previs/camera';
import { createRehearsalTrajectory } from '../../../../../../server/src/domain/previs/trajectory';
import { lensProjection } from '../../../../../../server/src/domain/cameraPackage';
import { parseRehearsalMove, type RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import { camerasHere, notInSet, shotCameraOf, shotLocation } from '../../../../../../server/src/domain/shotCameras';
import { previsAt } from '../../../../../../server/src/domain/shotSet';
import type { PrevisSideName } from '../../../../../../server/src/domain/shotSpec';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { checkShotCamera } from '../../../../../../server/src/services/shotCamera/check';
import { setHas } from '../../../../../../server/src/services/shotCamera/ownership';
import { apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { useSetCameras } from '../../../../services/setCameras';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import type { AiActionState } from '../../../ai/useAiAction';
import type { PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';
import { renameSubject } from '../../../canvas/hud/BlockingEditor';
import { forgetTake, interruptedTake, type CameraRecorder, type PathTool } from '../../../canvas/hud/VirtualCamera';
import { simplifyCameraPath } from '../../../canvas/hud/simplifyCameraPath';
import { useCameraDraft } from '../../../canvas/hud/previs/useCameraDraft';
import { usePhone } from '../../../ui/usePhone';
import { buildChoiceTrajectory, poseAt } from './cameraPoses';
import { formatLensMm, seenFromForSide, toSide } from './dials';
import { aimed, angles, type Point } from './exact';
import { closer, goAround, lookAround, movePath, slide, toShifts, withOne } from './handMoves';
import { moveOut } from './inSet';
import { useCameraLight, type LightDraft } from './cameraLight';
import { expectedDistanceForSize, measurePose, type CameraPose, type FramingAngle, type SizeId } from './measured';
import type { SetStageHandle } from './stage/SetStage';
import type { SnapOptions, SnapVariant } from './stage/stageEngine';
import { parseSelectionId, type StageDragChange, type StageHandleMode, type StagePictureDrag, type StagePictureWheel, type StageSelectionId } from './stage/stageLogic';
import { addStep, movePerson, stepNear, stepsOf, withSteps } from './steps';
import { useSetPlan } from './useSetPlan';

export type PictureDragMode = 'around' | 'look' | 'slide';

export interface CameraEditorParams {
  project: FilmProject;
  node: VersionNode;
  scene: VersionNode;
  plans: ShotPlan[];
  planId: string;
  light: LightDraft | null;
  onLight: (light: LightDraft | null) => void;
  cameraKey: string;
  making?: string;
  setChanged: boolean;
  sets: AiActionState;
  makingSet: boolean;
  onUpdateProject: (project: FilmProject) => void;
  onUndo?: () => void;
  onGoToFrame: () => void;
  onNoCamera?: () => void;
  onChangeShot: () => void;
}

/** How somebody likes the page stays while they go from camera to camera and from shot to shot. */
const liked: { list?: boolean; names: boolean; thirds: boolean; drag: PictureDragMode } = { names: false, thirds: false, drag: 'around' };

/**
 * What was open on the screen. Undo makes the editor anew, so the new one takes this over from the one it replaces.
 * Only then: an editor opened later starts as usual.
 */
let onScreen: { cameraKey: string; selected: StageSelectionId; openField: string | null; swapped: boolean; sec: number; view?: () => ReturnType<SetStageHandle['viewerPose']> | undefined } | undefined;

export function useCameraEditor({
  project, node, scene, plans, planId, light: lightDraft, onLight, cameraKey,
  making, setChanged, onUpdateProject, onGoToFrame,
}: CameraEditorParams) {
  const phone = usePhone();
  const [replaced] = useState(() => (onScreen?.cameraKey === cameraKey ? { ...onScreen, view: onScreen.view?.() } : undefined));
  const litWith = lightDraft && lightDraft.rig === null && lightDraft.scope === 'all'
    ? previsAt(node, lightDraft.locationId).lightRig
    : lightDraft ? lightDraft.rig : null;

  const camera = useCameraDraft({
    project, node, scene, plans, planId,
    entry: { sec: replaced?.sec ?? 0, play: false }, sharedDraft: [litWith, () => {}], onUpdateProject,
  });

  const {
    panel, inUse, record, recording, plannedDuration, playheadSec, seekTo, path, changePath,
    shotType, setShotType, setSeenFrom, moveType, lens, setLens, cameraOffset, setCameraOffset,
    targetOffset, setTargetOffset, playing, setPlaying, stage, savingBlocking,
    stageLayout, blockingDirty, framing, editFraming, posting, savingPlan, approving,
    captureError, approve, viewAspect, optics, isCurrent, cameraAction,
    referenceSrc, stagedPlaceRef, viewportPlace, actionMarks,
  } = camera;

  const light = useCameraLight({
    project, node, planId, locationId: panel.locationId,
    camera: inUse, cameraKey, draft: lightDraft, setDraft: onLight, onUpdateProject,
  });

  const stageRef = useRef<SetStageHandle>(null);
  const recorder = useRef<CameraRecorder>(null);
  const { framingModel, framingBlocked, applySketchFraming } = useSketchFraming(project, scene, panel, onUpdateProject, cameraAction, making);

  const setPlan = useSetPlan(project.id, stagedPlaceRef);
  const lighter = phone && stagedPlaceRef ? roughForPhone(project.builtPlaces?.[stagedPlaceRef.placeId], stagedPlaceRef.versionId) : undefined;
  const lighterPlan = useSetPlan(project.id, useMemo(() => (lighter && stagedPlaceRef ? { placeId: stagedPlaceRef.placeId, versionId: lighter } : undefined), [lighter, stagedPlaceRef]));
  const rough = lighter && !(setPlan && lighterPlan && JSON.stringify(setPlan.objects) !== JSON.stringify(lighterPlan.objects)) ? lighter : undefined;
  const shownPlace = useMemo(() => (viewportPlace && rough ? { ...viewportPlace, versionId: rough } : viewportPlace), [viewportPlace, rough]);

  const takeId = JSON.stringify([project.id, node.id, cameraKey]);
  const [kept, setKept] = useState(() => interruptedTake(takeId));
  const [selected, setSelected] = useState<StageSelectionId>(replaced?.selected ?? 'camera');
  const [swapped, setSwapped] = useState(replaced?.swapped ?? phone);
  const [handleMode, setHandleMode] = useState<StageHandleMode>('move');
  const [names, setNames] = useState(liked.names);
  const [thirds, setThirds] = useState(liked.thirds);
  const [full, setFull] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  const [dragMode, setDragMode] = useState<PictureDragMode>(liked.drag);
  const [drawingPath, setDrawingPath] = useState(false);
  const [listOpen, setListOpen] = useState(() => liked.list ?? (typeof window === 'undefined' || window.innerWidth >= 1100));
  useEffect(() => { Object.assign(liked, { names, thirds, drag: dragMode }); }, [names, thirds, dragMode]);
  const showList = (open: boolean) => { liked.list = open; setListOpen(open); };
  const [openField, setOpenField] = useState<string | null>(replaced?.openField ?? null);
  useEffect(() => {
    const now = { cameraKey, selected, openField, swapped, sec: playheadSec, view: () => stageRef.current?.viewerPose() };
    onScreen = now;
    return () => { if (onScreen === now) onScreen = undefined; };
  }, [cameraKey, selected, openField, swapped, playheadSec]);
  const [extending, setExtending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [tool, setTool] = useState<PathTool>({ mode: 'draw', track: '' });

  const [previewPath, setPreviewPath] = useState<CameraPath | undefined>(undefined);
  const [previewOffsets, setPreviewOffsets] = useState<{ position: [number, number, number]; target: [number, number, number] } | undefined>(undefined);
  const [hoverMove, setHoverMove] = useState<RehearsalMove | undefined>(undefined);

  const parsedMove = parseRehearsalMove(moveType);
  const durationSec = Math.max(0.1, plannedDuration || 0.1);
  const progress = plannedDuration > 0 ? Math.min(1, playheadSec / plannedDuration) : 0;

  const trajectory = useMemo(() => createRehearsalTrajectory(
    (hoverMove ?? parsedMove) as PrevisViewport3DProps['moveType'], durationSec, lens,
    previewOffsets?.position ?? cameraOffset, previewOffsets?.target ?? targetOffset,
    shotType, stageLayout, viewAspect, optics, previewPath ?? path,
  ), [hoverMove, parsedMove, durationSec, lens, previewOffsets, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, previewPath, path]);

  const baseTrajectory = useMemo(() => createRehearsalTrajectory(
    parsedMove as PrevisViewport3DProps['moveType'], durationSec, lens, cameraOffset, targetOffset,
    shotType, stageLayout, viewAspect, optics, path,
  ), [parsedMove, durationSec, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, path]);

  const pose = useMemo(() => poseAt(baseTrajectory, playheadSec), [baseTrajectory, playheadSec]);
  const framed = useMemo(() => (stageLayout ? framedOn(stageLayout, progress, durationSec, shotType, parsedMove) : undefined), [stageLayout, progress, durationSec, shotType, parsedMove]);
  const measured = useMemo(() => {
    if (!framed) return undefined;
    const isThing = framed.kind !== 'actor' && framed.kind !== 'bird';
    return measurePose(pose, framed.point, { size: framed.size, kind: framed.kind, facingDeg: framed.facingDeg }, { aspect: viewAspect, allowDetail: isThing });
  }, [framed, pose, viewAspect]);

  const opticsFor = useCallback((label: string) => ({ gate: optics.gate, projection: lensProjection(label) }), [optics]);
  const poseWith = useCallback((withLens: string) => (position: Point, target: Point) =>
    poseAt(createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], durationSec, withLens, [...position], [...target], shotType, stageLayout, viewAspect, opticsFor(withLens)), playheadSec),
  [parsedMove, durationSec, shotType, stageLayout, viewAspect, opticsFor, playheadSec]);

  const halfFrame = 0.5 / (project.fps || 24);
  const keyAtPlayhead = useMemo(() => path?.keys.findIndex((entry) => Math.abs(entry.at * durationSec - playheadSec) <= halfFrame) ?? -1, [path, durationSec, playheadSec, halfFrame]);
  // On a mark only this moment changes, until somebody says the whole move, for as long as the playhead stays there.
  const [wholeAt, setWholeAt] = useState<number>();
  const editedKey = wholeAt === playheadSec ? -1 : keyAtPlayhead;

  const setPose = useCallback((from: CameraPose, to: CameraPose, options?: { preview?: boolean; lens?: string }) => {
    if (path) {
      const atKey = editedKey >= 0 ? editedKey : 'all';
      const next = movePath(path, atKey, from, to);
      if (options?.preview) setPreviewPath(next);
      else { setPreviewPath(undefined); changePath(next); }
      return;
    }
    const reach = poseWith(options?.lens ?? lens);
    const shifts = toShifts({ position: to.position, target: to.target }, { position: cameraOffset, target: targetOffset }, reach);
    const reached = reach(shifts.position, shifts.target);
    const distPos = Math.hypot(to.position[0] - reached.position[0], to.position[1] - reached.position[1], to.position[2] - reached.position[2]);
    const distTgt = Math.hypot(to.target[0] - reached.target[0], to.target[1] - reached.target[1], to.target[2] - reached.target[2]);
    if (distPos > 0.02 || distTgt > 0.02) {
      const onePoint: CameraPath = {
        easing: 'linear',
        keys: [{ at: 0, position: [...to.position], target: [...to.target], fov: to.fov, ...(framing?.roll ? { roll: framing.roll } : {}), near: baseTrajectory.near }],
      };
      if (options?.preview) setPreviewPath(onePoint);
      else { setPreviewPath(undefined); changePath(onePoint); }
      return;
    }
    if (options?.preview) setPreviewOffsets(shifts);
    else { setPreviewOffsets(undefined); setCameraOffset(shifts.position); setTargetOffset(shifts.target); }
  }, [path, editedKey, lens, changePath, cameraOffset, targetOffset, poseWith, framing?.roll, baseTrajectory.near, setCameraOffset, setTargetOffset]);

  const movedByHand = Boolean(path || cameraOffset.some((v) => Math.abs(v) > 0.001) || targetOffset.some((v) => Math.abs(v) > 0.001));

  /** Frames the shot anew from a named choice: what was moved by hand belongs to the framing before. */
  const anew = useCallback(() => {
    if (path) changePath();
    setCameraOffset([0, 0, 0]);
    setTargetOffset([0, 0, 0]);
  }, [path, changePath, setCameraOffset, setTargetOffset]);

  const choiceTrajectory = useCallback((patch: Parameters<typeof buildChoiceTrajectory>[0]['patch']) =>
    buildChoiceTrajectory({ patch, stageLayout, framed, framing, parsedMove, durationSec, lens, cameraOffset, targetOffset, shotType: shotType ?? 'medium_shot', viewAspect, optics, path, movedByHand, pose }),
  [stageLayout, framed, framing, parsedMove, durationSec, lens, cameraOffset, targetOffset, shotType, viewAspect, optics, path, movedByHand, pose]);

  const applySize = useCallback((sizeId: SizeId) => {
    if (!movedByHand) { setShotType(sizeId); return; }
    if (!path) setShotType(sizeId);
    if (!framed) return;
    const distance = expectedDistanceForSize(sizeId, { size: framed.size, kind: framed.kind }, pose.fov, viewAspect, framing?.angle === 'overhead');
    if (distance !== undefined) setPose(pose, withOne(pose, framed.point, { distance, subjectFacingDeg: framed.facingDeg }));
  }, [movedByHand, path, setShotType, framed, pose, viewAspect, framing?.angle, setPose]);

  const applySide = useCallback((sideId: string) => {
    if (!path && framing) { editFraming(toSide(stageLayout, framing, sideId)); setSeenFrom(seenFromForSide(sideId, panel.seenFrom)); }
    if (!movedByHand || !framed) return;
    setPose(pose, withOne(pose, framed.point, { side: sideId as PrevisSideName, subjectFacingDeg: framed.facingDeg }));
  }, [movedByHand, path, framing, editFraming, stageLayout, setSeenFrom, panel.seenFrom, framed, pose, setPose]);

  const applyHeight = useCallback((heightId: FramingAngle) => {
    if (!path && framing) editFraming({ angle: heightId });
    if (!movedByHand || !framed) return;
    setPose(pose, withOne(pose, framed.point, { height: heightId, subjectFacingDeg: framed.facingDeg }));
  }, [movedByHand, path, framing, editFraming, framed, pose, setPose]);

  const applyLens = useCallback((mm: number, zoomOnly: boolean) => {
    const nextLens = formatLensMm(mm);
    const fov = verticalFov(mm, opticsFor(nextLens));
    if (path) {
      const wider = Math.tan(MathUtils.degToRad(fov) / 2) / Math.tan(MathUtils.degToRad(pose.fov) / 2);
      changePath({
        ...path,
        keys: path.keys.map((key, i) => {
          if (editedKey >= 0 && i !== editedKey) return key;
          const next = { ...key, fov: MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(key.fov) / 2) * wider)), 1, 179) };
          return zoomOnly || !framed ? next : { ...next, position: [...closer({ position: key.position, target: key.target, fov: key.fov }, framed.point, 1 / wider).position] };
        }),
      });
      if (editedKey < 0) setLens(nextLens);
      return;
    }
    setLens(nextLens);
    // The plan moves the camera so that somebody stays as large. A zoom keeps it where it is.
    if (zoomOnly) setPose(pose, { ...pose, fov }, { lens: nextLens });
  }, [opticsFor, path, editedKey, framed, pose, changePath, setLens, setPose]);

  const picDragStart = useRef<{ pose: CameraPose; dx: number; dy: number } | undefined>(undefined);
  const onPictureDrag = useCallback((drag: StagePictureDrag) => {
    if (drag.phase === 'start') { picDragStart.current = { pose, dx: 0, dy: 0 }; return; }
    if (drag.phase === 'cancel') { picDragStart.current = undefined; setPreviewPath(undefined); setPreviewOffsets(undefined); return; }
    const state = picDragStart.current;
    if (!state) return;
    state.dx += drag.dx; state.dy += drag.dy;
    const centre = framed?.point ?? state.pose.target;
    const next = dragMode === 'around' ? goAround(state.pose, centre, -state.dx * 0.006, state.dy * 0.006)
      : dragMode === 'look' ? lookAround(state.pose, -state.dx * 0.25, -state.dy * 0.25)
      : slide(state.pose, -state.dx * 0.006, state.dy * 0.006);
    if (drag.phase === 'move') setPose(state.pose, next, { preview: true });
    else if (drag.phase === 'end') { picDragStart.current = undefined; setPose(state.pose, next); }
  }, [pose, framed?.point, dragMode, setPose]);

  const onPictureWheel = useCallback((wheel: StagePictureWheel) => {
    setPose(pose, closer(pose, framed?.point ?? pose.target, Math.exp(Math.max(-60, Math.min(60, wheel.deltaY)) * 0.002)));
  }, [framed?.point, pose, setPose]);

  const handleStartPose = useRef<CameraPose | undefined>(undefined);
  const applyHandleDelta = (start: CameraPose, change: StageDragChange): CameraPose => {
    if (change.id === 'camera') {
      if (change.mode === 'move') return { ...start, position: [start.position[0] + change.move[0], start.position[1] + change.move[1], start.position[2] + change.move[2]] };
      const cur = angles(start.position, start.target);
      return { ...start, target: aimed(start.position, start.target, { turn: cur.turn + change.turn[0], tilt: cur.tilt + change.turn[1] }) };
    }
    return change.mode === 'move' ? { ...start, target: [start.target[0] + change.move[0], start.target[1] + change.move[1], start.target[2] + change.move[2]] } : start;
  };
  const onStageDrag = useCallback((change: StageDragChange) => {
    if (change.id !== 'camera' && change.id !== 'target') return;
    handleStartPose.current ??= pose;
    setPose(handleStartPose.current, applyHandleDelta(handleStartPose.current, change), { preview: true });
  }, [pose, setPose]);
  const onStageDrop = useCallback((change: StageDragChange) => {
    if (change.id === 'camera' || change.id === 'target') {
      const start = handleStartPose.current ?? pose;
      handleStartPose.current = undefined;
      setPose(start, applyHandleDelta(start, change));
      return;
    }
    const parsed = parseSelectionId(change.id);
    if (parsed.kind !== 'object' || !stageLayout) return;
    const index = stageLayout.objects.findIndex((o) => (o.id ?? o.name) === parsed.key);
    if (index < 0) return;
    stage.change({
      ...stageLayout,
      objects: stageLayout.objects.map((object, i) => {
        if (i !== index) return object;
        if (change.mode === 'move') {
          if (object.motion) return movePerson(object, stepNear(object.motion, progress), change.move[0], change.move[2]);
          const by = (p: PrevisObject['position']): PrevisObject['position'] => [p[0] + change.move[0], p[1] + change.move[1], p[2] + change.move[2]];
          return object.endPosition && progress > 0.5 ? { ...object, endPosition: by(object.endPosition) } : { ...object, position: by(object.position) };
        }
        const turned = (deg = 0) => MathUtils.euclideanModulo(deg + change.turn[0] + 180, 360) - 180;
        if (object.motion) {
          const idx = stepNear(object.motion, progress);
          return withSteps(object, object.motion.map((m, mi) => (mi === idx ? { ...m, facingDeg: turned(m.facingDeg ?? object.facingDeg), lookAt: undefined } : m)));
        }
        return { ...object, facingDeg: turned(object.facingDeg), lookAt: undefined };
      }),
    });
  }, [pose, setPose, stageLayout, stage, progress]);

  const busy = recording || posting || approving;
  const pending = busy || savingPlan || savingBlocking;
  const here = camerasHere(node.previsShots?.[planId], shotLocation(project, node, planId));
  const index = here.findIndex(({ id }) => id === inUse?.id);
  const approvedHere = here.find(({ id, approvedRehearsal: k }) => id === node.previsShots?.[planId]?.approved && k);
  const inSet = useMemo(() => {
    if (!setPlan || !stageLayout) return undefined;
    const held = { layout: stageLayout, set: setPlan, plan: camera.effective, aspect: viewAspect, durationSec };
    const found = checkShotCamera({ ...held, trajectory: baseTrajectory });
    return { held, problems: found.filter(({ severity }) => severity === 'block'), warnings: found.filter(({ severity }) => severity === 'warn') };
  }, [setPlan, stageLayout, camera.effective, viewAspect, durationSec, baseTrajectory]);
  const setCameras = useSetCameras(project, setChanged && inUse?.id === approvedHere?.id ? stagedPlaceRef?.placeId : undefined);
  const setFit = setCameras.list?.cameras.find((entry) => entry.previsId === node.id && entry.planId === planId && entry.cameraId === inUse?.id)?.fit;
  const drawnInWay = setFit?.fit === 'blocked' && setFit.problems.some(({ severity }) => severity === 'block');
  const blockedBySet = Boolean(inSet?.problems.length);
  const wayOut = useMemo(() => inSet && inSet.problems.length > 0
    ? moveOut(inSet.held, baseTrajectory, (clear) => createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], inSet.held.durationSec, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, clear), path?.easing)
    : undefined, [inSet, baseTrajectory, parsedMove, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, path?.easing]);

  const others = here.filter(({ id }) => id !== inUse?.id);
  const before = plans[plans.findIndex(({ id }) => id === planId) - 1];
  const cameraBefore = before && shotCameraOf(project, node, before.id);
  const compareChoices = [
    ...(referenceSrc ? [['sketch', 'Sketch'] as const] : []),
    ...others.map(({ id, number }) => [id, `Camera ${number}`] as const),
    ...(before && cameraBefore && !cameraBefore.making ? [['before', `Shot ${plans.indexOf(before) + 1}`] as const] : []),
  ];
  const other = compareChoices.find(([id]) => id === against)?.[0] ?? compareChoices[0]?.[0];
  const [otherPlan, otherCamera] = other === 'before' ? [before, cameraBefore] : [panel, others.find(({ id }) => id === other)];
  const ownMove = path && !pathStands(path) ? path : undefined;
  const missing = (record.missing ?? []).filter(({ name }) => !(setPlan && setHas(name, setPlan)));
  const unplaced = record.unplaced ?? [];
  const late = invalidActionMarks(actionMarks, plannedDuration);
  const withoutSet = Boolean(inUse && notInSet(project, node, planId, inUse));

  const putHere = useCallback((person: (typeof unplaced)[number]) => {
    const asset = Object.values(project.assets ?? {}).find(({ name }) => name === person.name);
    const [x, y, z] = person.suggest;
    stage.change({
      ...(stageLayout ?? { objects: [] }),
      objects: [...(stageLayout?.objects ?? []), {
        id: crypto.randomUUID(), name: person.name, ...(asset ? { subjectId: asset.id } : {}),
        kind: 'actor', shape: 'box', color: '#94a3b8', position: [x, y + 0.9, z], size: [0.5, 1.8, 0.4],
      }],
    }, true);
  }, [project.assets, stage, stageLayout]);

  const leaveOut = useCallback(async (name: string) => {
    if (!inUse) return;
    try {
      const result = await rebasedWrite(project.id, (revision, rebases) => apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/cameras/${inUse.id}`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, leaveOut: name }), errorToast: false, rebases },
      ));
      onUpdateProject(result.project);
    } catch (error) { toast.error(error instanceof Error ? error.message : `Could not leave ${name} out.`); }
  }, [inUse, project.id, node.id, planId, onUpdateProject]);

  const toggleObjectVisibility = useCallback((obj: PrevisObject) => {
    if (!stageLayout) return;
    const idx = stageLayout.objects.indexOf(obj);
    if (idx >= 0) stage.change(renameSubject(stageLayout, idx));
  }, [stage, stageLayout]);

  const unapprove = useCallback(async () => {
    try {
      const result = await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/unapprove`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false, rebases },
      ));
      onUpdateProject(result.project);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not take the approval back.'); }
  }, [project.id, node.id, planId, onUpdateProject]);

  const deleteCamera = useCallback(async () => {
    if (!inUse || here.length <= 1) return;
    try {
      const result = await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/cameras/${inUse.id}`,
        { method: 'DELETE', errorToast: false, rebases },
      ));
      onUpdateProject(result.project);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not delete this camera.'); }
  }, [inUse, here.length, project.id, node.id, planId, onUpdateProject]);

  const putCameraWhereILook = useCallback(() => {
    const vp = stageRef.current?.viewerPose();
    if (vp) setPose(pose, { ...pose, position: vp.position, target: vp.target });
  }, [pose, setPose]);

  const play = useCallback(() => {
    if (!playing && playheadSec >= plannedDuration - 0.05) seekTo(0);
    setPlaying(!playing);
  }, [playing, playheadSec, plannedDuration, seekTo, setPlaying]);

  // Pointing at a move plays it in the picture, over and over, and puts everything back afterwards.
  const shownFrom = useRef<number | undefined>(undefined);
  const showMove = useCallback((move: RehearsalMove | undefined) => {
    setHoverMove(move);
    if (move) {
      shownFrom.current ??= playheadSec;
      seekTo(0);
      setPlaying(true);
    } else if (shownFrom.current !== undefined) {
      const back = shownFrom.current;
      shownFrom.current = undefined;
      setPlaying(false);
      seekTo(back);
    }
  }, [playheadSec, seekTo, setPlaying]);
  const ended = () => {
    if (shownFrom.current === undefined) return setPlaying(false);
    seekTo(0);
    setPlaying(true);
  };

  /** A way is drawn in the set, seen from above. */
  const startDrawing = () => {
    if (!drawingPath) { setSwapped(false); setPlaying(false); stageRef.current?.viewFrom('above'); }
    setDrawingPath(!drawingPath);
  };

  const snap = useCallback((variants: readonly SnapVariant[], options: SnapOptions) =>
    stageRef.current?.snap(variants, options) ?? (() => {}), []);

  const selectedObject = useMemo(() => {
    const parsed = parseSelectionId(selected);
    return parsed.kind === 'object' && stageLayout ? stageLayout.objects.find((o) => (o.id ?? o.name) === parsed.key) : undefined;
  }, [selected, stageLayout]);

  const selectedMarks = useMemo(() => {
    if (selected === 'camera' || selected === 'target') return ownMove?.keys.map((k) => k.at) ?? [];
    return selectedObject?.kind === 'actor' ? stepsOf(selectedObject).map((s) => s.at) : [];
  }, [selected, ownMove, selectedObject]);

  const addMark = useCallback(() => {
    if (selected === 'camera' || selected === 'target') {
      if (path) { recorder.current?.addPoint(); return; }
      // A ready move becomes a path with as few marks as describe it, and one here.
      // The shake is left out of it: marks are where somebody wants the camera to be.
      const near = baseTrajectory.near;
      const calm = stageLayout?.camera?.shake ? createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], durationSec, lens, cameraOffset, targetOffset,
        shotType, { ...stageLayout, camera: { ...stageLayout.camera, shake: undefined } }, viewAspect, optics) : baseTrajectory;
      const all = calm.keyframes.map(({ timeSec, ...key }) => ({ near, ...key, at: Math.min(1, timeSec / durationSec) })).filter((key, i, keys) => !i || key.at > keys[i - 1].at);
      const few = all.length > 2 ? simplifyCameraPath({ easing: 'linear', keys: all }, 6).keys : all;
      const { position, target, fov } = poseAt(calm, playheadSec);
      const still = { position: [...position] as [number, number, number], target: [...target] as [number, number, number], fov };
      const here = { ...few[0], at: progress, ...still };
      changePath({ easing: 'linear', keys: [...few.filter(({ at }) => Math.abs(at - progress) * durationSec > 0.05), here].sort((a, b) => a.at - b.at) });
      return;
    }
    if (selectedObject?.kind === 'actor' && stageLayout) {
      stage.change({ ...stageLayout, objects: stageLayout.objects.map((o) => (o === selectedObject ? withSteps(selectedObject, addStep(stepsOf(selectedObject))) : o)) });
      seekTo(plannedDuration);
    }
  }, [selected, path, baseTrajectory, parsedMove, lens, cameraOffset, targetOffset, shotType, viewAspect, optics, playheadSec, durationSec, progress, changePath, selectedObject, stageLayout, stage, seekTo, plannedDuration]);

  const removeMark = useCallback(() => {
    if ((selected === 'camera' || selected === 'target') && path && keyAtPlayhead >= 0) {
      const keys = path.keys.filter((_, i) => i !== keyAtPlayhead);
      changePath(keys.length ? { ...path, keys } : undefined);
      return;
    }
    if (selectedObject?.kind === 'actor' && stageLayout) {
      const steps = stepsOf(selectedObject);
      const idx = stepNear(steps, progress);
      if (steps.length > 1 && idx > 0) {
        stage.change({ ...stageLayout, objects: stageLayout.objects.map((o) => (o === selectedObject ? withSteps(selectedObject, steps.filter((_, i) => i !== idx)) : o)) });
        seekTo(steps[idx - 1].at * plannedDuration);
      }
    }
  }, [selected, path, keyAtPlayhead, changePath, selectedObject, stageLayout, progress, stage, seekTo, plannedDuration]);

  const stepToMark = useCallback((dir: -1 | 1) => {
    if (!selectedMarks.length) return;
    const sorted = [...selectedMarks].sort((a, b) => a - b);
    const next = dir > 0 ? sorted.find((at) => at > progress + 0.01) ?? sorted[0] : [...sorted].reverse().find((at) => at < progress - 0.01) ?? sorted[sorted.length - 1];
    if (next !== undefined) seekTo(next * plannedDuration);
  }, [selectedMarks, progress, seekTo, plannedDuration]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable],[role="menu"],[role="listbox"],[role="dialog"],[data-sheet]')) {
        if (event.key === 'Escape' && openField) { event.preventDefault(); setOpenField(null); }
        return;
      }
      if (event.key === 'Escape') {
        if (full) { event.preventDefault(); event.stopImmediatePropagation(); setFull(false); return; }
        if (drawingPath) { event.preventDefault(); event.stopImmediatePropagation(); setDrawingPath(false); return; }
        if (openField) { event.preventDefault(); event.stopImmediatePropagation(); setOpenField(null); return; }
        if (swapped && !phone) { event.preventDefault(); event.stopImmediatePropagation(); setSwapped(false); return; }
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      // The camera is flown with these keys, and a button takes Space itself.
      if (target?.closest('[data-camera-surface]') && event.key !== ' ') return;
      if (event.key === ' ' && target?.closest('button,a,summary')) return;
      const k = event.key.toLowerCase();
      if (k === ' ') { event.preventDefault(); play(); }
      else if (k === 'w') { event.preventDefault(); setHandleMode('move'); }
      else if (k === 'e') { event.preventDefault(); setHandleMode('turn'); }
      else if (k === '1') { event.preventDefault(); stageRef.current?.viewFrom('corner'); }
      else if (k === '2') { event.preventDefault(); stageRef.current?.viewFrom('above'); }
      else if (k === '3') { event.preventDefault(); stageRef.current?.viewFrom('side'); }
      else if (k === 'f') { event.preventDefault(); stageRef.current?.goTo(selected); }
      else if (k === 'c') { event.preventDefault(); setSwapped((s) => !s); }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [openField, full, drawingPath, swapped, phone, play, selected]);

  return {
    phone, camera, light, stageRef, recorder, framingModel, framingBlocked,
    setPlan, shownPlace, takeId, kept, forgetKept: () => { forgetTake(takeId); setKept(undefined); },
    selected, setSelected, selectedObject, selectedMarks, keyAtPlayhead, editedKey, setWholeAt,
    swapped, setSwapped, handleMode, setHandleMode, names, setNames, thirds, setThirds,
    full, setFull, comparing, setComparing, setAgainst, compareChoices, other, otherPlan, otherCamera,
    dragMode, setDragMode, drawingPath, setDrawingPath, listOpen, setListOpen: showList,
    firstView: replaced?.view, openField, setOpenField, extending, setExtending, failed, setFailed, retry, tryAgain: () => { setFailed(false); setRetry((count) => count + 1); }, tool, setTool,
    setPreviewPath, showMove, ended, startDrawing, anew, trajectory, pose, framed, measured, movedByHand,
    parsedMove, ownMove, durationSec, progress, busy, pending, here, index, approvedHere,
    inSet, setCameras, setFit, drawnInWay, blockedBySet, wayOut, missing, unplaced, late, withoutSet,
    setPose, buildChoiceTrajectory: choiceTrajectory, applySize, applySide, applyHeight, applyLens,
    onPictureDrag, onPictureWheel, onStageDrag, onStageDrop,
    putHere, leaveOut, toggleObjectVisibility, applySketchFraming, unapprove, deleteCamera,
    putCameraWhereILook, play, snap, addMark, removeMark, stepToMark,
    actAndGoToFrame: async () => { if (await approve()) onGoToFrame(); },
    done: isCurrent && !captureError && !light.dirty && !blockingDirty,
  };
}
