import { expect, test } from 'vitest';
import { applyAssemblySources } from '../../src/services/assembly.js';
import {
  assemblyWarnings,
  validateWorkingCutSequence,
} from '../../src/services/workingCutSequence.js';
import { titleSvg } from '../../src/services/assemblyDelivery.js';
import type { FilmProject } from '../../src/services/projectService.js';
function fixture(): FilmProject {
  const node = (id: string, stage: string, extra: object = {}) => ({
    id,
    stage,
    title: id,
    parentId: null,
    position: { x: 0, y: 0 },
    artifacts: {},
    ...extra,
  });
  return {
    id: 'p',
    projectRoot: '/tmp/test',
    name: 'Film',
    fps: 30,
    targetDurationSec: 6,
    aspectRatio: '16:9',
    activeCut: {},
    scenes: [
      { id: 'scene', name: 'Scene', scriptId: 'script', targetDurationSec: 6 },
    ],
    nodes: {
      script: node('script', 'script'),
      cut: node('cut', 'assembly', {
        type: 'director.working_cut',
        parentId: 'script',
      }),
      shot: node('shot', 'shot', { sceneId: 'scene' }),
    },
    workingCutSequence: {
      version: 1,
      originalByScript: { script: 'cut' },
      cuts: {
        cut: {
          scriptId: 'script',
          scenes: [
            {
              sceneId: 'scene',
              shots: [{ placementId: 'slot', shotId: 'shot', durationSec: 6, trimStartSec: 0 }],
            },
          ],
          layers: [],
        },
      },
    },
  } as unknown as FilmProject;
}
test('native sources and usage links are created with the cut and overrun warnings are saveable', () => {
  const project = fixture();
  const cut = project.workingCutSequence!.cuts.cut;
  cut.lanes = [{ id: 'text-lane', kind: 'text', name: 'Titles' }];
  cut.scenes[0].shots[0].layers = [
    {
      id: 'layer',
      nodeId: 'title',
      kind: 'text',
      laneId: 'text-lane',
      offsetSec: 5,
      durationSec: 2,
    },
  ];
  applyAssemblySources(project, 'cut', cut, [
    {
      id: 'title',
      text: 'Hello',
      font: 'serif',
      size: 32,
      color: '#ffffff',
      align: 'center',
    },
  ]);
  expect(project.nodes.title).toMatchObject({
    type: 'assembly.text',
    parentId: 'shot',
    artifacts: { textContent: 'Hello' },
  });
  expect(Object.values(project.edges!)).toContainEqual(
    expect.objectContaining({ sourceNodeId: 'shot', targetNodeId: 'title' }),
  );
  expect(
    validateWorkingCutSequence(project, project.workingCutSequence!),
  ).toEqual([]);
  expect(assemblyWarnings(project, cut)).toHaveLength(1);
});
test('split placements may share a source; duplicate placement IDs are rejected', () => {
  const project = fixture();
  const cut = project.workingCutSequence!.cuts.cut;
  cut.scenes[0].shots.push({
    ...cut.scenes[0].shots[0],
    placementId: 'second',
    trimStartSec: 3,
    durationSec: 3,
  });
  expect(
    validateWorkingCutSequence(project, project.workingCutSequence!),
  ).toEqual([]);
  cut.scenes[0].shots[1].placementId = cut.scenes[0].shots[0].placementId;
  expect(
    validateWorkingCutSequence(project, project.workingCutSequence!).length,
  ).toBeGreaterThan(0);
});
test('title materialization escapes user text and uses stored visual controls', () => {
  const svg = titleSvg(
    '<script>&hello',
    { font: 'serif', size: 32, color: '#ff0000', align: 'center' },
    {
      id: 'l',
      nodeId: 'n',
      kind: 'text',
      offsetSec: 0,
      durationSec: 1,
      x: 25,
      y: 50,
      opacity: 0.4,
    },
    1920,
    1080,
  );
  expect(svg).toContain('&lt;script&gt;&amp;hello');
  expect(svg).toContain('opacity="0.4"');
  expect(svg).toContain('x="480"');
});

test('delivery preserves overlay alpha/position and renders audio gain and fades', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtemp, mkdir, writeFile, readFile, rm } =
    await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { Resvg } = await import('@resvg/resvg-js');
  const { materializeAssemblyLayer } =
    await import('../../src/services/assemblyDelivery.js');
  const root = await mkdtemp(join(tmpdir(), 'assembly-delivery-'));
  try {
    const project = fixture();
    project.projectRoot = root;
    await mkdir(join(root, 'assets'));
    const picture = new Resvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="white"/></svg>',
    )
      .render()
      .asPng();
    await writeFile(join(root, 'assets', 'picture.png'), picture);
    project.nodes.picture = {
      ...project.nodes.shot,
      id: 'picture',
      artifacts: { mediaUrl: 'assets/picture.png', metadata: { image: true } },
    };
    const cut = project.workingCutSequence!.cuts.cut;
    const visual = await materializeAssemblyLayer(
      project,
      cut,
      {
        id: 'visual',
        nodeId: 'picture',
        kind: 'overlay',
        offsetSec: 0,
        durationSec: 0.1,
        x: 25,
        y: 50,
        scale: 0.5,
        opacity: 0.4,
      },
      30,
    );
    const frame = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        join(root, visual!.relative),
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        'pipe:1',
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    expect(frame[3]).toBe(0);
    expect(frame[(540 * 1920 + 480) * 4 + 3]).toBeGreaterThanOrEqual(100);
    expect(frame[(540 * 1920 + 480) * 4 + 3]).toBeLessThanOrEqual(103);
    expect(await readFile(join(root, 'assets', 'picture.png'))).toEqual(
      Buffer.from(picture),
    );
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=220:duration=0.2',
      join(root, 'assets', 'tone.wav'),
    ]);
    project.nodes.tone = {
      ...project.nodes.shot,
      id: 'tone',
      artifacts: { audioUrl: 'assets/tone.wav' },
    };
    cut.lanes = [{ id: 'music', name: 'Music', kind: 'sound', volume: 0.5 }];
    const audio = await materializeAssemblyLayer(
      project,
      cut,
      {
        id: 'audio',
        nodeId: 'tone',
        kind: 'sound',
        laneId: 'music',
        offsetSec: 0,
        durationSec: 0.2,
        volume: 0.5,
        fadeInSec: 0.05,
        fadeOutSec: 0.05,
      },
      30,
    );
    const samples = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      join(root, audio!.relative),
      '-f',
      'f32le',
      '-ac',
      '1',
      'pipe:1',
    ]);
    let peak = 0;
    for (let i = 0; i < samples.length; i += 4)
      peak = Math.max(peak, Math.abs(samples.readFloatLE(i)));
    expect(peak).toBeGreaterThan(0.03);
    expect(peak).toBeLessThan(0.032);
    expect(Math.abs(samples.readFloatLE(4))).toBeLessThan(0.001);
    cut.lanes[0].muted = true;
    expect(
      await materializeAssemblyLayer(
        project,
        cut,
        {
          id: 'muted',
          nodeId: 'tone',
          kind: 'sound',
          laneId: 'music',
          offsetSec: 0,
          durationSec: 0.2,
        },
        30,
      ),
    ).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
