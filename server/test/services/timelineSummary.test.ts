import { expect, it } from 'vitest';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { evaluateVideoDelivery, timelineSummary, videoDeliveryIssue } from '../../src/domain/timelineSummary.js';
it('reports actual placements and separates missing Video, placements, Takes and media', () => {
  const project: any = { nodes: { scene: { id: 'scene', stage: 'scene', title: 'Existing scene', parentId: null, artifacts: {} } }, timelines: {} };
  expect(videoDeliveryIssue(project)?.code).toBe('NO_VIDEO');
  project.activeWorkingCutId = 'video'; project.timelines.video = emptyTimeline(25, 320, 240);
  expect(videoDeliveryIssue(project)?.code).toBe('NO_PLACEMENTS');
  project.timelines.video.sequence.push({ id: 'clip', frames: 50, sourceStartSec: 0, volume: 1 });
  expect(videoDeliveryIssue(project)?.code).toBe('NO_SELECTED_TAKE');
  project.nodes.shot = { id: 'shot', stage: 'shot', title: 'Birthday close-up', parentId: 'scene', artifacts: {} };
  project.timelines.video.sequence[0].shotId = 'shot';
  expect(videoDeliveryIssue(project)?.message).toContain('Birthday close-up');
  project.nodes.take = { id: 'take', stage: 'footage', title: 'Birthday', artifacts: {}, parentId: null };
  project.timelines.video.sequence[0].sourceId = 'take';
  expect(videoDeliveryIssue(project)?.code).toBe('NO_MEDIA');
  expect(timelineSummary(project, 'video')).toMatchObject({ fps: 25, width: 320, height: 240, durationSec: 2, missingCount: 1 });
  project.nodes.take.artifacts.mediaUrl = 'birthday.mp4';
  expect(videoDeliveryIssue(project)).toBeUndefined();
  expect(timelineSummary(project, 'video')?.rows[0]).toMatchObject({ source: 'Birthday', durationSec: 2, attached: true });
});

it('counts a placement with a newer source waiting as outdated', () => {
  const project: any = { nodes: { old: { id: 'old', stage: 'footage', title: 'Keyframe v1', parentId: null, artifacts: { mediaUrl: 'v1.png' } } }, timelines: {} };
  project.timelines.video = emptyTimeline(24, 320, 240);
  project.timelines.video.sequence.push({ id: 'clip', frames: 48, sourceStartSec: 0, volume: 1, sourceId: 'old' });
  expect(timelineSummary(project, 'video')?.staleCount).toBe(0);
  project.timelines.video.filmAlternatives = { clip: 'new' };
  expect(timelineSummary(project, 'video')).toMatchObject({ staleCount: 1, rows: [{ stale: true }] });
});

it('a placement without a picture exports a stand-in for review but blocks a master', () => {
  const project: any = { nodes: { slate: { id: 'slate', stage: 'footage', title: 'INT. ROOM - DAY', parentId: null, artifacts: {},
    filmTimelineSource: { ownerId: 'script', itemId: 'sc1', kind: 'scene', placeholder: true } } }, timelines: {}, activeWorkingCutId: 'video' };
  project.timelines.video = emptyTimeline(24, 320, 240);
  project.timelines.video.sequence.push({ id: 'clip', frames: 48, sourceStartSec: 0, volume: 1, sourceId: 'slate' });
  const review = evaluateVideoDelivery(project, project.timelines.video, 'offline_edit');
  expect(review.blocker).toBeUndefined();
  expect(review.warnings).toEqual(['Offline export uses stand-in pictures for INT. ROOM - DAY.']);
  expect(evaluateVideoDelivery(project, project.timelines.video, 'master_conform').blocker?.code).toBe('REAL_TAKE_REQUIRED');
});
