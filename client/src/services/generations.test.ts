import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GALLERY_FILTERS,
  filterGenerations,
  formatBytes,
  formatShare,
  storageSegments,
  groupGenerations,
  isMediaRow,
  partitionForDelete,
  previewKind,
  sortGenerations,
  type GenerationRow,
} from './generations';

const row = (overrides: Partial<GenerationRow> & Pick<GenerationRow, 'id'>): GenerationRow => ({
  path: `assets/x/${overrides.id}.png`, kind: 'frame', recorded: true, exists: true, bytes: 100,
  createdAt: '2026-12-09T10:00:00.000Z', inUse: [], current: false, canUse: false, ...overrides,
});

const sceneA = { sceneId: 's1', sceneName: 'Opening', sceneOrder: 0 };
const sceneB = { sceneId: 's2', sceneName: 'Chase', sceneOrder: 1 };
const rows: GenerationRow[] = [
  row({ id: 'shotTake', kind: 'shotVideo', path: 'assets/generated/a.mp4', bytes: 5000, owner: { nodeId: 'shot', title: 'Shot 1', stage: 'shot', ...sceneB } }),
  row({ id: 'frameNew', owner: { nodeId: 'sb', title: 'Board', stage: 'storyboard', ...sceneA }, current: true, inUse: [{ field: 'nodes.sb.x', nodeId: 'sb', soft: false }], rating: { output: { kind: 'frame', id: 'f2', traceId: 'a'.repeat(32) }, value: 'up' } }),
  row({ id: 'frameOld', createdAt: '2026-11-01T10:00:00.000Z', owner: { nodeId: 'sb', title: 'Board', stage: 'storyboard', ...sceneA } }),
  row({ id: 'voice', kind: 'voiceTake', path: 'assets/voice/takes/v.wav', owner: { nodeId: 'voice', title: 'Voice', stage: 'voice', ...sceneA } }),
  row({ id: 'export', kind: 'export', path: 'assets/exports/e.mp4', bytes: 9000, owner: { nodeId: 'cut', title: 'Cut', stage: 'assembly' } }),
  row({ id: 'unrecorded:assets/motion/m.mp4', kind: 'motionRender', path: 'assets/motion/m.mp4', recorded: false }),
];

describe('generations gallery model', () => {
  it('formats sizes like a status bar', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(4.2 * 1024 ** 3)).toBe('4.2 GB');
    expect(formatBytes(25 * 1024 ** 2)).toBe('25 MB');
  });

  it('groups by scene in scene order, then node by stage, with project-wide files last', () => {
    const groups = groupGenerations(sortGenerations(rows, 'date'), 'scene');
    expect(groups.map(group => group.label)).toEqual(['Opening', 'Chase', 'Project-wide']);
    expect(groups[0]!.sections.map(section => section.label)).toEqual(['Board', 'Voice']);
    expect(groups[0]!.sections[0]!.rows.map(item => item.id)).toEqual(['frameNew', 'frameOld']);
    expect(groups[2]!.sections.map(section => section.label)).toEqual(['Cut', 'Unrecorded files']);
    expect(groups[0]).toMatchObject({ count: 3, bytes: 300 });
  });

  it('groups by kind and by day', () => {
    expect(groupGenerations(rows, 'kind').map(group => group.key)).toEqual(['frame', 'shotVideo', 'motionRender', 'export', 'voiceTake']);
    expect(groupGenerations(sortGenerations(rows, 'date'), 'date').map(group => group.key)).toEqual(['2026-12-09', '2026-11-01']);
  });

  it('filters by usage, kind, rating, age and owner node', () => {
    const ids = (filters: Partial<typeof DEFAULT_GALLERY_FILTERS>) =>
      filterGenerations(rows, { ...DEFAULT_GALLERY_FILTERS, ...filters }, Date.parse('2026-12-10T00:00:00.000Z')).map(item => item.id);
    expect(ids({ usage: 'inUse' })).toEqual(['frameNew']);
    expect(ids({ usage: 'unused' })).not.toContain('frameNew');
    expect(ids({ kind: 'frame' })).toEqual(['frameNew', 'frameOld']);
    expect(ids({ rating: 'up' })).toEqual(['frameNew']);
    expect(ids({ rating: 'unrated' })).not.toContain('frameNew');
    expect(ids({ olderThanDays: 30 })).toEqual(['frameOld']);
    expect(ids({ nodeId: 'sb' })).toEqual(['frameNew', 'frameOld']);
  });

  it('sorts by size and keeps in-use rows out of bulk deletes', () => {
    expect(sortGenerations(rows, 'size').slice(0, 2).map(item => item.id)).toEqual(['export', 'shotTake']);
    const plan = partitionForDelete(rows.filter(item => item.kind === 'frame'));
    expect(plan.deletable.map(item => item.id)).toEqual(['frameOld']);
    expect(plan.skipped.map(item => item.id)).toEqual(['frameNew']);
    expect(plan.bytes).toBe(100);
  });

  it('picks a preview element from mime type or extension', () => {
    expect(previewKind({ kind: 'frame', path: 'a.png', mime: 'image/png' })).toBe('image');
    expect(previewKind({ kind: 'export', path: 'a.mov' })).toBe('video');
    expect(previewKind({ kind: 'voiceTake', path: 'a.wav', mime: 'audio/wav' })).toBe('audio');
    expect(previewKind({ kind: 'motionSource', path: 'compositions/motion/x', mime: 'inode/directory' })).toBe('folder');
  });
});

describe('storage breakdown', () => {
  const storage = {
    total: 1000, imported: 300, caches: 0, traces: 4, history: 96, other: 0, computedAt: '2026-12-09T10:00:00Z',
    generated: { total: 600, byKind: { frame: 100, shotVideo: 500, export: 0 } },
  };

  it('keeps a fixed order, drops empty categories and computes shares', () => {
    const segments = storageSegments(storage);
    expect(segments.map(segment => segment.id)).toEqual(['generated', 'imported', 'traces', 'history']);
    expect(segments[0].share).toBeCloseTo(0.6);
  });

  it('lists generation kinds largest first without empty kinds', () => {
    expect(storageSegments(storage)[0].kinds?.map(kind => kind.kind)).toEqual(['shotVideo', 'frame']);
  });

  it('has no segments for an empty project', () => {
    expect(storageSegments({ ...storage, total: 0, imported: 0, traces: 0, history: 0, generated: { total: 0, byKind: {} } })).toEqual([]);
  });

  it('never rounds a present category down to nothing', () => {
    expect(formatShare(0.004)).toBe('<1%');
    expect(formatShare(0.6)).toBe('60%');
    expect(formatShare(0)).toBe('0%');
  });
});

describe('pathless failed attempts & asset owners', () => {
  it('excludes pathless failed rows from media preview and bulk media selection, and groups asset owners', () => {
    const failedAssetRow: GenerationRow = {
      id: 'fail_1',
      kind: 'image',
      status: 'failed',
      attemptId: 'att_1',
      error: 'Quota exceeded',
      target: 'Hero',
      recorded: true,
      exists: false,
      bytes: 0,
      createdAt: '2026-12-15T10:00:00.000Z',
      owner: { assetId: 'asset_1', kind: 'asset', title: 'Hero', stage: 'asset:character' },
      inUse: [],
      current: false,
      canUse: false,
    };
    const okAssetRow = row({
      id: 'ok_asset',
      kind: 'image',
      path: 'assets/library/hero.png',
      owner: { assetId: 'asset_1', kind: 'asset', title: 'Hero', stage: 'asset:character' },
    });

    expect(isMediaRow(failedAssetRow)).toBe(false);
    expect(isMediaRow(okAssetRow)).toBe(true);
    expect(previewKind(failedAssetRow)).toBe('none');

    const del = partitionForDelete([failedAssetRow, okAssetRow]);
    expect(del.deletable.map(r => r.id)).toEqual(['ok_asset']);
    expect(del.skipped.map(r => r.id)).toEqual(['fail_1']);

    const groups = groupGenerations([failedAssetRow, okAssetRow], 'scene');
    expect(groups.map(g => g.key)).toEqual(['assets']);
    expect(groups[0]?.sections[0]?.label).toBe('Hero');
    expect(groups[0]?.sections[0]?.rows).toHaveLength(2);
  });
});
