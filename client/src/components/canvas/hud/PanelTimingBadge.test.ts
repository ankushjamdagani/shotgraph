import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanelTimingBadge } from './PanelTimingBadge';

it('shows the timing difference and fits up to a whole frame', () => {
  const onFit = vi.fn();
  const issue = { panelId: 'a', needSec: 2.1, haveSec: 0.7, source: 'take' as const };
  const badge = PanelTimingBadge({ issue, fps: 24, onFit })!;
  expect(renderToStaticMarkup(badge)).toContain('line needs 2.1 s, panel is 0.7 s');
  badge.props.children[1].props.onClick();
  expect(onFit).toHaveBeenCalledWith(51 / 24);
  expect(PanelTimingBadge({ fps: 24, onFit })).toBeNull();
});
