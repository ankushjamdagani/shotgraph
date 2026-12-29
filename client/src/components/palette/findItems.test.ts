import { describe, expect, it, vi } from 'vitest';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { filmFinds, findItems, markWords, type FindItem } from './findItems';

const item = (title: string, over: Partial<FindItem> = {}): FindItem => ({ id: title, group: 'Shots', title, run: () => {}, ...over });

describe('finding', () => {
  it('lists what starts with the words first, then whole words, then parts, then what lies beside the title', () => {
    const items = [item('Clever girl'), item('The phone', { note: 'by the lever' }), item('Glove on the lever'), item('Lever frame'), item('Window')];
    expect(findItems(items, 'lever')[0].items.map(({ title }) => title)).toEqual(['Lever frame', 'Glove on the lever', 'Clever girl', 'The phone']);
    expect(findItems(items, 'lever glove')[0].items).toHaveLength(1);
    expect(findItems(items, 'nothing')).toEqual([]);
  });

  it('reads letters without their accents, and signs as they are', () => {
    expect(findItems([item('Café (night)')], 'cafe (')[0].total).toBe(1);
    expect(markWords('Café noir', 'cafe')).toEqual([{ text: 'Café', hit: true }, { text: ' noir', hit: false }]);
  });

  it('keeps groups in order and short, and shows only suggestions before anything is typed', () => {
    const items = [item('Script', { group: 'Steps', suggested: true }), item('Do it', { group: 'Do', suggested: true }), ...Array.from({ length: 9 }, (_, i) => item(`Shot ${i}`))];
    expect(findItems(items, '').map(({ group }) => group)).toEqual(['Do', 'Steps']);
    const [shots, rest] = findItems([...items, item('Shoot it', { group: 'Do' })], 'sho');
    expect([shots.group, shots.items.length, shots.total, rest.group]).toEqual(['Shots', 5, 9, 'Do']);
  });
});

it('finds shots, scenes, lines and the cast of a film, and leads to them', () => {
  const go = { shot: vi.fn(), scene: vi.fn(), asset: vi.fn(), line: vi.fn() };
  const shot = { id: 's', label: 'Glove', plan: { id: 'p', action: 'A hand on the lever.', noCamera: true }, dots: { keyframe: true }, status: {}, beats: [] };
  const flow = { scenes: [{ index: 0, shots: [shot], uncoveredBeats: [], scriptScene: { id: 'sc', slugline: 'INT. BOX', objective: '', elements: [{ id: 'b', kind: 'dialogue', speaker: 'ELI', line: 'Who is calling?' }] } }] } as unknown as PipelineFlowModel;
  const project = { nodes: {}, assets: { a: { id: 'a', name: 'Eli', category: 'character' } } } as unknown as FilmProject;
  const items = filmFinds(project, flow, go);
  expect(items.map(({ group, title, note, state }) => [group, title, note, state])).toEqual([
    ['Shots', 'Glove', 'Scene 1, shot 1', 'Needs a take'],
    ['Do', 'Make a take of Glove', 'Shows the cost before it starts', undefined],
    ['Scenes', 'INT. BOX', 'Scene 1, 1 shot', 'Make 1 take'],
    ['Script', 'Who is calling?', 'Scene 1, ELI', undefined],
    ['Cast and places', 'Eli', 'Person, not used yet', undefined],
  ]);
  items.forEach(({ run }) => run());
  expect(go.shot).toHaveBeenCalledWith(0, 'p');
  expect(go.line).toHaveBeenCalledWith(0, 'b');
});
