import type { ScriptBeat } from './screenplay.js';
import { filmedPlan } from './reframe.js';
import { inCut } from './storyboard.js';
import { beatsForPanel, DIALOGUE_TRAILING_PAUSE_SEC, lineLengthSec } from './beatTiming.js';
import { frameRate, framesToSeconds } from './timeline.js';
import { preferredDialogueTake } from './voiceContracts.js';
import type { FilmProject } from '../services/projectService.js';
import type { ShotPlan } from './storyboard.js';

export interface DialogueFitIssue {
  planId: string;
  needSec: number;
  haveSec: number;
  source: 'take' | 'estimate';
}

export function fitDuration(seconds: number, fps: number) {
  return framesToSeconds(Math.ceil(seconds * frameRate(fps) - 1e-8), fps);
}

export function spokenLength(panel: ShotPlan, elements: readonly ScriptBeat[]) {
  let needSec = 0, pause = 0;
  let source: DialogueFitIssue['source'] = 'take';
  for (const beat of beatsForPanel(panel, elements)) {
    if (beat.kind !== 'dialogue') continue;
    const take = preferredDialogueTake(beat);
    if (!take?.durationSec) source = 'estimate';
    needSec += pause + lineLengthSec(beat, take);
    pause = DIALOGUE_TRAILING_PAUSE_SEC;
  }
  return { needSec, source };
}

export function dialogueFit(project: Pick<FilmProject, 'nodes' | 'assets' | 'fps'>, sceneNodeId: string,
  panels: readonly ShotPlan[] = project.nodes[sceneNodeId]?.shotList ?? []): DialogueFitIssue[] {
  const scene = project.nodes[sceneNodeId];
  const script = project.nodes[scene?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(entry => entry.id === scene.artifacts.scriptSceneId);
  if (!screenplay) return [];
  return panels.filter(inCut).flatMap((panel): DialogueFitIssue[] => {
    const { needSec, source } = spokenLength(panel, screenplay.elements);
    const haveSec = filmedPlan(project, sceneNodeId, panel).duration ?? 4;
    return needSec - haveSec > 1 / frameRate(project.fps) + 1e-8
      ? [{ planId: panel.id, needSec, haveSec, source }] : [];
  });
}

export function fitMessage(issue: DialogueFitIssue) {
  return `line needs ${issue.needSec.toFixed(1)} s, panel is ${issue.haveSec.toFixed(1)} s`;
}
