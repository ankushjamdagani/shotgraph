import { expect, it } from 'vitest';
import { boardCuts, cutIssues, screenFactsForPanel } from '../../src/domain/cutContinuity.js';
import { planPrevisCamera, plannedDirections, plannedScreenLook, plannedScreenTravel } from '../../src/domain/previs/camera.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { rehearsalPanelIntent } from '../../src/domain/rehearsalIntent.js';
import { parseLook, parseTravel, shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import { storyboardPanelSchema, storyboardPanelSignature, type StoryboardPanel } from '../../src/domain/storyboard.js';
import { constrainPrevisToSpec, validatePrevisAgainstSpec, type PrevisLayout } from '../../src/services/previsLayout.js';
import { rehearsalMotion, resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import { shotProject } from '../helpers/shotProject.js';

const a: StoryboardPanel = { id: 'a', beat: '', notes: '', subjectAssetIds: ['Mara'], travel: 'runs right', look: 'R->L' };
const b = { ...a, id: 'b', travel: 'runs left' };
const facts = (panel: StoryboardPanel) => screenFactsForPanel(panel).incoming;
const layout: PrevisLayout = {
  camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
  objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', size: [0.5, 1.7, 0.5], color: '#112233',
    position: [0, 1, 0], endPosition: [3, 1, 0], facingDeg: -90 }],
};

it('parses independent travel and gaze and tracks only visual edits', () => {
  expect(['runs right', 'R→L', 'toward camera', 'away', 'away_from_camera', 'maybe'].map(parseTravel))
    .toEqual(['L->R', 'R->L', 'toward_camera', 'away_from_camera', 'away_from_camera', undefined]);
  expect(['to_camera', 'looks back screen-left'].map(parseLook)).toEqual(['to_camera', 'R->L']);
  for (const field of ['look', 'lookTarget', 'travel']) {
    const edit = { ...a, [field]: 'different' };
    expect(storyboardPanelSignature(edit)).not.toBe(storyboardPanelSignature(a));
    expect(rehearsalPanelIntent(edit, '16:9')).not.toEqual(rehearsalPanelIntent(a, '16:9'));
  }
  const edit = { ...a, beatIds: ['x'], continuityBreaks: [] };
  expect(rehearsalPanelIntent(edit, '16:9')).toEqual(rehearsalPanelIntent(a, '16:9'));
});

it.each(['L->R', 'R->L', 'toward_camera', 'away_from_camera'])('solves a backwards runner in world space for %s', travel => {
  const spec = shotSpecFromPanel({ ...a, travel });
  const solved = constrainPrevisToSpec(layout, spec);
  const frames = planPrevisCamera(solved, 'tracking', 2, '35mm', 16 / 9);
  const words = rehearsalMotion({ id: 'r', durationSec: 2, aspectRatio: '16:9', fps: 24,
    camera: { cameraMovement: 'tracking', lensFocalLength: '35mm' }, blocking: solved });
  expect(words[0].words).toBe(travel === 'L->R' ? 'screen-right' : travel === 'R->L' ? 'screen-left'
    : travel === 'toward_camera' ? 'toward the camera' : 'away from the camera');
  const projection = plannedDirections(solved, frames)!;
  expect(plannedScreenLook(solved, frames)).toBeCloseTo(-plannedScreenTravel(solved, frames)!);
  const issues = validatePrevisAgainstSpec(solved, spec, {}, { ...projection, holdsDirection: true });
  expect(issues.filter(issue => issue.severity === 'block')).toEqual([]);
  expect(issues.map(issue => issue.code)).toEqual(travel === 'L->R' ? [] : ['look_direction']);
});

it('uses local movement at the cut, keeping still distinct from along-lens movement', () => {
  const blocking: PrevisLayout = { ...layout, camera: { ...layout.camera!, side: 'left' },
    objects: [{ ...layout.objects[0], facingDeg: 0, motion: [
      { at: 0, position: [0, 1, 0], facingDeg: 0 }, { at: 0.5, position: [0, 1, 2], facingDeg: 0 },
      { at: 1, position: [0, 1, 0], facingDeg: 0 },
    ] }] };
  const snapshot = { id: 'r', durationSec: 2, camera: {}, aspectRatio: '16:9', fps: 24, blocking };
  expect(constrainPrevisToSpec(blocking, shotSpecFromPanel({ look: 'R->L' })).camera!.side).toBe('left');
  const ends = screenFactsForPanel(a, snapshot);
  expect(ends.incoming.travel).toBe('L->R');
  expect(ends.outgoing.travel).toBe('R->L');
  blocking.objects[0].motion = undefined;
  blocking.objects[0].endPosition = undefined;
  blocking.camera!.side = 'rear';
  expect(screenFactsForPanel(a, snapshot).incoming).toMatchObject({ travelState: 'still', travel: undefined, look: 'away' });
  blocking.camera!.side = 'front';
  blocking.objects[0].endPosition = [0, 1, 2];
  expect(screenFactsForPanel(a, snapshot).incoming.travel).toBe('toward_camera');
});

it('distinguishes still flips, unknown movement and same-direction reverse shots', () => {
  const left = { ...a, travel: 'still' }, right = { ...b, travel: 'still', look: 'L->R' };
  const check = (x: StoryboardPanel, y: StoryboardPanel) => cutIssues([facts(x), facts(y)], [x, y]);
  expect(check(left, right)[0]?.kind).toBe('look');
  expect(check({ ...left, travel: undefined }, right)).toEqual([]);
  expect(check({ ...left, lookTarget: 'the Gull' }, { ...b, subjectAssetIds: ['Gull'] })[0]?.message).toContain('each other');
  expect(check(left, { ...b, subjectAssetIds: ['Gull'] })).toEqual([]);
});

it('ties deliberate breaks to the previous panel and both endpoint facts in board order', () => {
  const project = shotProject();
  const board = project.nodes.board_1;
  board.storyboardPanels = [a, b];
  const issue = boardCuts(project, board)[0].issues[0];
  expect(issue.kind).toBe('travel');
  const warnings = () => evaluateProjectReadiness(project).items.filter(item => item.id.startsWith('cut-'));
  expect(warnings()).toMatchObject([{ severity: 'warning' }]);
  const entry = { kind: issue.kind, factsFingerprint: issue.factsFingerprint, fromPanelId: a.id,
    note: 'Jump in time', approvedAt: '2026-12-15T00:00:00Z' };
  expect(storyboardPanelSchema.safeParse({ ...b, continuityBreaks: [{ ...entry, note: ' ' }] }).success).toBe(false);
  board.storyboardPanels[1] = { ...b, continuityBreaks: [entry] };
  expect(warnings()).toEqual([]);
  board.storyboardPanels[0] = { ...a, look: 'up' };
  expect(warnings()).toHaveLength(1);
  board.storyboardPanels[0] = { ...a, id: 'other' };
  expect(warnings()).toHaveLength(1);
});

it('measures only generation-current rehearsals, including scene context', () => {
  const project = shotProject();
  const board = project.nodes.board_1, previs = project.nodes.previs_1;
  const panel = board.storyboardPanels![0];
  board.storyboardPanels!.push(b);
  previs.shotContextOverrides = previs.approvedRehearsal!.camera;
  previs.approvedRehearsal!.context = resolveRehearsalContext(project, board, panel, '16:9', previs);
  expect(boardCuts(project, board)[0].facts[0].source).toBe('rehearsal');
  project.nodes.scene_1 = { ...board, stage: 'scene', id: 'scene_1', title: 'Changed', parentId: null };
  expect(boardCuts(project, board)[0].facts[0].source).toBe('panel');
});

it('uses a single named character for uncast panels and never invents travel from vertical movement', () => {
  const project = shotProject();
  const board = project.nodes.board_1;
  board.storyboardPanels = [a, b].map(panel => ({ ...panel, subjectAssetIds: undefined, beat: 'Mara runs.' }));
  expect(boardCuts(project, board)[0].issues[0]?.kind).toBe('travel');
  const blocking: PrevisLayout = { ...layout, objects: [{ ...layout.objects[0], endPosition: [0, 2, 0] }] };
  const snapshot = { id: 'r', durationSec: 2, camera: {}, aspectRatio: '16:9', fps: 24, blocking };
  expect(screenFactsForPanel(a, snapshot).incoming).toMatchObject({ travelState: 'moving', travel: undefined });
});
