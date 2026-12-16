import { expect, it } from 'vitest';
import { conformTimelineOutput, emptyTimeline, framesToSeconds } from '../../src/domain/timeline.js';

it('a timeline follows the project FPS and aspect ratio, keeping its timing in seconds', () => {
  const doc = emptyTimeline(24, 320, 180);
  doc.sequence = [{ id: 'a', sourceStartSec: 1.5, frames: 48, volume: 1, transition: { kind: 'dissolve', frames: 12 } }];
  doc.lanes = [{ id: 'music', name: 'Music', kind: 'sound', muted: false, volume: 1 }];
  doc.layers = [{ id: 'm', nodeId: 'n', kind: 'sound', laneId: 'music', startFrame: 24, frames: 72, sourceStartSec: 0,
    x: 50, y: 50, scale: 1, opacity: 1, volume: 1, fadeInFrames: 12, fadeOutFrames: 24 }];
  expect(conformTimelineOutput(doc, 30, '9:16')).toBe(true);
  expect(doc).toMatchObject({ fps: 30, width: 720, height: 1280 });
  expect(doc.sequence[0]).toMatchObject({ frames: 60, sourceStartSec: 1.5, transition: { frames: 15 } });
  expect(doc.layers[0]).toMatchObject({ startFrame: 30, frames: 90, fadeInFrames: 15, fadeOutFrames: 30 });
  expect(framesToSeconds(doc.layers[0].frames, doc.fps)).toBe(3);
  expect(conformTimelineOutput(doc, 30, '9:16')).toBe(false);
});
