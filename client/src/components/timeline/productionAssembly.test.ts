import { describe, expect, it } from 'vitest';
import type { FilmProject, WorkingCut } from '../../types';
import {
  readAssembly,
  writeAssembly,
  splitAssembly,
  removeAssemblyShot,
} from './productionAssembly';
const project = {
  id: 'p',
  fps: 30,
  scenes: [{ id: 'scene', name: 'Scene' }],
  nodes: {
    shot: { title: 'Shot' },
    take: {
      title: 'Take',
      artifacts: { mediaUrl: 'assets/take.mp4', metadata: { durationSec: 10 } },
    },
    text: {
      title: 'Title',
      type: 'assembly.text',
      artifacts: {
        textContent: 'Hello',
        metadata: {
          textStyle: {
            font: 'serif',
            size: 40,
            color: '#ffffff',
            align: 'center',
          },
        },
      },
    },
  },
} as unknown as FilmProject;
const cut: WorkingCut = {
  scriptId: 'script',
  lanes: [
    { id: 'titles', name: 'Titles', kind: 'text', muted: false, volume: 1 },
  ],
  scenes: [
    {
      sceneId: 'scene',
      shots: [
        {
          placementId: 'placement',
          shotId: 'shot',
          trimStartSec: 2,
          durationSec: 6,
          videoTakeId: 'take',
          layers: [
            {
              id: 'title',
              nodeId: 'text',
              kind: 'text',
              laneId: 'titles',
              offsetSec: 1,
              durationSec: 4,
            },
          ],
        },
      ],
    },
  ],
  layers: [],
};
describe('production assembly', () => {
  it('round trips real sources, placement identity, lanes and timing', () => {
    const doc = readAssembly(project, cut);
    const result = writeAssembly(project, cut, doc);
    expect(doc.items[0]).toMatchObject({
      nodeId: 'text',
      text: 'Hello',
      shotId: 'placement',
    });
    expect(result.cut.scenes[0].shots[0]).toMatchObject(cut.scenes[0].shots[0]);
    expect(result.cut.lanes).toEqual(cut.lanes);
    expect(result.sources[0]).toMatchObject({
      id: 'text',
      text: 'Hello',
      font: 'serif',
    });
  });
  it('splits references without creating source nodes and partitions crossing layers', () => {
    const doc = splitAssembly(readAssembly(project, cut), 'placement', 3, 30);
    expect(doc.shots.map((s) => [s.nodeId, s.duration, s.trimStart])).toEqual([
      ['shot', 3, 2],
      ['shot', 3, 5],
    ]);
    expect(doc.shots[0].id).not.toBe(doc.shots[1].id);
    expect(
      doc.items.map((i) => [i.nodeId, i.start, i.duration, i.sourceStart]),
    ).toEqual([
      ['text', 1, 2, 0],
      ['text', 0, 2, 2],
    ]);
    const result = writeAssembly(project, cut, doc);
    expect(result.sources).toHaveLength(1);
    expect(result.cut.scenes[0].shots).toHaveLength(2);
  });
  it('ignores splits at boundaries and frame-snaps valid splits', () => {
    const doc = readAssembly(project, cut);
    expect(splitAssembly(doc, 'placement', 0, 30)).toBe(doc);
    expect(splitAssembly(doc, 'placement', 6, 30)).toBe(doc);
    const split = splitAssembly(doc, 'placement', 1.015, 30);
    expect(split.shots[0].duration).toBeCloseTo(1);
    expect(split.shots.reduce((sum, s) => sum + s.duration, 0)).toBe(6);
  });
});

it('removing the last placement retains an empty scene and its planned duration across reload', () => {
  const doc = removeAssemblyShot(readAssembly(project, cut), 'placement');
  expect(doc.shots).toHaveLength(1);
  expect(doc.shots[0].placeholder).toBe(true);
  expect(doc.items).toHaveLength(0);
  const saved = writeAssembly(project, cut, doc).cut;
  const restored = readAssembly(project, saved);
  expect(restored.shots[0].duration).toBe(doc.shots[0].duration);
  expect(saved.scenes[0].shots).toEqual([]);
});
