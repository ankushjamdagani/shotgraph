import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../types';
import { filmMap, inSeconds } from './filmMap';

const clip = (id: string, frames: number, sourceId?: string, itemId?: string) => ({ id, frames, sourceId, ...(itemId ? { panelOrigin: { ownerId: 'scene', itemId } } : {}) });
const project = {
  nodes: {
    scene: { id: 'scene', stage: 'scene', shotList: [{ id: 'framed' }, { id: 'planned' }], artifacts: {} },
    previs: { id: 'previs', stage: 'previs', parentId: 'scene', artifacts: {} },
    shot: { id: 'shot', stage: 'shot', parentId: 'previs', artifacts: { metadata: { planId: 'framed' } }, keyframes: { takes: [{ id: 'f', kind: 'keyframe', which: 'start', mediaUrl: 'assets/f.png' }], approval: { startFrameId: 'f' } } },
    take: { id: 'take', stage: 'footage', artifacts: { mediaUrl: 'assets/a.mp4' } },
    still: { id: 'still', filmTimelineSource: { kind: 'panel' }, artifacts: {} },
    gap: { id: 'gap', filmTimelineSource: { kind: 'scene' }, artifacts: {} },
  },
  timelines: { cut: { fps: 24, sequence: [clip('1', 48, 'take'), clip('2', 72, 'still', 'framed'), clip('3', 24, 'still', 'planned'), clip('4', 120, 'gap'), clip('5', 12)] } },
} as unknown as FilmProject;

describe('film map', () => {
  it('names what each placement shows, by its length', () => {
    const map = filmMap(project, 'cut');
    expect(map.clips.map(({ part }) => part)).toEqual(['take', 'frame', 'sketch', 'empty', 'empty']);
    expect(map.seconds).toEqual({ take: 2, frame: 3, sketch: 1, empty: 5.5 });
    expect(map.total).toBe(11.5);
  });
  it('keeps a tenth of a second', () => {
    expect(inSeconds(5.5)).toBe('5.5');
    expect(inSeconds(9.0000001)).toBe('9');
  });
});
