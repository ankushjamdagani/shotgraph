import type { ProjectReadinessReport, ReadinessItem } from '../../../../server/src/domain/readiness';
import type { FilmProject } from '../../types';
import type { CastEntry } from '../cast/castModel';
import { CATEGORY, targetNode } from '../project/ChecksChip';
import type { PipelineFlowModel } from './pipelineFlowModel';
import { needsTake } from './sceneSteps';
import { toMakeItems, type LockableStep } from './stepChecks';

export type LeftToDoAction =
  | { kind: 'keep-story'; label: 'Keep' }
  | { kind: 'review-story'; label: 'Review' }
  | { kind: 'keep-script'; label: 'Keep' }
  | { kind: 'review-script'; label: 'Review' }
  | { kind: 'go-next'; label: 'Go'; step: LockableStep; sceneIndex?: number; planId?: string }
  | { kind: 'open-asset'; label: 'Open'; assetId: string }
  | { kind: 'open-cast'; label: 'Open' }
  | { kind: 'open-node'; label: 'Open'; nodeId: string };

export interface LeftToDoRow {
  id: string;
  text: string;
  action?: LeftToDoAction;
  secondaryAction?: LeftToDoAction;
  isNext?: boolean;
  severity?: ReadinessItem['severity'];
  category?: ReadinessItem['category'];
  detail?: string;
}

export interface LeftToDoGroup {
  id: 'changed' | 'make' | 'cast' | 'export';
  title: string;
  rows: LeftToDoRow[];
}

export interface LeftToDoInput {
  project: FilmProject;
  open: Record<LockableStep, boolean>;
  model: PipelineFlowModel;
  filmCast: CastEntry[];
  report: ProjectReadinessReport;
  activeStoryId?: string;
  activeScriptId?: string;
}

const SEVERITY_ORDER: Record<ReadinessItem['severity'], number> = {
  blocker: 0,
  warning: 1,
  info: 2,
};

/** Missing shots, frames and takes are already counted under “To make”. */
const SAID_BY_TO_MAKE = /^(scene-no-shots|no-real-take|bundle:(no_keyframe|keyframe_not_current)):/;

function formatCastNames(entries: CastEntry[], singular: string, plural: string): string {
  const names = entries.map((entry) => entry.asset.name);
  if (names.length === 1) return `${names[0]} ${singular}`;
  if (names.length === 2) return `${names[0]} and ${names[1]} ${plural}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more ${plural}`;
}

/** What an export would miss, counted over the whole film: scenes without shots, shots without takes, voices. */
export function exportGaps(model: PipelineFlowModel, filmCast: CastEntry[]) {
  const unplanned = model.scenes.filter((scene) => scene.sceneNode && !scene.shots.length);
  const waiting = model.scenes.flatMap((scene) => scene.shots.filter(needsTake).map((shot) => ({ sceneIndex: scene.index, shot })));
  const silent = filmCast.filter((entry) => entry.missing.includes('voice'));
  return {
    unplanned: unplanned.length ? { scene: unplanned[0], text: unplanned.length === 1 ? `Scene ${unplanned[0].index + 1} has no shots` : `${unplanned.length} scenes have no shots` } : undefined,
    takes: waiting.length ? { ...waiting[0], text: waiting.length === 1 ? '1 shot needs a take' : `${waiting.length} shots need a take` } : undefined,
    voices: silent.length ? { entries: silent, text: formatCastNames(silent, 'has no voice', 'have no voice') } : undefined,
  };
}

/** Everything left to do in the Linear workspace, grouped in order with empty groups omitted. */
export function leftToDo({
  project,
  open,
  model,
  filmCast,
  report,
  activeStoryId,
  activeScriptId,
}: LeftToDoInput): LeftToDoGroup[] {
  const changedRows: LeftToDoRow[] = [];
  const activeStory = activeStoryId ? project.nodes[activeStoryId] : undefined;
  if (activeStory?.isStale) {
    changedRows.push({
      id: 'changed-story',
      text: 'The idea is newer than the story',
      secondaryAction: { kind: 'keep-story', label: 'Keep' },
      action: { kind: 'review-story', label: 'Review' },
    });
  }
  const activeScript = activeScriptId ? project.nodes[activeScriptId] : undefined;
  if (activeScript?.isStale) {
    changedRows.push({
      id: 'changed-script',
      text: 'The story is newer than the script',
      secondaryAction: { kind: 'keep-script', label: 'Keep' },
      action: { kind: 'review-script', label: 'Review' },
    });
  }
  for (const item of report.items) {
    if (item.category !== 'stale') continue;
    // The active story and script already have their own Keep/Review rows above.
    if (item.nodeId && (item.nodeId === activeStoryId || item.nodeId === activeScriptId)) continue;
    const node = targetNode(project, item);
    changedRows.push({
      id: item.id,
      text: item.message,
      action: node ? { kind: 'open-node', label: 'Open', nodeId: node.id } : undefined,
    });
  }

  const makeRows: LeftToDoRow[] = toMakeItems(open, model).map((item, index) => ({
    id: `make:${item.work ?? item.step}:${item.scene?.index ?? 'film'}:${item.planId ?? ''}`,
    text: item.label,
    isNext: index === 0,
    action: {
      kind: 'go-next',
      label: 'Go',
      step: item.step,
      sceneIndex: item.scene?.index,
      planId: item.planId,
    },
  }));

  const castRows: LeftToDoRow[] = [];
  const noVoice = filmCast.filter((entry) => entry.missing.includes('voice'));
  if (noVoice.length > 0) {
    castRows.push({
      id: 'cast-no-voice',
      text: formatCastNames(noVoice, 'has no voice', 'have no voice'),
      action: noVoice.length === 1
        ? { kind: 'open-asset', label: 'Open', assetId: noVoice[0].asset.id }
        : { kind: 'open-cast', label: 'Open' },
    });
  }
  const noPicture = filmCast.filter((entry) => entry.missing.includes('picture'));
  if (noPicture.length > 0) {
    castRows.push({
      id: 'cast-no-picture',
      text: formatCastNames(noPicture, 'has no picture', 'have no picture'),
      action: noPicture.length === 1
        ? { kind: 'open-asset', label: 'Open', assetId: noPicture[0].asset.id }
        : { kind: 'open-cast', label: 'Open' },
    });
  }

  const exportRows: LeftToDoRow[] = report.items
    .filter((item) => item.category !== 'stale' && !SAID_BY_TO_MAKE.test(item.id))
    .slice()
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    .map((item) => {
      const node = targetNode(project, item);
      const title = node?.title?.trim() || project.scenes.find((scene) => scene.id === item.sceneId)?.name?.trim();
      const detail = [
        CATEGORY[item.category],
        title && !item.message.includes(title) ? title : undefined,
      ].filter(Boolean).join(' · ');
      return {
        id: item.id,
        text: item.message,
        severity: item.severity,
        category: item.category,
        detail,
        action: node ? { kind: 'open-node', label: 'Open', nodeId: node.id } : undefined,
      };
    });

  const groups: LeftToDoGroup[] = [
    { id: 'changed', title: 'Changed since', rows: changedRows },
    { id: 'make', title: 'To make', rows: makeRows },
    { id: 'cast', title: 'Cast and places', rows: castRows },
    { id: 'export', title: 'Before export', rows: exportRows },
  ];
  return groups.filter((group) => group.rows.length > 0);
}
