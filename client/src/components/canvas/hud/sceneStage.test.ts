import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { boardDifferences, proposedPanels } from './BoardProposal';
import { BlockingEditor, renameSubject } from './BlockingEditor';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import type { RehearsalSnapshot } from '../../../../../server/src/services/projectService';

vi.mock('../../../services/api', () => ({}));
vi.mock('../graph/PrevisViewport3D', () => ({}));
vi.mock('../graph/HudDraftContext', () => ({}));
vi.mock('../../../services/useSkillGeneration', () => ({}));

const layout: PrevisLayout = {
  axis: { a: 'Mara', b: 'Jo' },
  objects: [
    { name: 'Mara', shape: 'box', color: '#112233', kind: 'actor', position: [0, 1, 0], size: [1, 2, 1], lookAt: 'Jo',
      marks: [{ label: 'Entry', position: [0, 1, 0] }] },
    { name: 'Jo', shape: 'box', color: '#334455', position: [2, 1, 0], size: [1, 2, 1] },
  ],
};

it('keeps links through renames and clears dangling references on removal', () => {
  const renamed = renameSubject(layout, 1, 'Anna');
  expect(renamed.axis?.b).toBe('Anna');
  expect(renamed.objects[0].lookAt).toBe('Anna');
  const removed = renameSubject(renamed, 1);
  expect(removed.axis).toBeUndefined();
  expect(removed.objects[0].lookAt).toBeUndefined();
});

it('shares the editor with separate set and timed shot controls', () => {
  const render = (reach: 'set' | 'shot') => renderToStaticMarkup(createElement(BlockingEditor, {
    blocking: layout, only:()=>reach==="shot",mark:vi.fn(),reset:vi.fn(),visibility:vi.fn(),count:2, plannedDuration: 2, onChange: vi.fn(),
  }));
  const scene = render('set');
  for (const text of ['Top-down stage', 'Look at', 'Axis A', 'Axis B', 'Add mark', 'Remove mark', 'Entry']) expect(scene).toContain(text);
  expect(scene).not.toContain('Add end mark');
  expect(render('shot')).toContain('Add end mark');
});

it('proposes the live plan and applies only ticked fields to the linked panel', () => {
  const panel = { id: 'a', action: '', notes: '', duration: 2, lens: '35mm', movement: 'static', shotSize: 'WS' };
  const other = { ...panel, id: 'b' };
  const plan: RehearsalSnapshot = { id: 'p', durationSec: 4, fps: 24, detailLevel: 'look', aspectRatio: '16:9',
    camera: { lensFocalLength: '85mm', cameraMovement: 'tracking', aperture: 'f/2' },
    blocking: { camera: { subjects: ['Mara'], angle: 'eye', side: 'left' },
      objects: [{ ...layout.objects[0], lookAt: undefined, facingDeg: 0, endPosition: [0, 1, 4] }] } };
  const changes = boardDifferences(panel, plan);
  expect(changes).toEqual({ duration: 4, lens: '85mm', movement: 'tracking', travel: 'L->R', look: 'L->R' });
  expect(proposedPanels([panel, other], 'a', changes, ['look', 'duration'])).toEqual([{ ...panel, look: 'L->R', duration: 4 }, other]);
  expect(boardDifferences({ ...panel, ...changes }, plan)).toEqual({});
  expect(boardDifferences(panel, { ...plan, blocking: undefined })).toEqual({ duration: 4, lens: '85mm', movement: 'tracking' });
  plan.blocking!.objects[0].endPosition = undefined;
  expect(boardDifferences(panel, plan).travel).toBe('still');
});

it('updates a moving gaze target while preserving explicit facing', async () => {
  const { updateGaze } = await import('./BlockingEditor');
  const original = updateGaze(undefined, layout);
  const moved = structuredClone(original);
  moved.objects[1].position = [0, 1, -2];
  expect(updateGaze(original, moved).objects[0].facingDeg).toBe(180);
  original.objects[0].facingDeg = moved.objects[0].facingDeg = 45;
  expect(updateGaze(original, moved).objects[0].facingDeg).toBe(45);
});

it('keeps the board aperture when applying a different lens', () => {
  const plan = { id: 'p', durationSec: 2, fps: 24, detailLevel: 'look' as const, aspectRatio: '16:9', camera: { lensFocalLength: '50mm f/1.4' } };
  expect(boardDifferences({ id: 'a', action: '', notes: '', duration: 2, lens: '35mm f/4' }, plan)).toEqual({ lens: '50mm f/4' });
});
