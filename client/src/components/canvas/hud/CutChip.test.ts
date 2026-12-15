import { expect, it } from 'vitest';
import { cutFrame, editBreak } from './CutChip';

const panel = { id: 'b', beat: '', notes: '', frameTakes: ['start', 'end'].map(id => ({
  id, mediaUrl: id, createdAt: 'now', source: 'imported' as const,
})) };

it('uses the approved endpoint before previs, otherwise leaves the schematic fallback', () => {
  const takes = (['start', 'end'] as const).map(which => ({
    id: which, mediaUrl: which, createdAt: 'now', source: 'imported' as const, kind: 'keyframe' as const, which,
  }));
  const approved = { keyframes: { takes, selection: {}, approval: { approvedAt: 'now', startFrameId: 'start', endFrameId: 'end' } } };
  expect(cutFrame(approved, true, 'previs')).toBe('end');
  expect(cutFrame(approved, false, 'previs')).toBe('start');
  expect(cutFrame(undefined, false, 'previs')).toBe('previs');
  expect(cutFrame({ keyframes: { takes, selection: {} } }, true)).toBeUndefined();
});

it('requires a reason, stores the cut identity and supports removal', () => {
  const issue = { kind: 'look' as const, fromPanelId: 'a', toPanelId: 'b', factsFingerprint: 'f', message: 'flip' };
  expect(editBreak(panel, issue, ' ', 'now')).toBeUndefined();
  const entries = editBreak(panel, issue, ' flashback ', 'now')!;
  expect(entries).toEqual([{ kind: 'look', fromPanelId: 'a', factsFingerprint: 'f', note: 'flashback', approvedAt: 'now' }]);
  expect(editBreak({ ...panel, continuityBreaks: entries }, { ...issue, approved: entries[0] }, '', 'later')).toEqual([]);
});
