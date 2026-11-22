import { afterEach, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { defaultMotionComposition } from '../../src/domain/motionComposition.js';
import { motionIdentity, motionSegments, setMotionSequence, syncMotionUsage } from '../../src/services/motionAssembly.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { previewGraphDeletion, applyGraphDeletion } from '../../src/services/graphDeletion.js';
import { activateNodeVariant } from '../../src/services/nodeVariants.js';
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root,{recursive:true,force:true}))); });
async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'motion-assembly-')); roots.push(root);
  const project = await ProjectService.initProject(root,'Composition',{initGit:false});
  for (const [id,shotId] of [['takeA','node_shot_01'],['takeB','node_shot_2']]) {
    const shot = project.nodes[shotId];
    project.nodes[id] = {id,type:'source.motion',stage:'motion_take',parentId:shot.id,shotId:shot.id,sceneId:shot.sceneId,title:id,prompt:'',versionLabel:'Variant A',modelEngine:'external', ...getDefaultPortsForType('source.motion'),artifacts:{metadata:{motion:defaultMotionComposition(3)}},metadata:{createdAt:'',status:'ready'}};
  }
  project.nodes.motion = { id:'motion',type:'editor.motion',stage:'motion',parentId:null,title:'Whole film',prompt:'',versionLabel:'Variant A',modelEngine:'external',...getDefaultPortsForType('editor.motion'),artifacts:{metadata:{motion:defaultMotionComposition(1),motionSequence:[]}},metadata:{createdAt:'',status:'ready'}};
  return project;
}
const sequence = [{id:'a',takeId:'takeA',trimStartSec:0.5,durationSec:1},{id:'b',takeId:'takeB',trimStartSec:0,durationSec:2}];
test('Motion is independent, derives planning through Takes, and synchronizes typed source edges',async()=>{
  const p=await setup(); setMotionSequence(p,p.nodes.motion,sequence); await ProjectService.saveProject(p);
  expect(p.nodes.motion.parentId).toBeNull();expect(p.nodes.motion.sceneId).toBeUndefined();
  expect(motionSegments(p,p.nodes.motion).map(s=>[s.shotId,s.startSec,s.durationSec])).toEqual([['node_shot_01',0,1],['node_shot_2',1,2]]);
  expect(p.nodes.motion.artifacts.metadata!.motion.durationSec).toBe(3);
  expect(Object.values(p.edges!).filter(e=>e.id.startsWith('motion_usage:'))).toHaveLength(2);
  expect(()=>setMotionSequence(p,p.nodes.motion,[{...sequence[0],durationSec:4}])).toThrow('trim exceeds');
  expect(()=>setMotionSequence(p,p.nodes.motion,[{...sequence[0],takeId:'node_footage_01'}])).toThrow('Motion Takes');
});
test('source and planning changes invalidate a composition render while preserving its output',async()=>{
  const p=await setup();setMotionSequence(p,p.nodes.motion,sequence);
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
  const p=await setup();setMotionSequence(p,p.nodes.motion,sequence);await ProjectService.saveProject(p);
  const variant=await ProjectService.branchVersionNode(p,'motion','Variant B','Alternate assembly');
  setMotionSequence(p,variant,[sequence[1]]);expect(p.nodes.motion.artifacts.metadata!.motionSequence).toHaveLength(2);
  p.nodes.takeC={...structuredClone(p.nodes.takeA),id:'takeC',versionOfId:'takeA',variantFamilyId:'takeA',variantLabel:'Variant B'};
  activateNodeVariant(p,'takeC',{consumerId:'motion',placementId:'a'});
  expect(p.nodes.motion.artifacts.metadata!.motionSequence[0].takeId).toBe('takeC');
  expect(variant.artifacts.metadata!.motionSequence[0].takeId).toBe('takeB');
});
test('deleting a source removes its placements, preserves downstream Motion and marks the previous render stale',async()=>{
  const p=await setup();setMotionSequence(p,p.nodes.motion,sequence);p.nodes.motion.artifacts.mediaUrl='assets/motion/render.mp4';p.nodes.motion.artifacts.metadata!.renderInputIdentity=motionIdentity(p,p.nodes.motion);
  const impact=previewGraphDeletion(p,['takeA']);expect(impact.cuts).toContain('Whole film');applyGraphDeletion(p,impact);syncMotionUsage(p);
  expect(p.nodes.motion).toBeDefined();expect(p.nodes.motion.artifacts.metadata!.motionSequence.map((s:any)=>s.takeId)).toEqual(['takeB']);expect(p.nodes.motion.isStale).toBe(true);
});
