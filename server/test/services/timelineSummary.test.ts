import { expect, it } from 'vitest';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { timelineSummary, videoDeliveryIssue } from '../../src/domain/timelineSummary.js';
it('reports actual placements and separates missing Video, placements, Takes and media', () => {
  const project: any = { nodes: { scene: { id: 'scene', stage: 'scene', title: 'Existing scene', parentId: null, artifacts: {} } }, timelines: {} };
  expect(videoDeliveryIssue(project)?.code).toBe('NO_VIDEO');
  project.activeWorkingCutId = 'video'; project.timelines.video = emptyTimeline('video', 25, 320, 240);
  expect(videoDeliveryIssue(project)?.code).toBe('NO_PLACEMENTS');
  project.timelines.video.sequence.push({ id: 'clip', frames: 50, sourceStartSec: 0, volume: 1 });
  expect(videoDeliveryIssue(project)?.code).toBe('NO_SELECTED_TAKE');
  project.nodes.take = { id: 'take', stage: 'footage', title: 'Birthday', artifacts: {}, parentId: null };
  project.timelines.video.sequence[0].sourceId = 'take';
  expect(videoDeliveryIssue(project)?.code).toBe('NO_MEDIA');
  expect(timelineSummary(project, 'video')).toMatchObject({ fps: 25, width: 320, height: 240, durationSec: 2, missingCount: 1 });
  project.nodes.take.artifacts.mediaUrl = 'birthday.mp4';
  expect(videoDeliveryIssue(project)).toBeUndefined();
  expect(timelineSummary(project, 'video')?.rows[0]).toMatchObject({ source: 'Birthday', durationSec: 2, attached: true });
});
