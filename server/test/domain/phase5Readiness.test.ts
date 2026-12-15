import { describe, expect, it } from 'vitest';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { mergeAndNormalizePlans, type StoryboardPanel } from '../../src/domain/storyboard.js';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { evaluateVideoDelivery } from '../../src/domain/timelineSummary.js';
import { classifyTimelineSource } from '../../src/domain/videoSources.js';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';

function node(id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode {
  return {
    id, stage, parentId: null, title: id, prompt: '', modelEngine: 'external', versionLabel: 'v1',
    artifacts: {}, metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    ...fields,
  };
}

const fixtureVideo = 'assets/reference.mp4';

function cutFixture() {
  const cut = emptyTimeline('video', 24, 320, 240);
  const still = node('picture', 'footage', {
    type: 'source.film-picture',
    filmTimelineSource: { kind: 'panel', ownerId: 'board', itemId: 'panel', placeholder: false },
    artifacts: { mediaUrl: 'board.png', metadata: { image: true } },
  });
  const shot = node('shot', 'shot', { parentId: 'previs', title: 'Doorway close-up' });
  cut.sequence.push({ id: 'clip', shotId: shot.id, sourceId: still.id, frames: 8, sourceStartSec: 0, volume: 1 });
  const project: FilmProject = {
    id: 'project', name: 'Readiness fixture', projectRoot: '/tmp/readiness-fixture',
    targetDurationSec: 2, styleMarkdown: '', styleTokens: {},
    fps: cut.fps, aspectRatio: '16:9', scenes: [], activeWorkingCutId: 'cut', timelines: { cut },
    nodes: { picture: still, shot } as Record<string, VersionNode>,
  };
  return { cut, project, shot, still };
}

describe('timeline source truth', () => {
  it('classifies a linked fixture video, stills, placeholders, motion and unavailable sources', () => {
    const { still } = cutFixture();
    const video = node('take', 'footage', { parentId: 'shot', artifacts: { mediaUrl: fixtureVideo } });
    expect(classifyTimelineSource(video)).toBe('real_take');
    expect(classifyTimelineSource({ ...video, videoTakeArchived: true })).toBe('missing');
    expect(classifyTimelineSource({ ...video, artifacts: { mediaUrl: 'photo.JPG?revision=1' } })).toBe('still');
    expect(classifyTimelineSource({ ...video, artifacts: { mediaUrl: 'audio.wav' } })).toBe('missing');
    expect(classifyTimelineSource(still)).toBe('still');
    expect(classifyTimelineSource({ ...still, artifacts: {}, filmTimelineSource: { ...still.filmTimelineSource!, placeholder: true } })).toBe('placeholder');
    expect(classifyTimelineSource(node('motion', 'motion_take', { type: 'source.motion' }))).toBe('motion');
    expect(classifyTimelineSource(undefined)).toBe('missing');
  });

  it('warns for offline and blocks master based on the selected source, even when coverage is satisfied', () => {
    const { cut, project } = cutFixture();
    project.nodes.take = node('take', 'footage', { shotId: 'shot', artifacts: { mediaUrl: fixtureVideo } });
    project.nodes.variant = node('variant', 'shot', { versionOfId: 'shot', parentId: 'previs' });
    expect(evaluateVideoDelivery(project, cut, 'offline_edit')).toMatchObject({
      blocker: undefined, warnings: ['Offline export uses still images for Doorway close-up.'],
    });
    expect(evaluateVideoDelivery(project, cut, 'master_conform').blocker?.code).toBe('REAL_TAKE_REQUIRED');
    expect(evaluateProjectReadiness(project).items.some(item => item.id.startsWith('no-real-take:'))).toBe(false);

    cut.sequence[0].sourceId = 'take';
    expect(evaluateVideoDelivery(project, cut, 'master_conform').blocker).toBeUndefined();
    expect(evaluateProjectReadiness(project).readyForExport).toBe(true);
  });

  it('warns once for the placed Shot when only archived or image Takes exist', () => {
    const { cut, project } = cutFixture();
    project.nodes.archived = node('archived', 'footage', { parentId: 'shot', videoTakeArchived: true, artifacts: { mediaUrl: fixtureVideo } });
    project.nodes.image = node('image', 'footage', { parentId: 'shot', artifacts: { mediaUrl: 'take.png' } });
    project.nodes.unplaced = node('unplaced', 'shot');
    cut.sequence.push({ ...cut.sequence[0], id: 'repeat' });
    const coverage = () => evaluateProjectReadiness(project).items.filter(item => item.id.startsWith('no-real-take:'));
    expect(coverage()).toMatchObject([{ nodeId: 'shot', severity: 'warning', category: 'coverage' }]);
    project.nodes.archived.videoTakeArchived = false;
    expect(coverage()).toEqual([]);
  });
});

describe('mergeAndNormalizePlans', () => {
  const first = { id: 'first', mediaUrl: 'first.png', source: 'imported' as const, createdAt: '2026-01-01T00:00:00Z' };
  const second = { ...first, id: 'second', mediaUrl: 'second.png' };
  const picked: StoryboardPanel = { id: 'panel', beat: '', notes: '', duration: 3 };
  const saved: StoryboardPanel = {
    ...picked, duration: 2, frame: first, frameTakes: [first, second],
    frameError: 'Previous render failed', linkedPrevisId: 'previs', linkedShotId: 'shot',
  };

  it('preserves saved frames, selection and links by panel ID while applying edits and ordering', () => {
    const added = { id: 'new', beat: '', notes: '' };
    const result = mergeAndNormalizePlans([saved], [added, { ...picked, frame: second, linkedShotId: 'untrusted' }]);
    expect(result.map(panel => panel.id)).toEqual(['new', 'panel']);
    expect(result[1]).toEqual({ ...saved, duration: 3 });
    expect(mergeAndNormalizePlans([saved], [picked], { frameSelections: { panel: 'second' } })[0].frame).toEqual(second);
    expect(saved.frame).toEqual(first);
  });

  it('refuses to remove a linked panel or select an unavailable frame, and permits deleting an unlinked panel', () => {
    expect(() => mergeAndNormalizePlans([{ ...saved, linkedShotId: undefined }], [])).toThrow('Remove the linked Previs');
    expect(() => mergeAndNormalizePlans([{ ...saved, linkedPrevisId: undefined }], [])).toThrow(
      expect.objectContaining({ statusCode: 409, message: 'Remove the linked Shot before deleting its panel.' }),
    );
    expect(() => mergeAndNormalizePlans([saved], [picked], { frameSelections: { panel: 'missing' } })).toThrow('selected storyboard take');
    expect(mergeAndNormalizePlans([picked], [])).toEqual([]);
  });
});
