import {syncAssemblyUsage} from '../../src/services/assembly.js';
import {emptyTimeline,secondsToFrames} from '../../src/domain/timeline.js';
import { afterEach, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { defaultMotionComposition } from '../../src/domain/motionComposition.js';
import { motionIdentity, motionSegments,  syncMotionUsage } from '../../src/services/motionAssembly.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { previewGraphDeletion, applyGraphDeletion } from '../../src/services/graphDeletion.js';
import { activateNodeVariant } from '../../src/services/nodeVariants.js';
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root,{recursive:true,force:true}))); });
async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'motion-assembly-')); roots.push(root);
  const project = await ProjectService.initProject(root,'Composition',{ initGit: false, basePresetId: 'naturalist_doc' });
  for (const [id,shotId] of [['takeA','node_shot_01'],['takeB','node_shot_2']]) {
    const shot = project.nodes[shotId];
    project.nodes[id] = {id,type:'source.motion',stage:'motion_take',parentId:shot.id,shotId:shot.id,sceneId:shot.sceneId,title:id,prompt:'',versionLabel:'Variant A',modelEngine:'external', ...getDefaultPortsForType('source.motion'),artifacts:{metadata:{motion:defaultMotionComposition(3)}},metadata:{createdAt:'',status:'ready'}};
  }
  project.nodes.motion = { id:'motion',type:'editor.motion',stage:'motion',parentId:null,title:'Whole film',prompt:'',versionLabel:'Variant A',modelEngine:'external',...getDefaultPortsForType('editor.motion'),artifacts:{metadata:{}},metadata:{createdAt:'',status:'ready'}};
  project.timelines.motion=emptyTimeline('motion',30);
  return project;
}
const sequence = [{id:'a',takeId:'takeA',trimStartSec:0.5,durationSec:1},{id:'b',takeId:'takeB',trimStartSec:0,durationSec:2}];
test('Motion is independent, derives planning through Takes, and synchronizes typed source edges',async()=>{
  const p=await setup(); p.timelines.motion.sequence=sequence.map(s=>({id:s.id,sourceId:s.takeId,sourceStartSec:s.trimStartSec,frames:secondsToFrames(s.durationSec,30),shotId:p.nodes[s.takeId].shotId,sceneId:p.nodes[s.takeId].sceneId,volume:1})); await ProjectService.saveProject(p);
  expect(p.nodes.motion.parentId).toBeNull();expect(p.nodes.motion.sceneId).toBeUndefined();
  expect(motionSegments(p,p.nodes.motion).map(s=>[s.shotId,s.startSec,s.durationSec])).toEqual([['node_shot_01',0,1],['node_shot_2',1,2]]);
  expect(p.timelines.motion.sequence.reduce((n,c)=>n+c.frames,0)).toBe(90);
  expect(Object.values(p.edges!).filter(e=>e.id.startsWith('assembly_usage:'))).toHaveLength(2);

});
test('source and planning changes invalidate a composition render while preserving its output',async()=>{
  const p=await setup();p.timelines.motion.sequence=sequence.map(s=>({id:s.id,sourceId:s.takeId,sourceStartSec:s.trimStartSec,frames:secondsToFrames(s.durationSec,30),shotId:p.nodes[s.takeId].shotId,sceneId:p.nodes[s.takeId].sceneId,volume:1}));
  const identity = motionIdentity(p,p.nodes.takeA);
  p.nodes.otherMotion = {...structuredClone(p.nodes.motion),id:'otherMotion'};
  expect(motionIdentity(p,p.nodes.takeA)).toBe(identity);
  p.nodes.node_shot_01.prompt='Changed Shot plan';
  expect(motionIdentity(p,p.nodes.takeA)).not.toBe(identity);
  p.nodes.motion.artifacts.mediaUrl='assets/motion/render.mp4';p.nodes.motion.artifacts.metadata!.renderInputIdentity=motionIdentity(p,p.nodes.motion);
  syncMotionUsage(p);expect(p.nodes.motion.isStale).not.toBe(true);
  p.nodes.takeA.prompt='New choreography';syncMotionUsage(p);expect(p.nodes.motion.isStale).toBe(true);
  expect(p.nodes.motion.artifacts.mediaUrl).toBe('assets/motion/render.mp4');
});
test('Motion Variants retain independent sequences and explicit Take Variant selection targets one consumer',async()=>{
  const p=await setup();p.timelines.motion.sequence=sequence.map(s=>({id:s.id,sourceId:s.takeId,sourceStartSec:s.trimStartSec,frames:secondsToFrames(s.durationSec,30),shotId:p.nodes[s.takeId].shotId,sceneId:p.nodes[s.takeId].sceneId,volume:1}));await ProjectService.saveProject(p);
  const variant=await ProjectService.branchVersionNode(p,'motion','Variant B','Alternate assembly');
  p.timelines[variant.id].sequence=p.timelines[variant.id].sequence.slice(1);expect(p.timelines.motion.sequence).toHaveLength(2);
  p.nodes.takeC={...structuredClone(p.nodes.takeA),id:'takeC',versionOfId:'takeA',variantFamilyId:'takeA',variantLabel:'Variant B'};
  activateNodeVariant(p,'takeC',{consumerId:'motion',placementId:'a'});
  expect(p.timelines.motion.sequence[0].sourceId).toBe('takeC');
  expect(p.timelines[variant.id].sequence[0].sourceId).toBe('takeB');
});
test('deleting a source removes its placements, preserves downstream Motion and marks the previous render stale',async()=>{
  const p=await setup();p.timelines.motion.sequence=sequence.map(s=>({id:s.id,sourceId:s.takeId,sourceStartSec:s.trimStartSec,frames:secondsToFrames(s.durationSec,30),shotId:p.nodes[s.takeId].shotId,sceneId:p.nodes[s.takeId].sceneId,volume:1}));p.nodes.motion.artifacts.mediaUrl='assets/motion/render.mp4';p.nodes.motion.artifacts.metadata!.renderInputIdentity=motionIdentity(p,p.nodes.motion);
  const impact=previewGraphDeletion(p,['takeA']);expect(impact.cuts).toContain('Whole film');applyGraphDeletion(p,impact);syncMotionUsage(p);syncAssemblyUsage(p);
  expect(p.nodes.motion).toBeDefined();expect(p.timelines.motion.sequence.map(s=>s.sourceId)).toEqual(['takeB']);expect(p.nodes.motion.isStale).toBe(true);
});
