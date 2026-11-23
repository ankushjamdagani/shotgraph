import {expect,test} from 'vitest';
import {emptyTimeline,timelineSchema,evaluateTimeline,timelineFrames,secondsToFrames,framesToSeconds,timelineIssues,timelineScenes,replaceTimelineScenes} from '../../src/domain/timeline.js';
import {createWorkingCutVariant} from '../../src/services/workingCutSequence.js';
const clip=(id:string,frames=48)=>({id,sourceId:id,shotId:'shot-'+id,sceneId:'scene',frames,sourceStartSec:1,volume:1});
test('Video and Motion use one strict frame-based document with independent Variants',()=>{
 for(const kind of ['video','motion'] as const){const doc=emptyTimeline(kind,24);doc.sequence=[clip('a')];const copy=createWorkingCutVariant(doc,'copy');copy.sequence[0].sourceStartSec=2;expect(doc.sequence[0].sourceStartSec).toBe(1);expect(timelineSchema.parse(JSON.parse(JSON.stringify(copy))).kind).toBe(kind);expect(createWorkingCutVariant(doc,'empty').sequence).toEqual([]);expect(timelineSchema.safeParse({...doc,scenes:[]}).success).toBe(false);}
});
