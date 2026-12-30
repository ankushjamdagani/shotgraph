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
