import { sortActionMarks, type ActionMark } from '../../../../../../server/src/domain/generationTiming';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import { cameraFitWords } from '../../../../../../server/src/services/shotCamera/fitWords';
import { cameraProblemWords, type CameraProblem } from '../../../../../../server/src/services/shotCamera/check';
import type { PrevisSpecIssue } from '../../../../../../server/src/services/previsLayout';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import type { CameraFit } from '../../../../../../server/src/services/recheckCameras';
import { AiActionButton } from '../../../ai/AiActionButton';
import type { AiActionState } from '../../../ai/useAiAction';
import { Button } from '../../../ui/button';
import type { NewsItem } from '../layout/News';

export function cameraNewsItems({
  inUse,
  approvedHere,
  withoutSet,
  placeName,
  panelLocationId,
  making,
  makingSet,
  sets,
  pending,
  busy,
  blockedBySet,
  inSet,
  wayOut,
  late,
  actionMarks,
  plannedDuration,
  planChanged,
  isCurrent,
  planChangeNote,
  setChanged,
  setFit,
  setCamerasError,
  setCamerasChecking,
  setCamerasChanges,
  drawnInWay,
  status,
  blockingDirty,
  shotDirty,
  missing,
  unplaced,
  specBlocked,
  specFailure,
  warnings,
  recording,
  kept,
  stagedPlaceRef,
  reach,
  onCameraAction,
  onChangeShot,
  onMakeSet,
  onSeekTo,
  onSetActionMarks,
  onCompareApproved,
  onCheckSetCameras,
  onOpenSet,
  onKeepScene,
  onExtendSet,
  onPutHere,
  onLeaveOut,
  onChangePath,
  onUseKeptRecording,
  onDiscardKeptRecording,
  onSaveStageReach,
  onStageToShot,
  onDiscardStageReach,
}: {
  inUse?: ShotCamera;
  approvedHere?: ShotCamera;
  withoutSet: boolean;
  placeName: string;
  panelLocationId?: string;
  making?: string;
  makingSet: boolean;
  sets: AiActionState;
  pending: boolean;
  busy: boolean;
  blockedBySet: boolean;
  inSet?: { problems: CameraProblem[]; warnings: CameraProblem[] };
  wayOut?: CameraPath;
  late: readonly ActionMark[];
  actionMarks: ActionMark[];
  plannedDuration: number;
  planChanged?: string;
  isCurrent: boolean;
  planChangeNote?: string;
  setChanged: boolean;
  setFit?: CameraFit;
  setCamerasError?: string;
  setCamerasChecking: boolean;
  setCamerasChanges?: string;
  drawnInWay: boolean;
  status: string;
  blockingDirty: boolean;
  shotDirty: boolean;
  missing: readonly { name: string }[];
  unplaced: readonly { name: string; suggest: [number, number, number] }[];
  specBlocked: boolean;
  specFailure?: { reasons: string[] };
  warnings: readonly PrevisSpecIssue[];
  recording: boolean;
  kept?: CameraPath;
  stagedPlaceRef?: { placeId: string; versionId: string };
  reach: number;
  onCameraAction: (path: string, body?: object) => void;
  onChangeShot: () => void;
  onMakeSet: () => void;
  onSeekTo: (sec: number) => void;
  onSetActionMarks: (marks: ActionMark[]) => void;
  onCompareApproved: () => void;
  onCheckSetCameras: () => void;
  onOpenSet: () => void;
  onKeepScene: () => void;
  onExtendSet: () => void;
  onPutHere: (person: { name: string; suggest: [number, number, number] }) => void;
  onLeaveOut: (name: string) => void;
  onChangePath: (path?: CameraPath) => void;
  onUseKeptRecording: (path: CameraPath) => void;
  onDiscardKeptRecording: () => void;
  onSaveStageReach: () => void;
  onStageToShot: () => void;
  onDiscardStageReach: () => void;
}): NewsItem[] {
  const items: NewsItem[] = [];

  if (reach > 0) {
    items.push({
      id: 'stage-reach',
      alert: true,
      title: `This changes ${reach} approved ${reach === 1 ? 'camera' : 'cameras'}`,
      actions: (
        <>
          <Button size="sm" onClick={onSaveStageReach}>Change every shot</Button>
          <Button size="sm" variant="secondary" onClick={onStageToShot}>Only this shot</Button>
          <Button size="sm" variant="ghost" onClick={onDiscardStageReach}>Discard</Button>
        </>
      ),
    });
  }

  if (inUse && withoutSet) {
    items.push({
      id: 'not-in-set',
      alert: true,
      title: 'Not in the 3D set',
      children: `${placeName} has a 3D set now that this camera is not in. A new camera with this framing is placed in it, for you to approve. This one stays.`,
      actions: (
        <Button size="sm" disabled={pending || Boolean(making)} onClick={() => onCameraAction('', { fromPlan: true, like: inUse.id })}>
          Place it in the set
        </Button>
      ),
    });
  }

  if (late.length > 0) {
    items.push({
      id: 'late-marks',
      alert: true,
      title: `${late.map(({ label }) => label || 'A beat').join(', ')} ${late.length === 1 ? 'comes' : 'come'} after the end`,
      children: `The shot is only ${plannedDuration} seconds long.`,
      actions: (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => onSetActionMarks(sortActionMarks(actionMarks.map((mark) => (late.includes(mark) ? { ...mark, atSec: plannedDuration } : mark))))}
        >
          Move to the end
        </Button>
      ),
    });
  }

  if (inSet && inSet.problems.length > 0) {
    items.push({
      id: 'in-set-problems',
      alert: true,
      title: cameraProblemWords(inSet.problems[0]!).replace(/\.$/, ''),
      children: (
        <>
          {inSet.problems.slice(1).map((p) => (
            <p key={p.code + p.who + p.what}>{cameraProblemWords(p)}</p>
          ))}
          <p>Fix this before you approve.</p>
        </>
      ),
      actions: wayOut && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onChangePath(wayOut)}>
          Move it out
        </Button>
      ),
    });
  }

  if (!blockedBySet && specBlocked && specFailure) {
    items.push({
      id: 'spec-blocked',
      alert: true,
      title: 'Fix this before you approve',
      children: specFailure.reasons.map((r) => <p key={r}>{r}</p>),
    });
  }

  if (inUse && !inUse.stagedIn && !withoutSet) {
    items.push({
      id: 'no-set-yet',
      title: !panelLocationId ? 'This shot has no place yet' : makingSet ? `The 3D set of ${placeName} is being made` : 'No set yet',
      children: `You are on a plain floor. Once ${panelLocationId ? placeName : 'its place'} has a 3D set, place this camera in it and approve it again.`,
      actions: !panelLocationId ? (
        <Button size="sm" variant="secondary" onClick={onChangeShot}>Choose a place</Button>
      ) : !makingSet ? (
        <span data-stays><AiActionButton size="sm" action={sets} label="Make the 3D set" onClick={onMakeSet} /></span>
      ) : undefined,
    });
  }

  if (!blockedBySet && inSet?.warnings.length) {
    for (const problem of inSet.warnings) {
      items.push({
        id: `warn-${problem.code}-${problem.who}`,
        title: cameraProblemWords(problem).replace(/\.$/, ''),
        children: 'You can approve it like this.',
        actions: problem.atSec !== undefined ? (
          <Button size="sm" variant="secondary" onClick={() => onSeekTo(problem.atSec!)}>
            Go to {problem.atSec.toFixed(1)}s
          </Button>
        ) : undefined,
      });
    }
  }

  if (inUse && planChanged) {
    items.push({
      id: 'plan-changed',
      title: 'The plan changed',
      children: planChanged,
      actions: (
        <>
          <Button size="sm" variant="secondary" disabled={pending || Boolean(making)} onClick={() => onCameraAction('', { fromPlan: true })}>
            Update the camera
          </Button>
          {!withoutSet && (
            <Button size="sm" variant="secondary" disabled={pending || (blockedBySet && Boolean(approvedHere))} onClick={() => onCameraAction(`/${inUse.id}/keep`)}>
              Keep camera {inUse.number}
            </Button>
          )}
        </>
      ),
    });
  }

  if (inUse && !planChanged && !isCurrent && approvedHere && approvedHere.id !== inUse.id && planChangeNote) {
    items.push({
      id: 'follows-new-plan',
      title: `Camera ${inUse.number} follows the new plan`,
      children: `Camera ${approvedHere.number} is still here.`,
      actions: (
        <>
          <Button size="sm" variant="secondary" onClick={onCompareApproved}>Compare</Button>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => onCameraAction(`/${approvedHere.id}/use`)}>
            Go back to camera {approvedHere.number}
          </Button>
        </>
      ),
    });
  }

  if (!planChanged && setChanged) {
    items.push({
      id: 'set-changed',
      title: 'The 3D set changed',
      children: setCamerasError ? <span role="alert">{setCamerasError}</span>
        : !setFit ? 'This camera was set up in an earlier version. Check that nothing is in its way.'
        : blockedBySet ? setCamerasChanges
        : setFit.fit === 'fits' ? 'Nothing in its picture changed.'
        : setFit.fit === 'unchecked' && setCamerasChecking ? 'Holding it against the detailed set…'
        : <>{cameraFitWords(setFit)}{setFit.fit === 'unchecked' ? '' : drawnInWay ? ' Move the camera, then approve it.' : ' Approve it again if it is right as it is.'}</>,
      actions: (
        <>
          {setFit?.fit === 'fits' && inUse && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => onCameraAction(`/${inUse.id}/keep`)}>
              Keep camera {inUse.number}
            </Button>
          )}
          {(setFit?.fit === 'unchecked' || setCamerasError) && !setCamerasChecking && (
            <Button data-stays size="sm" variant="secondary" onClick={onCheckSetCameras}>Check the camera</Button>
          )}
          <Button size="sm" variant="secondary" disabled={pending || Boolean(making)} onClick={() => onCameraAction('', { fromPlan: true })}>
            Update the camera
          </Button>
          {stagedPlaceRef && <Button size="sm" variant="secondary" onClick={onOpenSet}>Open the 3D set</Button>}
        </>
      ),
    });
  }

  if (status === 'scene' && !withoutSet && !planChanged && !setChanged && !shotDirty) {
    items.push({
      id: 'scene-changed',
      title: 'The scene changed',
      children: 'Something changed since you approved this camera.',
      actions: (
        <Button size="sm" variant="secondary" disabled={pending || blockingDirty || blockedBySet} onClick={onKeepScene}>
          Keep camera
        </Button>
      ),
    });
  }

  if (missing.length > 0) {
    items.push({
      id: 'missing-from-set',
      title: `Needs ${missing.map(({ name }) => name).join(', ')}`,
      children: makingSet ? `The set of ${placeName} is being changed.` : `The set of ${placeName} does not have ${missing.length === 1 ? 'one' : 'these'}.`,
      actions: (
        <>
          {panelLocationId && stagedPlaceRef && !makingSet && (
            <Button size="sm" variant="secondary" onClick={onExtendSet}>Extend the set</Button>
          )}
          <Button size="sm" variant="secondary" onClick={onChangeShot}>Change the shot</Button>
        </>
      ),
    });
  }

  for (const person of unplaced) {
    items.push({
      id: `unplaced-${person.name}`,
      title: `${person.name} has no place yet`,
      children: 'There is a free spot near the others.',
      actions: (
        <>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => onPutHere(person)}>Put {person.name} here</Button>
          <Button size="sm" variant="secondary" disabled={pending || !inUse} onClick={() => onLeaveOut(person.name)}>Leave {person.name} out</Button>
        </>
      ),
    });
  }

  if (isCurrent) {
    for (const issue of warnings) {
      items.push({ id: `issue-${issue.code}`, title: issue.message.replace(/\.$/, '') });
    }
  }

  if (!recording && kept) {
    items.push({
      id: 'kept-recording',
      title: 'A recording was interrupted',
      children: 'It has the part up to where you left.',
      actions: (
        <>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => onUseKeptRecording(kept)}>Use it</Button>
          <Button size="sm" variant="ghost" onClick={onDiscardKeptRecording}>Throw it away</Button>
        </>
      ),
    });
  }

  return items;
}
