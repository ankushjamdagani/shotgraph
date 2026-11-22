import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Motion inspects a whole web scene, renders on the same node and feeds an independent Video', async ({ page, request, project, scratch }, info) => {
  test.setTimeout(120000);
  const base = '/api/projects/' + project.id;
  const state = async () => (await request.get(base)).json();
  const source = path.join(scratch, 'input'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<!doctype html><html><head></head><body style="margin:0"><div id="label"></div><script>window.render=t=>{document.body.style.background=t<0.5?"red":"blue";document.querySelector("#label").textContent="Scene "+t.toFixed(2)};</script><script type="module">import * as THREE from "three";const scene=new THREE.Scene();const camera=new THREE.PerspectiveCamera(45,innerWidth/innerHeight,.1,100);camera.position.z=4;const renderer=new THREE.WebGLRenderer({alpha:true});renderer.setSize(innerWidth,innerHeight-20);document.body.appendChild(renderer.domElement);const cube=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshNormalMaterial());scene.add(cube);const draw=window.render;window.render=t=>{draw(t);cube.rotation.y=t;renderer.render(scene,camera)};</script></body></html>');
  const created = await request.post(base + '/nodes', { data: { stage: 'motion', parentId: 'node_shot_01', title: 'Whole motion' } });
  expect(created.ok(), await created.text()).toBeTruthy(); const { node } = await created.json();
  expect((await request.post(base + '/nodes', { data: { stage: 'motion' } })).status()).toBe(400);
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
  const created = await request.post(base + '/nodes', { data: { stage: 'motion', parentId: 'node_shot_01', title: 'Remotion scene' } }); const { node } = await created.json();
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
