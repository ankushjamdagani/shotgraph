import { Square } from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import type { PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';
import { VirtualCamera } from '../../../canvas/hud/VirtualCamera';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { CompareView } from '../layout/CompareView';
import { OtherCamera } from './OtherCamera';
import { OtherStill } from './OtherStill';
import { PhoneRecorder, type RecordWith } from './PhoneRecorder';
import { SetStage } from './stage/SetStage';
import type { useCameraEditor } from './useCameraEditor';

const ROUND = 'grid size-14 shrink-0 place-items-center rounded-full border-[3px] border-white bg-danger-solid bg-clip-content p-1 text-white transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 motion-reduce:transition-none phone:size-16 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export function CameraStageView({
  project,
  node,
  scene,
  plans,
  planId,
  cameraKey,
  editor,
  smallHost,
  recordBy,
  onRecordingChange,
}: {
  project: FilmProject;
  node: VersionNode;
  scene: VersionNode;
  plans: ShotPlan[];
  planId: string;
  cameraKey: string;
  editor: ReturnType<typeof useCameraEditor>;
  smallHost: HTMLDivElement | null;
  recordBy: RecordWith;
  onRecordingChange: (active: boolean) => void;
}) {
  const {
    phone, camera, stageRef, recorder, setPlan, shownPlace, takeId,
    selected, setSelected, swapped, handleMode, names, thirds, full, setFull,
    comparing, setComparing, setAgainst, compareChoices, other, otherPlan, otherCamera,
    drawingPath, setDrawingPath, failed, setFailed, retry, tryAgain, ended, setPose, pose, tool, setTool, setPreviewPath, trajectory,
    durationSec, onPictureDrag, onPictureWheel, onStageDrag, onStageDrop, firstView,
  } = editor;
  const {
    inUse, recording, plannedDuration, playheadSec, seekRequest, seekTo, path,
    changePath, shotType, moveType, lens, cameraOffset, targetOffset, aperture,
    placeLight, renderConfig, playing, stageLayout, optics, referenceSrc,
    aspectRatio, detailLevel,
  } = camera;
  const onPhone = phone && recording;
  const large = swapped || full || recording;

  return (
    <div data-room-overlay={recording || full || undefined} className={cn(full || onPhone ? 'fixed inset-0 z-50 bg-black' : 'relative size-full')}>
      {comparing && !recording ? (
        <CompareView
          leftName={`Camera ${inUse?.number ?? 1}`}
          left={
            <SetStage
              key={retry}
              stageRef={stageRef} firstView={firstView}
              shotKey={`${project.id}:${node.id}:${planId}:${cameraKey}`}
              blocking={stageLayout}
              detailLevel={detailLevel}
              renderConfig={renderConfig}
              place={shownPlace}
              placeLight={placeLight}
              placePlan={setPlan}
              trajectory={trajectory}
              path={path}
              durationSec={durationSec}
              aspectRatio={aspectRatio}
              swapped
              selected={selected}
              handleMode={handleMode}
              names={names ? 'all' : 'hidden'}
              showThirds={thirds}
              isPlaying={playing}
              seek={seekRequest}
              onSelect={(id) => id && setSelected(id)}
              onProgress={(_, sec) => camera.setPlayheadSec(playing ? Math.round(sec * 100) / 100 : sec)}
              onEnded={ended}
              onUnavailable={setFailed}
            />
          }
          choices={compareChoices}
          value={other ?? ''}
          onChange={setAgainst}
          onStop={() => setComparing(false)}
          note={other === 'sketch' ? 'The sketch is only here to compare. It never moves the camera, and changing it never undoes an approval.' : phone ? 'The other camera is shown as it starts.' : undefined}
          right={
            otherCamera && otherPlan ? (
              phone ? <OtherStill key={otherCamera.id} project={project} node={node} scene={scene} plan={otherPlan} camera={otherCamera} />
                : <OtherCamera key={otherCamera.id} project={project} node={node} scene={scene} plans={plans} plan={otherPlan} camera={otherCamera} sec={playheadSec} />
            ) : (
              <img src={referenceSrc} alt="The sketch of this shot" className="absolute inset-0 size-full object-contain p-2" />
            )
          }
        />
      ) : (
        <>
          <SetStage
            key={retry}
            stageRef={stageRef} firstView={firstView}
            shotKey={`${project.id}:${node.id}:${planId}:${cameraKey}`}
            blocking={stageLayout}
            detailLevel={detailLevel}
            renderConfig={renderConfig}
            place={shownPlace}
            placeLight={placeLight}
            placePlan={setPlan}
            trajectory={trajectory}
            path={path}
            durationSec={durationSec}
            aspectRatio={aspectRatio}
            swapped={large}
            selected={selected}
            handleMode={handleMode}
            names={large || playing || !names ? 'hidden' : 'all'}
            showThirds={thirds && !full}
            isPlaying={playing}
            seek={seekRequest}
            smallHost={phone || full ? null : smallHost}
            onDrawPath={drawingPath ? (points) => { setDrawingPath(false); recorder.current?.draw(points); } : undefined}
            onSelect={(id) => id && setSelected(id)}
            onDrag={onStageDrag}
            onDrop={onStageDrop}
            onPictureDrag={(drag) => { if (drag.phase === 'start' && large) recorder.current?.focus(); onPictureDrag(drag); }}
            onPictureWheel={onPictureWheel}
            onProgress={(_, sec) => camera.setPlayheadSec(playing ? Math.round(sec * 100) / 100 : sec)}
            onEnded={ended}
            onUnavailable={setFailed}
          />
          {/* Always here, because Record, Add mark and Draw ask it. Only a recording takes the pointer; the stage has it otherwise. */}
            <div className={!large ? 'hidden' : cn('absolute inset-0 flex flex-col', !recording && 'pointer-events-none [&_*]:pointer-events-none')}>
              <VirtualCamera
                recorder={recorder}
                bare={{ tool, onTool: setTool, surface: { onPreview: setPreviewPath, onFlown: ({ position, target, fov }) => setPose(pose, { position, target, fov }) } }}
                clean={full}
                fps={project.fps || 24}
                takeId={takeId}
                selected={false}
                reveal={() => {}}
                onStage={() => {}}
                unavailable={failed}
                inspector={null}
                tracks={null}
                sec={playheadSec}
                onPath={changePath}
                recording={recording}
                onRecording={onRecordingChange}
                onSeek={seekTo}
                view={{
                  place: shownPlace, placeLight, path, optics, renderConfig, detailLevel,
                  cameraOffset, targetOffset, shotType, blocking: stageLayout,
                  moveType: moveType as PrevisViewport3DProps['moveType'],
                  durationSec, aspectRatio, lensLabel: lens, apertureLabel: aperture,
                  isPlaying: playing, viewMode: 'viewfinder', seek: seekRequest,
                }}
              />
            </div>
        </>
      )}

      {failed && !recording && <Button className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2" size="sm" variant="secondary" onClick={tryAgain}>Try the 3D view again</Button>}
      {onPhone && <PhoneRecorder recorder={recorder} by={recordBy} sec={playheadSec} duration={plannedDuration} />}
      {recording && !onPhone && (
        <div className="absolute inset-x-0 bottom-4 z-30 flex flex-col items-center gap-2 text-sm text-white">
          <span role="status" className="rounded-md bg-danger px-2 py-1 text-xs font-medium text-white">
            Recording · {Math.max(0, plannedDuration - playheadSec).toFixed(1)}s left
          </span>
          <button type="button" data-room-cancel aria-label="Stop and keep it" onClick={() => recorder.current?.stop()} className={ROUND}>
            <Square aria-hidden className="size-5 fill-current" />
          </button>
          <button type="button" onClick={() => recorder.current?.discard()} className="rounded px-2 text-xs text-white/80 underline underline-offset-4 hover:text-white">
            Stop and throw away
          </button>
        </div>
      )}
      {full && (
        <Button data-room-cancel className="absolute bottom-4 right-4 z-30" size="sm" variant="secondary" onClick={() => setFull(false)}>
          Close full screen
        </Button>
      )}
    </div>
  );
}
