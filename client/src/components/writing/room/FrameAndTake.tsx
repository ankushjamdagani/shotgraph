import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ShotPlan } from '../../../../../server/src/domain/storyboard';
import { takeFlag } from '../../../../../server/src/domain/takeFreshness';
import { variantsOf } from '../../../services/variants';
import type { FilmProject, VersionNode } from '../../../types';
import type { ProjectJob } from '../../activity/projectJobs';
import type { ShotFloatingHudProps } from '../../canvas/hud/ShotFloatingHud';
import { useShotFrames } from '../../canvas/hud/shot/useShotFrames';
import { useShotTakes } from '../../canvas/hud/shot/useShotTakes';
import { useTakeGeneration } from '../../canvas/hud/shot/useTakeGeneration';
import type { coveredLines } from '../shotRoomModel';
import { FrameStep } from './frame/FrameStep';
import { shotFlag } from './shotFlag';
import { TakeStep } from './take/TakeStep';
import { useLastingWords } from './take/useTakeWords';

/** Where the film needs work after this shot, in words, or the way back once nothing does. */
export interface NextInLine {
  /** Goes on from "go" or "Go": "to shot 4". */
  to: string;
  why?: string;
  go: () => void;
}

export interface FrameAndTakeProps {
  project: FilmProject;
  node: VersionNode;
  plan: ShotPlan;
  onUpdateProject: (project: FilmProject) => void;
  onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onOpenCamera: () => void;
  view: 'frame' | 'take';
  onView: (view: 'frame' | 'take') => void;
  next: NextInLine;
  /** The next shot that waits, with its picture. */
  nextWaiting?: ReactNode;
  jobs?: readonly ProjectJob[];
  lines: ReturnType<typeof coveredLines>;
  onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake'];
}

/** What Frame and Take share: the frames, the takes, a take on its way, and what is older than what it was made from. */
export function FrameAndTake({ project, node, plan, view, onView, next, nextWaiting, jobs, lines, onUpdateProject, onMediaDrop, onOpenCamera, onOpenCodeTake, onPlaceTake }: FrameAndTakeProps) {
  const frames = useShotFrames({ project, node, onUpdateProject, onApproved: () => onView('take') });
  const takes = useShotTakes({ project, node, onUpdateProject, onOpenCodeTake });
  const makes = useTakeGeneration({ project, node, onUpdateProject, autoAttach: true });
  // Kept here, so that leaving for Frame does not drop what is not saved yet.
  const lasting = useLastingWords(project, node, onUpdateProject);
  const [which, setWhich] = useState<'start' | 'end'>('start');
  const [takeId, setTakeId] = useState(takes.currentTake?.id);

  // A new take shows itself, and so does the one that was chosen for the film.
  const takeCount = useRef(takes.takes.length);
  useEffect(() => {
    if (takes.takes.length > takeCount.current) {
      setTakeId(takes.takes.at(-1)!.id);
      onView('take');
    }
    takeCount.current = takes.takes.length;
  }, [takes.takes.length]);
  const shownPick = useRef(takes.pickedTakeId);
  useEffect(() => {
    if (takes.pickedTakeId && takes.pickedTakeId !== shownPick.current) setTakeId(takes.pickedTakeId);
    shownPick.current = takes.pickedTakeId;
  }, [takes.pickedTakeId]);

  const frameCounts = useRef({ start: frames.startTakes.length, end: frames.endTakes.length });
  useEffect(() => {
    const now = { start: frames.startTakes.length, end: frames.endTakes.length };
    const added = now.end > frameCounts.current.end ? 'end' : now.start > frameCounts.current.start ? 'start' : undefined;
    frameCounts.current = now;
    if (added) {
      setWhich(added);
      onView('frame');
    }
  }, [frames.startTakes.length, frames.endTakes.length]);

  const shown = takes.visibleTakes.find((take) => take.id === takeId) ?? takes.currentTake;
  // The names its switcher and Edit give them.
  const names = new Map(takes.takes[0] ? variantsOf(project, takes.takes[0]).map((take) => [take.id, take.name]) : []);
  const nameOf = (take: VersionNode) => names.get(take.id) ?? take.title;

  const status = frames.status?.approval.status ?? 'none';
  // Approved means the frame on screen is the one approved. Whether it still fits the plan is the flag's job.
  const approval = status === 'invalid' ? undefined : node.keyframes?.approval;
  const startApproved = Boolean(approval && approval.startFrameId === frames.startWorkingTake?.id);
  const endApproved = Boolean(approval?.endFrameId && approval.endFrameId === frames.endWorkingTake?.id && frames.endWanted);
  const approved = startApproved && (!frames.endWanted || endApproved);
  const flag = shotFlag({
    startApproved,
    rehearsalKind: frames.status?.rehearsal.kind ?? 'adopted',
    approvalStatus: !approved ? 'none' : status === 'incomplete' ? 'stale' : status,
    cameraChanged: approval?.rehearsalId !== node.sourceRehearsal?.id,
    // Without any approved frame there is nothing the take could be older than.
    takeFlag: shown && node.keyframes?.approval ? takeFlag(node, shown) : undefined,
  });

  /** Draws against the newest approved camera, never the one this shot happened to hold. */
  const makeFrame = async (which: 'start' | 'end') => {
    const rehearsal = frames.status?.rehearsal;
    if (rehearsal?.kind === 'update_available' && rehearsal.rehearsalId && !(await takes.updateTakes('pull', rehearsal.rehearsalId))) return;
    await frames.handleGenerate(which);
  };
  const keep = async () => {
    if (!flag || flag.kind === 'rehearsal_outdated') return true;
    if (flag.redoKind === 'frame') return frames.handleKeep();
    return !shown || Boolean(await takes.updateTakes('keep', shown.id));
  };

  if (view === 'frame') return (
    <FrameStep project={project} scene={project.nodes[node.parentId ?? '']} node={node} plan={plan} frames={frames} which={frames.endWanted ? which : 'start'} flag={flag}
      approved={approved} jobs={jobs} lines={lines} next={nextWaiting} onWhich={setWhich} onMake={makeFrame} onKeep={() => void keep()}
      onOpenCamera={onOpenCamera} onTake={() => onView('take')} />
  );
  return (
    <TakeStep project={project} node={node} plan={plan} frames={frames} takes={takes} makes={makes} lasting={lasting} shown={shown} flag={flag} frameApproved={approved} nameOf={nameOf}
      jobs={jobs} lines={lines} next={next} nextWaiting={nextWaiting} onShow={setTakeId} onKeep={keep} onOpenCamera={onOpenCamera} onOpenFrame={() => onView('frame')}
      onOpenCodeTake={onOpenCodeTake} onPlaceTake={onPlaceTake} onMediaDrop={onMediaDrop} onUpdateProject={onUpdateProject} />
  );
}
