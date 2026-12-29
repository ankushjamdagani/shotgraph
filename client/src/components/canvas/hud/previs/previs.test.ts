import { createElement } from 'react';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Tabs } from 'radix-ui';
import { PrevisTabs } from './PrevisTabs';
import { itemReach } from './itemReach';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';

const piece: PrevisObject = {
  id: 'desk',
  name: 'Desk',
  shape: 'box',
  position: [0, 0, 0],
  size: [1, 1, 1],
  kind: 'table',
  color: '#abcdef',
};
it('keeps performers and individual overrides local to the shot', () => {
  for (const kind of ['actor', 'bird', 'vehicle'] as const) expect(itemReach({ ...piece, kind })).toBe('shot');
  expect(itemReach(piece)).toBe('set');
  expect(itemReach(piece, { items: { desk: { fields: { color: '#abcdef' } } } })).toBe('shot');
  expect(itemReach(piece, { added: [piece] })).toBe('shot');
  expect(itemReach(piece, { items: { other: {} } })).toBe('set');
});
it('renders the shared tab names and preserves deep links', () => {
  for (const [id, name] of [
    ['spline', 'Camera'],
    ['stage', 'Set and people'],
    ['lighting', 'Light'],
  ]) {
    const html = renderToStaticMarkup(
      createElement(
        Tabs.Root,
        { value: id },
        createElement(PrevisTabs, { tab: id, locked: false, recording: false }),
      ),
    );
    expect(html.match(/<button[^>]*aria-selected="true".*?<\/button>/)?.[0]).toContain(name);
  }
});

import { vi } from 'vitest';
import { RoomPrevis } from '../../../writing/room/RoomPrevis';
import type { FilmProject } from '../../../../types';

vi.mock('../VirtualCamera', () => ({ VirtualCamera: () => null }));
vi.mock('../../graph/PrevisViewport3D', () => ({ PrevisViewport3D: () => null }));
vi.mock('../../../../services/api', () => ({}));

it('renders the room without the Nodes picker and exposes all three tools', () => {
  const project = {
    id: 'p',
    fps: 24,
    aspectRatio: '16:9',
    assets: [],
    nodes: {
      scene: {
        id: 'scene',
        stage: 'scene',
        artifacts: {},
        shotList: [
          { id: 'a', action: 'Walk', notes: '', duration: 3 },
          { id: 'b', action: 'Run', notes: '', duration: 4 },
        ],
      },
      previs: {
        id: 'previs',
        stage: 'previs',
        parentId: 'scene',
        artifacts: {},
        previsBlocking: { objects: [piece] },
      },
    },
  } as unknown as FilmProject;
  const render = (initialTab: string) =>
    renderToStaticMarkup(
      createElement(RoomPrevis, {
        project,
        node: project.nodes.previs,
        planId: 'a',
        initialTab,
        onGoToFrame: vi.fn(),
        onNoCamera: vi.fn(),
        onPlanChange: vi.fn(),
        onUpdateProject: vi.fn(),
      }),
    );
  const camera = render('plan');
  for (const text of [
    'Previs viewport',
    'Approve camera',
    'More camera',
    'Still', 'Push in', 'Pull back', 'Turn left', 'Turn right', 'Look up', 'Look down',
    'Rise', 'Sink', 'Go around', 'Follow', 'Handheld',
    'Eye level',
    'No camera needed',
    'Fine-tune',
    'Restore from plan',
  ])
    expect(camera).toContain(text);
  expect(camera).not.toContain('Hide inspector');
  const stage = render('stage');
  for (const text of [
    'People',
    'Hide the set in this shot',
    'Moves in all 2 shots',
    'Add person',
    'Add set piece',
    'Suggest from plan',
  ])
    expect(stage).toContain(text);
  expect(render('lighting')).toContain('Light rig');
});
