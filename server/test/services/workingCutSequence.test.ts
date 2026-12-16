import {expect,test} from 'vitest';
import {emptyTimeline,timelineSchema} from '../../src/domain/timeline.js';
const clip=(id:string,frames=48)=>({id,sourceId:id,shotId:'shot-'+id,sceneId:'scene',frames,sourceStartSec:1,volume:1});
test('the timeline is one strict frame-based document',()=>{
 const doc=emptyTimeline(24);doc.sequence=[clip('a')];
 expect(timelineSchema.parse(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
 expect(timelineSchema.safeParse({...doc,scenes:[]}).success).toBe(false);
 expect(timelineSchema.safeParse({...doc,kind:'motion'}).success).toBe(false);
});
