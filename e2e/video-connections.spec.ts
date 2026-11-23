import {test,expect} from './fixtures';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Video Takes connect before generation and after importing media',async({page,request,project,scratch})=>{
 const base='/api/projects/'+project.id,state=async()=>(await request.get(base)).json();
 const take=project.nodes.node_footage_01,videoId=project.activeWorkingCutId;
 expect(take.artifacts.mediaUrl).toBeUndefined();
 for(const[id,position]of [[take.id,{x:500,y:200}],[videoId,{x:950,y:200}]]as const){const r=await request.patch(base+'/nodes/'+id,{data:{position}});expect(r.ok(),await r.text()).toBeTruthy();}
 const connect=async(targetId:string)=>{
  await page.getByRole('button',{name:'Find node',exact:true}).click();const search=page.getByRole('textbox',{name:'Find node'});await search.fill(take.title);await search.press('Enter');
  const source=page.locator(`.react-flow__node[data-id="${take.id}"] [data-port-id="out_media"]`),target=page.locator(`.react-flow__node[data-id="${targetId}"] [data-port-id="in_media"]`);
  await expect(source).toBeVisible();await expect(source.locator('svg.lucide-plus')).toHaveCount(1);await expect(target).toBeVisible();await source.hover();const a=(await source.boundingBox())!,b=(await target.boundingBox())!;
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:16});await page.mouse.up();
  await expect.poll(async()=>(await state()).timelines[targetId].sequence.some((c:any)=>c.sourceId===take.id)).toBe(true);
  await expect(page.locator(`.react-flow__edge[data-id="assembly_usage:${take.id}:${targetId}"]`)).toHaveCount(1);
 };
 await page.goto('/?projectId='+project.id);await connect(videoId);
 await page.reload();const doc=(await state()).timelines[videoId],index=doc.sequence.findIndex((c:any)=>c.sourceId===take.id);await page.getByRole('slider',{name:'Timeline playhead',exact:true}).fill(String(doc.sequence.slice(0,index).reduce((sum:number,c:any)=>sum+c.frames,0)/doc.fps));await expect(page.frameLocator('iframe[title="Timeline composition preview"]').getByText(/generate or import video to preview/)).toBeVisible();
 await expect.poll(async()=>(await(await request.get(base+'/timelines/'+videoId+'/status')).json()).job?.status).not.toBe('running');
 const current=await state();const isolated=await request.patch(base+'/timelines/'+videoId,{data:{revision:current.revision,document:{...current.timelines[videoId],sequence:current.timelines[videoId].sequence.filter((c:any)=>c.sourceId)}}});expect(isolated.ok(),await isolated.text()).toBeTruthy();
 const response=await request.post(base+'/timelines/'+videoId+'/export',{data:{revision:(await state()).revision}});expect(response.ok(),await response.text()).toBeTruthy();
 await expect.poll(async()=>(await(await request.get(base+'/timelines/'+videoId+'/status')).json()).job?.status).toBe('failed');
 expect((await(await request.get(base+'/timelines/'+videoId+'/status')).json()).job.error).toContain('generate or import video before exporting');
 const file=path.join(scratch,'take.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=160x90:r=30:d=5','-c:v','libx264','-pix_fmt','yuv420p',file]);
 const imported=await request.post(base+`/nodes/${take.id}/media?filename=take.mp4&start=0&duration=5`,{headers:{'Content-Type':'application/octet-stream'},data:await fs.readFile(file)});expect(imported.ok(),await imported.text()).toBeTruthy();
 const second=await request.post(base+'/nodes',{data:{stage:'assembly',title:'Second Video',position:{x:950,y:450}}});expect(second.ok(),await second.text()).toBeTruthy();const{node}=await second.json();
 await page.goto('/?projectId='+project.id);await connect(node.id);
});
