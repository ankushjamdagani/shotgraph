import { approvedCameraOf, shotCameraOf } from './shotCameras.js';
import { planById, resolvePlan } from './shotPlan.js';
import { inCut } from './storyboard.js';
import { dialogueFit, fitMessage } from './dialogueFit.js';
import { boardCuts } from './cutContinuity.js';
import type { FilmProject } from '../services/projectService.js';
import { timelineIssues, timelineFrames, framesToSeconds } from './timeline.js';
import { evaluateVideoDelivery } from './timelineSummary.js';
import { classifyTimelineSource } from './videoSources.js';
import { rehearsalPanelAspectRatio, rehearsalPanelIntent } from './rehearsalIntent.js';
import { sameRehearsalDuration } from './shotRehearsal.js';
import { validateScreenplayTiming } from './screenplay.js';
import { shotBundleGaps, type ApprovalStatus } from './shotBundleReadiness.js';

export interface ReadinessItem {
  id: string;
  severity: 'blocker' | 'warning' | 'info';
  category:
    | 'screenplay'
    | 'coverage'
    | 'sources'
    | 'stale'
    | 'continuity'
    | 'audio'
    | 'timeline'
    | 'duration'
    | 'bundle'
    | 'scale';
  message: string;
  nodeId?: string;
  sceneId?: string;
}

export interface ProjectReadinessReport {
  readyForExport: boolean;
  blockerCount: number;
  warningCount: number;
  items: ReadinessItem[];
  limits: {
    maxTimelinePlacements: number;
    maxMotionDurationSec: number;
  };
}

export function evaluateProjectReadiness(project: FilmProject, approvalStatus?: (shot: FilmProject['nodes'][string]) => ApprovalStatus): ProjectReadinessReport {
  const items: ReadinessItem[] = [];
  const nodes = Object.values(project.nodes ?? {});

  const scripts = nodes.filter((n) => n.stage === 'script');
  if (scripts.length === 0) {
    items.push({
      id: 'missing-screenplay',
      severity: 'warning',
      category: 'screenplay',
      message: 'No Script / Screenplay node yet. Add a screenplay or beat sheet before building scenes.',
    });
  } else {
    for (const script of scripts) {
      const scenes = script.artifacts?.scenes;
      if (Array.isArray(scenes) && scenes.length > 0) {
        const report = validateScreenplayTiming(scenes);
        for (const [index, issue] of report.issues.entries()) {
          items.push({
            id: `screenplay-timing:${script.id}:${index}`,
            severity: 'warning',
            category: 'screenplay',
            nodeId: script.id,
            message: `${script.title}: ${issue}`,
          });
        }
      } else if (!script.prompt?.trim() && !script.artifacts?.textContent?.trim()) {
        items.push({
          id: `empty-script:${script.id}`,
          severity: 'info',
          category: 'screenplay',
          nodeId: script.id,
          message: `${script.title} has no screenplay scenes yet.`,
        });
      }
    }
  }

  // Coverage & shots
  const takesByShot = new Set(nodes.flatMap(node =>
    ['real_take', 'motion'].includes(classifyTimelineSource(node)) ? [node.parentId, node.shotId] : []));
  const shots = nodes.filter((n) => n.stage === 'shot');
  const activeCut = project.activeWorkingCutId ? project.timelines?.[project.activeWorkingCutId] : undefined;
  const placedShotIds = new Set((activeCut?.sequence ?? []).map((c) => c.shotId).filter(Boolean));
  for (const scene of project.scenes ?? []) {
    // A planned shot has no Shot node until its camera is approved.
    const planned = nodes.some((n) => (n.stage === 'shot' || (n.stage === 'scene' && n.shotList?.length)) && n.sceneId === scene.id);
    if (!planned) {
      items.push({
        id: `scene-no-shots:${scene.id}`,
        severity: 'warning',
        category: 'coverage',
        sceneId: scene.id,
        message: `${scene.name} has no planned shots.`,
      });
    }
  }
  for (const shot of shots) {
    if (placedShotIds.has(shot.id) && !takesByShot.has(shot.id)) {
      items.push({
        id: `no-real-take:${shot.id}`,
        severity: 'warning',
        category: 'coverage',
        nodeId: shot.id,
        sceneId: shot.sceneId,
        message: `${shot.title} has no real video Take.`,
      });
    }
    // A placed shot that still needs a take must be able to produce a complete video bundle.
    if (placedShotIds.has(shot.id) && !takesByShot.has(shot.id)) {
      for (const gap of shotBundleGaps(project, shot, approvalStatus?.(shot))) {
        items.push({
          id: `bundle:${gap.code}:${shot.id}`,
          severity: 'warning',
          category: 'bundle',
          nodeId: shot.id,
          sceneId: shot.sceneId,
          message: gap.message,
        });
      }
    }
    if (activeCut && !placedShotIds.has(shot.id)) {
      items.push({
        id: `unplaced-shot:${shot.id}`,
        severity: 'info',
        category: 'coverage',
        nodeId: shot.id,
        sceneId: shot.sceneId,
        message: `${shot.title} is assigned on the canvas but not placed in the active cut.`,
      });
    }
    const continuity = shot.continuitySnapshot ?? project.continuityLedger?.entries?.[shot.id];
    if (continuity) {
      const hasIssue = Object.values(continuity.checks ?? {}).some((c) => c === 'issue');
      if (hasIssue) {
        items.push({
          id: `continuity-issue:${shot.id}`,
          severity: 'warning',
          category: 'continuity',
          nodeId: shot.id,
          sceneId: shot.sceneId,
          message: `${shot.title} has a flagged continuity issue in the Continuity Ledger.`,
        });
      }
    }
  }

  const durationsByPrevis = new Map<string, { label: string; duration: number | undefined }[]>();
  const previsShotKey = (previsId: string, planId: string) => `${previsId}:${planId}`;
  for (const [previs, planId] of nodes.filter(node => node.stage === 'previs')
    .flatMap(node => Object.keys(node.previsShots ?? {}).map(id => [node, id] as const))) {
    const camera = shotCameraOf(project, previs, planId);
    const approved = approvedCameraOf(project, previs, planId)?.approvedRehearsal;
    const { planOwner: board, plan: panel } = planById(project, previs.id, planId) ?? {};
    if (!panel || !inCut(panel)) continue;
    const ratio = rehearsalPanelAspectRatio(panel, camera?.camera?.aspectRatio ?? board?.artifacts.metadata?.aspectRatio, project.aspectRatio);
    const intent = rehearsalPanelIntent(panel, ratio, {
      boardRatio: board?.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
    });
    const approvedIntent = approved?.context?.panel;
    durationsByPrevis.set(previsShotKey(previs.id, planId), [
      // A camera may film longer or shorter than planned. Only a length planned after it was made is news.
      ...(camera && sameRehearsalDuration(camera.madeFor.duration, panel.duration) ? [] : [{ label: 'Shot plan', duration: intent.durationSec }]),
      ...(approvedIntent && approvedIntent.signature !== intent.signature &&
        !sameRehearsalDuration(approvedIntent.durationSec, approved?.durationSec)
        ? [{ label: 'Shot plan at approval', duration: approvedIntent.durationSec }]
        : []),
      { label: 'Previs draft', duration: camera?.plannedDurationSec },
      { label: 'Approved rehearsal', duration: approved?.durationSec },
    ]);
  }

  function reportDurationDrift(nodeId: string, values: { label: string; duration: number | undefined }[], id = nodeId) {
    const known = values.filter((value): value is { label: string; duration: number } => value.duration !== undefined);
    if (known.every(value => sameRehearsalDuration(value.duration, known[0]?.duration))) return;
    items.push({
      id: `duration-drift:${id}`,
      severity: 'warning',
      category: 'duration',
      nodeId,
      sceneId: project.nodes[nodeId]?.sceneId,
      message: `Duration drift: ${known.map(({ label, duration }) => `${label} ${Number(duration.toFixed(3))}s`).join(', ')}.`,
    });
  }

  const linkedPrevis = new Set<string>();
  for (const shot of shots) {
    const resolved = resolvePlan(project, shot.id);
    if (resolved && !resolved.previs && inCut(resolved.plan)) {
      reportDurationDrift(shot.id, [
        { label: 'Shot plan', duration: resolved.plan.duration },
        { label: 'Shot plan', duration: shot.plannedDurationSec },
      ]);
      continue;
    }
    const key = resolved?.previs ? previsShotKey(resolved.previs.id, resolved.plan.id) : '';
    const durations = durationsByPrevis.get(key);
    if (!durations) continue;
    linkedPrevis.add(key);
    reportDurationDrift(shot.id, [
      ...durations,
      { label: 'Shot plan', duration: shot.plannedDurationSec },
      { label: 'Shot rehearsal snapshot', duration: shot.sourceRehearsal?.durationSec },
    ]);
  }
  for (const [key, durations] of durationsByPrevis) {
    if (!linkedPrevis.has(key)) reportDurationDrift(key.split(':')[0], durations, key);
  }

  // Stale takes
  for (const node of nodes) {
    if (node.isStale) {
      items.push({
        id: `stale-node:${node.id}`,
        severity: 'warning',
        category: 'stale',
        nodeId: node.id,
        sceneId: node.sceneId,
        message: `${node.title} is stale: ${node.staleReason || 'upstream plan changed.'}`,
      });
    }
  }

  // Timeline blockers
  if (!activeCut || activeCut.sequence.length === 0) {
    items.push({
      id: 'timeline-empty',
      severity: 'blocker',
      category: 'timeline',
      message: 'Active Video cut has no placed clips.',
    });
  } else {
    const docIssues = timelineIssues(activeCut);
    for (const [index, msg] of docIssues.entries()) {
      items.push({
        id: `timeline-issue:${index}`,
        severity: 'blocker',
        category: 'timeline',
        message: msg,
      });
    }
    const delivery = evaluateVideoDelivery(project, activeCut, 'offline_edit');
    if (delivery.blocker) {
      items.push({
        id: delivery.blocker.code,
        severity: 'blocker',
        category: 'sources',
        message: delivery.blocker.message,
      });
    }
    const totalSec = framesToSeconds(timelineFrames(activeCut), activeCut.fps);
    if (activeCut.sequence.length > 800) {
      items.push({
        id: 'scale-near-limit',
        severity: 'info',
        category: 'scale',
        message: `Timeline has ${activeCut.sequence.length}/1000 placements (${Math.round(totalSec)}s). Shotgraph targets single-user short-form to mid-length assemblies.`,
      });
    }
  }

  const blockerCount = items.filter((i) => i.severity === 'blocker').length;
  for (const board of nodes.filter(node => node.stage === 'scene')) {
    for (const issue of dialogueFit(project, board.id)) items.push({
      id: `dialogue-fit-${board.id}-${issue.planId}`, category: 'audio', severity: 'warning', nodeId: board.id,
      message: `${issue.planId} · ${fitMessage(issue)} (${issue.source})`,
    });
    for (const cut of boardCuts(project, board)) {
      const pending = cut.issues.filter(issue => !issue.approved);
      if (pending.length) items.push({
        id: `cut-${board.id}-${cut.fromPlanId}-${cut.toPlanId}`,
        category: 'continuity', severity: 'warning', nodeId: board.id,
        message: `${cut.fromPlanId} → ${cut.toPlanId}: ${pending.map(issue => issue.message).join(' ')}`,
      });
    }
  }
  const warningCount = items.filter((i) => i.severity === 'warning').length;

  return {
    readyForExport: blockerCount === 0,
    blockerCount,
    warningCount,
    items,
    limits: {
      maxTimelinePlacements: 1000,
      maxMotionDurationSec: 3600,
    },
  };
}
