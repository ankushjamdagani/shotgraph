import {emptyTimeline,layerFrames} from '../../src/domain/timeline.js';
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
        type: 'editor.video',
        parentId: null,
      }),
      shot: node('shot', 'shot', { sceneId: 'scene' }),
    },
    timelines:{cut:{...emptyTimeline('video',30,1920,1080),sequence:[{id:'slot',shotId:'shot',sceneId:'scene',sourceStartSec:0,frames:180,volume:1}]}},
  } as unknown as FilmProject;
}
test('native sources and usage links are created with the cut and overrun warnings are saveable', () => {
  const project = fixture();
  const cut = project.timelines.cut;
  cut.lanes=[{id:'text-lane',kind:'text',name:'Titles',muted:false,volume:1}];
  cut.layers = [layerFrames(cut,
    {
      id: 'layer',
      nodeId: 'title',
      kind: 'text',
      laneId: 'text-lane',
      offsetSec: 5,
      durationSec: 2,
    },'slot')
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
    expect.objectContaining({ sourceNodeId:'title',targetNodeId:'cut' }),
  );
  expect(
    validateWorkingCutSequence(project, project.timelines),
  ).toEqual([]);
  expect(assemblyWarnings(project, cut)).toHaveLength(1);
});
test('split placements may share a source; duplicate placement IDs are rejected', () => {
  const project = fixture();
  const cut = project.timelines.cut;
  cut.sequence.push({...cut.sequence[0],id:'second',sourceStartSec:3,frames:90});
  expect(
    validateWorkingCutSequence(project, project.timelines),
  ).toEqual([]);
  cut.sequence[1].id=cut.sequence[0].id;
  expect(
    validateWorkingCutSequence(project, project.timelines).length,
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
    const cut = project.timelines.cut;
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
    cut.lanes = [{ id: 'music', name: 'Music', kind: 'sound', volume: 0.5,muted:false }];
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

test('editable export includes managed media and originals with portable manifest paths',async()=>{
  const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
  const {exportTimelineSources}=await import('../../src/services/timelineRuntime.js');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'timeline-sources-'));
  try{
    const p=fixture();p.projectRoot=root;await fs.mkdir(path.join(root,'assets'));await fs.mkdir(path.join(root,'raw_footage'));
    await fs.writeFile(path.join(root,'assets/clip.webm'),'managed');await fs.writeFile(path.join(root,'raw_footage/original.mov'),'original');
    p.nodes.media={id:'media',title:'Imported',type:'assembly.overlay',artifacts:{mediaUrl:'assets/clip.webm',metadata:{sourceFile:'raw_footage/original.mov'}}} as any;
    p.timelines.cut.sequence=[{id:'media-slot',sourceId:'media',sourceStartSec:0,frames:30,volume:1}];
    const folder=await exportTimelineSources(p,'cut'),manifest=JSON.parse(await fs.readFile(path.join(folder,'timeline.json'),'utf8'));
    const source=manifest.sources[0].artifacts;expect(source.metadata.sourceFile).toBe(source.original);
    expect(await fs.readFile(path.join(folder,source.media),'utf8')).toBe('managed');expect(await fs.readFile(path.join(folder,source.original),'utf8')).toBe('original');expect(manifest.document.sequence[0].id).toBe('media-slot');
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
