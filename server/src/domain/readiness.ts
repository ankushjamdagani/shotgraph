import type { FilmProject } from '../services/projectService.js';
import { timelineIssues, timelineFrames, framesToSeconds } from './timeline.js';
import { validateScreenplayTiming } from './screenplay.js';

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
    scope: string;
  };
}

export function evaluateProjectReadiness(project: FilmProject): ProjectReadinessReport {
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
      const screenplay = script.artifacts?.metadata?.screenplay;
      if (screenplay && Array.isArray(screenplay.scenes)) {
        const report = validateScreenplayTiming(screenplay);
        for (const issue of report.issues) {
          items.push({
            id: `screenplay-timing:${script.id}:${issue.slice(0, 24)}`,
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
          message: `${script.title} has no dialogue or visual action yet.`,
        });
      }
    }
  }

  // Coverage & shots
  const shots = nodes.filter((n) => n.stage === 'shot');
  const activeCut = project.activeWorkingCutId ? project.timelines?.[project.activeWorkingCutId] : undefined;
  const placedShotIds = new Set((activeCut?.sequence ?? []).map((c) => c.shotId).filter(Boolean));
  for (const scene of project.scenes ?? []) {
    const sceneShots = shots.filter((s) => s.sceneId === scene.id);
    if (sceneShots.length === 0) {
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

  // Voice controllers without selected takes
  for (const node of nodes) {
    if (node.type === 'gen.voice' && !node.voiceController?.selectedTakeId) {
      items.push({
        id: `voice-no-take:${node.id}`,
        severity: 'warning',
        category: 'audio',
        nodeId: node.id,
        message: `Voice controller "${node.title}" has no generated Voice Take selected.`,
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
    for (const msg of docIssues) {
      items.push({
        id: `timeline-issue:${msg.slice(0, 24)}`,
        severity: 'blocker',
        category: 'timeline',
        message: msg,
      });
    }
    for (const clip of activeCut.sequence) {
      if (!clip.sourceId) {
        items.push({
          id: `missing-source:${clip.id}`,
          severity: 'blocker',
          category: 'sources',
          nodeId: clip.shotId,
          sceneId: clip.sceneId,
          message: `Timeline placement "${project.nodes[clip.shotId ?? '']?.title ?? clip.id}" has no selected Video or Motion Take.`,
        });
      } else {
        const src = project.nodes[clip.sourceId];
        if (!src || (!src.artifacts?.mediaUrl && src.type !== 'source.motion')) {
          items.push({
            id: `missing-media:${clip.sourceId}`,
            severity: 'blocker',
            category: 'sources',
            nodeId: clip.sourceId,
            message: `${src?.title ?? clip.sourceId} has no rendered or imported media file.`,
          });
        }
      }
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
  const warningCount = items.filter((i) => i.severity === 'warning').length;

  return {
    readyForExport: blockerCount === 0,
    blockerCount,
    warningCount,
    items,
    limits: {
      maxTimelinePlacements: 1000,
      maxMotionDurationSec: 3600,
      scope: 'Local single-user studio; H.264 8-bit MP4 / ProRes 422 HQ 10-bit MOV & FCPXML v1.10 NDF handoff.',
    },
  };
}
