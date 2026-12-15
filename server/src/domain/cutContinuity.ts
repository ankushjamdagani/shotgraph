import type { FilmProject, RehearsalSnapshot, VersionNode } from '../services/projectService.js';
import { previsSubjectKey } from '../services/previsLayout.js';
import { currentGenerationRehearsal, rehearsalCameraFrames } from '../services/rehearsalContext.js';
import { plannedDirections, resolvePrevisCameraSubjects } from './previs/camera.js';
import { isStillTravel, shotSpecFromPanel, type SpecLook, type SpecTravel } from './shotSpec.js';
import type { StoryboardPanel } from './storyboard.js';
import { selectedPanelPrevis } from './variantFamilies.js';

type Break = NonNullable<StoryboardPanel['continuityBreaks']>[number];
export interface ScreenFacts {
  panelId: string;
  lead?: string;
  look: SpecLook | 'away' | 'unknown';
  lookTarget?: string;
  travelState: 'still' | 'moving' | 'unknown';
  travel?: SpecTravel;
  source: 'panel' | 'rehearsal';
}

export interface CutIssue {
  kind: Break['kind'];
  fromPanelId: string;
  toPanelId: string;
  factsFingerprint: string;
  message: string;
  approved?: Break;
}

// Screen-left/right only when the lateral component dominates (more than 30° off the lens axis); a diagonal
// approach to camera is not a left-right move, and calling it one would flag false reversals.
function lateral(value: number) {
  return value >= 0.5 ? 'L->R' : value <= -0.5 ? 'R->L' : undefined;
}

/** Plan once for both ends. Only pass generation-current snapshots. */
export function screenFactsForPanel(
  panel: StoryboardPanel, rehearsal?: RehearsalSnapshot, leadName?: string, plan = rehearsalCameraFrames,
) {
  const spec = shotSpecFromPanel(panel);
  const layout = rehearsal?.blocking;
  const lead = resolvePrevisCameraSubjects(layout)[0];
  const frames = rehearsal && plan(rehearsal);
  const endpoint = (incoming: boolean): ScreenFacts => {
    const base = { panelId: panel.id, lookTarget: spec.lookTarget };
    const sample = layout && (incoming ? plannedDirections(layout, frames, 0, 0.25, 0) : plannedDirections(layout, frames, 0.75, 1, 1));
    if (!sample || !lead) return {
      ...base, source: 'panel', lead: leadName ?? panel.subjectAssetIds?.[0],
      look: spec.look ?? 'unknown', travel: spec.travel,
      travelState: spec.travel ? 'moving' : isStillTravel(panel.travel) ? 'still' : 'unknown',
    };
    const { screenTravel, travelDepth, screenLook, lookDepth } = sample;
    return {
      ...base, source: 'rehearsal', lead: lead.name,
      look: lateral(screenLook) ?? (lookDepth >= 0.5 ? 'to_camera' : lookDepth <= -0.5 ? 'away' : 'unknown'),
      travelState: sample.moving ? 'moving' : 'still',
      travel: screenTravel === undefined ? undefined : lateral(screenTravel)
        ?? (travelDepth >= 0.5 ? 'toward_camera' : travelDepth <= -0.5 ? 'away_from_camera' : undefined),
    };
  };
  return { incoming: endpoint(true), outgoing: endpoint(false) };
}

const horizontal = (value?: string) => value === 'L->R' || value === 'R->L';
const key = (value?: string) => previsSubjectKey(value ?? '').replace(/^the /, '');

export function cutIssues(facts: ScreenFacts[], panels: StoryboardPanel[]): CutIssue[] {
  const issues: CutIssue[] = [];
  for (let i = 1; i < facts.length; i++) {
    const a = facts[i - 1], b = facts[i];
    const same = key(a.lead) && key(a.lead) === key(b.lead);
    const factsFingerprint = JSON.stringify([a, b]);
    const add = (kind: Break['kind'], message: string) => {
      const approved = panels[i]?.continuityBreaks?.find(entry => entry.kind === kind &&
        entry.fromPanelId === a.panelId && entry.factsFingerprint === factsFingerprint);
      issues.push({ kind, message, fromPanelId: a.panelId, toPanelId: b.panelId, factsFingerprint, approved });
    };
    if (same && horizontal(a.travel) && horizontal(b.travel) && a.travel !== b.travel) {
      add('travel', `${a.lead} reverses screen direction from ${a.travel} to ${b.travel}.`);
    }
    if (!horizontal(a.look) || !horizontal(b.look)) continue;
    if (same && a.travelState === 'still' && b.travelState === 'still' && a.look !== b.look) {
      add('look', `${a.lead} looks the opposite way across the cut.`);
    }
    if (!same && a.lead && b.lead && a.look === b.look &&
      (key(a.lookTarget) === key(b.lead) || key(b.lookTarget) === key(a.lead))) {
      add('look', `${a.lead} and ${b.lead} look the same way and will not appear to look at each other.`);
    }
  }
  return issues;
}

export function boardCuts(project: FilmProject, board: VersionNode, plan = rehearsalCameraFrames) {
  const panels = board.storyboardPanels ?? [];
  if (panels.length < 2) return [];
  const choices = project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'];
  const cast = Object.values(project.assets ?? {}).filter(asset => asset.category === 'character');
  const endpoints = panels.map(panel => {
    const previs = selectedPanelPrevis(project.nodes, panel, choices);
    const rehearsal = currentGenerationRehearsal(project, previs);
    const selected = panel.subjectAssetIds?.[0];
    // Without explicit casting only infer a lead when the action names exactly one character.
    const beat = ` ${previsSubjectKey(panel.beat)} `;
    const named = selected ? [] : cast.filter(asset => beat.includes(` ${previsSubjectKey(asset.name)} `));
    const name = selected ? project.assets?.[selected]?.name : named.length === 1 ? named[0].name : undefined;
    return { ...screenFactsForPanel(panel, rehearsal, name, plan), frames: rehearsal?.frames };
  });
  return panels.slice(1).map((panel, i) => {
    const facts = [endpoints[i].outgoing, endpoints[i + 1].incoming];
    return { fromPanelId: panels[i].id, toPanelId: panel.id, facts,
      frames: [endpoints[i].frames?.endUrl, endpoints[i + 1].frames?.startUrl],
      issues: cutIssues(facts, [panels[i], panel]) };
  });
}
