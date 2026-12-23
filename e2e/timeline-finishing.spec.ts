import {test,expect,createShotFromPanel} from './fixtures';
import {emptyTimeline,timelineIssues} from '../server/src/domain/timeline';

test('reordering transition clips saves valid timing, clears terminal transitions and supports undo',async({page,request,project})=>{
 const base='/api/projects/'+project.id,id=project.activeWorkingCutId,state=async()=>(await request.get(base)).json();
 const clips=[];
 for(const[label,frames]of [['A',48],['B',48],['C',6]]as const){
  const shot = await createShotFromPanel(request, base, project.nodes.node_scene_1.id, 'Reorder ' + label);
  const t=await request.post(base+'/nodes',{data:{stage:'footage',parentId:shot.id,title:'Take '+label}});expect(t.ok(),await t.text()).toBeTruthy();const{node:take}=await t.json();
  clips.push({id:label,shotId:shot.id,sceneId:shot.sceneId,sourceId:take.id,sourceStartSec:0,frames,volume:1,...(label==='A'?{transition:{kind:'dissolve' as const,frames:12}}:{})});
 }
 // Assemble the sample film first and keep its film state, so the sample scenes stay removed (tombstoned).
 expect((await request.post(base+'/film-timeline')).ok()).toBeTruthy();
 const film=(await state()).timelines[id];
 const r=await request.patch(base+'/timelines/'+id,{data:{revision:(await state()).revision,document:{...emptyTimeline(project.fps,160,90),filmScriptId:film.filmScriptId,filmSources:film.filmSources,filmEdited:film.filmEdited,sequence:clips}}});expect(r.ok(),await r.text()).toBeTruthy();
 await page.goto('/?projectId='+project.id + '&workspace=nodes');
 const a=page.getByRole('button',{name:'Select Reorder A',exact:true}),b=page.getByRole('button',{name:'Select Reorder B',exact:true});
 await b.focus();await b.press('Alt+ArrowRight');
 await expect.poll(async()=>(await state()).timelines[id].sequence.map((c:any)=>c.id)).toEqual(['A','C','B']);
 let document=(await state()).timelines[id];expect(document.sequence[0].transition.frames).toBe(5);expect(timelineIssues(document)).toEqual([]);
 await a.focus();await a.press('Alt+ArrowRight');
 await expect.poll(async()=>(await state()).timelines[id].sequence.map((c:any)=>c.id)).toEqual(['C','A','B']);
 await a.press('Alt+ArrowRight');
 await expect.poll(async()=>(await state()).timelines[id].sequence.map((c:any)=>c.id)).toEqual(['C','B','A']);
 await a.click();const transition=page.getByRole('combobox',{name:'Transition to next',exact:true});await expect(transition).toBeDisabled();await expect(transition).toContainText('Cut');
 document=(await state()).timelines[id];expect(document.sequence.at(-1).transition).toBeUndefined();expect(timelineIssues(document)).toEqual([]);
 await page.getByRole('button',{name:'Undo timeline edit',exact:true}).click();
 await expect.poll(async()=>(await state()).timelines[id].sequence.map((c:any)=>c.id)).toEqual(['C','A','B']);
 document=(await state()).timelines[id];expect(document.sequence[1].transition.frames).toBe(5);expect(timelineIssues(document)).toEqual([]);
 await page.reload();await expect(a).toBeVisible();expect(timelineIssues((await state()).timelines[id])).toEqual([]);
});
