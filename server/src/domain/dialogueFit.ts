import { inCut } from './storyboard.js';
import { beatsForPanel, DIALOGUE_TRAILING_PAUSE_SEC, lineLengthSec } from './beatTiming.js';
import { frameRate, framesToSeconds } from './timeline.js';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from './voiceContracts.js';
import type { FilmProject } from '../services/projectService.js';
import type { StoryboardPanel } from './storyboard.js';

export interface DialogueFitIssue {
  panelId: string;
  needSec: number;
  haveSec: number;
  source: 'take' | 'estimate';
}

export function fitDuration(seconds: number, fps: number) {
  return framesToSeconds(Math.ceil(seconds * frameRate(fps) - 1e-8), fps);
}

export function dialogueFit(project: Pick<FilmProject, 'nodes' | 'assets' | 'fps'>, boardId: string,
  panels: readonly StoryboardPanel[] = project.nodes[boardId]?.storyboardPanels ?? []): DialogueFitIssue[] {
  const scene = project.nodes[project.nodes[boardId]?.parentId ?? ''];
  const script = project.nodes[scene?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(entry => entry.id === scene.artifacts.scriptSceneId);
  if (!screenplay) return [];
  const controller = Object.values(project.nodes).find(node => {
    const source = node.voiceController?.source;
    return source?.mode === 'linked-scene' && source.sceneNodeId === scene.id && source.scriptSceneId === screenplay.id;
  })?.voiceController;
  return panels.filter(inCut).flatMap((panel): DialogueFitIssue[] => {
    let needSec = 0, pause = 0;
    let source: DialogueFitIssue['source'] = 'take';
    for (const beat of beatsForPanel(panel, screenplay.elements)) {
      if (beat.kind !== 'dialogue') continue;
      const line = controller?.lines?.find(entry => entry.elementId === beat.id);
      const take = controller && line && line.text?.trim() === beat.line.trim() &&
        isCurrentLineTake(line, resolveLineVoiceSettings(controller.settings, line, project.assets))
        ? selectedLineTake(line) : undefined;
      if (!take?.durationSec) source = 'estimate';
      needSec += pause + lineLengthSec(beat, take);
      pause = line?.pauseSec ?? DIALOGUE_TRAILING_PAUSE_SEC;
    }
    const haveSec = panel.duration ?? 4;
    return needSec - haveSec > 1 / frameRate(project.fps) + 1e-8
      ? [{ panelId: panel.id, needSec, haveSec, source }] : [];
  });
}

export function fitMessage(issue: DialogueFitIssue) {
  return `line needs ${issue.needSec.toFixed(1)} s, panel is ${issue.haveSec.toFixed(1)} s`;
}
