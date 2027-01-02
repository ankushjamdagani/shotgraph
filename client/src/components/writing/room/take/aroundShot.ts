import { activeScenes, activeShot, activeTake } from '../../../../../../server/src/domain/activeChoices';
import { alignedSourceStart } from '../../../../../../server/src/domain/generationTiming';
import { approvedKeyframes } from '../../../../../../server/src/domain/shotBundleReadiness';
import { inCut, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';

export type AroundPiece =
  | {
      kind: 'video';
      shotLabel: string;
      mediaUrl: string;
      startSec: number;
      endSec: number;
      durationSec: number;
    }
  | {
      kind: 'still';
      shotLabel: string;
      mediaUrl: string;
      durationSec: number;
    };

export interface AroundShotResult {
  before?: AroundPiece;
  after?: AroundPiece;
  buttonLabel?: string;
}

const SNIPPET_SEC = 1.5;

function workingPicture(shot: VersionNode | undefined, which: 'start' | 'end'): string | undefined {
  const keys = shot?.keyframes;
  const list = keys?.takes.filter((frame) => frame.which === which) ?? [];
  return (list.find((frame) => frame.id === keys?.selection[`${which}FrameId`]) ?? list.at(-1))?.mediaUrl;
}

function neighbourPiece(
  project: FilmProject,
  board: VersionNode,
  plan: ShotPlan,
  shotLabel: string,
  side: 'before' | 'after',
): AroundPiece | undefined {
  const shot = activeShot(project, board.id, plan.id);
  const take = activeTake(project, shot?.id);
  const fps = project.fps || 24;
  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];

  if (take?.artifacts.mediaUrl) {
    const rawDuration = Number(take.artifacts.metadata?.durationSec);
    const mediaSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : (plan.duration ?? 3);
    const clip = cut?.sequence.find((entry) => entry.shotId === shot?.id);
    const clipFps = cut?.fps || fps;
    const clipStart = clip
      ? clip.sourceStartSec
      : alignedSourceStart(take, Math.round((plan.duration ?? 3) * fps), fps, mediaSec).sourceStartSec;
    const clipDur = clip ? clip.frames / clipFps : Math.min(mediaSec - clipStart, plan.duration ?? mediaSec);
    const clipEnd = Math.min(mediaSec, clipStart + clipDur);

    const startSec = side === 'before' ? Math.max(clipStart, clipEnd - SNIPPET_SEC) : clipStart;
    const endSec = side === 'before' ? clipEnd : Math.min(clipEnd, clipStart + SNIPPET_SEC);
    const durationSec = Math.max(0.1, Number((endSec - startSec).toFixed(3)));
    return {
      kind: 'video',
      shotLabel,
      mediaUrl: take.artifacts.mediaUrl,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      durationSec,
    };
  }

  const approved = approvedKeyframes(shot);
  const stillUrl =
    side === 'before'
      ? (approved?.end?.mediaUrl ??
        approved?.start?.mediaUrl ??
        (shot?.keyframes?.endFrame === 'wanted' ? workingPicture(shot, 'end') : undefined) ??
        workingPicture(shot, 'start'))
      : (approved?.start?.mediaUrl ?? workingPicture(shot, 'start'));

  if (!stillUrl) return undefined;
  return {
    kind: 'still',
    shotLabel,
    mediaUrl: stillUrl,
    durationSec: SNIPPET_SEC,
  };
}

/**
 * Finds the shot before and after `plan` in the order of the cut in use, and builds the
 * 1.5 s preview pieces and button label ("Play with 1.1 and 1.3"). Neighbours with neither
 * a take nor an approved/working frame are left out.
 */
export function aroundShot(
  project: FilmProject,
  sceneNode: VersionNode,
  plan: ShotPlan,
): AroundShotResult {
  const order = (board: VersionNode) => project.scenes.find((scene) => scene.id === board.sceneId)?.order ?? Infinity;
  const boards = activeScenes(project, sceneNode.parentId ?? '');
  if (!boards.some((board) => board.id === sceneNode.id)) boards.push(sceneNode);
  const orderedBoards = [...boards].sort((a, b) => order(a) - order(b));

  const stops = orderedBoards.flatMap((board, sceneIndex) =>
    (board.shotList ?? []).filter(inCut).map((entry, shotIndex) => ({
      board,
      plan: entry,
      label: `${sceneIndex + 1}.${shotIndex + 1}`,
    })),
  );

  const index = stops.findIndex(
    (stop) =>
      stop.board.id === sceneNode.id &&
      (stop.plan.id === plan.id || (Boolean(plan.coverageGroupId) && stop.plan.coverageGroupId === plan.coverageGroupId)),
  );
  if (index < 0) return {};

  const beforeStop = index > 0 ? stops[index - 1] : undefined;
  const afterStop = index < stops.length - 1 ? stops[index + 1] : undefined;

  const before = beforeStop ? neighbourPiece(project, beforeStop.board, beforeStop.plan, beforeStop.label, 'before') : undefined;
  const after = afterStop ? neighbourPiece(project, afterStop.board, afterStop.plan, afterStop.label, 'after') : undefined;

  const labels = [before?.shotLabel, after?.shotLabel].filter((label): label is string => Boolean(label));
  return {
    before,
    after,
    buttonLabel: labels.length ? `Play with ${labels.join(' and ')}` : undefined,
  };
}
