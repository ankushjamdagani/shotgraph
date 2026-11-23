import {expect,test} from 'vitest';
import {emptyTimeline,timelineSchema,evaluateTimeline,timelineFrames,secondsToFrames,framesToSeconds,timelineIssues,timelineScenes,replaceTimelineScenes} from '../../src/domain/timeline.js';
const clip=(id:string,frames=48)=>({id,sourceId:id,shotId:'shot-'+id,sceneId:'scene',frames,sourceStartSec:1,volume:1});
test('mixed source frame rates keep explicit source seconds and exact output frames',()=>{
 expect(secondsToFrames(1001,29.97)).toBe(30000);expect(framesToSeconds(30000,29.97)).toBe(1001);
 const doc=emptyTimeline('motion',24);doc.sequence=[{...clip('a',60),sourceStartSec:1.2}];expect(evaluateTimeline(doc,24).clips[0].time).toBeCloseTo(2.2);expect(timelineFrames(doc)).toBe(60);
});
test('cross-dissolve overlaps adjacent clips and mixes both source clocks and gain',()=>{
 const doc=emptyTimeline('video',24);doc.sequence=[{...clip('a'),transition:{kind:'dissolve',frames:12}},clip('b')];expect(timelineFrames(doc)).toBe(84);
 const state=evaluateTimeline(doc,42);expect(state.clips.map(c=>[c.id,c.opacity,c.gain])).toEqual([['a',.5,.5],['b',.5,.5]]);expect(state.clips[1].time).toBe(1.25);
});
test('fade-through-black has a true black midpoint and rejects unsupported transition spans',()=>{
 const doc=emptyTimeline('video',24);doc.sequence=[{...clip('a'),transition:{kind:'fade-black',frames:12}},clip('b')];expect(evaluateTimeline(doc,42).clips.map(c=>c.opacity)).toEqual([0,0]);doc.sequence[0].transition!.frames=48;expect(timelineIssues(doc).length).toBeGreaterThan(0);
});
test('repeated scene groups preserve A B A order through the planning view',()=>{
 const doc=emptyTimeline('video',24);doc.sequence=[{...clip('a'),sceneId:'A'},{...clip('b'),sceneId:'B'},{...clip('c'),sceneId:'A'}];const groups=timelineScenes(doc);expect(groups.map(g=>g.sceneId)).toEqual(['A','B','A']);replaceTimelineScenes(doc,groups);expect(doc.sequence.map(c=>c.sourceId)).toEqual(['a','b','c']);
});
test('attached layers follow placements while timeline layers stay fixed and audio fades multiply gain',()=>{
 const doc=emptyTimeline('motion',24);doc.sequence=[clip('a'),clip('b')];doc.lanes=[{id:'audio',name:'Audio',kind:'sound',volume:.4,muted:false}];doc.layers=[{id:'music',nodeId:'sound',kind:'sound',laneId:'audio',attachmentId:'a',startFrame:12,frames:24,sourceStartSec:.5,x:50,y:50,scale:1,opacity:1,volume:.5,fadeInFrames:12,fadeOutFrames:0}];expect(evaluateTimeline(doc,18).layers[0].gain).toBeCloseTo(.1);doc.sequence.reverse();expect(evaluateTimeline(doc,66).layers[0].time).toBeCloseTo(.75);doc.lanes[0].muted=true;expect(evaluateTimeline(doc,66).layers).toEqual([]);
});
