import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { apiJson } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { textModelEngine, type AiActionState } from '../../../ai/useAiAction';
import { planChangeWords } from '../../../canvas/hud/previs/CameraBar';
import { SetViewer } from '../../../canvas/hud/previs/SetViewer';
import { CHANGED_ELSEWHERE } from '../../../canvas/hud/previs/useCameraDraft';
import { ExtendSetDialog } from '../../../places/ExtendSetDialog';
import { Button } from '../../../ui/button';
import { Popover, PopoverAnchor } from '../../../ui/popover';
import { News } from '../layout/News';
import { RoomLayout } from '../RoomLayout';
import { CameraBar } from './CameraBar';
import { CameraCorner } from './CameraCorner';
import { cameraNewsItems } from './cameraNews';
import { CameraStageView } from './CameraStageView';
import { lightName, type LightDraft } from './cameraLight';
import { CameraPanel } from './panel/CameraPanel';
import { LightFields } from './panel/LightFields';
import { PartPanel } from './panel/PartPanel';
import { SubjectPanel } from './panel/SubjectPanel';
import { PhoneAsks, useRecordWith } from './PhoneRecorder';
import { SceneList } from './SceneList';
import { parseSelectionId, selectionIdForObject, type StageSelectionId } from './stage/stageLogic';
import { StageTools } from './StageTools';
import { useCameraEditor } from './useCameraEditor';

export interface CameraEditorProps {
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

export function CameraEditor(props: CameraEditorProps) {
  const editor = useCameraEditor(props);
  const { project, node, scene, plans, planId, cameraKey, making, setChanged, sets, makingSet, onUpdateProject, onUndo, onGoToFrame, onNoCamera, onChangeShot } = props;
  const {
    phone, camera, light, stageRef, recorder, framingModel, framingBlocked,
    setPlan, kept, forgetKept, selected, setSelected, selectedObject, selectedMarks, keyAtPlayhead,
    swapped, setSwapped, handleMode, setHandleMode, names, setNames, thirds, setThirds,
    full, setFull, comparing, setComparing, setAgainst, compareChoices,
    dragMode, setDragMode, drawingPath, startDrawing, failed, listOpen, setListOpen,
    openField, setOpenField, extending, setExtending,
    progress, busy, pending, here, index, approvedHere,
    inSet, setCameras, setFit, drawnInWay, blockedBySet, wayOut, missing, unplaced, late, withoutSet,
    putHere, leaveOut, toggleObjectVisibility, applySketchFraming, unapprove, deleteCamera,
    putCameraWhereILook, play, snap, addMark, removeMark, stepToMark, actAndGoToFrame, done,
  } = editor;

  const {
    panel, inUse, recording, setRecording, plannedDuration, playheadSec, seekTo,
    changePath, shotsHere, playing, setPlaying, stage, blockingError,
    stageLayout, blockingDirty, failure, post, saveError, dirty, savePlan,
    approving, warnings, specFailure, specBlocked, captureError, approve, viewAspect,
    approvedRehearsal, moveClipState, startMoveClip, status, isCurrent, planChanged,
    cameraAction, stagedPlaceRef, hasPlaceLights, setViewerOpen, shotDirty,
    actionMarks, setActionMarks,
  } = camera;

  const [smallHost, setSmallHost] = useState<HTMLDivElement | null>(null);
  const recordWith = useRecordWith();
  const [asking, setAsking] = useState(false);
  const wasSwapped = useRef(swapped);

  const panelLocationId = panel.locationId;
  const placeName = project.assets?.[panelLocationId ?? '']?.name ?? 'this place';

  const makeSet = async () => {
    try {
      const engine = textModelEngine(sets.model?.id);
      if (!panelLocationId || !engine) throw new Error(sets.unavailableReason || 'Choose a model for making 3D sets first.');
      await apiJson(`/api/projects/${project.id}/built-places/plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        body: JSON.stringify({ assetIds: [panelLocationId], engine }),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The 3D set could not be made.');
    }
  };

  const startRecording = () => {
    wasSwapped.current = swapped;
    // The recorder takes the keys at once, so its surface has to be there.
    flushSync(() => { setSwapped(true); setPlaying(false); });
    recorder.current?.record();
  };
  const pressRecord = () => (phone && recordWith.mustAsk() ? setAsking(true) : startRecording());

  const handleRecordingChange = (active: boolean) => {
    setRecording(active);
    if (!active) setSwapped(wasSwapped.current);
  };

  const [sheetOpen, setSheetOpen] = useState(false);
  const selectRow = (id: StageSelectionId) => {
    setSelected(id);
    if (phone) setSheetOpen(false);
  };

  const addNewObject = (kind: 'actor' | 'prop', assetId?: string) => {
    const objects = stageLayout?.objects ?? [];
    const asset = assetId ? project.assets?.[assetId] : undefined;
    const word = kind === 'actor' ? 'Person' : 'Thing';
    let number = 1;
    while (objects.some(({ name }) => name === `${word} ${number}`)) number += 1;
    const beside = objects.find(isPerformer)?.position ?? [0, 0, 0];
    const size: PrevisObject['size'] = kind === 'actor' ? [0.5, 1.8, 0.4] : [0.4, 0.4, 0.4];
    const created: PrevisObject = {
      id: crypto.randomUUID(),
      name: asset?.name ?? `${word} ${number}`,
      ...(asset ? { subjectId: asset.id } : {}),
      kind, shape: 'box', color: '#94a3b8',
      position: [beside[0] + 1, size[1] / 2, beside[2]], size,
    };
    stage.change({ ...(stageLayout ?? { objects: [] }), objects: [...objects, created] });
    selectRow(selectionIdForObject(created));
  };

  const restoreSubject = (assetId: string) => {
    const unplacedMatch = unplaced.find((u) => project.assets?.[assetId]?.name === u.name);
    if (unplacedMatch) putHere(unplacedMatch);
    else addNewObject('actor', assetId);
  };

  const parsedSel = parseSelectionId(selected);
  const selectedPart = parsedSel.kind === 'part' ? setPlan?.objects.find((o) => o.id === parsedSel.key) : undefined;

  const newsItems = cameraNewsItems({
    inUse, approvedHere, withoutSet, placeName, panelLocationId, making, makingSet, sets,
    pending, busy, blockedBySet, inSet, wayOut, late, actionMarks, plannedDuration,
    planChanged, isCurrent,
    planChangeNote: approvedHere ? planChangeWords(approvedHere, panel) : undefined,
    setChanged, setFit, setCamerasError: setCameras.error, setCamerasChecking: setCameras.checking,
    setCamerasChanges: setCameras.list?.changes, drawnInWay, status, blockingDirty, shotDirty,
    missing, unplaced, specBlocked, specFailure, warnings, recording, kept, stagedPlaceRef,
    reach: stage.reach,
    onCameraAction: (p, b) => void cameraAction(p, b),
    onChangeShot, onMakeSet: () => void makeSet(), onSeekTo: seekTo, onSetActionMarks: setActionMarks,
    onCompareApproved: () => { if (approvedHere) { setAgainst(approvedHere.id); setComparing(true); } },
    onCheckSetCameras: setCameras.retry, onOpenSet: () => setViewerOpen(true),
    onKeepScene: () => void post('keep'), onExtendSet: () => setExtending(true),
    onPutHere: putHere, onLeaveOut: (name) => void leaveOut(name), onChangePath: changePath,
    onUseKeptRecording: (k) => { changePath(k); forgetKept(); }, onDiscardKeptRecording: forgetKept,
    onSaveStageReach: () => void stage.save(), onStageToShot: stage.toShot, onDiscardStageReach: stage.discard,
  });

  const mustFix = withoutSet ? 'This camera is not in the 3D set.'
    : late.length > 0 ? 'A moment comes after the end of the shot.'
    : blockedBySet ? `${inSet!.problems[0]!.code === 'camera.in_solid' ? 'Camera is inside something' : 'Camera is blocked'}.`
    : specBlocked ? specFailure?.reasons[0]
    : light.dirty ? 'Save or discard the light changes first.'
    : blockingDirty ? 'Save or discard the scene changes first.'
    : undefined;

  const sceneList = (
    <SceneList
      project={project} panel={panel} layout={stageLayout} setPlan={phone ? undefined : setPlan} selected={selected}
      lightName={lightName(light.rig)} hasSun={Boolean(light.rig?.sun)} hasSet={Boolean(stagedPlaceRef)}
      disabled={busy} onSelect={selectRow} onGoTo={(id) => { selectRow(id); stageRef.current?.goTo(id); }}
      onHideList={() => phone ? setSheetOpen(false) : setListOpen(false)} onToggleObject={toggleObjectVisibility}
      onRestoreSubject={restoreSubject} onAddNew={addNewObject} onExtendSet={() => { setSheetOpen(false); setExtending(true); }}
    />
  );

  const toggleField = (id: string) => setOpenField((cur) => (cur === id ? null : id));

  return (
    <>
      <RoomLayout
        scene={!phone && !recording && !full && listOpen ? sceneList : undefined}
        stage={
          <CameraStageView
            project={project} node={node} scene={scene} plans={plans} planId={planId}
            cameraKey={cameraKey} editor={editor} smallHost={smallHost}
            recordBy={recordWith.by} onRecordingChange={handleRecordingChange}
          />
        }
        tools={!recording && !full && !comparing ? (
          <StageTools
            scene={sceneList} sheetOpen={sheetOpen} onSheetOpen={setSheetOpen}
            handleMode={handleMode} names={names} thirds={thirds} swapped={swapped}
            hasSet={Boolean(stagedPlaceRef)} listOpen={listOpen}
            onHandleMode={setHandleMode} onViewFrom={(preset) => stageRef.current?.viewFrom(preset)}
            onGoToSelected={() => stageRef.current?.goTo(selected)} onCameraWhereILook={putCameraWhereILook}
            onToggleNames={() => setNames((n) => !n)} onToggleThirds={() => setThirds((t) => !t)}
            onOpenSet={() => setViewerOpen(true)} onShowList={() => setListOpen(true)}
            onSwap={() => setSwapped((s) => !s)} dragMode={dragMode} onDragMode={setDragMode}
          />
        ) : undefined}
        corner={!recording && !full ? (
          <CameraCorner
            smallHostRef={setSmallHost} swapped={swapped} viewAspect={viewAspect} dragMode={dragMode}
            onDragMode={setDragMode} cameraNumber={inUse?.number ?? 1} index={Math.max(0, index)}
            count={Math.max(1, here.length)} approvedHere={approvedHere} isCurrent={isCurrent} approved={Boolean(approvedHere && approvedHere.id === inUse?.id)}
            hasSet={Boolean(stagedPlaceRef)} hasCompare={compareChoices.length > 0} pending={pending}
            making={making} lightDirty={light.dirty} withoutSet={withoutSet} panel={panel}
            framingModel={framingModel} framingBlocked={framingBlocked}
            onStepCamera={(by) => { const to = here[index + by]; if (to) void cameraAction(`/${to.id}/use`); }}
            onSwap={() => setSwapped((s) => !s)} onCompare={() => setComparing(true)} onFull={() => setFull(true)}
            onOpenSet={() => setViewerOpen(true)} onTryAnother={() => inUse && void cameraAction('', { copyOf: inUse.id })}
            onRetakePictures={() => void approve()} onUndo={onUndo} onFromPlan={() => void cameraAction('', { fromPlan: true })}
            onApplySketchFraming={() => void applySketchFraming()} onNoCamera={!approvedRehearsal ? onNoCamera : undefined}
            onUnapprove={() => void unapprove()} onDeleteCamera={() => void deleteCamera()}
          />
        ) : undefined}
        playBar={!recording && !full && (
          <Popover open={asking} onOpenChange={setAsking}>
            <PopoverAnchor asChild>
              <div>
                <CameraBar
                  playing={playing} sec={playheadSec} duration={plannedDuration || 0} disabled={recording || failed}
                  marks={selectedMarks} onMark={selected === 'camera' || selected === 'target' ? keyAtPlayhead >= 0 : false}
                  isCameraSelected={selected === 'camera' || selected === 'target'}
                  isPersonSelected={selectedObject?.kind === 'actor'} drawingPath={drawingPath}
                  onPlay={play} onSeek={seekTo} onStepMark={stepToMark} onAddMark={addMark}
                  onRemoveMark={removeMark} onToggleDrawPath={startDrawing} onRecord={pressRecord}
                />
              </div>
            </PopoverAnchor>
            <PhoneAsks
              onTurn={() => void recordWith.ask().then((yes) => { setAsking(false); if (yes) startRecording(); })}
              onFingers={() => { recordWith.choose('fingers'); setAsking(false); startRecording(); }}
            />
          </Popover>
        )}
        fields={!recording && (
          selected === 'camera' || selected === 'target' ? <CameraPanel editor={editor} />
            : selectedObject ? (
              <SubjectPanel
                project={project} stage={stage} object={selectedObject} changed={Boolean(selectedObject.id && inUse?.changes?.items?.[selectedObject.id])} progress={progress}
                duration={plannedDuration} inSet={Boolean(stagedPlaceRef)} shotsHere={shotsHere}
                disabled={busy} openField={openField} onToggleField={toggleField}
                onNextMark={() => stepToMark(1)} snap={snap}
              />
            )
            : (selected === 'mood' || selected === 'sun') ? (
              <LightFields
                kind={selected} node={node} locationId={panelLocationId} light={light}
                shotsHere={shotsHere} hasLamps={hasPlaceLights} disabled={busy}
                openField={openField} onToggleField={toggleField} snap={snap}
              />
            )
            : selectedPart ? <PartPanel part={selectedPart} onOpenSet={() => setViewerOpen(true)} />
            : <CameraPanel editor={editor} />
        )}
        status={!recording && (
          <>
            {captureError && <p role="alert" className="text-xs text-danger">{captureError} <button type="button" className="underline" onClick={() => void actAndGoToFrame()}>Retry</button></p>}
            {saveError && <p role="alert" className="text-xs text-danger">{saveError} <button type="button" className="underline" onClick={() => void savePlan(saveError === CHANGED_ELSEWHERE)}>Retry</button></p>}
            {blockingError && <p role="alert" className="text-xs text-danger">{blockingError} <button type="button" className="underline" onClick={() => void stage.save()}>Retry</button></p>}
            {failure && <p role="alert" className="text-xs text-danger">{failure.message} <button type="button" className="underline" onClick={failure.retry}>Retry</button></p>}
            {isCurrent && approvedRehearsal && (moveClipState?.kind === 'waiting' || moveClipState?.kind === 'working') && (
              <p role="status" className="text-xs text-text-secondary">
                Saving the move clip… {Math.round((moveClipState.kind === 'working' ? moveClipState.progress : 0) * 100)}%
              </p>
            )}
            {isCurrent && moveClipState?.kind === 'failed' && (
              <p role="alert" className="text-xs text-danger">
                {moveClipState.message} <button type="button" className="underline" onClick={startMoveClip}>Retry</button>
              </p>
            )}
            <News items={phone && recordWith.refused ? [...newsItems, { id: 'phone-motion', title: recordWith.refused }] : newsItems} />
          </>
        )}
        action={!recording && (
          <div className="flex items-center gap-2">
            {mustFix && !done && <span className="text-xs text-danger">{mustFix}</span>}
            {!phone && !approvedRehearsal && onNoCamera && (
              <Button variant="ghost" disabled={pending || dirty || blockingDirty} onClick={onNoCamera}>No camera needed</Button>
            )}
            {done ? (
              <Button disabled={pending || dirty} onClick={onGoToFrame}>Go to the frame</Button>
            ) : (
              <Button
                disabled={pending || failed || blockingDirty || light.dirty || specBlocked || blockedBySet || withoutSet || late.length > 0}
                onClick={() => void actAndGoToFrame()}
              >
                {approving ? 'Approving…' : 'Approve, go to the frame'}
              </Button>
            )}
          </div>
        )}
      />
      {extending && panelLocationId && stagedPlaceRef && (
        <ExtendSetDialog
          project={project} placeId={stagedPlaceRef.placeId} locationId={panelLocationId}
          needs={missing.map(({ name }) => name)} onClose={() => setExtending(false)}
        />
      )}
      <SetViewer project={project} label={panel.label} camera={camera} onUpdateProject={onUpdateProject} />
    </>
  );
}
