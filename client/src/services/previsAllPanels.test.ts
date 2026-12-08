import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('./createPanelPrevis', () => ({
  createPanelPrevis: vi.fn(async (project: any, _board: any, panel: any) => {
    calls.push(`create ${panel.id}`);
    const id = `prev_${panel.id}`;
    return { project: { ...project, revision: project.revision + 1, nodes: { ...project.nodes, [id]: { id } } }, node: { id } };
  }),
}));
vi.mock('./api', () => ({
  projectRevision: () => 7,
  apiJson: vi.fn(async (url: string) => {
    calls.push(`layout ${url.split('/')[5]}`);
    return { layout: { objects: [] } };
  }),
  apiFetch: vi.fn(async (url: string, init: RequestInit) => {
    calls.push(`save ${url.split('/')[5]} ${init.body}`);
    return { json: async () => ({ project: { id: 'p', revision: 9, nodes: {} } }) };
  }),
}));

import { previsAllPanels } from './previsAllPanels';

describe('previsAllPanels', () => {
  beforeEach(() => { calls.length = 0; });

  it('creates missing previs one at a time, skips blocked ones and saves against an empty base', async () => {
    const board = { id: 'b', storyboardPanels: [{ id: 'a' }, { id: 'b2' }, { id: 'c' }] } as any;
    const project = { id: 'p', revision: 1, nodes: { b: board, prev_b2: { id: 'prev_b2', previsBlocking: { objects: [] } } } } as any;
    const progress: string[] = [];
    await previsAllPanels(project, board, {
      previsFor: (current, panel) => current.nodes[`prev_${panel.id}`],
      onProject: () => {},
      onProgress: item => progress.push(`${item.panelId}:${item.status}`),
    });
    expect(calls.slice(0, 2)).toEqual(['create a', 'create c']);
    expect(calls.filter(call => call.startsWith('layout'))).toEqual(['layout prev_a', 'layout prev_c']);
    const saves = calls.filter(call => call.startsWith('save'));
    expect(saves).toHaveLength(2);
    expect(JSON.parse(saves[0].split(' ').slice(2).join(' '))).toEqual({ blocking: { objects: [] }, revision: 7, base: null });
    expect(progress.filter(item => item.endsWith(':done')).sort()).toEqual(['a:done', 'c:done']);
    expect(progress.some(item => item.startsWith('b2:'))).toBe(false);
    // In panel order: the next panel's layout is requested only after the previous blocking is saved.
    expect(calls.findIndex(call => call.startsWith('save prev_a'))).toBeLessThan(calls.indexOf('layout prev_c'));
  });
});
