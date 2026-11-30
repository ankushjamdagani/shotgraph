import { describe, expect, it } from 'vitest';
import {
  isStoryboardFrameStale,
  storyboardFrameSchema,
  storyboardPanelSchema,
  storyboardPanelSignature,
  type StoryboardPanel,
} from '../../src/domain/storyboard.js';

function panel(overrides: Partial<StoryboardPanel> = {}): StoryboardPanel {
  return {
    id: 'pnl-1',
    beat: 'Mara steps into the rain.',
    shotSize: 'CU',
    lens: '50mm',
    movement: 'Push-In',
    eyeline: 'L -> R',
    notes: 'Neon rim light',
    duration: 4,
    ...overrides,
  };
}

const frame = {
  id: 'sbf_1',
  mediaUrl: 'assets/storyboard/node_1/pnl-1/abc.png',
  source: 'generated' as const,
  panelSignature: storyboardPanelSignature(panel(), {
    aspectRatio: '16:9',
    style: 'storyboard_sketch',
  }),
  style: 'storyboard_sketch' as const,
  createdAt: '2026-11-29T00:00:00.000Z',
};

describe('storyboard panel model', () => {
  it('keeps the reference input separate from the output frame', () => {
    const parsed = storyboardPanelSchema.parse({
      ...panel(),
      reference: 'assets/library/char/ref.png',
      frame,
      frameTakes: [frame],
    });
    expect(parsed.reference).toBe('assets/library/char/ref.png');
    expect(parsed.frame?.mediaUrl).toBe(frame.mediaUrl);
    expect(parsed.frameTakes).toHaveLength(1);
  });

  it('rejects unknown panel fields instead of silently dropping them', () => {
    expect(storyboardPanelSchema.safeParse({ ...panel(), frameUrl: 'x' }).success).toBe(false);
  });

  it('accepts an imported frame without generation provenance', () => {
    const parsed = storyboardFrameSchema.parse({
      id: 'sbf_2',
      mediaUrl: 'assets/storyboard/node_1/pnl-1/import.png',
      source: 'imported',
      createdAt: '2026-11-29T00:00:00.000Z',
    });
    expect(parsed.source).toBe('imported');
    expect(parsed.panelSignature).toBeUndefined();
  });
});

describe('storyboard panel signatures', () => {
  it('is stable and ignores non-visual edits like label and duration', () => {
    const base = storyboardPanelSignature(panel(), { aspectRatio: '16:9', style: 'storyboard_sketch' });
    const changed = storyboardPanelSignature(
      panel({ label: 'Renamed', duration: 9, transition: 'Dissolve' }),
      { aspectRatio: '16:9', style: 'storyboard_sketch' },
    );
    expect(changed).toBe(base);
  });

  it('changes when the picture inputs change', () => {
    const base = storyboardPanelSignature(panel(), { aspectRatio: '16:9', style: 'storyboard_sketch' });
    expect(
      storyboardPanelSignature(panel({ beat: 'She turns away.' }), {
        aspectRatio: '16:9',
        style: 'storyboard_sketch',
      }),
    ).not.toBe(base);
    expect(
      storyboardPanelSignature(panel({ subjectAssetIds: ['asset_1'] }), {
        aspectRatio: '16:9',
        style: 'storyboard_sketch',
      }),
    ).not.toBe(base);
    expect(
      storyboardPanelSignature(panel(), { aspectRatio: '2.39:1', style: 'storyboard_sketch' }),
    ).not.toBe(base);
  });

  it('flags generated frames as stale after a visual edit, but not imported frames', () => {
    const current = panel({ frame });
    expect(isStoryboardFrameStale(current, { aspectRatio: '16:9' })).toBe(false);
    expect(
      isStoryboardFrameStale(panel({ frame, beat: 'A different beat.' }), { aspectRatio: '16:9' }),
    ).toBe(true);
    expect(
      isStoryboardFrameStale(
        panel({ frame: { ...frame, source: 'imported' }, beat: 'A different beat.' }),
        { aspectRatio: '16:9' },
      ),
    ).toBe(false);
  });
});
