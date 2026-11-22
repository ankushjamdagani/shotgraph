import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Motion inspects a whole web scene, renders on the same node and feeds an independent Video', async ({ page, request, project, scratch }, info) => {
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
  expect(await page.locator('iframe[title="Motion composition preview"]').evaluate(el => el.clientHeight)).toBeGreaterThan(200);
  await page.screenshot({ path: info.outputPath('motion-light.png') });
  const before = await state(); await action('render'); const rendered = await state();
  expect(Object.keys(rendered.nodes)).toHaveLength(Object.keys(before.nodes).length);
  expect(rendered.nodes[node.id].artifacts.mediaUrl).toMatch(/\.mp4$/);
  expect((await fs.stat(path.join(scratch, rendered.nodes[node.id].artifacts.mediaUrl))).size).toBeGreaterThan(500);
  expect(rendered.nodes[node.id].parentId).toBe('node_shot_01');
  const connected = await request.post(base + `/nodes/${node.id}/use-in-video`, { data: { revision: rendered.revision, videoId: project.activeWorkingCutId } }); expect(connected.ok(), await connected.text()).toBeTruthy();
  const connectedState = (await connected.json()).project;
  expect(connectedState.nodes[project.activeWorkingCutId].parentId).toBeNull();
  expect(connectedState.workingCutSequence.cuts[project.activeWorkingCutId].scenes.flatMap((s: any) => s.shots)[0].videoTakeId).toBe(node.id);
  expect(Object.values(connectedState.edges).some((e: any) => e.sourceNodeId === node.id && e.targetNodeId === project.activeWorkingCutId)).toBeTruthy();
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
  const response = await request.post('/api/projects/create', { data: { name: 'No automatic Video', path: path.join(scratch, 'independent'), emptyDAG: false } }); const { project } = await response.json();
  expect(project.workingCutSequence.cuts).toEqual({}); expect(project.activeWorkingCutId).toBeUndefined();
  const created = await request.post(`/api/projects/${project.id}/nodes`, { data: { stage: 'assembly', parentId: project.activeScriptId, title: 'Independent Video' } }); const current = (await created.json()).project;
  expect(current.nodes[current.activeWorkingCutId].parentId).toBeNull();
  const branched = await request.post('/api/tree/branch', { data: { projectId: project.id, parentNodeId: project.activeScriptId, versionLabel: 'Variant B', prompt: 'Alternative' } }); expect(branched.ok(), await branched.text()).toBeTruthy();
  const final = (await branched.json()).project; expect(Object.keys(final.workingCutSequence.cuts)).toEqual([current.activeWorkingCutId]);
});

test('Motion composes editable web and Remotion Takes, renders audio/video and feeds Video with planning provenance', async ({page,request,project,scratch}, info) => {
  test.setTimeout(180000);
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);
  const base='/api/projects/'+project.id, state=async()=> (await request.get(base)).json();
  const web=path.join(scratch,'web-input'), remotion=path.join(scratch,'remotion-input');
  await fs.mkdir(web);await fs.mkdir(remotion);
  await fs.writeFile(path.join(web,'index.html'), '<!doctype html><html><head></head><body style="margin:0;background:#df3423;color:white;font:24px sans-serif"><div id="label"></div><script>window.render=t=>document.querySelector("#label").textContent="Web "+t.toFixed(2)</script></body></html>');
  await exec('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=0.6',path.join(web,'tone.wav')]);
  await fs.writeFile(path.join(remotion,'Scene.tsx'), 'import React from "react";import {AbsoluteFill,useCurrentFrame} from "remotion";export const Scene=()=> <AbsoluteFill style={{background:"#1641ac",color:"white",fontSize:24}}>Remotion {useCurrentFrame()}</AbsoluteFill>;');
  const createTake=async(title:string,shotId:string,sourcePath:string,config:any,y:number)=>{
    const response=await request.post(base+'/nodes',{data:{stage:'motion_take',parentId:shotId,title,position:{x:500,y}}});expect(response.ok(),await response.text()).toBeTruthy();const {node}=await response.json();
    const imported=await request.post(base+`/nodes/${node.id}/motion/import`,{data:{revision:(await state()).revision,sourcePath,composition:{durationSec:0.6,fps:10,width:160,height:90,parameters:{},...config}}});expect(imported.ok(),await imported.text()).toBeTruthy();return node;
  };
  const first=await createTake('Red reveal','node_shot_01',web,{runtime:'web',entry:'index.html',audioFile:'tone.wav'},800);
  const second=await createTake('Blue resolve','node_shot_2',remotion,{runtime:'remotion',entry:'Scene.tsx',exportName:'Scene'},1100);
  expect(Object.values((await state()).nodes).filter((n:any)=>n.type==='editor.motion')).toHaveLength(0);
  const created=await request.post(base+'/nodes',{data:{stage:'motion',parentId:project.activeScriptId,title:'Complete Motion',position:{x:1000,y:800}}});expect(created.ok(),await created.text()).toBeTruthy();const {node:motion}=await created.json();
  expect(motion.parentId).toBeNull();expect(motion.shotId).toBeUndefined();expect(motion.type).toBe('editor.motion');
  const outputSettings=await request.patch(base+`/nodes/${motion.id}/motion`,{data:{revision:(await state()).revision,composition:{...motion.artifacts.metadata.motion,width:160,height:90,fps:10}}});expect(outputSettings.ok(),await outputSettings.text()).toBeTruthy();
  await page.goto('/?projectId='+project.id);
  await page.getByRole('button',{name:'Fit canvas to screen'}).click();
  const sourceHandle=page.locator(`.react-flow__node[data-id="${first.id}"] [data-port-id="out_code"]`), targetHandle=page.locator(`.react-flow__node[data-id="${motion.id}"] [data-port-id="in_code"]`);
  await sourceHandle.hover();
  const start=(await sourceHandle.boundingBox())!, end=(await targetHandle.boundingBox())!;
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();
  await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:12});await page.mouse.up();
  await expect.poll(async()=> (await state()).nodes[motion.id].artifacts.metadata.motionSequence.length).toBe(1);
  await expect(page.locator(`[data-id="motion_usage:${first.id}:${motion.id}"]`)).toHaveCount(1);
  await page.getByRole('button',{name:'Find node',exact:true}).click();const search=page.getByRole('textbox',{name:'Find node'});await search.fill('Complete Motion');await search.press('Enter');
  const workspace=page.getByTestId('motion-assembly-workspace');await expect(workspace).toBeVisible();
  await workspace.getByRole('combobox',{name:'Add Motion Take'}).click();await page.getByRole('option',{name:/Blue resolve/}).click();
  await expect(workspace.getByTestId('motion-placement')).toHaveCount(2);
  await workspace.getByLabel('Source start 1',{exact:true}).fill('0.1');await workspace.getByLabel('Duration 1',{exact:true}).fill('0.3');await workspace.getByLabel('Duration 2',{exact:true}).fill('0.3');
  await workspace.getByRole('button',{name:'Prepare composition'}).click();
  await expect(workspace.getByRole('slider',{name:'Composition time'})).toBeEnabled({timeout:60000});
  const preview=page.frameLocator('iframe[title="Whole Motion preview"]');
  await expect(preview.frameLocator(`iframe[title="Motion Take ${first.id}"]`).locator('#label')).toHaveText('Web 0.10');
  await workspace.getByRole('slider',{name:'Composition time'}).fill('0.4');
  await expect(preview.frameLocator(`iframe[title="Motion Take ${second.id}"]`).getByText('Remotion 1',{exact:true})).toBeVisible();
  const bounds = (await workspace.locator('iframe[title="Whole Motion preview"]').boundingBox())!;
  expect(bounds.height).toBeCloseTo(bounds.width * 9 / 16,0);
  await page.screenshot({path:info.outputPath('whole-motion-dark.png')});
  await page.getByTestId('theme-toggle').click();await page.setViewportSize({width:1366,height:900});
  await page.screenshot({path:info.outputPath('whole-motion-light.png')});
  const count=Object.keys((await state()).nodes).length;
  await workspace.getByRole('button',{name:'Render Motion',exact:true}).click();
  await expect.poll(async()=> { const j=(await (await request.get(base+`/nodes/${motion.id}/motion`)).json()).job; return j?.action === 'render' ? j.status : 'running'; },{timeout:90000}).not.toBe('running');
  const description=await (await request.get(base+`/nodes/${motion.id}/motion`)).json();expect(description.job.status,JSON.stringify(description.job)).toBe('complete');
  let current=await state();expect(Object.keys(current.nodes)).toHaveLength(count);expect(current.nodes[first.id].artifacts.mediaUrl).toBeUndefined();
  const output=path.join(scratch,current.nodes[motion.id].artifacts.mediaUrl);const {stdout}=await exec('ffprobe',['-v','error','-show_format','-show_streams','-of','json',output]);const probe=JSON.parse(stdout);
  expect(probe.streams.some((s:any)=>s.codec_type==='audio')).toBeTruthy();expect(Number(probe.format.duration)).toBeCloseTo(0.6,1);
  const connected=await request.post(base+`/nodes/${motion.id}/use-in-video`,{data:{revision:current.revision,videoId:project.activeWorkingCutId}});expect(connected.ok(),await connected.text()).toBeTruthy();
  current=(await connected.json()).project;const placements=current.workingCutSequence.cuts[project.activeWorkingCutId].scenes.flatMap((s:any)=>s.shots);
  expect(placements.map((p:any)=>[p.shotId,p.videoTakeId,p.trimStartSec])).toEqual([['node_shot_01',motion.id,0],['node_shot_2',motion.id,0.3]]);
  const exported=await request.post(base+`/nodes/${motion.id}/motion/export`);expect(exported.ok(),await exported.text()).toBeTruthy();const {folder}=await exported.json();
  const manifest=JSON.parse(await fs.readFile(path.join(folder,'shotgraph-motion.json'),'utf8'));expect(manifest.sources).toHaveLength(2);expect(manifest.sequence[1].shotId).toBe('node_shot_2');
  expect(await fs.readFile(path.join(folder,manifest.sources[0].folder,'index.html'),'utf8')).toContain('window.render');
  const edit=await request.put(base+`/nodes/${first.id}/motion/file`,{data:{revision:current.revision,file:'index.html',content:'<html><head></head><body><script>window.render=t=>{}</script></body></html>'}});expect(edit.ok(),await edit.text()).toBeTruthy();
  current=(await edit.json()).project;expect(current.nodes[motion.id].isStale).toBeTruthy();expect(current.nodes[motion.id].artifacts.mediaUrl).toBeTruthy();
});
