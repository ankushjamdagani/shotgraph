import {reconcileAssemblyTransitions} from './assemblyModel';
import {emptyTimeline,layerFrames,timelineIssues,frameRate} from '../../../../server/src/domain/timeline';
import { describe, expect, it } from 'vitest';
import type { FilmProject, WorkingCut } from '../../types';
import {
  forcePictureLayer,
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
const cut:WorkingCut={...emptyTimeline(30),lanes:[{id:'titles',name:'Titles',kind:'text',muted:false,volume:1}],sequence:[{id:'placement',shotId:'shot',sceneId:'scene',sourceId:'take',sourceStartSec:2,frames:180,volume:1}],layers:[]};
cut.layers.push(layerFrames(cut,{id:'title',nodeId:'text',kind:'text',laneId:'titles',offsetSec:1,durationSec:4},'placement'));
describe('production assembly', () => {
  it('round trips real sources, placement identity, lanes and timing', () => {
    const doc = readAssembly(project, cut);
    const result = writeAssembly(project, cut, doc);
    expect(doc.items[0]).toMatchObject({
      nodeId: 'text',
      text: 'Hello',
      shotId: 'placement',
    });
    expect(result.cut.sequence[0]).toMatchObject(cut.sequence[0]);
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
    expect(result.cut.sequence).toHaveLength(2);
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
  expect(saved.sequence[0].sourceId).toBeUndefined();
});

it('keeps transition handles valid when splitting or removing a placement',()=>{
 const doc=readAssembly(project,cut);doc.shots.push({...doc.shots[0],id:'second'});doc.shots[0].transition={kind:'dissolve',duration:1};
 expect(splitAssembly(doc,'second',.5,30)).toBe(doc);expect(splitAssembly(doc,'placement',5.5,30)).toBe(doc);
 const split=splitAssembly(doc,'placement',3,30);expect(split.shots[0].transition).toBeUndefined();expect(split.shots[1].transition?.duration).toBe(1);
 expect(removeAssemblyShot(doc,'second').shots[0].transition).toBeUndefined();
});

it('fits reordered transitions to their new neighbors without mutating the previous edit',()=>{
  const source={...cut,layers:[],sequence:[
    {...cut.sequence[0],id:'a',frames:48,transition:{kind:'dissolve' as const,frames:12}},
    {...cut.sequence[0],id:'b',frames:48},
    {...cut.sequence[0],id:'c',frames:6},
  ],fps:24};
  const view=readAssembly(project,source);
  const reordered=reconcileAssemblyTransitions([view.shots[0],view.shots[2],view.shots[1]],24);
  const saved=writeAssembly(project,source,{...view,shots:reordered}).cut;
  expect(saved.sequence.map(c=>c.id)).toEqual(['a','c','b']);
  expect(saved.sequence[0].transition?.frames).toBe(5);
  expect(timelineIssues(saved)).toEqual([]);
  expect(view.shots[0].transition?.duration).toBe(.5);
  const terminal=reconcileAssemblyTransitions([view.shots[1],view.shots[2],view.shots[0]],24);
  expect(terminal.at(-1)?.transition).toBeUndefined();
  expect(writeAssembly(project,source,{...view,shots:terminal}).cut.sequence.at(-1)?.transition).toBeUndefined();
});

it('keeps incoming and outgoing transitions within the same clip, including NTSC output',()=>{
  for(const fps of [24,frameRate(29.97)]){
    const original=readAssembly(project,cut).shots[0];
    const shots=[{...original,id:'a',duration:48/fps,transition:{kind:'dissolve' as const,duration:12/fps}},
      {...original,id:'b',duration:20/fps,transition:{kind:'fade-black' as const,duration:12/fps}},
      {...original,id:'c',duration:48/fps}];
    const normalized=reconcileAssemblyTransitions(shots,fps);
    expect(normalized[0].transition?.duration).toBeCloseTo(12/fps);
    expect(normalized[1].transition?.duration).toBeCloseTo(8/fps);
    const saved=writeAssembly(project,{...cut,fps:fps===24?24:29.97},{...readAssembly(project,cut),items:[],shots:normalized}).cut;
    expect(timelineIssues(saved)).toEqual([]);
  }
});

it('previews schematics without saving media and carries panel origin through a split and replacement', () => {
  const p = structuredClone(project);
  const origin = { ownerId: 'board', itemId: 'panel' };
  Object.assign(p.nodes, {
    board: { artifacts: {}, shotList: [{ id: 'panel', action: 'Opening', notes: '' }] },
    picture: { title: 'Opening', artifacts: {}, filmTimelineSource: { ...origin, kind: 'panel', placeholder: true } },
  });
  const timeline = structuredClone(cut);
  Object.assign(timeline.sequence[0], { sourceId: 'picture', angle: origin.itemId, panelOrigin: origin });
  const view = readAssembly(p, timeline);
  expect(view.shots[0].thumbnail).toMatch(/^data:image\/svg/);
  const split = splitAssembly(view, 'placement', 2, 30);
  split.shots[1].takeId = 'take';
  const saved = writeAssembly(p, timeline, split).cut;
  expect(saved.sequence.map(clip => clip.angle)).toEqual([origin.itemId, origin.itemId]);
  expect(saved.sequence.map(clip => clip.panelOrigin)).toEqual([origin, origin]);
  expect(JSON.stringify(saved)).not.toContain('data:image');
  expect(p.nodes.picture.artifacts.mediaUrl).toBeUndefined();
});

it('forcing a picture layer shows that layer on every placement, or a card naming what is missing', () => {
  const doc = emptyTimeline(24, 320, 180);
  doc.sequence = [
    { id: 'a', sceneId: 's', shotId: 'shot', panelOrigin: { ownerId: 'scene', itemId: 'p1' }, sourceId: 'take', sourceStartSec: 0.5, frames: 24, volume: 1 },
    { id: 'b', sceneId: 's', panelOrigin: { ownerId: 'scene', itemId: 'p2' }, sourceStartSec: 0, frames: 24, volume: 1 },
  ];
  const project = { id: 'demo', scenes: [], activeWorkingCutId: 'cut', timelines: { cut: { takes: { shot: 'take' } } }, nodes: {
    scene: { id: 'scene', stage: 'scene', title: 'Scene', parentId: null, artifacts: {}, shotList: [
      { id: 'p1', label: 'Wide', frame: { mediaUrl: 'assets/sketch.png' } },
      { id: 'p2', label: 'Close' },
    ] },
    previs: { id: 'previs', stage: 'previs', title: 'Previs', parentId: 'scene', artifacts: {} },
    shot: { id: 'shot', stage: 'shot', title: 'Wide', parentId: 'previs', artifacts: { metadata: { planId: 'p1' } } },
    take: { id: 'take', stage: 'footage', title: 'Take 1', parentId: 'shot', artifacts: { mediaUrl: 'assets/take.mp4' } },
  } } as unknown as FilmProject;
  const keyed = (file: string) => 'media:' + file;
  const sketches = forcePictureLayer(project, doc, 'sketch', keyed);
  expect(sketches.document.sequence.map(clip => clip.sourceId)).toEqual(['layer:sketch:a', 'layer:sketch:b']);
  expect(sketches.sources).toEqual([
    { id: 'layer:sketch:a', kind: 'image', url: 'media:assets/sketch.png' },
    { id: 'layer:sketch:b', kind: 'pending', text: 'Close · No sketch yet' },
  ]);
  const takes = forcePictureLayer(project, doc, 'take', keyed);
  expect(takes.sources[0]).toEqual({ id: 'layer:take:a', kind: 'video', url: 'media:assets/take.mp4' });
  expect(takes.document.sequence[0].sourceStartSec).toBe(0.5);
  expect(doc.sequence[0].sourceId).toBe('take');
});
