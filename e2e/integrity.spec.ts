import {replaceTimelineScenes} from '../server/src/domain/timeline';
import { test, expect, openProjectSettings } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { switchTheme } from './steps';
test('unknown IDs do not initialize projects and stale settings are rejected', async ({ request, project }) => {
    const missing = await request.get('/api/projects/does-not-exist-regression');
    expect(missing.status()).toBe(404);
    const save = await request.patch(`/api/projects/${project.id}`, { data: { revision: project.revision, name: 'Saved', styleOverrides: { palette: { accent: '#00aabb' } }, additionalConstraints: ['Keep subject visible'] } });
    expect(save.ok()).toBeTruthy();
    const reload = await (await request.get(`/api/projects/${project.id}`)).json();
    expect(reload.name).toBe('Saved');
    expect(reload.styleTokens.palette.accent).toBe('#00aabb');
    expect((await request.patch(`/api/projects/${project.id}`, { data: { revision: 0, name: 'Stale' } })).status()).toBe(409);
    const idea = Object.values(reload.nodes as Record<string, { id: string; stage: string }>).find((node) => node.stage === 'ideation')!;
    expect((await request.patch(`/api/projects/${project.id}/nodes/${idea.id}`, { data: { creativeBrief: { durationSec: -1 } } })).status()).toBe(400);
});
test('export failure stays an error and sends the visible project', async ({ page, project }) => {
    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    // Readiness passes here, so the export reaches the server and its failure is what the user sees.
    await page.route('**/export-status*', (route) => route.fulfill({ json: { success: true, cutId: project.activeWorkingCutId,
        readiness: { offline: { warnings: [] }, master: { warnings: [] } }, history: [] } }));
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const popover = page.getByRole('dialog', { name: 'Export' });
    await popover.getByRole('button', { name: 'Change', exact: true }).click();
    await popover.getByRole('radio', { name: 'DaVinci Resolve' }).click();
    let body: any;
    await page.route('**/api/export/davinci', async (route) => { body = route.request().postDataJSON(); await route.fulfill({ status: 422, json: { success: false, error: 'Missing footage regression' } }); });
    await popover.getByRole('button', { name: 'Export for DaVinci' }).click();
    await expect(page.locator('[data-sonner-toast][data-type=error]')).toContainText('Missing footage regression');
    expect(body).toMatchObject({ projectId: project.id, cutId: project.activeWorkingCutId });
    await expect(popover.getByRole('list', { name: 'Export history' })).toHaveCount(0);
});
test('settings trap focus, close with Escape, and persist model commands', async ({ page, project, request }) => {
    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await openProjectSettings(page);
    const dialog = page.getByRole('dialog', { name: 'Project Settings' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTitle(/Project options$/)).toBeFocused();
    await page.locator(`.react-flow__node[data-id="${Object.keys(project.nodes)[0]}"]`).click();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Find' })).toBeVisible();
    await page.getByRole('option', { name: 'Use local Ollama for the selected node' }).click();
    await expect.poll(async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[Object.keys(project.nodes)[0]].modelEngine).toBe('ollama');
});
test('mobile has a reachable review flow', async ({ page, project }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await expect(page.getByText('Review your active cut here.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /^1\. / })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
test('real media import, frame-aligned export, and portable bundle', async ({ page, request, project, scratch }, info) => {
    const source = path.join(scratch, 'source.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source]);
    const scene = project.scenes[0];
    const nodeId = 'node_footage_01';
    const imported = await request.post(`/api/projects/${project.id}/nodes/${nodeId}/media?filename=test.mp4&start=0&duration=3`, { headers: { 'Content-Type': 'application/octet-stream' }, data: await fs.readFile(source) });
    expect(imported.ok(), await imported.text()).toBeTruthy();
    const { project: fresh } = await imported.json();
    expect(fresh.nodes[nodeId].artifacts.metadata.waveform.length).toBeGreaterThan(0);
    const playback = await request.get(`/api/projects/${project.id}/media/${fresh.nodes[nodeId].artifacts.mediaUrl}`);
    expect(playback.status()).toBe(200);
    const cutId = fresh.activeWorkingCutId;
    const placed = await request.patch(`/api/projects/${project.id}/timelines/${cutId}`, { data: { revision: fresh.revision, document: replaceTimelineScenes(structuredClone(fresh.timelines[cutId]),[{sceneId:scene.id,shots:[{placementId:'imported',shotId:'node_shot_01',videoTakeId:nodeId,durationSec:3,trimStartSec:0}]}]) } });
    expect(placed.ok(), await placed.text()).toBeTruthy();
    const patch = await request.patch(`/api/projects/${project.id}`, { data: { name: 'Film & "friends"' } });
    expect(patch.ok()).toBeTruthy();
    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((element: HTMLVideoElement) => element.videoWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    for (const width of [1440, 1024, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: info.outputPath(`studio-${width}-dark.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await switchTheme(page);
    await expect(page.locator('html')).toHaveClass(/theme-paper-ink/);
    await expect(page.locator('iframe[title="Timeline composition preview"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath('studio-1440-light.png'), animations: 'disabled' });
    const exported = await request.post('/api/export/davinci', { data: { projectId: project.id, fps: 29.97 } });
    expect(exported.ok(), await exported.text()).toBeTruthy();
    const result = await exported.json();
    const xml = await fs.readFile(path.join(result.bundlePath, 'timeline.fcpxml'), 'utf8');
    expect(xml).toContain('1001/30000s');
    expect(xml).toContain('Film &amp; &quot;friends&quot;');
    execFileSync('python3', ['-c', 'import sys,xml.etree.ElementTree as E; E.fromstring(sys.stdin.read())'], { input: xml });
    const manifest = JSON.parse(await fs.readFile(path.join(result.bundlePath, 'manifest.json'), 'utf8'));
    for (const clip of manifest.clips)
        expect((await fs.stat(path.join(result.bundlePath, clip.relativeFilePath))).size).toBeGreaterThan(1000);
});

test('session and origin guards reject unauthorized mutations',async({playwright,request,project,baseURL})=>{
 const unauthenticated=await playwright.request.newContext({baseURL});
 expect((await unauthenticated.patch(`/api/projects/${project.id}`,{data:{name:'Unauthorized'}})).status()).toBe(401);
 // Reads need the session too: no Origin header, no token, no cookie.
 await fs.mkdir(path.join(project.projectRoot,'references'),{recursive:true});await fs.writeFile(path.join(project.projectRoot,'references','access.txt'),'media');
 for(const url of [`/api/projects/${project.id}`,`/api/projects/${project.id}/traces`,`/api/projects/${project.id}/debug-bundle`,`/api/projects/${project.id}/media/references/access.txt`])
  expect((await unauthenticated.get(url)).status(),url).toBe(401);
 // Opening the session sets the HttpOnly cookie that media tags load with; it authorizes reads but never writes.
 expect((await unauthenticated.get('/api/session')).ok()).toBeTruthy();
 expect((await unauthenticated.get(`/api/projects/${project.id}/media/references/access.txt`)).status()).toBe(200);
 expect((await unauthenticated.patch(`/api/projects/${project.id}`,{data:{name:'Unauthorized'}})).status()).toBe(401);
 expect((await request.patch(`/api/projects/${project.id}`,{headers:{Origin:'https://untrusted.example'},data:{name:'Unauthorized'}})).status()).toBe(403);
 await unauthenticated.dispose();
 const style=await request.post(`/api/projects/${project.id}/style/resolve`,{data:{basePresetId:'editorial_grain',styleOverrides:{palette:{accent:'#a84422'}},additionalConstraints:['No flicker']}});expect(style.ok()).toBeTruthy();
 const saved=await(await request.get(`/api/projects/${project.id}`)).json();expect(saved.styleTokens.palette.accent).toBe('#a84422');expect(saved.additionalConstraints).toContain('No flicker');
 const file=path.join(project.projectRoot,'.studio/project.json');const original=await fs.readFile(file,'utf8');
 try{await fs.writeFile(file,'{broken');expect((await request.get(`/api/projects/${project.id}`)).status()).toBe(422);expect(await fs.readFile(file,'utf8')).toBe('{broken');}finally{await fs.writeFile(file,original);}
});
