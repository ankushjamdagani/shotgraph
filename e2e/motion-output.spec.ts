import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Motion inspects a whole web scene, renders on the same node and feeds Video directly', async ({ page, request, project, scratch }, info) => {
  test.setTimeout(120000);
  const base = '/api/projects/' + project.id;
  const state = async () => (await request.get(base)).json();
  const source = path.join(scratch, 'input'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<!doctype html><html><head></head><body style="margin:0"><div id="label"></div><script>window.render=t=>{document.body.style.background=t<0.5?"red":"blue";document.querySelector("#label").textContent="Scene "+t.toFixed(2)};</script><script type="module">import * as THREE from "three";const scene=new THREE.Scene();const camera=new THREE.PerspectiveCamera(45,innerWidth/innerHeight,.1,100);camera.position.z=4;const renderer=new THREE.WebGLRenderer({alpha:true});renderer.setSize(innerWidth,innerHeight-20);document.body.appendChild(renderer.domElement);const cube=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshNormalMaterial());scene.add(cube);const draw=window.render;window.render=t=>{draw(t);cube.rotation.y=t;renderer.render(scene,camera)};</script></body></html>');
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Whole motion' } });
  expect(created.ok(), await created.text()).toBeTruthy(); const { node } = await created.json();
  expect((await request.post(base + '/nodes', { data: { stage: 'motion_take' } })).status()).toBe(400);
  const composition = { runtime: 'web', entry: 'index.html', durationSec: 1, fps: 10, width: 160, height: 90, parameters: {} };
  const imported = await request.post(base + `/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const action = async (type: string) => {
    const r = await request.post(base + `/nodes/${node.id}/motion/${type}`, { data: { revision: (await state()).revision } }); expect(r.ok(), await r.text()).toBeTruthy();
    await expect.poll(async () => (await (await request.get(base + `/nodes/${node.id}/motion`)).json()).job?.status, { timeout: 60000 }).not.toBe('running');
    const description = await (await request.get(base + `/nodes/${node.id}/motion`)).json(); expect(description.job.status, JSON.stringify(description.job)).toBe('complete'); return description;
  };
  await action('prepare');
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Find node' }); await search.fill('Whole motion'); await search.press('Enter');
  await page.locator(`.react-flow__node[data-id="${node.id}"]`).click();
  const workspace = page.getByTestId('motion-workspace'); await expect(workspace).toBeVisible();
  await workspace.getByRole('combobox', { name: 'Motion model' }).click();
  await page.getByRole('option', { name: 'Claude CLI', exact: true }).click();
  await expect.poll(async () => (await state()).nodes[node.id].modelEngine).toBe('claude-cli');
  await expect(page.getByRole('slider', { name: 'Motion time' })).toBeEnabled();
  await page.getByRole('slider', { name: 'Motion time' }).fill('0.7');
  await expect(page.frameLocator('iframe[title="Motion composition preview"]').locator('#label')).toHaveText('Scene 0.70');
  await page.screenshot({ path: info.outputPath('motion-dark.png') });
  await page.getByTestId('theme-toggle').click(); await page.setViewportSize({ width: 1366, height: 900 });
  expect((await page.locator('iframe[title="Motion composition preview"]').boundingBox())!.height).toBeGreaterThan(200);
  expect(await page.locator('iframe[title="Motion composition preview"]').evaluate(el => el.clientHeight)).toBe(90);
  await page.screenshot({ path: info.outputPath('motion-light.png') });
  const before = await state(); await action('render'); const rendered = await state();
  expect(Object.keys(rendered.nodes)).toHaveLength(Object.keys(before.nodes).length);
  expect(rendered.nodes[node.id].artifacts.mediaUrl).toMatch(/\.mp4$/);
  expect((await fs.stat(path.join(scratch, rendered.nodes[node.id].artifacts.mediaUrl))).size).toBeGreaterThan(500);
  expect(rendered.nodes[node.id].parentId).toBe('node_shot_01');
  const connected = await request.post(base + `/nodes/${node.id}/use-in-video`, { data: { revision: rendered.revision, videoId: project.activeWorkingCutId } }); expect(connected.ok(), await connected.text()).toBeTruthy();
  const branched = await request.post('/api/tree/branch', { data: { projectId: project.id, parentNodeId: node.id, versionLabel: 'Variant B', prompt: 'Variant' } });
  expect(branched.ok(), await branched.text()).toBeTruthy(); const variant = (await branched.json()).node;
  const current = await state();
  expect(current.nodes[variant.id].artifacts.metadata.motionSourceRoot).not.toBe(current.nodes[node.id].artifacts.metadata.motionSourceRoot);
  const edit = await request.put(base + `/nodes/${variant.id}/motion/file`, { data: { revision: current.revision, file: 'index.html', content: '<html><body>Changed</body></html>' } }); expect(edit.ok(), await edit.text()).toBeTruthy();
  const final = await state(); expect(final.nodes[variant.id].isStale).toBeTruthy(); expect(final.nodes[node.id].isStale).toBeFalsy();
  expect(await fs.readFile(path.join(scratch, final.nodes[node.id].artifacts.metadata.motionSourceRoot, 'index.html'), 'utf8')).toContain('window.render');
});

test('Remotion composition source previews and renders without creating a Take', async ({ page, request, project, scratch }) => {
  test.setTimeout(120000);
  const base = '/api/projects/' + project.id, state = async () => (await request.get(base)).json();
  const root = path.join(scratch, 'remotion-input'); await fs.mkdir(root);
  await fs.writeFile(path.join(root, 'Scene.tsx'), 'import React from "react";import {AbsoluteFill,useCurrentFrame} from "remotion";export const Scene=()=>{const f=useCurrentFrame();return <AbsoluteFill style={{background:f<2?"red":"blue",color:"white"}}>Frame {f}</AbsoluteFill>};');
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Remotion scene' } }); const { node } = await created.json();
  const imported = await request.post(base + `/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: root, composition: { runtime: 'remotion', entry: 'Scene.tsx', exportName: 'Scene', durationSec: 0.4, fps: 10, width: 160, height: 90, parameters: {} } } }); expect(imported.ok(), await imported.text()).toBeTruthy();
  const count = Object.keys((await state()).nodes).length;
  for (const action of ['prepare', 'render']) {
    const response = await request.post(base + `/nodes/${node.id}/motion/${action}`, { data: { revision: (await state()).revision } }); expect(response.ok(), await response.text()).toBeTruthy();
    await expect.poll(async () => (await (await request.get(base + `/nodes/${node.id}/motion`)).json()).job.status, { timeout: 90000 }).not.toBe('running');
    const description = await (await request.get(base + `/nodes/${node.id}/motion`)).json(); expect(description.job.status, JSON.stringify(description.job)).toBe('complete');
    if (action === 'prepare') {
      await page.goto(description.job.previewUrl);
      await expect(page.getByText('Frame 0', { exact: true })).toBeVisible();
    }
  }
  const final = await state(); expect(Object.keys(final.nodes)).toHaveLength(count); expect(final.nodes[node.id].artifacts.mediaUrl).toMatch(/\.mp4$/);
});

test('project creation and Script variants do not create or own Videos', async ({ request, scratch }) => {
  const response = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'No automatic Video', path: path.join(scratch, 'independent'), emptyDAG: false } }); const { project } = await response.json();
  expect(project.timelines).toEqual({}); expect(project.activeWorkingCutId).toBeUndefined();
  const created = await request.post(`/api/projects/${project.id}/nodes`, { data: { stage: 'assembly', parentId: project.activeScriptId, title: 'Independent Video' } }); const current = (await created.json()).project;
  expect(current.nodes[current.activeWorkingCutId].parentId).toBeNull();
  const branched = await request.post('/api/tree/branch', { data: { projectId: project.id, parentNodeId: project.activeScriptId, versionLabel: 'Variant B', prompt: 'Alternative' } }); expect(branched.ok(), await branched.text()).toBeTruthy();
  const final = (await branched.json()).project; expect(Object.keys(final.timelines)).toEqual([current.activeWorkingCutId]);
});

test('shared Motion timeline preserves native sources, transitions, audio, Variants and direct MP4 export',async({page,request,project,scratch},info)=>{
 test.setTimeout(180000);
 const {execFileSync}=await import('node:child_process');
 const base='/api/projects/'+project.id,state=async()=> (await request.get(base)).json();
 const create=async(stage:string,title:string,parentId?:string)=>{const r=await request.post(base+'/nodes',{data:{stage,title,parentId}});expect(r.ok(),await r.text()).toBeTruthy();return(await r.json()).node;};
 const web=path.join(scratch,'native-web');await fs.mkdir(web);
 await fs.writeFile(path.join(web,'index.html'),'<html><body style="margin:0;background:transparent"><div id="shape" style="position:absolute;inset:20%;background:red"></div><script>window.render=t=>document.querySelector("#shape").dataset.time=t.toFixed(2)</script></body></html>');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=1',path.join(web,'tone.wav')]);
 const remotion=path.join(scratch,'native-remotion');await fs.mkdir(remotion);
 await fs.writeFile(path.join(remotion,'Scene.tsx'),'import React from "react";import {AbsoluteFill,useCurrentFrame} from "remotion";export const Scene=()=> <AbsoluteFill style={{background:"blue"}} data-frame={useCurrentFrame()}/>;');
 const takes=[];
 for(const [title,shotId,sourcePath,composition]of [
  ['Native red','node_shot_01',web,{runtime:'web',entry:'index.html',audioFile:'tone.wav'}],
  ['Native blue','node_shot_2',remotion,{runtime:'remotion',entry:'Scene.tsx',exportName:'Scene'}],
 ]as const){const n=await create('motion_take',title,shotId);takes.push(n);const r=await request.post(base+`/nodes/${n.id}/motion/import`,{data:{revision:(await state()).revision,sourcePath,composition:{...composition,durationSec:1,fps:10,width:160,height:90,parameters:{}}}});expect(r.ok(),await r.text()).toBeTruthy();}
 const motion=await create('motion','Complete Motion');let current=await state();
 const document={...current.timelines[motion.id],fps:10,width:160,height:90,sequence:takes.map((n,i)=>({id:'clip'+i,sourceId:n.id,shotId:n.shotId,sceneId:n.sceneId,sourceStartSec:0,frames:6,volume:.5,...(!i?{transition:{kind:'dissolve',frames:2}}:{})}))};
 const save=await request.patch(base+`/timelines/${motion.id}`,{data:{revision:current.revision,document}});expect(save.ok(),await save.text()).toBeTruthy();
 const action=async(type:string)=>{const r=await request.post(base+`/timelines/${motion.id}/${type}`,{data:{revision:(await state()).revision}});expect(r.ok(),await r.text()).toBeTruthy();await expect.poll(async()=> (await(await request.get(base+`/timelines/${motion.id}/status`)).json()).job.status,{timeout:90000}).not.toBe('running');const status=await(await request.get(base+`/timelines/${motion.id}/status`)).json();expect(status.job.status,JSON.stringify(status.job)).toBe('complete');return status;};
 const status=await action('prepare');await page.goto(status.previewUrl);
 await page.waitForFunction(()=> (window as any).__TIMELINE_READY);
 await page.evaluate(async()=>await(window as any).__TIMELINE_RENDER(5));
 await expect(page.frameLocator(`iframe[title="${takes[0].id}"]`).locator('#shape')).toHaveAttribute('data-time','0.50');
 await page.screenshot({path:info.outputPath('motion-dissolve.png')});
 const layered={...document,lanes:[{id:'overlay',name:'Native overlay',kind:'overlay',muted:false,volume:1}],layers:[{id:'native-overlay',nodeId:takes[0].id,kind:'overlay',laneId:'overlay',startFrame:0,frames:10,sourceStartSec:0,x:50,y:50,scale:1,opacity:1,volume:0,fadeInFrames:0,fadeOutFrames:0}]};
 await page.evaluate(async document=>{window.dispatchEvent(new MessageEvent('message',{source:window.parent,data:{channel:'shotgraph-timeline',type:'document',document}}));await(window as any).__TIMELINE_RENDER(8);},layered);
 const alpha=execFileSync('ffmpeg',['-v','error','-i','pipe:0','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{input:await page.screenshot(),maxBuffer:16*1024*1024});const viewport=page.viewportSize()!,sample=(x:number,y:number)=> (y*viewport.width+x)*3;const middle=sample(Math.floor(viewport.width/2),Math.floor(viewport.height/2));expect(alpha[middle]).toBeGreaterThan(230);const corner=sample(Math.floor(viewport.width/2-viewport.width*.4),Math.floor(viewport.height/2));expect(alpha[corner+2]).toBeGreaterThan(230);

 await action('export');current=await state();
 expect(current.nodes[takes[0].id].artifacts.mediaUrl).toBeUndefined();expect(current.nodes[takes[1].id].artifacts.mediaUrl).toBeUndefined();
 const output=path.join(scratch,current.nodes[motion.id].artifacts.mediaUrl);
 const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_format','-show_streams','-of','json',output],{encoding:'utf8'}));expect(Number(probe.format.duration)).toBeCloseTo(1,1);expect(probe.streams.some((s:any)=>s.codec_type==='audio')).toBeTruthy();
 const pixels=execFileSync('ffmpeg',['-v','error','-i',output,'-vf','select=eq(n\\,5)','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);const center=(45*160+80)*3;expect(pixels[center]).toBeGreaterThan(90);expect(pixels[center+2]).toBeGreaterThan(90);
 const exportSources=await request.post(base+`/timelines/${motion.id}/source-export`,{data:{revision:current.revision}});expect(exportSources.ok(),await exportSources.text()).toBeTruthy();const {folder}=await exportSources.json();const manifest=JSON.parse(await fs.readFile(path.join(folder,'timeline.json'),'utf8'));expect(manifest.document.sequence[0].transition.frames).toBe(2);expect(manifest.sources).toHaveLength(2);
 const variant=await request.post(base+'/timelines',{data:{revision:current.revision,sourceId:motion.id,start:'copy',title:'Alternate Motion'}});expect(variant.ok(),await variant.text()).toBeTruthy();
 await page.goto('/?projectId='+project.id);await page.getByRole('button',{name:'Find node',exact:true}).click();const search=page.getByRole('textbox',{name:'Find node'});await search.fill('Complete Motion');await search.press('Enter');await page.locator(`.react-flow__node[data-id="${motion.id}"]`).click();
 const workspace=page.getByTestId('timeline-editor-workspace');await expect(workspace).toHaveAttribute('data-editor-kind','motion');await expect(workspace.getByRole('button',{name:'Export MP4',exact:true})).toBeVisible();await expect(workspace.getByRole('button',{name:'Snap',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('shared-motion-dark.png')});await page.getByTestId('theme-toggle').click();await page.setViewportSize({width:1366,height:900});await page.screenshot({path:info.outputPath('shared-motion-light.png')});
 await page.reload();await expect(workspace).toHaveAttribute('data-editor-kind','motion');
 const forbidden=await request.post(base+`/nodes/${motion.id}/use-in-video`,{data:{revision:(await state()).revision,videoId:project.activeWorkingCutId}});expect(forbidden.ok(),await forbidden.text()).toBeTruthy();
});
